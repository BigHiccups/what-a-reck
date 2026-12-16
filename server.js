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

// Windows: injeta ./ffmpeg no PATH do processo para que
// spawn("ffmpeg") e exec("ffmpeg ...") encontrem o binário empacotado.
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
      try { res.json(await this.devices.listDevices()); }
      catch (e) { this.handleError(res, e); }
    });

    app.get("/api/browse", (req, res) => {
      try {
        res.json(this.browser.browse(req.query.dir ? String(req.query.dir) : null));
      } catch (e) { this.handleError(res, e); }
    });

    app.post("/api/start", (req, res) => {
      try { res.json(this.recorder.start(req.body)); }
      catch (e) { this.handleError(res, e); }
    });

    app.post("/api/stop", async (_req, res) => {
      try { res.json(await this.recorder.stop()); }
      catch (e) { this.handleError(res, e); }
    });

    app.get("/api/status", (_req, res) => {
      res.json(this.recorder.getStatus());
    });

    app.post("/api/open-folder", async (req, res) => {
      try { res.json(await this.system.openFolder(req.body.folder)); }
      catch (e) { this.handleError(res, e); }
    });

    app.delete("/api/file", (req, res) => {
      try { res.json(this.files.deleteFile(req.query.path)); }
      catch (e) { this.handleError(res, e); }
    });

    app.post(
      "/api/save-upload",
      express.raw({ type: "*/*", limit: "500mb" }),
      (req, res) => {
        try {
          res.json(this.files.saveUpload(req.query.folder, req.query.name, req.body));
        } catch (e) { this.handleError(res, e); }
      }
    );

    app.get("/api/file", (req, res) => {
      this.files.serveFile(req, res);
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