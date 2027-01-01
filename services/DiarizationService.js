import path from "path";
import fs from "fs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "url";
import * as ort from "onnxruntime-node";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function findModelsDir() {
  const candidates = [
    process.env.DIARIZATION_MODELS_DIR,
    path.resolve(__dirname, "..", "diarization-models"),
    path.join(process.env.HOME || "/tmp", ".audio-recorder", "diarization-models"),
  ].filter(Boolean);

  for (const dir of candidates) {
    const seg = path.join(dir, "segmentation-3.0.onnx");
    const emb = path.join(dir, "embedding-resnet34.onnx");
    const plda = path.join(dir, "plda-params-vbx.json");
    if (fs.existsSync(seg) && fs.existsSync(emb) && fs.existsSync(plda)) {
      return { dir, seg, emb, plda };
    }
  }
  return null;
}

export class DiarizationService {
  constructor() {
    this.pipeline = null;
  }

  async load() {
    if (this.pipeline) return this.pipeline;

    const found = findModelsDir();
    if (!found) {
      const err = new Error(
        "Modelos de diarização não encontrados. Coloque segmentation-3.0.onnx, " +
          "embedding-resnet34.onnx e plda-params-vbx.json em ./diarization-models " +
          "ou em ~/.audio-recorder/diarization-models."
      );
      err.status = 500;
      throw err;
    }

    console.log("[Diarization] modelos em:", found.dir);

    let mod;
    try {
      mod = await import("diarization-js");
    } catch (e) {
      throw new Error(`Falha ao importar diarization-js: ${e.message}`);
    }

    const DiarizationPipeline =
      mod.DiarizationPipeline ||
      (mod.default && mod.default.DiarizationPipeline);

    if (!DiarizationPipeline || typeof DiarizationPipeline.create !== "function") {
      throw new Error(
        "diarization-js: DiarizationPipeline.create não encontrado. " +
          "API do pacote mudou — verifique node_modules/diarization-js/README.md."
      );
    }

    const pldaJson = JSON.parse(readFileSync(found.plda, "utf8"));

    // FORÇA CPU. O CUDA EP do onnxruntime-node 1.24.3 trava (deadlock)
    // com os modelos de diarização em áudios longos.
    console.log("[Diarization] criando pipeline em CPU…");
    this.pipeline = await DiarizationPipeline.create({
      ort,
      segmentationModel: found.seg,
      embeddingModel: found.emb,
      pldaParamsJson: pldaJson,
      executionProviders: ["cpu"],
    });
    console.log("[Diarization] pipeline CPU OK");
    return this.pipeline;
  }

  async diarize(samples, sampleRate = 16000) {
    const pipe = await this.load();
    const durSec = samples.length / sampleRate;
    console.log(
      `[Diarization] iniciando: ${durSec.toFixed(1)}s de áudio, ${samples.length} amostras`
    );
    const t0 = Date.now();
    const out = await pipe.run(samples, sampleRate);
    const dt = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`[Diarization] concluído em ${dt}s`);

    const result = out && out.result ? out.result : out;
    const segments = (result && result.segments) || [];
    const numSpeakers =
      (result && result.numSpeakers) ??
      new Set(segments.map((s) => s.speaker)).size;

    console.log(
      `[Diarization] ${segments.length} segmentos, ${numSpeakers} falante(s)`
    );

    return {
      numSpeakers,
      segments: segments.map((s) => ({
        start: s.start,
        end: s.end,
        speaker: s.speaker,
      })),
    };
  }

  static alignWordsWithSpeakers(diarization, whisperWords) {
    if (!diarization.segments.length || !whisperWords.length) {
      return whisperWords.map((w) => ({
        ...w,
        speaker: "UNKNOWN",
        overlap: false,
      }));
    }

    return whisperWords.map((w) => {
      const mid = (w.start + w.end) / 2;

      const covering = diarization.segments.filter(
        (s) => s.start <= mid && s.end >= mid
      );

      if (covering.length === 0) {
        return { ...w, speaker: "UNKNOWN", overlap: false };
      }

      if (covering.length > 1) {
        let best = covering[0];
        let bestOverlap = 0;
        for (const s of covering) {
          const ov = Math.min(w.end, s.end) - Math.max(w.start, s.start);
          if (ov > bestOverlap) {
            bestOverlap = ov;
            best = s;
          }
        }
        return { ...w, speaker: best.speaker, overlap: true };
      }

      return { ...w, speaker: covering[0].speaker, overlap: false };
    });
  }
}