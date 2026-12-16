import { run } from "../utils/helpers.js";
import { isWindows } from "../utils/platform.js";
import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function ffmpegBin() {
  if (isWindows) {
    const bundled = path.join(__dirname, "..", "ffmpeg", "ffmpeg.exe");
    if (fs.existsSync(bundled)) return bundled;
  }
  return "ffmpeg";
}

const WINDOWS_MONITOR_RE =
  /stereo\s*mix|wave\s*out|what\s*u\s*hear|vb-?audio|cable\s*output|virtual\s*cable/i;

export class DeviceService {
  async listDevices() {
    return isWindows ? this.listWindows() : this.listLinux();
  }

  async listLinux() {
    const out = await run("pactl list short sources");
    const lines = out.trim().split("\n").filter(Boolean);

    const isRemapSource = (name) => name === "system_audio";

    return lines
      .filter((l) => {
        const [, name] = l.split("\t");
        return !isRemapSource(name);
      })
      .map((l) => {
        const [id, name] = l.split("\t");
        return {
          id,
          name,
          label: name,
          isMonitor: name.includes(".monitor"),
          isInput: !name.includes(".monitor"),
        };
      });
  }

  async listWindows() {
    // spawn direto: ffmpeg lista no stderr e sai com código != 0
    const out = await new Promise((resolve) => {
      const proc = spawn(ffmpegBin(), [
        "-hide_banner",
        "-list_devices", "true",
        "-f", "dshow",
        "-i", "dummy",
      ]);

      let stderr = "";
      proc.stderr.on("data", (d) => (stderr += d.toString()));
      proc.on("close", () => resolve(stderr));
      proc.on("error", () => resolve(""));
    });

    const devices = [];
    const re = /"([^"]+)"\s*\(audio\)/g;
    let m;
    while ((m = re.exec(out))) devices.push(m[1]);

    return devices.map((name, idx) => {
      const isMonitor = WINDOWS_MONITOR_RE.test(name);
      return {
        id: String(idx),
        name,
        label: name,
        isMonitor,
        isInput: !isMonitor,
      };
    });
  }
}
