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

// no start():
this.ffmpegProc = spawn(ffmpegBin(), args);
