const { Service } = require("node-windows");
const path = require("path");

const svc = new Service({
  name: "AudioRecorder",
  description: "Gravador de Áudio (Meet/WhatsApp/Sistema)",
  script: path.join(__dirname, "server.js"),
  nodePath: path.join(__dirname, "node", "node.exe"),
  workingDirectory: __dirname,
  logpath: path.join(__dirname, "logs"),
});

svc.on("install", () => {
  svc.start();
  console.log("Serviço instalado e iniciado.");
});

svc.on("alreadyinstalled", () => {
  console.log("Serviço já estava instalado.");
});

svc.on("error", (err) => {
  console.error("Erro ao instalar serviço:", err);
});

svc.install();