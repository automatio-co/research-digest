// The whole app as one function from a Request to a Response, so it runs on any host.
import { DEMO } from "./demo.js";
import { digests, topics } from "./digest.js";
import { escapeHtml, toHtml } from "./markdown.js";

const MIN_PASSWORD = 12;
const RUNNING = "running";
const STATUS = {
  running: "Being written",
  completed: "Ready",
  failed: "Failed",
  cancelled: "Stopped",
  awaiting_input: "Waiting for an answer in Automatio",
};

async function sign(secret, text) {
  const encode = (value) => new TextEncoder().encode(value);
  const key = await crypto.subtle.importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares two secrets through their signatures, so the time taken says nothing about them. */
async function same(secret, a, b) {
  return (await sign(secret, `compare:${a}`)) === (await sign(secret, `compare:${b}`));
}

const page = (title, body, { status = 200, refresh = false, headers = {} } = {}) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="robots" content="noindex"><link rel="icon" href="/icon.png">${refresh ? '<meta http-equiv="refresh" content="5">' : ""}<title>${escapeHtml(title)}</title><style>${STYLE}</style></head>
<body><main>${body}</main><footer>Written by an <a href="https://automatio.ai">Automatio</a> agent</footer></body></html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy":
          "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        "referrer-policy": "no-referrer",
        "cache-control": "no-store",
        ...headers,
      },
    }
  );

const STYLE = `:root{color-scheme:light dark}body{font:17px/1.6 system-ui,sans-serif;max-width:42rem;margin:0 auto;padding:2rem 1.25rem}
h1{font-size:1.6rem;line-height:1.25}h2{font-size:1.25rem;margin-top:2rem}h3,h4{font-size:1.05rem}li{margin:.4rem 0}a{color:LinkText}
.days{list-style:none;padding:0}.days li{display:flex;justify-content:space-between;gap:1rem;border-bottom:1px solid #8884;padding:.6rem 0;margin:0}
button,input,textarea{font:inherit;box-sizing:border-box;max-width:100%;padding:.5rem .9rem;border-radius:.5rem;border:1px solid #8886}button{cursor:pointer}form{margin:1rem 0}label{display:block;margin-bottom:.4rem}
textarea,input[name=key]{width:100%}.note{border:1px solid #8886;border-radius:.6rem;padding:.2rem 1rem;margin:1.5rem 0}form+form{margin-top:0}
.muted,footer{opacity:.7;font-size:.9rem}footer{margin-top:3rem}`;

const redirect = (to, headers = {}) => new Response(null, { status: 303, headers: { location: to, ...headers } });

const loginPage = (note = "", status = 200) =>
  page(
    "Sign in",
    `<h1>Research digest</h1>${note && `<p>${escapeHtml(note)}</p>`}<form method="post" action="/login"><label for="p">Password</label>
<input id="p" name="password" type="password" autocomplete="current-password" required autofocus> <button>Sign in</button></form>`,
    { status }
  );

const readCookie = (request, name) =>
  new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(request.headers.get("cookie") ?? "")?.[1] ?? "";

const cookie = (url, name, value, more = "") =>
  `${name}=${value}; HttpOnly;${url.hostname === "localhost" ? "" : " Secure;"} SameSite=Lax; Path=/${more}`;

const topicList = (list) => `<ul>${list.map((topic) => `<li>${escapeHtml(topic)}</li>`).join("")}</ul>`;

async function dayList(api) {
  const days = (await api.list())
    .map((d) => `<li><a href="/digest/${encodeURIComponent(d.id)}">${d.date}</a><span class="muted">${STATUS[d.status] ?? escapeHtml(d.status)}</span></li>`)
    .join("");
  return days
    ? `<h2>Digests</h2><ul class="days">${days}</ul>`
    : "<p>No digest yet. The first one is written at the next daily run, or now with the button.</p>";
}

