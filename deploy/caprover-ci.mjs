// Used by .github/workflows/caprover.yml: deploys the template twice, without and with a key.
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { parse } from "yaml";

const ROOT = "digest.test";
let token = "";
async function api(path, body) {
  const response = await fetch(`http://localhost:3000/api/v2${path}`, {
    method: body ? "POST" : "GET",
    headers: { "x-namespace": "captain", "content-type": "application/json", ...(token && { "x-captain-auth": token }) },
    body: body && JSON.stringify(body),
  });
  const answer = await response.json();
  if (answer.status !== 100) throw new Error(`${path}: ${JSON.stringify(answer)}`);
  return answer.data;
}
const open = (app) =>
  new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port: 80, path: "/", headers: { host: `${app}.${ROOT}` } }, async (response) => {
      let text = "";
      for await (const chunk of response) text += chunk;
      resolve({ status: response.statusCode, text });
    }).on("error", reject).end();
  });
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

// CapRover restarts itself once while it sets itself up.
for (let i = 0; !token; i++) {
  await wait(5);
  try {
    token = (await api("/login", { password: "captain42" })).token;
  } catch (error) {
    if (i > 40) throw error;
  }
}
await api("/user/system/changerootdomain", { rootDomain: ROOT }).catch((error) => console.log(String(error)));
const template = parse(readFileSync("deploy/caprover.yml", "utf8"));
// CapRover's dashboard adds these two to every template.
template.caproverOneClickApp.variables.push({ id: "$$cap_appname" }, { id: "$$cap_root_domain" });

async function deploy(app, given, expected) {
  const values = template.caproverOneClickApp.variables.map((v) => ({
    key: v.id,
    value: { "$$cap_appname": app, "$$cap_root_domain": ROOT, ...given }[v.id] ?? String(v.defaultValue ?? "").replace(/\$\$cap_gen_random_hex\(\d+\)/, "0123456789abcdef"),
  }));
  const { jobId } = await api("/user/oneclick/deploy", { template, values, templateName: "research-digest" });
  for (let i = 0; i < 60; i++) {
    const state = await api(`/user/oneclick/deploy/progress?jobId=${jobId}`);
    if (state.error) throw new Error(state.error);
    if (state.successMessage) {
      console.log(state.successMessage);
      break;
    }
    await wait(5);
  }
  let page;
  for (let i = 0; i < 24; i++) {
    page = await open(app);
    if (page.status === 200 && page.text.includes(expected)) return console.log(`${app}: ${page.status}, found "${expected}"`);
    await wait(5);
  }
  throw new Error(`${app}: ${page.status} ${page.text.slice(0, 500)}`);
}
await deploy("demo", {}, "This is a demo");
await deploy("mine", { "$$cap_api_key": "made-up" }, "Password");
