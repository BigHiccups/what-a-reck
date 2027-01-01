import { $ } from "./dom.js";
import { Api } from "./api.js";
import { Timer } from "./timer.js";
import { Visualizer } from "./visualizer.js";
import { RecorderController } from "./recorder.js";
import { FolderModal } from "./folderModal.js";
import { AudioPickerModal } from "./audioPickerModal.js";
import { loadFolder, clearFolder } from "./storage.js";

class App {
  constructor() {
    this.api = new Api();

    this.state = {
      recording: false,
      currentOutputPath: null,
      transcribeFile: null,
    };

    this.timer = new Timer($("timer"));
    this.visualizer = new Visualizer();

    this.recorder = new RecorderController(this);
    this.folderModal = new FolderModal(this);
    this.audioPicker = new AudioPickerModal(this);

    $("btnDelete").onclick = () => this.deleteHandler();
    $("btnSave").onclick = () => this.saveHandler();
    $("btnOpenFolder").onclick = () => this.openFolderHandler();

    const btnTranscribe = $("btnTranscribe");
    if (btnTranscribe) btnTranscribe.onclick = () => this.transcribeHandler();

    const btnChooseAudio = $("btnChooseAudio");
    if (btnChooseAudio) btnChooseAudio.onclick = () => this.chooseAudioHandler();
  }

  updateUI() {
    const { recording, currentOutputPath, transcribeFile } = this.state;

    $("btnRec").disabled = recording;
    $("btnStop").disabled = !recording;

    $("statusBadge").textContent = recording ? "🔴 Gravando" : "Parado";
    $("statusBadge").className = recording
      ? "text-xs md:text-sm px-2 md:px-3 py-1 rounded-full bg-red-900 text-red-300 rec-pulse"
      : "text-xs md:text-sm px-2 md:px-3 py-1 rounded-full bg-slate-800 text-slate-300";

    $("btnDelete").disabled = recording || !currentOutputPath;
    $("btnSave").disabled = recording || !currentOutputPath;

    const btnTranscribe = $("btnTranscribe");
    if (btnTranscribe) {
      const hasAnyFile = !!(currentOutputPath || transcribeFile);
      btnTranscribe.disabled = recording || !hasAnyFile;
    }

    const btnChooseAudio = $("btnChooseAudio");
    if (btnChooseAudio) btnChooseAudio.disabled = recording;

    const info = $("transcribeFilePath");
    if (info) {
      info.textContent = transcribeFile
        ? transcribeFile.split(/[/\\]/).pop()
        : "";
      info.title = transcribeFile || "";
    }
  }

  async refreshStatus() {
    try {
      const s = await this.api.status();
      this.state.recording = s.recording;
      if (s.recording && this.state.transcribeFile) {
        this.state.transcribeFile = null;
      }
      this.updateUI();
    } catch (e) {
      console.error("Erro ao consultar status:", e);
    }
  }

  async loadDevices() {
    try {
      const devices = await this.api.getDevices();

      const monitorSel = $("monitorDevice");
      const inputSel = $("inputDevice");
      monitorSel.innerHTML = "";
      inputSel.innerHTML = "";

      devices.forEach((d) => {
        const opt = document.createElement("option");
        opt.value = d.name;
        opt.textContent = d.name;
        if (d.isMonitor) monitorSel.appendChild(opt);
        else inputSel.appendChild(opt);
      });

      const firstMonitor = devices.find((d) => d.isMonitor);
      if (firstMonitor) monitorSel.value = firstMonitor.name;

      const preferredMic =
        devices.find((d) => d.isInput && /obsbot/i.test(d.name)) ||
        devices.find((d) => d.isInput);
      if (preferredMic) inputSel.value = preferredMic.name;
    } catch (e) {
      console.error("Erro ao carregar dispositivos:", e);
    }
  }

