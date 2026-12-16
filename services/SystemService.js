import fs from "fs";
import open from "open";
import { expandPath } from "../utils/helpers.js";

export class SystemService {
  async openFolder(folder) {
    const realFolder = expandPath(folder);
    if (!realFolder || !fs.existsSync(realFolder)) {
      const err = new Error("Pasta inválida");
      err.status = 400;
      throw err;
    }
    await open(realFolder);
    return { ok: true };
  }
}