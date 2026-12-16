export class Timer {
  constructor(element) {
    this.element = element;
    this.interval = null;
    this.seconds = 0;
  }

  start() {
    this.seconds = 0;
    this.element.textContent = "00:00:00";
    this.interval = setInterval(() => {
      this.seconds++;
      const h = String(Math.floor(this.seconds / 3600)).padStart(2, "0");
      const m = String(Math.floor((this.seconds % 3600) / 60)).padStart(2, "0");
      const s = String(this.seconds % 60).padStart(2, "0");
      this.element.textContent = `${h}:${m}:${s}`;
    }, 1000);
  }

  stop() {
    clearInterval(this.interval);
    this.interval = null;
  }
}