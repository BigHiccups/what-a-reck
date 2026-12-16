import { run } from "../utils/helpers.js";

export class DeviceService {
  async listDevices() {
    const out = await run("pactl list short sources");
    const lines = out.trim().split("\n").filter(Boolean);
    return lines.map((l) => {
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
}