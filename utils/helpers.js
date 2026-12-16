import { exec } from "child_process";
import path from "path";
import os from "os";

export function run(cmd) {
  return new Promise((resolve, reject) => {
    exec(cmd, (err, stdout, stderr) => {
      if (err) return reject(stderr || err.message);
      resolve(stdout);
    });
  });
}

export function timestampName(name) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const ts = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${pad(now.getFullYear())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const safe = (name || "gravacao").replace(/[^\w\-]+/g, "_");
  return `${safe}_${ts}`;
}

export function expandPath(p) {
  if (!p) return p;
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}