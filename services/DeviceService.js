import { run } from "../utils/helpers.js";
import { isWindows } from "../utils/platform.js";

// Detecta fontes de "áudio do sistema" no Windows
const WINDOWS_MONITOR_RE =
  /stereo\s*mix|wave\s*out|what\s*u\s*hear|vb-?audio|cable\s*output|virtual\s*cable/i;

export class DeviceService {
  async listDevices() {
    return isWindows ? this.listWindows() : this.listLinux();
  }

  async listLinux() {
    const out = await run("pactl list short sources");
    const lines = out.trim().split("\n").filter(Boolean);

    // Remove a fonte remapeada usada apenas para visualização no browser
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
    // ffmpeg lista dispositivos dshow no stderr e sai com código != 0
    let out;
    try {
      out = await run(
        "ffmpeg -hide_banner -list_devices true -f dshow -i dummy"
      );
    } catch (e) {
      out = String(e); // stderr contém a lista
    }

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