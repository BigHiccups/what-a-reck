import express from "express";
import open from "open";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

import { isWindows } from "./utils/platform.js";
import { DeviceService } from "./services/DeviceService.js";
import { FileBrowserService } from "./services/FileBrowserService.js";
import { RecorderService } from "./services/RecorderService.js";
import { FileService } from "./services/FileService.js";
import { SystemService } from "./services/SystemService.js";
import { TranscriptionService } from "./services/TranscriptionService.js";
import { DiarizationService } from "./services/DiarizationService.js";

if (isWindows) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const ffmpegDir = path.join(here, "ffmpeg");
  if (fs.existsSync(ffmpegDir)) {
    process.env.PATH = `${ffmpegDir};${process.env.PATH}`;
  }
}

class Server {
  constructor() {
    this.app = express();
    this.devices = new DeviceService();
    this.browser = new FileBrowserService();
    this.recorder = new RecorderService();
    this.files = new FileService();
    this.system = new SystemService();
    this.transcription = new TranscriptionService();
    this.diarization = new DiarizationService();

    this.transcriptionProgress = {
      active: false,
      progress: 0,
      status: "idle",
      file: null,
    };

    this.registerMiddleware();
    this.registerRoutes();
  }

  registerMiddleware() {
    this.app.use(express.json());
    const here = path.dirname(fileURLToPath(import.meta.url));
    this.app.use(express.static(path.join(here, "public")));
  }

  handleError(res, e) {
    res.status(e.status || 500).json({ error: String(e.message || e) });
  }

