import path from "path";
import fs from "fs";
import { expandPath } from "../utils/helpers.js";

const MIME_TYPES = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/opus",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
};

export class FileService {
  deleteFile(file) {
    if (!file || !fs.existsSync(file)) {
      const err = new Error("Arquivo não encontrado");
      err.status = 404;
      throw err;
    }
    fs.unlinkSync(file);
    return { ok: true };
  }

  saveUpload(folderQuery, name, body) {
    const folder = expandPath(folderQuery);
    const fileName = name || "audio";
    if (!folder || !fs.existsSync(folder)) {
      const err = new Error("Pasta inválida");
      err.status = 400;
      throw err;
    }
    const file = path.join(folder, fileName);
    fs.writeFileSync(file, body);
    return { ok: true, file };
  }

  serveFile(req, res) {
    const file = req.query.path;
    if (!file) return res.status(400).json({ error: "path obrigatório" });
    if (!fs.existsSync(file)) return res.status(404).json({ error: "Arquivo não encontrado" });

    const stat = fs.statSync(file);
    const ext = path.extname(file).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";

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
  }
}