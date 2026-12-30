import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { goalFor, topics } from "../src/digest.js";
import { toHtml } from "../src/markdown.js";

const PASSWORD = "a-made-up-password";
const ORIGIN = "https://digest.example";
const env = { AUTOMATIO_API_KEY: "made-up", APP_PASSWORD: PASSWORD, TOPICS: "One; Two", CRON_SECRET: "made-up-secret" };

/** A stand-in for the Automatio API that keeps its own list of tasks. */
function fakeApi(jobs = []) {
  const started = [];
  const fetcher = async (url, init) => {
    const { pathname } = new URL(url);
    if (init.method === "POST") {
      const { goal, idempotencyKey } = JSON.parse(init.body);
      let job = jobs.find((j) => j.key === idempotencyKey);
      if (!job) {
        started.push(idempotencyKey);
        job = { jobId: `job-${jobs.length + 1}`, key: idempotencyKey, title: goal.slice(0, 100), status: "running" };
        jobs.unshift(job);
      }
      return Response.json({ jobId: job.jobId, status: job.status }, { status: 202 });
    }
    if (pathname.endsWith("/jobs")) return Response.json({ jobs, nextCursor: null });
    return Response.json(jobs.find((j) => pathname.endsWith(j.jobId)));
  };
  return { fetcher, jobs, started };
}

async function signIn(app) {
  const response = await app.fetch(
    new Request(`${ORIGIN}/login`, { method: "POST", body: new URLSearchParams({ password: PASSWORD }) })
  );
  return response.headers.get("set-cookie").split(";")[0];
}

test("topics come one per line or separated by ;", () => {
  assert.deepEqual(topics({ TOPICS: " a ;b\n\nc" }), ["a", "b", "c"]);
  assert.deepEqual(topics({}), []);
});

test("nothing is shown or started without the password", async () => {
  const api = fakeApi();
  const app = createApp(env, api);
  for (const [path, method] of [["/", "GET"], ["/run", "POST"], ["/digest/job-1", "GET"]]) {
    const response = await app.fetch(new Request(ORIGIN + path, { method, headers: { cookie: "session=00" } }));
    assert.match(await response.text(), /Password/);
  }
  const wrong = await app.fetch(new Request(`${ORIGIN}/login`, { method: "POST", body: new URLSearchParams({ password: "x" }) }));
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get("set-cookie"), null);
  assert.equal(api.started.length, 0);
});

test("a short or missing password closes the app", async () => {
  for (const APP_PASSWORD of [undefined, "short"]) {
    const response = await createApp({ ...env, APP_PASSWORD }).fetch(new Request(ORIGIN));
    assert.equal(response.status, 503);
  }
});

test("the daily call needs its secret, and starts one digest a day", async () => {
  const api = fakeApi();
  const app = createApp(env, api);
  const call = (headers = {}) => app.fetch(new Request(`${ORIGIN}/cron`, { headers }));
  assert.equal((await call()).status, 401);
  assert.equal((await call({ authorization: "Bearer wrong" })).status, 401);
  assert.equal((await createApp({ ...env, CRON_SECRET: "" }, api).fetch(new Request(`${ORIGIN}/cron`))).status, 401);
  const headers = { authorization: `Bearer ${env.CRON_SECRET}` };
  const first = await (await call(headers)).json();
  const second = await (await call(headers)).json();
  assert.equal(first.id, second.id);
  assert.equal(api.started.length, 1);
});

test("a failed digest can be written again the same day", async () => {
  const api = fakeApi();
  const app = createApp(env, api);
  const first = await app.run();
  api.jobs[0].status = "failed";
  assert.notEqual(await app.run(), first);
  assert.equal(api.started.length, 2);
});

test("signed in: list, a digest being written, a finished one, and no other task", async () => {
  const today = goalFor("2027-01-05", ["One"]);
  const api = fakeApi([
    { jobId: "a", title: today, status: "running" },
    { jobId: "b", title: goalFor("2027-01-04", ["One"]), status: "completed", result: "## One\n- News <script>" },
    { jobId: "private", title: "Something else", status: "completed", result: "secret" },
  ]);
  const app = createApp(env, api);
  const cookie = await signIn(app);
  const open = async (path) => (await app.fetch(new Request(ORIGIN + path, { headers: { cookie } }))).text();
  const home = await open("/");
  assert.match(home, /2027-01-05/);
  assert.doesNotMatch(home, /Something else/);
  assert.match(await open("/digest/a"), /http-equiv="refresh"/);
  assert.match(await open("/digest/b"), /<li>News &lt;script&gt;<\/li>/);
  assert.match(await open("/digest/private"), /Not found/);

  const token = /feed\.xml\?token=([0-9a-f]+)/.exec(home)[1];
  assert.equal((await app.fetch(new Request(`${ORIGIN}/feed.xml?token=no`))).status, 404);
  const feed = await (await app.fetch(new Request(`${ORIGIN}/feed.xml?token=${token}`))).text();
  assert.equal(feed.match(/<item>/g).length, 1);
});

