import path from "path";
import fs from "fs";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { pipeline, WhisperTextStreamer, env } from "@huggingface/transformers";
import { isWindows } from "../utils/platform.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function ffmpegBin() {
  if (isWindows) {
    const bundled = path.join(__dirname, "..", "ffmpeg", "ffmpeg.exe");
    if (fs.existsSync(bundled)) return bundled;
  }
  return "ffmpeg";
}

function resolveCacheDir() {
  if (isWindows) {
    const base = process.env.ProgramData || "C:\\ProgramData";
    return path.join(base, "AudioRecorder", "whisper-models");
  }
  return path.join(
    process.env.HOME || "/tmp",
    ".audio-recorder",
    "whisper-models"
  );
}

const CACHE_DIR = resolveCacheDir();
fs.mkdirSync(CACHE_DIR, { recursive: true });

env.cacheDir = CACHE_DIR;
env.allowRemoteModels = true;
env.allowLocalModels = false;

// Modelo "large" usa a variante _timestamped (exportada com output_attentions
// para permitir timestamps). Turbo é ~5x mais rápido que large-v3 puro.
const MODELS = {
  tiny: "onnx-community/whisper-tiny",
  base: "onnx-community/whisper-base",
  small: "onnx-community/whisper-small",
  medium: "onnx-community/whisper-medium",
  large: "onnx-community/whisper-large-v3-turbo_timestamped",
};

// Candidatos de dtype, tentados em ordem de preferência.
// fp16 é o formato GPU-nativo do ONNX Runtime CUDA EP — evita o fallback
// silencioso para CPU que acontece com q4/q8 em muitos operadores.
const LOAD_CANDIDATES = {
  large: [
    // fp16 puro: mais rápido na GPU e usa ~4 GB de VRAM (cabe com folga em 12 GB)
    { dtype: { encoder_model: "fp16", decoder_model_merged: "fp16" } },
    {
      dtype: { encoder_model: "fp16", decoder_model_merged: "fp16" },
      useExternal: true,
    },
    // fallback se o repositório não tiver fp16 self-contained
    { dtype: { encoder_model: "q8", decoder_model_merged: "fp16" } },
    { dtype: { encoder_model: "q8", decoder_model_merged: "q8" } },
  ],
  default: [{ dtype: "q8" }, { dtype: "fp32" }],
};

// Prompt que ancora o estilo do diálogo clínico nos primeiros 30s.
const CLINICAL_PROMPT = `
[00:00] Psicólogo: Como você está se sentindo esta semana?
[00:05] Paciente: Acho que... (pausa breve) um pouco melhor, mas ainda cansado.
[00:12] Psicólogo: Entendo. Pode me contar mais sobre esse cansaço?
`.trim();

// Limiares de pausa conforme a especificação clínica.
const PAUSA_BREVE_MAX = 2.0;
const PAUSA_MEDIA_MAX = 5.0;

// 29s (em vez de 30s) evita o bug de overflow de timestamps no
// whisper-large-v3-turbo_timestamped.
const CHUNK_LENGTH_S = 29;
const STRIDE_LENGTH_S = 5;

// "word" = pausas fiéis (spec clínico), porém mais lento.
// true   = timestamps por segmento (mais rápido, menos granular).
// Se a lentidão incomodar mais que a fidelidade de pausas, troque para true.
const RETURN_TIMESTAMPS = "word";

export class TranscriptionService {
  constructor() {
    this.pipelines = new Map();
    this.loading = null;
    this.progress = null;
    this.defaultModel = "large";
    this.defaultLanguage = "portuguese";
  }

  getModels() {
    return Object.keys(MODELS);
  }

  getLoadState() {
    return { loading: !!this.loading, progress: this.progress };
  }

