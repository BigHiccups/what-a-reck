export class AudioPickerModal {
  constructor(app) {
    this.app = app;
    this.overlay = null;
    this.cwd = null;
    this.parent = null;
    this._startDir = null;
  }

  open(startDir) {
    this._startDir = startDir || null;
    this._ensureDOM();
    this.overlay.classList.add("visible");
    this.loadDir(this._startDir);
  }

  close() {
    if (this.overlay) this.overlay.classList.remove("visible");
  }

  _ensureDOM() {
    if (this.overlay) return;

    const overlay = document.createElement("div");
    overlay.className = "audio-picker-overlay";
    overlay.innerHTML = `
      <div class="audio-picker" role="dialog" aria-modal="true">
        <header class="audio-picker-header">
          <button type="button" class="audio-picker-up" title="Subir um nível">↑</button>
          <span class="audio-picker-cwd"></span>
          <button type="button" class="audio-picker-close" title="Fechar">×</button>
        </header>
        <ul class="audio-picker-entries"></ul>
      </div>
    `;
    document.body.appendChild(overlay);

    this.overlay = overlay;
    this.cwdEl = overlay.querySelector(".audio-picker-cwd");
    this.entriesEl = overlay.querySelector(".audio-picker-entries");
    this.upBtn = overlay.querySelector(".audio-picker-up");

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) this.close();
    });
    overlay
      .querySelector(".audio-picker-close")
      .addEventListener("click", () => this.close());
    this.upBtn.addEventListener("click", () => {
      if (this.parent && this.parent !== this.cwd) this.loadDir(this.parent);
    });
  }

  async loadDir(dir) {
    try {
      const res = await this.app.api.browse(dir);
      this.cwd = res.cwd;
      this.parent = res.parent;
      this.cwdEl.textContent = res.cwd;

      this.entriesEl.innerHTML = "";

      if (!res.dirs.length && !res.files.length) {
        const li = document.createElement("li");
        li.className = "audio-picker-empty";
        li.textContent = "Nenhuma pasta ou áudio aqui.";
        this.entriesEl.appendChild(li);
        return;
      }

      for (const d of res.dirs) {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "audio-picker-dir";
        btn.textContent = `📁 ${d.name}`;
        btn.addEventListener("click", () => this.loadDir(d.path));
        li.appendChild(btn);
        this.entriesEl.appendChild(li);
      }

      for (const f of res.files) {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "audio-picker-file";
        btn.textContent = `🎵 ${f.name}`;
        btn.addEventListener("click", () => this._pick(f.path));
        li.appendChild(btn);
        this.entriesEl.appendChild(li);
      }
    } catch (e) {
      this.entriesEl.innerHTML = "";
      const li = document.createElement("li");
      li.className = "audio-picker-empty";
      li.textContent = `Erro: ${e.message}`;
      this.entriesEl.appendChild(li);
    }
  }

  _pick(filePath) {
    this.app.setTranscribeFile(filePath);
    this.close();
  }
}