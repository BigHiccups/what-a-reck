import { $ } from "./dom.js";

/**
 * Visualizador de barras para UMA fonte de áudio.
 * SRP: cuida apenas de um stream + seu canvas/meter/peak.
 */
class BarVisualizer {
    constructor({ canvasId, idleId, meterId, levelId, peakId, gradient, barCount = 48 }) {
        this.canvasId = canvasId;
        this.idleId = idleId;
        this.meterId = meterId;
        this.levelId = levelId;
        this.peakId = peakId;
        this.gradient = gradient; // [ {top,bottom}, {top,bottom}, {top,bottom} ]
        this.barCount = barCount;

        this.audioCtx = null;
        this.analyser = null;
        this.source = null;
        this.stream = null;
        this.rafId = null;
        this.peakHold = 0;
        this.peakHoldTime = 0;

        window.addEventListener("resize", () => {
            if (this.analyser) this.resizeCanvas();
        });
    }

    canvas() { return $(this.canvasId); }

    resizeCanvas() {
        const c = this.canvas();
        const dpr = window.devicePixelRatio || 1;
        const rect = c.getBoundingClientRect();
        c.width = Math.floor(rect.width * dpr);
        c.height = Math.floor(160 * dpr);
        const ctx = c.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    async start(stream) {
        this.stream = stream;
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        this.source = this.audioCtx.createMediaStreamSource(stream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 2048;
        this.analyser.smoothingTimeConstant = 0.8;
        this.source.connect(this.analyser);

        $(this.idleId).classList.add("hidden");
        this.resizeCanvas();
        this.loop();
    }

    stop() {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.rafId = null;

        if (this.source) { try { this.source.disconnect(); } catch { } this.source = null; }
        if (this.analyser) { try { this.analyser.disconnect(); } catch { } this.analyser = null; }
        if (this.audioCtx) { try { this.audioCtx.close(); } catch { } this.audioCtx = null; }
        if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }

        this.peakHold = 0;
        this.drawIdle();
        $(this.idleId).classList.remove("hidden");
        $(this.idleId).textContent = "Clique em REC para visualizar";
        $(this.levelId).textContent = "-∞ dB";
        $(this.peakId).textContent = "-∞ dB";
        $(this.meterId).style.width = "0%";
    }

    showError(message) {
        $(this.idleId).classList.remove("hidden");
        $(this.idleId).textContent = message;
        $(this.levelId).textContent = "-∞ dB";
        $(this.peakId).textContent = "-∞ dB";
        $(this.meterId).style.width = "0%";
    }

    drawIdle() {
        const c = this.canvas();
        const ctx = c.getContext("2d");
        const dpr = window.devicePixelRatio || 1;
        const W = c.width / dpr;
        const H = c.height / dpr;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, W, H);
    }

    loop() {
        if (!this.analyser) return;

        const c = this.canvas();
        const ctx = c.getContext("2d");
        const dpr = window.devicePixelRatio || 1;
        const W = c.width / dpr;
        const H = c.height / dpr;

        const timeData = new Uint8Array(this.analyser.fftSize);
        const freqData = new Uint8Array(this.analyser.frequencyBinCount);
        this.analyser.getByteTimeDomainData(timeData);
        this.analyser.getByteFrequencyData(freqData);

        // RMS → dB
        let sum = 0;
        for (let i = 0; i < timeData.length; i++) {
            const v = (timeData[i] - 128) / 128;
            sum += v * v;
        }
        const rms = Math.sqrt(sum / timeData.length);
        const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;

        // Meter + level
        const meterPct = Math.min(100, Math.max(0, ((db + 60) / 60) * 100));
        $(this.meterId).style.width = meterPct + "%";
        $(this.levelId).textContent = db === -Infinity ? "-∞ dB" : db.toFixed(1) + " dB";

        // Peak hold
        const now = performance.now();
        if (meterPct > this.peakHold || now - this.peakHoldTime > 800) {
            this.peakHold = meterPct;
            this.peakHoldTime = now;
        }
        $(this.peakId).textContent =
            this.peakHold > 0 ? ((this.peakHold / 100) * 60 - 60).toFixed(1) + " dB" : "-∞ dB";

        // Fundo
        ctx.clearRect(0, 0, W, H);
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, "#020617");
        bg.addColorStop(1, "#0f172a");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // Grade
        ctx.strokeStyle = "rgba(51,65,85,0.35)";
        ctx.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
            const y = (H / 4) * i;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
            ctx.stroke();
        }

        // Barras
        this.drawBars(ctx, W, H, freqData);

        this.rafId = requestAnimationFrame(() => this.loop());
    }

    drawBars(ctx, W, H, data) {
        const bars = this.barCount;
        const barW = W / bars;
        const step = Math.floor(data.length / bars);
        const [c1, c2, c3] = this.gradient;

        for (let i = 0; i < bars; i++) {
            let sum = 0;
            for (let j = 0; j < step; j++) sum += data[i * step + j];
            const v = sum / step / 255;
            const h = Math.max(2, v * (H - 8));
            const x = i * barW;
            const y = H - h;

            const g = ctx.createLinearGradient(0, y, 0, H);
            if (v < 0.6) {
                g.addColorStop(0, c1.top);
                g.addColorStop(1, c1.bottom);
            } else if (v < 0.85) {
                g.addColorStop(0, c2.top);
                g.addColorStop(1, c2.bottom);
            } else {
                g.addColorStop(0, c3.top);
                g.addColorStop(1, c3.bottom);
            }
            ctx.fillStyle = g;
            ctx.fillRect(x + 1, y, barW - 2, h);

            // brilho no topo
            ctx.fillStyle = "rgba(255,255,255,0.7)";
            ctx.fillRect(x + 1, y, barW - 2, 1.5);
        }
    }
}