test("a form sent from another site is refused", async () => {
  const api = fakeApi();
  const app = createApp(env, api);
  const cookie = await signIn(app);
  const response = await app.fetch(
    new Request(`${ORIGIN}/run`, { method: "POST", headers: { cookie, "sec-fetch-site": "cross-site" } })
  );
  assert.equal(response.status, 403);
  assert.equal(api.started.length, 0);
});

test("without a key the app is a demo that starts nothing of its own", async () => {
  const calls = [];
  const api = fakeApi();
  const fetcher = (url, init) => {
    calls.push(init.headers.authorization);
    return api.fetcher(url, init);
  };
  const app = createApp({ ...env, AUTOMATIO_API_KEY: "" }, { fetcher });
  const send = (path, init) => app.fetch(new Request(ORIGIN + path, init));
  const attempt = (key, topics, headers) => send("/try", { method: "POST", headers, body: new URLSearchParams({ key, topics }) });

  const home = await (await send("/")).text();
  assert.match(home, /This is a demo/);
  assert.match(home, /James Webb/);
  for (const [path, method] of [["/run", "POST"], ["/digest/job-1", "GET"], ["/feed.xml", "GET"], ["/login", "POST"]])
    assert.equal((await send(path, { method })).status, 404);
  assert.equal((await send("/cron")).status, 401);
  assert.equal((await attempt("", "One")).status, 400);
  assert.equal((await attempt("aut_made-up-key", " ")).status, 400);
  assert.equal((await attempt("aut_made-up-key", "One", { "sec-fetch-site": "cross-site" })).status, 403);
  assert.deepEqual(calls, []);

  const tried = await attempt("aut_made-up-key", "One");
  assert.equal(tried.headers.get("location"), "/digest/job-1");
  const [cookie] = tried.headers.get("set-cookie").split(";");
  assert.match(tried.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=Lax/);
  assert.match(await (await send("/digest/job-1", { headers: { cookie } })).text(), /reading and writing/);
  assert.match(await (await send("/", { headers: { cookie } })).text(), /Your digests/);
  assert.equal((await send("/digest/job-1")).status, 404);
  assert.deepEqual([...new Set(calls)], ["Bearer aut_made-up-key"]);
  const forgotten = await send("/forget", { method: "POST", headers: { cookie } });
  assert.match(forgotten.headers.get("set-cookie"), /^key=;.*Max-Age=0/);
});

test("a refusal from Automatio is shown in its own words", async () => {
  const fetcher = async () => Response.json({ error: "No credits left.", remedy: { action: "Add credits." } }, { status: 402 });
  const app = createApp(env, { fetcher });
  const cookie = await signIn(app);
  const response = await app.fetch(new Request(ORIGIN, { headers: { cookie } }));
  assert.equal(response.status, 502);
  assert.match(await response.text(), /No credits left\. Add credits\./);
});

test("Markdown becomes safe HTML", () => {
  assert.equal(toHtml("# T\n\nOne\ntwo **b**"), "<h2>T</h2>\n<p>One two <strong>b</strong></p>");
  assert.equal(toHtml("1. a\n2. b"), "<ol><li>a</li><li>b</li></ol>");
  assert.match(toHtml("[x](https://a.example/a_b_c)"), /href="https:\/\/a\.example\/a_b_c"[^>]*>x<\/a>/);
  assert.match(toHtml("see https://a.example/x*y*z."), />https:\/\/a\.example\/x\*y\*z<\/a>\.<\/p>/);
  assert.match(toHtml("[**b**](https://a.example/)"), /><strong>b<\/strong><\/a>/);
  assert.doesNotMatch(toHtml("[x](javascript:alert(1))"), /<a/);
  assert.doesNotMatch(toHtml('[x](https://a.example/"onclick="y)'), /"onclick/);
  assert.doesNotMatch(toHtml("<img src=x onerror=y>"), /<img/);
});
