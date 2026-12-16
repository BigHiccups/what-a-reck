import { $ } from "./dom.js";
import { Api } from "./api.js";
import { Timer } from "./timer.js";
import { Visualizer } from "./visualizer.js";
import { RecorderController } from "./recorder.js";
import { FolderModal } from "./folderModal.js";

class App {
  constructor() {
    this.api = new Api();

    this.state = {
      recording: false,
      currentOutputPath: null,
    };

    this.timer = new Timer($("timer"));
    this.visualizer = new Visualizer();

    this.recorder = new RecorderController(this);
    this.folderModal = new FolderModal(this);

    $("btnDelete").onclick = () => this.deleteHandler();
    $("btnSave").onclick = () => this.saveHandler();
    $("btnOpenFolder").onclick = () => this.openFolderHandler();
  }

  updateUI() {
    const { recording, currentOutputPath } = this.state;

    $("btnRec").disabled = recording;
    $("btnStop").disabled = !recording;

    $("statusBadge").textContent = recording ? "🔴 Gravando" : "Parado";
    $("statusBadge").className = recording
      ? "text-xs md:text-sm px-2 md:px-3 py-1 rounded-full bg-red-900 text-red-300 rec-pulse"
      : "text-xs md:text-sm px-2 md:px-3 py-1 rounded-full bg-slate-800 text-slate-300";

    $("btnDelete").disabled = recording || !currentOutputPath;
    $("btnSave").disabled = recording || !currentOutputPath;
  }

  async refreshStatus() {
    try {
      const s = await this.api.status();
      this.state.recording = s.recording;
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

      const firstInput = devices.find((d) => d.isInput);
      if (firstInput) inputSel.value = firstInput.name;
    } catch (e) {
      console.error("Erro ao carregar dispositivos:", e);
    }
  }

  async deleteHandler() {
    const path = this.state.currentOutputPath;
    if (!path) return;
    if (!confirm(`Excluir ${path.split("/").pop()}?`)) return;

    try {
      await this.api.deleteFile(path);
      this.state.currentOutputPath = null;
      this.updateUI();
    } catch (e) {
      alert("Erro ao excluir: " + e.message);
    }
  }

  async saveHandler() {
    const path = this.state.currentOutputPath;
    if (!path) return;
    if (!confirm(`O arquivo está em:\n${path}\n\nDeseja abrir a pasta?`)) return;

    const folder = path.substring(0, path.lastIndexOf("/"));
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

  async init() {
    await this.loadDevices();
    await this.refreshStatus();
    this.visualizer.drawIdle();
  }
}

const app = new App();
app.init();