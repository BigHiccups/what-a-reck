import path from "path";
import fs from "fs";
import os from "os";
import { expandPath } from "../utils/helpers.js";

const AUDIO_EXT = /\.(mp3|wav|ogg|oga|m4a|opus|flac|aac)$/i;

export class FileBrowserService {
  browse(dirQuery) {
    let dir = dirQuery ? expandPath(String(dirQuery)) : os.homedir();
    dir = path.resolve(dir);

    if (!fs.existsSync(dir)) {
      const err = new Error("Pasta não existe");
      err.status = 404;
      throw err;
    }
    if (!fs.statSync(dir).isDirectory()) {
      const err = new Error("Não é uma pasta");
      err.status = 400;
      throw err;
    }

    const entries = fs.readdirSync(dir, { withFileTypes: true });

    const dirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => ({ name: e.name, path: path.join(dir, e.name) }));

    const files = entries
      .filter((e) => e.isFile() && AUDIO_EXT.test(e.name))
      .map((e) => ({ name: e.name, path: path.join(dir, e.name) }));

    return { cwd: dir, parent: path.dirname(dir), dirs, files };
  }
}