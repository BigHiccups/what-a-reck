import express from "express";

const app = express();
const PORT = process.env.PORT || 3131;
const HOST = process.env.NODE_ENV === "production" ? "127.0.0.1" : "0.0.0.0";

app.use(express.static("public"));

app.listen(PORT, HOST, () => {
  console.log(`🎙️  Interface servida em http://${HOST}:${PORT}`);
});