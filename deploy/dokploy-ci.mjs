// Used by .github/workflows/dokploy.yml: imports the template, without and with a key.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { request } from "node:http";

const HOST = "http://localhost:3000";
let cookie = "";
async function send(path, body) {
  const response = await fetch(HOST + path, {
    method: body ? "POST" : "GET",
    headers: { origin: HOST, "content-type": "application/json", cookie },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${text.slice(0, 600)}`);
  const cookies = response.headers.getSetCookie().map((c) => c.split(";")[0]);
  if (cookies.length) cookie = cookies.join("; ");
  return text ? JSON.parse(text) : null;
}
const call = async (name, input) => (await send(`/api/trpc/${name}`, { json: input }))?.result?.data?.json;
const read = async (name, input) =>
  (await send(`/api/trpc/${name}?input=${encodeURIComponent(JSON.stringify({ json: input }))}`)).result.data.json;
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));
const open = (host) =>
  new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port: 80, path: "/", headers: { host } }, async (response) => {
      let text = "";
      for await (const chunk of response) text += chunk;
      resolve({ status: response.statusCode, text });
    }).on("error", reject).end();
  });

await send("/api/auth/sign-up/email", { email: "ci@example.com", password: `Aa1!${randomUUID()}`, name: "CI", lastName: "CI" });
const { environment } = await call("project.create", { name: "ci", description: "" });
const file = (name) => readFileSync(new URL(`dokploy/${name}`, import.meta.url), "utf8");

for (const [name, key, expected] of [["demo", "", "This is a demo"], ["mine", "made-up", "Password"]]) {
  const config = file("template.toml").replace('"AUTOMATIO_API_KEY="', `"AUTOMATIO_API_KEY=${key}"`);
  const base64 = Buffer.from(JSON.stringify({ compose: file("docker-compose.yml"), config })).toString("base64");
  const made = await call("compose.create", { name, appName: name, environmentId: environment.environmentId, composeType: "docker-compose" });
  await call("compose.import", { composeId: made.composeId, base64 });
  await call("compose.deploy", { composeId: made.composeId });
  let compose;
  for (let i = 0; i < 60; i++) {
    await wait(5);
    compose = await read("compose.one", { composeId: made.composeId });
    if (["done", "error"].includes(compose.composeStatus)) break;
  }
  const { host } = compose.domains[0];
  console.log(`${name}: ${compose.composeStatus}, ${host}, password of ${/APP_PASSWORD=(.*)/.exec(compose.env)[1].length} characters`);
  let page;
  for (let i = 0; i < 24; i++) {
    page = await open(host);
    if (page.status === 200 && page.text.includes(expected)) break;
    await wait(5);
  }
  if (!page.text.includes(expected)) throw new Error(`${name}: ${page.status} ${page.text.slice(0, 500)}`);
  console.log(`${name}: ${page.status}, found "${expected}"`);
}
