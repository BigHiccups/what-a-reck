export class Api {
  async getDevices() {
    const res = await fetch("/api/devices");
    return res.json();
  }

  async browse(dir) {
    const url = dir ? `/api/browse?dir=${encodeURIComponent(dir)}` : "/api/browse";
    const res = await fetch(url);
    return res.json();
  }

  async start(body) {
    const res = await fetch("/api/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.json();
  }

  async stop() {
    await fetch("/api/stop", { method: "POST" });
  }

  async status() {
    const res = await fetch("/api/status");
    return res.json();
  }

  async openFolder(folder) {
    await fetch("/api/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder }),
    });
  }

  async deleteFile(path) {
    await fetch(`/api/file?path=${encodeURIComponent(path)}`, { method: "DELETE" });
  }

  // ---- NOVOS: Whisper ----

  async transcribe(payload) {
    const res = await fetch("/api/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({}));
      throw new Error(error || `HTTP ${res.status}`);
    }
    return res.json();
  }

  async transcribeState() {
    const res = await fetch("/api/transcribe/state");
    return res.json();
  }
}