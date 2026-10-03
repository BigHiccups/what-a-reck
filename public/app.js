// ============================================================
// Estado
// ============================================================
let recording = false;
let timerInterval = null;
let seconds = 0;
let currentOutputPath = null;
let loadedFromBrowser = null;

const $ = (id) => document.getElementById(id);

// ============================================================
// AudioVisualizer (Web Audio API)
// ============================================================
const Visualizer = (() => {
  let audioCtx = null;
  let analyser = null;
  let source = null;
  let stream = null;
  let rafId = null;

  // buffers de histórico para waveform rolante
  const HISTORY = 512;          // quantas colunas manter
  const waveHistory = [];       // RMS por coluna (0..1)

  let peakHold = 0;
  let peakHoldTime = 0;

  const canvas = () => $("vizCanvas");
  const ctx2d = () => canvas().getContext("2d");

  // Resolução HiDPI
  function resizeCanvas() {
    const c = canvas();
    const dpr = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    c.width = Math.floor(rect.width * dpr);
    c.height = Math.floor(240 * dpr);
    const ctx = c.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  async function start() {
    if (!$("chkEnableViz").checked) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      source = audioCtx.createMediaStreamSource(stream);

      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;
      source.connect(analyser);

      $("vizIdle").classList.add("hidden");
      resizeCanvas();
      loop();
    } catch (e) {
      console.warn("Visualização indisponível:", e);
      $("vizIdle").textContent = "⚠️ Permissão de microfone negada — visualização desativada";
    }
  }

  function stop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;

    if (source) { try { source.disconnect(); } catch {} source = null; }
    if (analyser) { try { analyser.disconnect(); } catch {} analyser = null; }
    if (audioCtx) { try { audioCtx.close(); } catch {} audioCtx = null; }
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }

    waveHistory.length = 0;
    peakHold = 0;
    drawIdle();
    $("vizIdle").classList.remove("hidden");
    $("vizIdle").textContent = "Clique em REC para começar a visualizar";
    $("vizLevel").textContent = "-∞ dB";
    $("vizPeak").textContent = "-∞ dB";
    $("vizMeter").style.width = "0%";
  }

  function drawIdle() {
    const c = canvas();
    const ctx = c.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, c.width / dpr, c.height / dpr);
    // linha central
    ctx.strokeStyle = "rgba(148,163,184,0.15)";
    ctx.beginPath();
    ctx.moveTo(0, 120);
    ctx.lineTo(c.width / dpr, 120);
    ctx.stroke();
  }

  function loop() {
    if (!analyser) return;

    const mode = $("vizMode").value;
    const c = canvas();
    const ctx = c.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const W = c.width / dpr;
    const H = c.height / dpr;

    const timeData = new Uint8Array(analyser.fftSize);
    const freqData = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteTimeDomainData(timeData);
    analyser.getByteFrequencyData(freqData);

    // RMS
    let sum = 0;
    for (let i = 0; i < timeData.length; i++) {
      const v = (timeData[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / timeData.length);
    const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;

    // meter + peak hold
    const meterPct = Math.min(100, Math.max(0, (db + 60) / 60 * 100));
    $("vizMeter").style.width = meterPct + "%";
    $("vizLevel").textContent = db === -Infinity ? "-∞ dB" : db.toFixed(1) + " dB";

    const now = performance.now();
    if (meterPct > peakHold || now - peakHoldTime > 800) {
      peakHold = meterPct;
      peakHoldTime = now;
    }
    $("vizPeak").textContent = peakHold > 0
      ? ((peakHold / 100 * 60) - 60).toFixed(1) + " dB"
      : "-∞ dB";

    // cor de fundo
    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#020617");
    bg.addColorStop(1, "#0f172a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // grade
    ctx.strokeStyle = "rgba(51,65,85,0.35)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const y = (H / 8) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    const showWave = mode === "both" || mode === "wave";
    const showBars = mode === "both" || mode === "bars";
    const showRadial = mode === "radial";

    if (showRadial) {
      drawRadial(ctx, W, H, freqData, rms);
    }

    if (showWave) {
      // histórico rolante
      waveHistory.push(rms);
      if (waveHistory.length > HISTORY) waveHistory.shift();

      drawRollingWave(ctx, W, H, waveHistory);

      // também desenha a forma de onda "viva" no centro
      if (!showBars) {
        drawLiveWave(ctx, W, H, timeData);
      }
    }

    if (showBars) {
      const waveBottom = showWave && mode === "both" ? H * 0.68 : H;
      drawBars(ctx, W, waveBottom, freqData, rms);
    }

    rafId = requestAnimationFrame(loop);
  }

  function drawRollingWave(ctx, W, H, history) {
    if (history.length < 2) return;
    const mid = H * 0.34;
    const maxAmp = H * 0.30;

    // linha de referência
    ctx.strokeStyle = "rgba(51,65,85,0.5)";
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(W, mid);
    ctx.stroke();

    // gradiente da onda
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, "rgba(56,189,248,0.35)");
    grad.addColorStop(1, "rgba(56,189,248,1)");

    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const step = W / (HISTORY - 1);
    for (let i = 0; i < history.length; i++) {
      const x = i * step;
      const a = Math.min(1, history[i] * 3);
      const y = mid - a * maxAmp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // espelho
    ctx.strokeStyle = "rgba(56,189,248,0.25)";
    ctx.beginPath();
    for (let i = 0; i < history.length; i++) {
      const x = i * step;
      const a = Math.min(1, history[i] * 3);
      const y = mid + a * maxAmp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // preenchimento
    ctx.fillStyle = "rgba(56,189,248,0.08)";
    ctx.beginPath();
    ctx.moveTo(0, mid);
    for (let i = 0; i < history.length; i++) {
      const x = i * step;
      const a = Math.min(1, history[i] * 3);
      ctx.lineTo(x, mid - a * maxAmp);
    }
    for (let i = history.length - 1; i >= 0; i--) {
      const x = i * step;
      const a = Math.min(1, history[i] * 3);
      ctx.lineTo(x, mid + a * maxAmp);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawLiveWave(ctx, W, H, data) {
    ctx.strokeStyle = "rgba(125,211,252,0.9)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const slice = W / data.length;
    const mid = H * 0.5;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      const x = i * slice;
      const y = mid + v * (H * 0.4);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function drawBars(ctx, W, H, data, rms) {
    const bars = 64;
    const barW = W / bars;
    const step = Math.floor(data.length / bars);
    for (let i = 0; i < bars; i++) {
      let sum = 0;
      for (let j = 0; j < step; j++) sum += data[i * step + j];
      const v = (sum / step) / 255;
      const h = Math.max(2, v * (H - 10));
      const x = i * barW;
      const y = H - h;

      // gradiente por barra (verde → amarelo → vermelho)
      const g = ctx.createLinearGradient(0, y, 0, H);
      if (v < 0.6) {
        g.addColorStop(0, "rgba(52,211,153,0.95)");
        g.addColorStop(1, "rgba(16,185,129,0.25)");
      } else if (v < 0.85) {
        g.addColorStop(0, "rgba(250,204,21,0.95)");
        g.addColorStop(1, "rgba(202,138,4,0.25)");
      } else {
        g.addColorStop(0, "rgba(248,113,113,0.95)");
        g.addColorStop(1, "rgba(220,38,38,0.25)");
      }
      ctx.fillStyle = g;
      ctx.fillRect(x + 1, y, barW - 2, h);

      // brilho no topo
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillRect(x + 1, y, barW - 2, 1.5);
    }
  }

  function drawRadial(ctx, W, H, data, rms) {
    const cx = W / 2;
    const cy = H / 2;
    const baseR = Math.min(W, H) * 0.18;
    const maxR = Math.min(W, H) * 0.45;
    const bars = 96;
    const step = Math.floor(data.length / bars);

    // anel central pulsante
    const pulse = baseR + rms * 25;
    const grad = ctx.createRadialGradient(cx, cy, baseR * 0.2, cx, cy, pulse);
    grad.addColorStop(0, "rgba(56,189,248,0.35)");
    grad.addColorStop(1, "rgba(56,189,248,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(56,189,248,0.6)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < bars; i++) {
      let sum = 0;
      for (let j = 0; j < step; j++) sum += data[i * step + j];
      const v = (sum / step) / 255;
      const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
      const r1 = baseR + 4;
      const r2 = r1 + 4 + v * (maxR - baseR - 8);

      const x1 = cx + Math.cos(angle) * r1;
      const y1 = cy + Math.sin(angle) * r1;
      const x2 = cx + Math.cos(angle) * r2;
      const y2 = cy + Math.sin(angle) * r2;

      const hue = 200 - v * 200; // azul → vermelho
      ctx.strokeStyle = `hsla(${hue}, 90%, 60%, ${0.4 + v * 0.6})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  window.addEventListener("resize", () => {
    if (analyser) resizeCanvas();
  });

  return { start, stop, drawIdle };
})();

// ============================================================
// Waveform estática (do arquivo no player)
// ============================================================
async function drawStaticWaveform(url) {
  const c = $("waveformCanvas");
  const ctx = c.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const rect = c.getBoundingClientRect();
  c.width = Math.floor(rect.width * dpr);
  c.height = Math.floor(80 * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const W = c.width / dpr;
  const H = c.height / dpr;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#020617";
  ctx.fillRect(0, 0, W, H);

  $("waveformInfo").textContent = "Carregando…";

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Falha ao baixar áudio");
    const buf = await res.arrayBuffer();

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const audioBuf = await audioCtx.decodeAudioData(buf.slice(0));

    const ch = audioBuf.getChannelData(0);
    const samples = 800;
    const blockSize = Math.floor(ch.length / samples);
    const peaks = new Float32Array(samples);

    let maxPeak = 0;
    for (let i = 0; i < samples; i++) {
      let min = 1, max = -1;
      const start = i * blockSize;
      for (let j = 0; j < blockSize; j++) {
        const v = ch[start + j] || 0;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const p = Math.max(Math.abs(min), Math.abs(max));
      peaks[i] = p;
      if (p > maxPeak) maxPeak = p;
    }
    const norm = maxPeak > 0 ? 1 / maxPeak : 1;

    const mid = H / 2;
    const barW = W / samples;

    // fundo gradiente
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#020617");
    bg.addColorStop(1, "#0f172a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // linha central
    ctx.strokeStyle = "rgba(51,65,85,0.5)";
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(W, mid);
    ctx.stroke();

    // barras
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#38bdf8");
    grad.addColorStop(0.5, "#0ea5e9");
    grad.addColorStop(1, "#38bdf8");
    ctx.fillStyle = grad;

    for (let i = 0; i < samples; i++) {
      const h = peaks[i] * norm * (H * 0.45);
      ctx.fillRect(i * barW, mid - h, Math.max(1, barW - 0.5), h * 2);
    }

    audioCtx.close();

    const dur = audioBuf.duration;
    const mm = String(Math.floor(dur / 60)).padStart(2, "0");
    const ss = String(Math.floor(dur % 60)).padStart(2, "0");
    $("waveformInfo").textContent = `${mm}:${ss} • ${audioBuf.sampleRate} Hz`;
  } catch (e) {
    ctx.fillStyle = "#64748b";
    ctx.font = "12px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("Não foi possível gerar o waveform", W / 2, H / 2 + 4);
    $("waveformInfo").textContent = "";
  }
}

// ============================================================
// Init
// ============================================================
async function loadDevices() {
  try {
    const res = await fetch("/api/devices");
    const devices = await res.json();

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

async function refreshStatus() {
  try {
    const res = await fetch("/api/status");
    const s = await res.json();
    recording = s.recording;
    updateUI();
  } catch (e) {
    console.error("Erro ao consultar status:", e);
  }
}

function updateUI() {
  $("btnRec").disabled = recording;
  $("btnStop").disabled = !recording;
  $("statusBadge").textContent = recording ? "🔴 Gravando" : "Parado";
  $("statusBadge").className = recording
    ? "text-sm px-3 py-1 rounded-full bg-red-900 text-red-300 rec-pulse"
    : "text-sm px-3 py-1 rounded-full bg-slate-800 text-slate-300";

  const hasFile = !!currentOutputPath || !!loadedFromBrowser;
  $("btnPlay").disabled = recording || !hasFile;
  $("btnDelete").disabled = recording || !currentOutputPath;
  $("btnSave").disabled = recording || (!loadedFromBrowser && !currentOutputPath);
}

// ============================================================
// REC
// ============================================================
$("btnRec").onclick = async () => {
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
    const res = await fetch("/api/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (data.error) return alert(data.error);

    currentOutputPath = data.output;
    loadedFromBrowser = null;
    startTimer();
    await refreshStatus();

    // inicia visualização
    await Visualizer.start();
  } catch (e) {
    alert("Erro ao iniciar gravação: " + e.message);
  }
};

// ============================================================
// STOP
// ============================================================
$("btnStop").onclick = async () => {
  try {
    Visualizer.stop();
    await fetch("/api/stop", { method: "POST" });
    stopTimer();
    await refreshStatus();
    if (currentOutputPath) {
      loadInPlayer(currentOutputPath, `Gravação: ${currentOutputPath.split("/").pop()}`);
    }
  } catch (e) {
    alert("Erro ao parar: " + e.message);
  }
};

// ============================================================
// PLAY
// ============================================================
$("btnPlay").onclick = () => {
  const p = $("player");
  if (!p.src) return;
  if (p.paused) p.play(); else p.pause();
};

// ============================================================
// DELETE
// ============================================================
$("btnDelete").onclick = async () => {
  if (!currentOutputPath) return;
  if (!confirm(`Excluir ${currentOutputPath.split("/").pop()}?`)) return;
  try {
    await fetch(`/api/file?path=${encodeURIComponent(currentOutputPath)}`, { method: "DELETE" });
    currentOutputPath = null;
    $("player").pause();
    $("player").removeAttribute("src");
    $("player").load();
    $("currentFile").textContent = "Nenhum áudio carregado";
    clearWaveform();
    updateUI();
  } catch (e) {
    alert("Erro ao excluir: " + e.message);
  }
};

// ============================================================
// SAVE
// ============================================================
$("btnSave").onclick = async () => {
  const path = currentOutputPath || loadedFromBrowser;
  if (!path) return;
  if (!confirm(`O arquivo está em:\n${path}\n\nDeseja abrir a pasta?`)) return;
  const folder = path.substring(0, path.lastIndexOf("/"));
  try {
    await fetch("/api/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder }),
    });
  } catch (e) {
    alert("Erro ao abrir pasta: " + e.message);
  }
};

// ============================================================
// Player + waveform
// ============================================================
function loadInPlayer(filePath, label) {
  const p = $("player");
  p.pause();
  p.removeAttribute("src");
  p.load();
  const url = `/api/file?path=${encodeURIComponent(filePath)}`;
  p.src = url;
  p.load();
  $("currentFile").textContent = label || filePath;
  updateUI();

  // gera waveform estática
  drawStaticWaveform(url);
}

function clearWaveform() {
  const c = $("waveformCanvas");
  const ctx = c.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const rect = c.getBoundingClientRect();
  c.width = Math.floor(rect.width * dpr);
  c.height = Math.floor(80 * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, c.width / dpr, c.height / dpr);
  $("waveformInfo").textContent = "";
}

// ============================================================
// Timer
// ============================================================
function startTimer() {
  seconds = 0;
  $("timer").textContent = "00:00:00";
  timerInterval = setInterval(() => {
    seconds++;
    const h = String(Math.floor(seconds / 3600)).padStart(2, "0");
    const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
    const s = String(seconds % 60).padStart(2, "0");
    $("timer").textContent = `${h}:${m}:${s}`;
  }, 1000);
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

// ============================================================
// Modal de pasta
// ============================================================
let modalCwd = null;

$("btnBrowseFolder").onclick = () => openModal();
$("modalCancel").onclick = () => $("folderModal").classList.add("hidden");
$("modalUp").onclick = () => {
  const current = $("modalPath").value;
  const parent = current.split("/").slice(0, -1).join("/") || "/";
  loadModal(parent);
};
$("modalSelect").onclick = () => {
  if (!modalCwd) return;
  $("folder").value = modalCwd;
  $("folderModal").classList.add("hidden");
  updateUI();
};

async function openModal(start = null) {
  $("folderModal").classList.remove("hidden");
  $("folderModal").classList.add("flex");
  await loadModal(start);
}

async function loadModal(dir) {
  const url = dir ? `/api/browse?dir=${encodeURIComponent(dir)}` : "/api/browse";
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (data.error) return alert(data.error);

    modalCwd = data.cwd;
    $("modalPath").value = data.cwd;

    const list = $("modalList");
    list.innerHTML = "";

    data.dirs.forEach((d) => {
      const row = document.createElement("div");
      row.className = "flex items-center gap-2 p-2 rounded hover:bg-slate-800 cursor-pointer text-sm";
      row.innerHTML = `<span>📁</span><span class="flex-1 truncate">${d.name}</span>`;
      row.onclick = () => loadModal(d.path);
      list.appendChild(row);
    });

    if (data.dirs.length === 0) {
      const p = document.createElement("p");
      p.className = "p-3 text-sm text-slate-500";
      p.textContent = "Nenhuma subpasta.";
      list.appendChild(p);
    }
  } catch (e) {
    alert("Erro ao navegar: " + e.message);
  }
}

// ============================================================
// Abrir pasta atual
// ============================================================
$("btnOpenFolder").onclick = async () => {
  const folder = $("folder").value;
  if (!folder) return alert("Nenhuma pasta escolhida.");
  try {
    await fetch("/api/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder }),
    });
  } catch (e) {
    alert("Erro ao abrir pasta: " + e.message);
  }
};

// ============================================================
// Browser de áudio
// ============================================================
$("btnBrowseGo").onclick = () => loadBrowser($("browsePath").value);
$("btnBrowseUp").onclick = async () => {
  const current = $("browsePath").value;
  const parent = current.split("/").slice(0, -1).join("/") || "/";
  loadBrowser(parent);
};

async function loadBrowser(dir) {
  const url = dir ? `/api/browse?dir=${encodeURIComponent(dir)}` : "/api/browse";
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (data.error) return alert(data.error);

    $("browsePath").value = data.cwd;
    const list = $("fileList");
    list.innerHTML = "";

    data.dirs.forEach((d) => {
      const row = document.createElement("div");
      row.className = "flex items-center gap-2 p-2 cursor-pointer hover:bg-slate-800 text-sm";
      row.innerHTML = `<span>📁</span><span class="flex-1 truncate">${d.name}</span>`;
      row.onclick = () => loadBrowser(d.path);
      list.appendChild(row);
    });

    data.files.forEach((f) => {
      const row = document.createElement("div");
      row.className = "flex items-center gap-2 p-2 cursor-pointer hover:bg-slate-800 text-sm";
      row.innerHTML = `<span>🎵</span><span class="flex-1 truncate">${f.name}</span>`;
      row.onclick = () => {
        loadedFromBrowser = f.path;
        currentOutputPath = null;
        loadInPlayer(f.path, `Carregado: ${f.name}`);
      };
      list.appendChild(row);
    });

    if (!data.dirs.length && !data.files.length) {
      list.innerHTML = `<p class="p-3 text-sm text-slate-500">Pasta vazia.</p>`;
    }
  } catch (e) {
    alert("Erro ao listar: " + e.message);
  }
}

// ============================================================
// Reage ao toggle de modo de visualização
// ============================================================
$("vizMode").addEventListener("change", () => {
  // só redesenha, o loop já lê o valor na próxima iteração
});

// ============================================================
// Boot
// ============================================================
(async () => {
  await loadDevices();
  await refreshStatus();
  loadBrowser("~");
  Visualizer.drawIdle();
  clearWaveform();
})();