  registerRoutes() {
    const app = this.app;

    app.get("/api/devices", async (_req, res) => {
      try {
        res.json(await this.devices.listDevices());
      } catch (e) {
        this.handleError(res, e);
      }
    });

    app.get("/api/browse", (req, res) => {
      try {
        res.json(
          this.browser.browse(req.query.dir ? String(req.query.dir) : null)
        );
      } catch (e) {
        this.handleError(res, e);
      }
    });

    app.post("/api/start", (req, res) => {
      try {
        res.json(this.recorder.start(req.body));
      } catch (e) {
        this.handleError(res, e);
      }
    });

    app.post("/api/stop", async (_req, res) => {
      try {
        res.json(await this.recorder.stop());
      } catch (e) {
        this.handleError(res, e);
      }
    });

    app.get("/api/status", (_req, res) => {
      res.json(this.recorder.getStatus());
    });

    app.post("/api/open-folder", async (req, res) => {
      try {
        res.json(await this.system.openFolder(req.body.folder));
      } catch (e) {
        this.handleError(res, e);
      }
    });

    app.delete("/api/file", (req, res) => {
      try {
        res.json(this.files.deleteFile(req.query.path));
      } catch (e) {
        this.handleError(res, e);
      }
    });

    app.post(
      "/api/save-upload",
      express.raw({ type: "*/*", limit: "500mb" }),
      (req, res) => {
        try {
          res.json(
            this.files.saveUpload(req.query.folder, req.query.name, req.body)
          );
        } catch (e) {
          this.handleError(res, e);
        }
      }
    );

    app.get("/api/file", (req, res) => {
      this.files.serveFile(req, res);
    });

    // ---- Whisper + Diarização ----

    app.get("/api/transcribe/models", (_req, res) => {
      res.json({
        models: this.transcription.getModels(),
        default: "large",
      });
    });

    app.get("/api/transcribe/state", (_req, res) => {
      const load = this.transcription.getLoadState();
      res.json({
        loading: load.loading,
        modelProgress: load.progress,
        transcription: this.transcriptionProgress,
      });
    });

    app.post("/api/transcribe", async (req, res) => {
      try {
        if (this.transcriptionProgress.active) {
          return res
            .status(409)
            .json({ error: "Já existe uma transcrição em andamento" });
        }

        const { filePath, model, language, task, diarize } = req.body || {};

        if (!filePath) {
          return res.status(400).json({ error: "filePath é obrigatório" });
        }

        const fileStr = String(filePath);
        if (!fs.existsSync(fileStr)) {
          return res.status(404).json({ error: "Arquivo não encontrado" });
        }

        this.transcriptionProgress = {
          active: true,
          progress: 0,
          status: "transcribing",
          file: filePath,
        };

        // 1) Decodifica UMA vez (zero-copy).
        const audio = await this.transcription.decodeAudioToPcm(fileStr);

        // 2) Transcrição
        const transcript = await this.transcription.transcribe(fileStr, {
          model,
          language,
          task,
          audio,
          onTranscriptionProgress: (p) => {
            this.transcriptionProgress = {
              active: true,
              ...p,
              file: filePath,
            };
          },
        });

        // 3) Diarização + alinhamento
        let labeledWords = null;
        let diarizationInfo = null;
        let formatted = null;
        let technicalNotes = null;

        if (diarize !== false) {
          try {
            const diarization = await this.diarization.diarize(audio, 16000);

            labeledWords = DiarizationService.alignWordsWithSpeakers(
              diarization,
              transcript.words
            );

            const speakerMap = {};
            const uniqueSpeakers = [
              ...new Set(labeledWords.map((w) => w.speaker)),
            ];
            uniqueSpeakers.forEach((sp) => {
              if (sp === "UNKNOWN") return;
            });
            // Mapeia primeiro falante -> Psicólogo, segundo -> Paciente
            const named = uniqueSpeakers.filter((sp) => sp !== "UNKNOWN");
            named.forEach((sp, i) => {
              speakerMap[sp] = i === 0 ? "Psicólogo" : "Paciente";
            });
            speakerMap["UNKNOWN"] = "Falante incerto";

            const overlaps = labeledWords.filter((w) => w.overlap).length;
            const formattedObj = this.transcription.formatClinical(
              labeledWords,
              {
                speakerMap,
                observacoes: {
                  quality: "a avaliar manualmente",
                  overlaps,
                  inaudible: [],
                  uncertainSpeakers: [],
                },
              }
            );

            formatted = formattedObj.formatted;
            technicalNotes = formattedObj.technicalNotes;
            diarizationInfo = {
              numSpeakers: diarization.numSpeakers,
              speakerMap,
            };
          } catch (e) {
            console.error("[Diarization] Falha:", e.stack || e.message);
            diarizationInfo = { error: e.message };

            // Fallback: sem separação de falantes, mas mantendo
            // timestamps [mm:ss] e pausas no formato clínico.
            const fallbackLabeled = (transcript.words || []).map((w) => ({
              ...w,
              speaker: "Falante",
              overlap: false,
            }));
            labeledWords = fallbackLabeled;
            const formattedObj = this.transcription.formatClinical(
              fallbackLabeled,
              {
                speakerMap: { Falante: "Falante" },
                observacoes: {
                  quality: "diarização indisponível",
                  overlaps: 0,
                  inaudible: [],
                  uncertainSpeakers: [],
                },
              }
            );
            formatted = formattedObj.formatted;
            technicalNotes = formattedObj.technicalNotes;
          }
        }

        this.transcriptionProgress = {
          active: false,
          progress: 100,
          status: "done",
          file: filePath,
        };

        res.json({
          ...transcript,
          labeledWords,
          diarization: diarizationInfo,
          formatted,
          technicalNotes,
        });
      } catch (e) {
        this.transcriptionProgress = {
          active: false,
          progress: 0,
          status: "error",
          file: null,
          error: String(e.message || e),
        };
        this.handleError(res, e);
      }
    });
  }

  start(port) {
    this.app.listen(port, () => {
      console.log(`🎙️  Gravador rodando em http://localhost:${port}`);
      open(`http://localhost:${port}`).catch(() => {});
    });
  }
}

new Server().start(3131);