/**
 * Orquestrador dual: um BarVisualizer para microfone e um para o sistema.
 * Mantém a mesma interface pública do Visualizer original:
 *   start(), stop(), drawIdle().
 */
export class Visualizer {
    constructor() {
        const micGradient = [
            { top: "rgba(52,211,153,0.95)", bottom: "rgba(16,185,129,0.25)" },
            { top: "rgba(250,204,21,0.95)", bottom: "rgba(202,138,4,0.25)" },
            { top: "rgba(248,113,113,0.95)", bottom: "rgba(220,38,38,0.25)" },
        ];
        const systemGradient = [
            { top: "rgba(167,139,250,0.95)", bottom: "rgba(139,92,246,0.25)" },
            { top: "rgba(244,114,182,0.95)", bottom: "rgba(219,39,119,0.25)" },
            { top: "rgba(248,113,113,0.95)", bottom: "rgba(220,38,38,0.25)" },
        ];

        this.micViz = new BarVisualizer({
            canvasId: "micVizCanvas",
            idleId: "micVizIdle",
            meterId: "micVizMeter",
            levelId: "micVizLevel",
            peakId: "micVizPeak",
            gradient: micGradient,
        });

        this.systemViz = new BarVisualizer({
            canvasId: "systemVizCanvas",
            idleId: "systemVizIdle",
            meterId: "systemVizMeter",
            levelId: "systemVizLevel",
            peakId: "systemVizPeak",
            gradient: systemGradient,
        });
    }

    async start() {
        if (!$("chkEnableViz").checked) return;

        try {
            // 1) Pede permissão primeiro — sem permissão, enumerateDevices não expõe labels
            const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            tempStream.getTracks().forEach((t) => t.stop());

            // 2) Enumera com labels preenchidos
            const devices = await navigator.mediaDevices.enumerateDevices();
            const audioInputs = devices.filter((d) => d.kind === "audioinput");

            // Monitor: label contém "Monitor"
            const monitor = audioInputs.find(
                (d) => /systemaudio|system_audio|monitor/i.test(d.label)
            );      // Microfone: qualquer outro input
            const mic = audioInputs.find(
                (d) =>
                    d.deviceId &&
                    d.deviceId !== "default" &&
                    !/systemaudio|system_audio|monitor/i.test(d.label)
            );
            // 3) Inicia microfone
            if (mic) {
                try {
                    const micStream = await navigator.mediaDevices.getUserMedia({
                        audio: { deviceId: { exact: mic.deviceId } },
                    });
                    await this.micViz.start(micStream);
                } catch (e) {
                    console.warn("Captura do microfone falhou:", e);
                    this.micViz.showError("Não foi possível capturar o microfone");
                }
            } else {
                this.micViz.showError("Nenhum microfone detectado");
            }

            // 4) Inicia sistema (monitor)
            if (monitor) {
                try {
                    const sysStream = await navigator.mediaDevices.getUserMedia({
                        audio: { deviceId: { exact: monitor.deviceId } },
                    });
                    await this.systemViz.start(sysStream);
                } catch (e) {
                    console.warn("Captura do monitor falhou:", e);
                    this.systemViz.showError("Monitor do sistema indisponível no navegador");
                }
            } else {
                this.systemViz.showError(
                    "Monitor não exposto pelo navegador. No Chrome Linux, monitores PulseAudio aparecem como 'Monitor of…'"
                );
            }
        } catch (e) {
            console.warn("Visualização indisponível:", e);
            this.micViz.showError("⚠️ Permissão de microfone negada");
            this.systemViz.showError("⚠️ Permissão de microfone negada");
        }
    }

    stop() {
        this.micViz.stop();
        this.systemViz.stop();
    }

    drawIdle() {
        this.micViz.drawIdle();
        this.systemViz.drawIdle();
    }
}