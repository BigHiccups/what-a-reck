import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { expandPath, timestampName } from "../utils/helpers.js";
import { isWindows } from "../utils/platform.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function ffmpegBin() {
  if (isWindows) {
    const bundled = path.join(__dirname, "..", "ffmpeg", "ffmpeg.exe");
    if (fs.existsSync(bundled)) return bundled;
  }
  return "ffmpeg";
}

export class RecorderService {
  constructor() {
    this.ffmpegProc = null;
    this.currentOutput = null;
  }

  getStatus() {
    return { recording: !!this.ffmpegProc, output: this.currentOutput };
  }

  buildInputArgs(device) {
    if (isWindows) {
      return ["-f", "dshow", "-i", `audio=${device}`];
    }
    return ["-f", "pulse", "-i", device];
  }

  start({ monitorDevice, inputDevice, folder, name, format = "mp3" }) {
    if (this.ffmpegProc) {
      const err = new Error("Já existe uma gravação em andamento");
      err.status = 400;
      throw err;
    }
    if (!monitorDevice || !inputDevice || !folder) {
      const err = new Error("Selecione monitor, microfone e pasta");
      err.status = 400;
      throw err;
    }

    const realFolder = expandPath(folder);
    if (!fs.existsSync(realFolder)) {
      const err = new Error("Pasta de destino não existe");
      err.status = 400;
      throw err;
    }

    const base = timestampName(name);
    const ext = format === "wav" ? "wav" : format === "opus" ? "opus" : "mp3";
    const output = path.join(realFolder, `${base}.${ext}`);
    this.currentOutput = output;

    const codecArgs =
      ext === "mp3"
        ? ["-c:a", "libmp3lame", "-b:a", "192k"]
        : ext === "opus"
        ? ["-c:a", "libopus", "-b:a", "128k"]
        : ["-c:a", "pcm_s16le"];

    const args = [
      "-y",
      ...this.buildInputArgs(monitorDevice),
      ...this.buildInputArgs(inputDevice),
      "-filter_complex", "[0:a][1:a]amerge=inputs=2[a]",
      "-map", "[a]",
      ...codecArgs,
      output,
    ];

    try {
      this.ffmpegProc = spawn(ffmpegBin(), args);
      this.ffmpegProc.stderr.on("data", (d) =>
        process.stdout.write(`[ffmpeg] ${d}`)
      );
      this.ffmpegProc.on("exit", (code) => {
        console.log(`ffmpeg finalizado com código ${code}`);
        this.ffmpegProc = null;
      });
      this.ffmpegProc.on("error", (err) => {
        console.error("Erro ao iniciar ffmpeg:", err);
        this.ffmpegProc = null;
      });
    } catch (e) {
      this.ffmpegProc = null;
      const err = new Error(String(e));
      err.status = 500;
      throw err;
    }

    return { ok: true, output };
  }

  stop() {
    if (!this.ffmpegProc) {
      const err = new Error("Nada gravando");
      err.status = 400;
      throw err;
    }

    // Encerramento gracioso cross-platform: 'q' no stdin do ffmpeg
    try {
      if (this.ffmpegProc.stdin && !this.ffmpegProc.stdin.destroyed) {
        this.ffmpegProc.stdin.write("q");
        this.ffmpegProc.stdin.end();
      } else {
        this.ffmpegProc.kill("SIGINT");
      }
    } catch {
      try { this.ffmpegProc.kill("SIGINT"); } catch {}
    }

    const out = this.currentOutput;
    this.ffmpegProc = null;
    this.currentOutput = null;
    return new Promise((resolve) =>
      setTimeout(() => resolve({ ok: true, output: out }), 800)
    );
  }
}