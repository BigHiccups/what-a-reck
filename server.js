import express from "express";
import { spawn, exec } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import open from "open";

const app = express();
app.use(express.json());
app.use(express.static("public"));

// ============================================================
// Configuração
// ============================================================
const RECORDINGS_DIR = process.env.RECORDINGS_DIR || "/home/nobrusoman/Audio";
const PORT = process.env.PORT || 3131;
const HOST = process.env.NODE_ENV === "production" ? "127.0.0.1" : "0.0.0.0";

// Garante que a pasta de gravações existe
if (!fs.existsSync(RECORDINGS_DIR)) {
  try {
    fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
    console.log(`📁 Pasta criada: ${RECORDINGS_DIR}`);
  } catch (e) {
    console.error(`❌ Não foi possível criar ${RECORDINGS_DIR}:`, e.message);
    process.exit(1);
  }
}

// ============================================================
// Estado global
// ============================================================
let ffmpegProc = null;
let currentOutput = null;

// ============================================================
// Helpers
// ============================================================
function run(cmd) {
  return new Promise((resolve, reject) => {
    exec(cmd, (err, stdout, stderr) => {
      if (err) return reject(stderr || err.message);
      resolve(stdout);
    });
  });
}

function timestampName(name) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const ts = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const safe = (name || "gravacao").replace(/[^\w\-]+/g, "_");
  return `${safe}_${ts}`;
}

// Valida que um caminho está dentro de RECORDINGS_DIR
function isInsideRecordings(filePath) {
  const resolved = path.resolve(filePath);
  const base = path.resolve(RECORDINGS_DIR);
  return resolved === base || resolved.startsWith(base + path.sep);
}

// ============================================================
// Rotas
// ============================================================

// ---------- Dispositivos PulseAudio ----------
app.get("/api/devices", async (_req, res) => {
  try {
    const out = await run("pactl list short sources");
    const lines = out.trim().split("\n").filter(Boolean);
    const devices = lines.map((l) => {
      const [id, name] = l.split("\t");
      return {
        id,
        name,
        label: name,
        isMonitor: name.includes(".monitor"),
        isInput: !name.includes(".monitor"),
      };
    });
    res.json(devices);
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// ---------- Info da pasta de gravação ----------
app.get("/api/config", (_req, res) => {
  res.json({
    recordingsDir: RECORDINGS_DIR,
    hostname: os.hostname(),
    platform: os.platform(),
  });
});

// ---------- Iniciar gravação ----------
app.post("/api/start", async (req, res) => {
  if (ffmpegProc) {
    return res.status(400).json({ error: "Já existe uma gravação em andamento" });
  }

  const { monitorDevice, inputDevice, name, format = "mp3" } = req.body;

  if (!monitorDevice || !inputDevice) {
    return res.status(400).json({ error: "Selecione monitor e microfone" });
  }

  const base = timestampName(name);
  const ext = format === "wav" ? "wav" : format === "opus" ? "opus" : "mp3";
  const output = path.join(RECORDINGS_DIR, `${base}.${ext}`);
  currentOutput = output;

  const codecArgs =
    ext === "mp3"
      ? ["-c:a", "libmp3lame", "-b:a", "192k"]
      : ext === "opus"
      ? ["-c:a", "libopus", "-b:a", "128k"]
      : ["-c:a", "pcm_s16le"];

  const args = [
    "-y",
    "-f", "pulse", "-i", monitorDevice,
    "-f", "pulse", "-i", inputDevice,
    "-filter_complex", "[0:a][1:a]amerge=inputs=2[a]",
    "-map", "[a]",
    ...codecArgs,
    output,
  ];

  try {
    ffmpegProc = spawn("ffmpeg", args);
    ffmpegProc.stderr.on("data", (d) => process.stdout.write(`[ffmpeg] ${d}`));
    ffmpegProc.on("exit", (code) => {
      console.log(`ffmpeg finalizado (código ${code})`);
      ffmpegProc = null;
    });
    ffmpegProc.on("error", (err) => {
      console.error("Erro ao iniciar ffmpeg:", err);
      ffmpegProc = null;
    });
  } catch (e) {
    ffmpegProc = null;
    return res.status(500).json({ error: String(e) });
  }

  res.json({ ok: true, output });
});

// ---------- Parar gravação ----------
app.post("/api/stop", (_req, res) => {
  if (!ffmpegProc) return res.status(400).json({ error: "Nada gravando" });
  ffmpegProc.kill("SIGINT");
  const out = currentOutput;
  ffmpegProc = null;
  currentOutput = null;
  setTimeout(() => res.json({ ok: true, output: out }), 800);
});

// ---------- Status ----------
app.get("/api/status", (_req, res) => {
  res.json({ recording: !!ffmpegProc, output: currentOutput });
});

// ---------- Listar gravações ----------
app.get("/api/recordings", (_req, res) => {
  try {
    const entries = fs.readdirSync(RECORDINGS_DIR, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && /\.(mp3|wav|ogg|m4a|opus|flac)$/i.test(e.name))
      .map((e) => {
        const full = path.join(RECORDINGS_DIR, e.name);
        const stat = fs.statSync(full);
        return {
          name: e.name,
          path: full,
          size: stat.size,
          mtime: stat.mtime,
        };
      })
      .sort((a, b) => new Date(b.mtime) - new Date(a.mtime));
    res.json(files);
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// ---------- Servir arquivo para o player ----------
app.get("/api/file", (req, res) => {
  const file = req.query.path;
  if (!file || !fs.existsSync(file)) return res.status(404).end();
  if (!isInsideRecordings(file)) {
    return res.status(403).json({ error: "Acesso negado" });
  }
  res.sendFile(path.resolve(file));
});

// ---------- Download ----------
app.get("/api/download", (req, res) => {
  const file = req.query.path;
  if (!file || !fs.existsSync(file)) return res.status(404).end();
  if (!isInsideRecordings(file)) {
    return res.status(403).json({ error: "Acesso negado" });
  }
  res.download(path.resolve(file));
});

// ---------- Deletar arquivo ----------
app.delete("/api/file", (req, res) => {
  const file = req.query.path;
  if (!file || !fs.existsSync(file)) {
    return res.status(404).json({ error: "Arquivo não encontrado" });
  }
  if (!isInsideRecordings(file)) {
    return res.status(403).json({ error: "Acesso negado" });
  }
  try {
    fs.unlinkSync(file);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// ============================================================
// Boot
// ============================================================
app.listen(PORT, HOST, () => {
  console.log(`🎙️  Gravador rodando em http://${HOST}:${PORT}`);
  console.log(`📁 Gravando em: ${RECORDINGS_DIR}`);
  if (HOST !== "127.0.0.1") {
    open(`http://localhost:${PORT}`).catch(() => {});
  }
});