const notFound = () => page("Not found", '<h1>Not found</h1><p><a href="/">All digests</a></p>', { status: 404 });

async function digestPage(api, id) {
  const digest = id && (await api.get(id));
  if (!digest) return notFound();
  const body =
    digest.status === RUNNING
      ? "<p>The agent is reading and writing. This page looks again every five seconds.</p>"
      : digest.resultWithheld
        ? "<p>Automatio kept this result back. Read it in your Automatio account.</p>"
        : digest.result
          ? toHtml(digest.result)
          : `<p>${STATUS[digest.status] ?? escapeHtml(digest.status)}. <a href="/">Back</a></p>`;
  return page(
    `Research digest, ${digest.date}`,
    `<p><a href="/">All digests</a></p><h1>Research digest, ${digest.date}</h1>${body}`,
    { refresh: digest.status === RUNNING }
  );
}

const digestId = (pathname) => /^\/digest\/([\w-]+)$/.exec(pathname)?.[1];

async function feed(url, api) {
  const ready = (await api.list()).filter((digest) => digest.status === "completed").slice(0, 7);
  const items = await Promise.all(
    ready.map(async (digest) => {
      const { result } = await api.get(digest.id);
      return `<item><title>Research digest, ${digest.date}</title><link>${escapeHtml(`${url.origin}/digest/${digest.id}`)}</link>
<guid isPermaLink="false">${escapeHtml(digest.id)}</guid><pubDate>${new Date(digest.date).toUTCString()}</pubDate>
<description>${escapeHtml(toHtml(result ?? ""))}</description></item>`;
    })
  );
  return new Response(
    `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Research digest</title>
<link>${escapeHtml(url.origin)}</link><description>A daily digest of your topics</description>${items.join("")}</channel></rss>`,
    { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "private, max-age=900" } }
  );
}

