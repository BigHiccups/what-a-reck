import { $ } from "./dom.js";

export class RecorderController {
  constructor(app) {
    this.app = app;

    $("btnRec").onclick = () => this.record();
    $("btnStop").onclick = () => this.stop();
  }

  async record() {
    const body = {
      monitorDevice: $("monitorDevice").value,
      inputDevice: $("inputDevice").value,
      folder: $("folder").value,
      name: $("fileName").value,
      format: $("format").value,
    };

    if (!body.folder) return alert("Escolha uma pasta de destino primeiro.");
    if (!body.monitorDevice || !body.inputDevice) return alert("Selecione monitor e microfone.");

    try {
      const data = await this.app.api.start(body);
      if (data.error) return alert(data.error);

      this.app.state.currentOutputPath = data.output;

      this.app.timer.start();
      await this.app.refreshStatus();
      await this.app.visualizer.start();
    } catch (e) {
      alert("Erro ao iniciar gravação: " + e.message);
    }
  }

  async stop() {
    try {
      this.app.visualizer.stop();
      await this.app.api.stop();
      this.app.timer.stop();
      await this.app.refreshStatus();
    } catch (e) {
      alert("Erro ao parar: " + e.message);
    }
  }
}