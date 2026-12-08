import { createServer } from "node:http";
import { SMTPServer } from "smtp-server";

type Message = { id: string; receivedAt: string; from: string; to: string; raw: string };
const messages: Message[] = [];
const smtp = new SMTPServer({
  authOptional: true, disabledCommands: ["AUTH", "STARTTLS"], size: 1024 * 1024,
  onData(stream, session, callback) {
    const parts: Buffer[] = [];
    stream.on("data", (part: Buffer) => parts.push(part));
    stream.on("end", () => {
      messages.unshift({ id: crypto.randomUUID(), receivedAt: new Date().toISOString(),
        from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "", to: session.envelope.rcptTo.map((item) => item.address).join(", "),
        raw: Buffer.concat(parts).toString("utf8") });
      messages.splice(50);
      callback();
    });
    stream.on("error", callback);
  },
});

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const http = createServer((request, response) => {
  response.setHeader("Cache-Control", "no-store");
  if (request.url === "/messages") {
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.end(JSON.stringify(messages));
    return;
  }
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(`<html><head><meta charset="utf-8"><title>LifeOS local mail</title><style>body{font-family:system-ui;max-width:900px;margin:40px auto;background:#10131d;color:#eef;padding:16px}article{background:#242938;padding:18px;border-radius:12px;margin:14px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body><h1>Local mail sink</h1><p>Only on this computer. Refresh to see new messages.</p>${messages.map((message) => `<article><strong>${escape(message.to)}</strong> · ${escape(message.receivedAt)}<pre>${escape(message.raw)}</pre></article>`).join("")}</body></html>`);
});

smtp.listen(1025, "127.0.0.1", () => console.log("SMTP sink: 127.0.0.1:1025"));
http.listen(8025, "127.0.0.1", () => console.log("Mail viewer: http://127.0.0.1:8025"));

function stop() { smtp.close(); http.close(); }
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