/** @param {Record<string, string | undefined>} env */
export function createApp(env, { fetcher } = {}) {
  const password = env.APP_PASSWORD ?? "";

  async function route(request) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/health") return new Response("ok");

    // Hosts with an outside timer call this address; the others start the digest in their own way.
    if (pathname === "/cron") {
      const sent = request.headers.get("authorization") ?? "";
      if (!env.CRON_SECRET || !(await same(env.CRON_SECRET, sent, `Bearer ${env.CRON_SECRET}`)))
        return new Response("Not allowed", { status: 401 });
      return Response.json({ id: await digests(env, fetcher).run() });
    }

    const post = request.method === "POST";
    if (post && request.headers.get("sec-fetch-site") === "cross-site") return new Response("Not allowed", { status: 403 });

    if (!env.AUTOMATIO_API_KEY) return demo(request, url);

    if (password.length < MIN_PASSWORD)
      return page("Almost there", `<h1>Almost there</h1><p>Set APP_PASSWORD to at least ${MIN_PASSWORD} characters and deploy again. It keeps strangers from spending your credits.</p>`, { status: 503 });

    const session = await sign(password, "session");
    const feedToken = (await sign(password, "feed")).slice(0, 32);

    if (pathname === "/feed.xml") {
      if (!(await same(password, url.searchParams.get("token") ?? "", feedToken))) return new Response("Not found", { status: 404 });
      return feed(url, digests(env, fetcher));
    }

    if (pathname === "/login" && post) {
      const given = String((await request.formData()).get("password") ?? "");
      if (!(await same(password, given, password))) return loginPage("That password is not right.", 401);
      return redirect("/", { "set-cookie": cookie(url, "session", session, "; Max-Age=2592000") });
    }

    if (!(await same(password, readCookie(request, "session"), session))) return loginPage();

    const api = digests(env, fetcher);
    if (pathname === "/run" && post) return redirect(`/digest/${await api.run()}`);
    if (pathname === "/")
      return page(
        "Research digest",
        `<h1>Research digest</h1><p>Your topics:</p>${topicList(topics(env))}
<form method="post" action="/run"><button>Write today's digest</button></form>${await dayList(api)}
<p class="muted"><a href="/feed.xml?token=${feedToken}">RSS feed</a>. Its address is private: whoever has it can read your digests.</p>`
      );
    return digestPage(api, digestId(pathname));
  }

  /**
   * Without a key of its own the app is a demo: it shows a saved digest, and a visitor can try it with
   * their own key. That key lives in a cookie of the visitor's browser and goes to Automatio only.
   */
  async function demo(request, url) {
    const { pathname } = url;
    const post = request.method === "POST";
    if (post && pathname === "/try") {
      const form = await request.formData();
      const key = String(form.get("key") ?? "").trim();
      const wanted = String(form.get("topics") ?? "").trim().slice(0, 500);
      if (!/^aut_[\w-]{8,100}$/.test(key) || topics({ TOPICS: wanted }).length === 0)
        return page("Try again", '<h1>Try again</h1><p>Enter an Automatio key, which starts with aut_, and at least one topic.</p><p><a href="/">Back</a></p>', { status: 400 });
      const id = await digests({ AUTOMATIO_API_KEY: key, TOPICS: wanted }, fetcher).run();
      const response = redirect(`/digest/${id}`);
      response.headers.append("set-cookie", cookie(url, "key", key));
      return response;
    }
    if (post && pathname === "/forget") return redirect("/", { "set-cookie": cookie(url, "key", "", "; Max-Age=0") });

    const key = readCookie(request, "key");
    const id = digestId(pathname);
    if (id && key) return digestPage(digests({ AUTOMATIO_API_KEY: key }, fetcher), id);
    if (pathname !== "/") return notFound();
    const own = key
      ? `<div class="note"><h2>Your digests</h2>${await dayList(digests({ AUTOMATIO_API_KEY: key }, fetcher)).catch((error) => `<p>${escapeHtml(error.message)}</p>`)}
<form method="post" action="/forget"><button>Forget my key</button></form></div>`
      : "";
    return page(
      "Research digest demo",
      `<h1>Research digest</h1><p>An AI agent reads the web on your topics every morning and writes what is new, with a link to the source of every point.</p>
<div class="note"><p><strong>This is a demo.</strong> The digest below is a saved one: the agent wrote it on ${DEMO.date}, and nothing in it was changed.
<a href="#try">Try it with your own topics</a>, or <a href="https://github.com/automatio-co/research-digest">deploy your own</a>.</p></div>${own}
<h2>Research digest, ${DEMO.date}</h2><p class="muted">Topics: ${DEMO.topics.map(escapeHtml).join("; ")}</p>${toHtml(DEMO.result)}
<h2 id="try">Try it with your own topics</h2><form method="post" action="/try">
<p><label for="t">Topics, one per line</label><textarea id="t" name="topics" rows="3" maxlength="500" required></textarea></p>
<p><label for="k">Your Automatio API key</label><input id="k" name="key" autocomplete="off" spellcheck="false" placeholder="aut_" required></p><button>Write my digest</button></form>
<p class="muted">Make a key with agent runs at <a href="https://automatio.ai/integrations?tab=api-keys">automatio.ai/integrations</a>; an account starts free with 1,000 credits. The digest spends your credits.
Your key stays in a cookie of this browser until you close it or press "Forget my key". This site passes it to Automatio and stores nothing.</p>`
    );
  }

  return {
    async fetch(request) {
      try {
        return await route(request);
      } catch (error) {
        console.error(error);
        if (new URL(request.url).pathname === "/cron") return Response.json({ error: error.message }, { status: 502 });
        return page("Something went wrong", `<h1>Something went wrong</h1><p>${escapeHtml(error.message)}</p><p><a href="/">Back</a></p>`, { status: 502 });
      }
    },
    /** Starts today's digest. */
    run: () => digests(env, fetcher).run(),
  };
}