  async deleteHandler() {
    const path = this.state.currentOutputPath;
    if (!path) return;

    const name = path.split(/[/\\]/).pop();
    if (!confirm(`Excluir ${name}?`)) return;

    try {
      await this.api.deleteFile(path);
      this.state.currentOutputPath = null;
      this.updateUI();

      const panel = $("transcriptionPanel");
      if (panel) panel.innerHTML = "";
    } catch (e) {
      alert("Erro ao excluir: " + e.message);
    }
  }

  async saveHandler() {
    const path = this.state.currentOutputPath;
    if (!path) return;
    if (!confirm(`O arquivo está em:\n${path}\n\nDeseja abrir a pasta?`)) return;

    const folder = path.replace(/[/\\][^/\\]+$/, "");
    try {
      await this.api.openFolder(folder);
    } catch (e) {
      alert("Erro ao abrir pasta: " + e.message);
    }
  }

  async openFolderHandler() {
    const folder = $("folder").value;
    if (!folder) return alert("Nenhuma pasta escolhida.");
    try {
      await this.api.openFolder(folder);
    } catch (e) {
      alert("Erro ao abrir pasta: " + e.message);
    }
  }

  async restoreFolder() {
    const saved = loadFolder();
    if (!saved || !$("folder")) return;

    try {
      const res = await fetch(`/api/browse?dir=${encodeURIComponent(saved)}`);
      if (res.ok) {
        $("folder").value = saved;
      } else {
        clearFolder();
      }
    } catch {
      // silencioso
    }
  }

  chooseAudioHandler() {
    if (this.state.recording) return;
    const startDir = $("folder")?.value || null;
    this.audioPicker.open(startDir);
  }

  setTranscribeFile(filePath) {
    this.state.transcribeFile = filePath;
    this.updateUI();
  }