  /**
   * Carrega o pipeline com CUDA, tentando os candidatos de dtype em ordem.
   * Para na primeira combinação que funcionar. Erros de provedor CUDA abortam
   * imediatamente (não é questão de dtype).
   */
  async loadModel(modelName, onProgress) {
    const hfId = MODELS[modelName];
    if (!hfId) {
      const err = new Error(`Modelo desconhecido: ${modelName}`);
      err.status = 400;
      throw err;
    }

    if (this.pipelines.has(hfId)) return this.pipelines.get(hfId);
    if (this.loading && this.loading.modelName === modelName) {
      return this.loading.promise;
    }

    this.progress = {
      model: modelName,
      file: null,
      progress: 0,
      status: "loading",
    };

    const candidates = LOAD_CANDIDATES[modelName] || LOAD_CANDIDATES.default;

    const promise = (async () => {
      let lastErr = null;

      for (const candidate of candidates) {
        const desc = `${JSON.stringify(candidate.dtype)}${
          candidate.useExternal ? " +external" : ""
        }`;
        try {
          console.log(`[Transcription] tentando ${hfId} com dtype=${desc}…`);
          const opts = {
            device: "cuda",
            dtype: candidate.dtype,
            progress_callback: (p) => {
              this.progress = { ...p, model: modelName };
              if (onProgress) onProgress(this.progress);
            },
          };
          if (candidate.useExternal) opts.use_external_data_format = true;

          const pipe = await pipeline(
            "automatic-speech-recognition",
            hfId,
            opts
          );
          this.pipelines.set(hfId, pipe);
          this.progress = { model: modelName, progress: 100, status: "ready" };
          console.log(`[Transcription] OK — dtype=${desc}`);
          return pipe;
        } catch (e) {
          lastErr = e;
          const msg = String(e && e.message ? e.message : e);
          console.warn(`[Transcription] dtype ${desc} falhou: ${msg}`);

          // Erros de provedor CUDA não têm relação com dtype — aborta já.
          if (
            /Failed to load shared library|AppendExecutionProvider/i.test(msg)
          ) {
            break;
          }
        }
      }

      console.error(
        `[TranscriptionService] falha ao carregar ${hfId}:`,
        lastErr
      );
      this.progress = {
        model: modelName,
        status: "error",
        error: String(lastErr && lastErr.message ? lastErr.message : lastErr),
      };
      const err = new Error(
        `Falha ao carregar modelo "${modelName}" (${hfId}). ` +
          `Verifique: (1) drivers CUDA e cuDNN 9; (2) VRAM livre; ` +
          `(3) cache em ${CACHE_DIR} não corrompido. ` +
          `Erro original: ${lastErr && lastErr.message ? lastErr.message : lastErr}`
      );
      err.status = 500;
      throw err;
    })();

    this.loading = { modelName, promise };
    try {
      return await promise;
    } finally {
      if (this.loading && this.loading.modelName === modelName) {
        this.loading = null;
      }
    }
  }

  /**
   * Decodifica qualquer áudio para Float32Array @ 16 kHz mono.
   *
   * ZERO-COPY: em Linux x64 (little-endian), o f32le do ffmpeg tem o mesmo
   * layout de memória de um Float32Array. Se o Buffer estiver alinhado em
   * 4 bytes (normalmente está), apontamos diretamente para sua memória,
   * eliminando o loop de milhões de iterações que travava o event loop.
   */
  decodeAudioToPcm(audioPath) {
    return new Promise((resolve, reject) => {
      if (!fs.existsSync(audioPath)) {
        return reject(new Error(`Arquivo não encontrado: ${audioPath}`));
      }

      const args = [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        audioPath,
        "-ar",
        "16000",
        "-ac",
        "1",
        "-f",
        "f32le",
        "-acodec",
        "pcm_f32le",
        "pipe:1",
      ];

      const proc = spawn(ffmpegBin(), args);
      const chunks = [];
      let stderr = "";

      proc.stdout.on("data", (d) => chunks.push(d));
      proc.stderr.on("data", (d) => (stderr += d.toString()));
      proc.on("error", (e) => {
        if (e.code === "ENOENT") {
          return reject(
            new Error(
              "ffmpeg não encontrado. Instale via apt (Linux) ou rode prepare.ps1 (Windows)."
            )
          );
        }
        reject(e);
      });
      proc.on("close", (code) => {
        if (code !== 0) {
          return reject(
            new Error(`ffmpeg falhou (código ${code}): ${stderr.trim()}`)
          );
        }
        const buf = Buffer.concat(chunks);
        const samples = buf.length >> 2; // 4 bytes por float

        let f32;
        if ((buf.byteOffset & 3) === 0) {
          f32 = new Float32Array(buf.buffer, buf.byteOffset, samples);
        } else {
          const ab = buf.buffer.slice(
            buf.byteOffset,
            buf.byteOffset + samples * 4
          );
          f32 = new Float32Array(ab);
        }
        resolve(f32);
      });
    });
  }

