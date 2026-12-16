const { Service } = require("node-windows");
const path = require("path");

const svc = new Service({
  name: "AudioRecorder",
  script: path.join(__dirname, "server.js"),
});

svc.on("uninstall", () => console.log("Serviço removido."));
svc.uninstall();