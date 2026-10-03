import express from "express";
import { spawn, exec } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import open from "open";

const app = express();
app.use(express.json());
app.use(express.static("public"));

// ---------- Estado global ----------
let ffmpegProc = null;
let currentOutput = null;

// ---------- Helpers ----------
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
  const ts = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${pad(now.getFullYear())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const safe = (name || "gravacao").replace(/[^\w\-]+/g, "_");
  return `${safe}_${ts}`;
}

// Expande ~ e ~/caminho
function expandPath(p) {
  if (!p) return p;
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

// ---------- Rotas ----------

// Lista dispositivos PulseAudio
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

// Lista pastas + arquivos de áudio
app.get("/api/browse", async (req, res) => {
  try {
    let dir = req.query.dir ? expandPath(String(req.query.dir)) : os.homedir();
    dir = path.resolve(dir);

    if (!fs.existsSync(dir)) return res.status(404).json({ error: "Pasta não existe" });
    if (!fs.statSync(dir).isDirectory()) {
      return res.status(400).json({ error: "Não é uma pasta" });
    }

    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const dirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => ({ name: e.name, path: path.join(dir, e.name) }));

    const files = entries
      .filter((e) => e.isFile() && /\.(mp3|wav|ogg|oga|m4a|opus|flac|aac)$/i.test(e.name))
      .map((e) => ({ name: e.name, path: path.join(dir, e.name) }));

    res.json({ cwd: dir, parent: path.dirname(dir), dirs, files });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// Inicia gravação
app.post("/api/start", async (req, res) => {
  if (ffmpegProc) return res.status(400).json({ error: "Já existe uma gravação em andamento" });

  const { monitorDevice, inputDevice, folder, name, format = "mp3" } = req.body;

  if (!monitorDevice || !inputDevice || !folder) {
    return res.status(400).json({ error: "Selecione monitor, microfone e pasta" });
  }

  const realFolder = expandPath(folder);
  if (!fs.existsSync(realFolder)) {
    return res.status(400).json({ error: "Pasta de destino não existe" });
  }

  const base = timestampName(name);
  const ext = format === "wav" ? "wav" : format === "opus" ? "opus" : "mp3";
  const output = path.join(realFolder, `${base}.${ext}`);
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
      console.log(`ffmpeg finalizado com código ${code}`);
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

// Para gravação
app.post("/api/stop", (_req, res) => {
  if (!ffmpegProc) return res.status(400).json({ error: "Nada gravando" });
  ffmpegProc.kill("SIGINT");
  const out = currentOutput;
  ffmpegProc = null;
  currentOutput = null;
  setTimeout(() => res.json({ ok: true, output: out }), 800);
});

// Status
app.get("/api/status", (_req, res) => {
  res.json({ recording: !!ffmpegProc, output: currentOutput });
});

// Abre pasta no gerenciador de arquivos nativo
app.post("/api/open-folder", async (req, res) => {
  try {
    const { folder } = req.body;
    const realFolder = expandPath(folder);
    if (!realFolder || !fs.existsSync(realFolder)) {
      return res.status(400).json({ error: "Pasta inválida" });
    }
    await open(realFolder);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// Deleta arquivo
app.delete("/api/file", (req, res) => {
  const file = req.query.path;
  if (!file || !fs.existsSync(file)) {
    return res.status(404).json({ error: "Arquivo não encontrado" });
  }
  try {
    fs.unlinkSync(file);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// Salvar upload
app.post("/api/save-upload", express.raw({ type: "*/*", limit: "500mb" }), (req, res) => {
  const folder = expandPath(req.query.folder);
  const name = req.query.name || "audio";
  if (!folder || !fs.existsSync(folder)) {
    return res.status(400).json({ error: "Pasta inválida" });
  }
  const file = path.join(folder, name);
  fs.writeFileSync(file, req.body);
  res.json({ ok: true, file });
});

// Servir arquivo para o player — COM SUPORTE A RANGE E MIME TYPE
app.get("/api/file", (req, res) => {
  const file = req.query.path;
  if (!file) return res.status(400).json({ error: "path obrigatório" });
  if (!fs.existsSync(file)) return res.status(404).json({ error: "Arquivo não encontrado" });

  const stat = fs.statSync(file);
  const ext = path.extname(file).toLowerCase();

  const mimeTypes = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".opus": "audio/opus",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
  };
  const contentType = mimeTypes[ext] || "application/octet-stream";

  res.setHeader("Content-Type", contentType);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "no-cache");

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const chunkSize = end - start + 1;

    res.status(206);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
    res.setHeader("Content-Length", chunkSize);

    fs.createReadStream(file, { start, end }).pipe(res);
  } else {
    res.setHeader("Content-Length", stat.size);
    fs.createReadStream(file).pipe(res);
  }
});

const PORT = 3131;
app.listen(PORT, () => {
  console.log(`🎙️  Gravador rodando em http://localhost:${PORT}`);
  open(`http://localhost:${PORT}`).catch(() => {});
});