  /**
   * Transcrição com timestamps e progresso real. Retorna
   * { text, words, model, language, durationSeconds }.
   *
   * Aceita `opts.audio` (Float32Array já decodificado). Se não vier,
   * decodifica a partir do arquivo (compatibilidade).
   */
  async transcribe(audioPath, opts = {}) {
    const {
      model = this.defaultModel,
      language = this.defaultLanguage,
      task = "transcribe",
      initialPrompt = CLINICAL_PROMPT,
      audio: preDecodedAudio = null,
      onTranscriptionProgress,
    } = opts;

    if (!preDecodedAudio) {
      if (!fs.existsSync(audioPath)) {
        const err = new Error("Arquivo não encontrado");
        err.status = 404;
        throw err;
      }
      const stat = fs.statSync(audioPath);
      if (!stat.isFile()) {
        const err = new Error("Caminho não é um arquivo");
        err.status = 400;
        throw err;
      }
    }

    const pipe = await this.loadModel(model);
    const audio = preDecodedAudio || (await this.decodeAudioToPcm(audioPath));
    const durationSeconds = audio.length / 16000;

    let chunkCount = 0;
    const streamer = new WhisperTextStreamer(pipe.tokenizer, {
      on_chunk_start: () => {
        const covered = chunkCount * (CHUNK_LENGTH_S - STRIDE_LENGTH_S);
        const pct = Math.min(
          99,
          Math.round((covered / durationSeconds) * 100)
        );
        if (onTranscriptionProgress) {
          onTranscriptionProgress({
            status: "transcribing",
            progress: pct,
            chunk: chunkCount + 1,
          });
        }
      },
      on_chunk_end: () => {
        chunkCount++;
        const covered = chunkCount * (CHUNK_LENGTH_S - STRIDE_LENGTH_S);
        const pct = Math.min(
          99,
          Math.round((covered / durationSeconds) * 100)
        );
        if (onTranscriptionProgress) {
          onTranscriptionProgress({
            status: "transcribing",
            progress: pct,
            chunk: chunkCount,
          });
        }
      },
    });

    const pipeOpts = {
      task,
      language: language === "auto" ? undefined : language,
      return_timestamps: RETURN_TIMESTAMPS,
      chunk_length_s: CHUNK_LENGTH_S,
      stride_length_s: STRIDE_LENGTH_S,
      streamer,
      ...(initialPrompt ? { initial_prompt: initialPrompt } : {}),
    };

    const result = await pipe(audio, pipeOpts);

    // Normaliza chunks para lista plana { text, start, end }
    const words = [];
    for (const c of result.chunks || []) {
      const ts = Array.isArray(c.timestamp) ? c.timestamp : [null, null];
      const [start, end] = ts;
      if (start == null || end == null) continue;
      words.push({
        text: c.text,
        start: Number(start),
        end: Number(end),
      });
    }

    if (onTranscriptionProgress) {
      onTranscriptionProgress({ status: "done", progress: 100 });
    }

    return {
      text: (result.text || "").trim(),
      words,
      model,
      language,
      durationSeconds,
    };
  }

  formatClinical(labeledWords, opts = {}) {
    const { speakerMap = {}, observacoes = {} } = opts;

    if (!labeledWords || !labeledWords.length) {
      return {
        formatted: "",
        technicalNotes: this.buildTechnicalNotes(observacoes),
      };
    }

    const turns = [];
    for (const w of labeledWords) {
      const speaker = speakerMap[w.speaker] || w.speaker || "Falante incerto";
      const last = turns[turns.length - 1];
      if (last && last.speaker === speaker) {
        last.words.push(w);
      } else {
        turns.push({ speaker, words: [w] });
      }
    }

    const lines = [];
    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i];
      const first = turn.words[0];

      if (i > 0) {
        const prevLast = turns[i - 1].words[turns[i - 1].words.length - 1];
        const gap = first.start - prevLast.end;
        const pausa = this.classifyPause(gap);
        if (pausa) lines.push(pausa);
      }

      const parts = [];
      for (let j = 0; j < turn.words.length; j++) {
        const w = turn.words[j];
        if (j > 0) {
          const gap = w.start - turn.words[j - 1].end;
          const pausa = this.classifyPause(gap);
          if (pausa) parts.push(pausa);
        }
        if (w.overlap) parts.push("[sobreposição]");
        parts.push(w.text);
      }

      const body = parts
        .join(" ")
        .replace(/\s+([,.!?;:])/g, "$1")
        .trim();
      lines.push(`[${this.fmtTime(first.start)}] ${turn.speaker}: ${body}`);
    }

    return {
      formatted: lines.join("\n"),
      technicalNotes: this.buildTechnicalNotes(observacoes),
    };
  }

  classifyPause(gapSeconds) {
    if (gapSeconds == null || gapSeconds < 0.3) return null;
    if (gapSeconds <= PAUSA_BREVE_MAX) return "(pausa breve)";
    if (gapSeconds <= PAUSA_MEDIA_MAX) return "(pausa média)";
    return "(pausa longa)";
  }

  fmtTime(s) {
    if (s == null || Number.isNaN(s)) return "00:00";
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }

  buildTechnicalNotes({
    quality = "não avaliada",
    inaudible = [],
    uncertainSpeakers = [],
    overlaps = 0,
    noise = "não avaliado",
  } = {}) {
    const lines = [
      "Observações técnicas da transcrição:",
      `- Qualidade geral do áudio: ${quality}.`,
      `- Trechos inaudíveis ou duvidosos: ${
        inaudible.length ? inaudible.join("; ") : "nenhum registrado"
      }.`,
      `- Dúvidas de identificação de falante: ${
        uncertainSpeakers.length ? uncertainSpeakers.join("; ") : "nenhuma"
      }.`,
      `- Ocorrências de sobreposição/ruído/interrupção: ${
        overlaps > 0
          ? `${overlaps} sobreposição(ões) detectada(s)`
          : "nenhuma"
      }; ruído: ${noise}.`,
    ];
    return lines.join("\n");
  }
}