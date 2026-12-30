#!/usr/bin/env node
// Node: Railway, Render, Koyeb, Zeabur, DigitalOcean, Docker or your own machine.
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { createApp } from "./src/app.js";

const app = createApp(process.env);
const port = Number(process.env.PORT ?? 3000);

createServer(async (req, res) => {
  const proto = String(req.headers["x-forwarded-proto"] ?? "http").split(",")[0];
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : Readable.toWeb(req);
  let response;
  try {
    const url = new URL(req.url, `${proto}://${req.headers.host ?? "localhost"}`);
    response = await app.fetch(new Request(url, { method: req.method, headers: req.headers, body, duplex: "half" }));
  } catch {
    response = new Response("Bad request", { status: 400 });
  }
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`Research digest on port ${port}`));

// The daily run. An hour that passed while the server was off is caught up at its start:
// a second call on the same day returns the same digest and costs nothing.
const hour = Number(process.env.DIGEST_HOUR_UTC ?? 6);
let done = "";
async function daily() {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  if (now.getUTCHours() < hour || done === today) return;
  try {
    await app.run();
    done = today;
  } catch (error) {
    console.error(`Today's digest did not start: ${error.message}`);
  }
}
setInterval(daily, 10 * 60_000);
daily();