  async transcribeHandler() {
    const filePath = this.state.transcribeFile || this.state.currentOutputPath;
    if (!filePath) return;

    const btn = $("btnTranscribe");
    const panel = $("transcriptionPanel") || this.createTranscriptionPanel();
    const original = btn.textContent;

    btn.disabled = true;
    btn.textContent = "Transcrevendo…";
    panel.innerHTML = this.renderProgress(0, "Iniciando…");

    let polling = false;
    const poll = setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const state = await this.api.transcribeState();

        if (state.loading && state.modelProgress) {
          const p = state.modelProgress;
          const pct = p.progress ? Math.round(p.progress) : 0;
          const file = p.file ? ` — ${p.file.split(/[/\\]/).pop()}` : "";
          panel.innerHTML = this.renderProgress(
            pct,
            `Carregando modelo ${p.model}: ${pct}%${file}`
          );
          return;
        }

        if (state.transcription && state.transcription.active) {
          const pct = state.transcription.progress || 0;
          const status = state.transcription.status;
          const label =
            status === "done"
              ? "Finalizando (separando falantes)…"
              : `Transcrevendo… ${pct}%`;
          panel.innerHTML = this.renderProgress(pct, label);
        }
      } catch {
        // silencioso
      } finally {
        polling = false;
      }
    }, 1000);

    try {
      const result = await this.api.transcribe({
        filePath,
        model: "large",
        language: "portuguese",
        task: "transcribe",
        diarize: true,
      });

      if (result.formatted) {
        panel.innerHTML = this.renderClinical(result);
      } else {
        panel.innerHTML = this.renderTranscription(result);
      }

      if (this.state.transcribeFile === filePath) {
        this.state.transcribeFile = null;
      }
    } catch (e) {
      console.error("[Transcribe] Erro:", e);
      panel.innerHTML =
        `<p class="transcription-error">Falha na transcrição: ${this.escapeHtml(e.message)}</p>`;
    } finally {
      clearInterval(poll);
      btn.textContent = original;
      this.updateUI();
    }
  }

  createTranscriptionPanel() {
    const panel = document.createElement("div");
    panel.id = "transcriptionPanel";
    panel.className = "transcription-panel";
    document.body.appendChild(panel);
    return panel;
  }

  renderProgress(pct, label) {
    const clamped = Math.max(0, Math.min(100, pct));
    return `
      <div class="transcription-progress">
        <div class="transcription-progress-bar" style="width:${clamped}%"></div>
        <span class="transcription-progress-label">${this.escapeHtml(label)}</span>
      </div>
    `;
  }

  renderClinical({
    formatted,
    technicalNotes,
    durationSeconds,
    model,
    language,
    diarization,
  }) {
    const hasDiarizationError = diarization && diarization.error;

    return `
      <div class="transcription-result transcription-clinical">
        <header>
          <strong>Transcrição clínica</strong>
          <small>${model} · ${language || "português"} · ${this.fmtTime(durationSeconds)}</small>
        </header>

        ${
          hasDiarizationError
            ? `<p class="transcription-error">
                Diarização indisponível: ${this.escapeHtml(diarization.error)}
              </p>`
            : ""
        }

        <pre class="transcription-formatted">${this.escapeHtml(formatted)}</pre>

        ${
          technicalNotes
            ? `<details>
                <summary>Observações técnicas da transcrição</summary>
                <pre class="transcription-notes">${this.escapeHtml(technicalNotes)}</pre>
              </details>`
            : ""
        }
      </div>
    `;
  }

  renderTranscription({
    text,
    words,
    chunks,
    durationSeconds,
    model,
    language,
    labeled,
    diarization,
  }) {
    const diarErr = diarization && diarization.error;

    if (labeled && labeled.length) {
      const turns = labeled
        .map((seg) => {
          const speaker = seg.speaker === "UNKNOWN" ? "Falante" : seg.speaker;
          return `<li class="transcription-turn">
            <span class="transcription-speaker">${this.escapeHtml(speaker)}</span>
            <span class="transcription-ts">[${this.fmtTime(seg.start)} → ${this.fmtTime(seg.end)}]</span>
            <span class="transcription-seg">${this.escapeHtml(seg.text)}</span>
          </li>`;
        })
        .join("");

      return `
        <div class="transcription-result">
          <header>
            <strong>Transcrição com falantes</strong>
            <small>${model} · ${language} · ${this.fmtTime(durationSeconds)}</small>
          </header>
          ${diarErr ? `<p class="transcription-error">Diarização falhou: ${this.escapeHtml(diarErr)}</p>` : ""}
          <ul class="transcription-segments">${turns}</ul>
          <details>
            <summary>Texto completo</summary>
            <p class="transcription-text">${this.escapeHtml(text)}</p>
          </details>
        </div>
      `;
    }

    // Fallback: usa `words` (novo backend) ou `chunks` (legado)
    const segsData = words || chunks || [];
    const segs = segsData
      .map((c) => {
        const s = c.start ?? (Array.isArray(c.timestamp) ? c.timestamp[0] : null);
        const e = c.end ?? (Array.isArray(c.timestamp) ? c.timestamp[1] : null);
        return `<li>
          <span class="transcription-ts">[${this.fmtTime(s)} → ${this.fmtTime(e)}]</span>
          <span class="transcription-seg">${this.escapeHtml(c.text)}</span>
        </li>`;
      })
      .join("");

    return `
      <div class="transcription-result">
        <header>
          <strong>Transcrição</strong>
          <small>${model} · ${language} · ${this.fmtTime(durationSeconds)}</small>
        </header>
        ${diarErr ? `<p class="transcription-error">Diarização falhou: ${this.escapeHtml(diarErr)}</p>` : ""}
        <p class="transcription-text">${this.escapeHtml(text)}</p>
        ${
          segs
            ? `<details><summary>Segmentos com timestamps</summary><ul class="transcription-segments">${segs}</ul></details>`
            : ""
        }
      </div>
    `;
  }

  fmtTime(s) {
    if (s == null || Number.isNaN(s)) return "--:--";
    const m = Math.floor(s / 60);
    const sec = (s % 60).toFixed(1).padStart(4, "0");
    return `${String(m).padStart(2, "0")}:${sec}`;
  }

  escapeHtml(s = "") {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c])
    );
  }

  async init() {
    await this.loadDevices();
    await this.refreshStatus();
    await this.restoreFolder();
    this.visualizer.drawIdle();
  }
}

const app = new App();
app.init();