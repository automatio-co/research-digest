// The whole app as one function from a Request to a Response, so it runs on any host.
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
button,input{font:inherit;padding:.5rem .9rem;border-radius:.5rem;border:1px solid #8886}button{cursor:pointer}form{margin:1rem 0}label{display:block;margin-bottom:.4rem}
.muted,footer{opacity:.7;font-size:.9rem}footer{margin-top:3rem}`;

const redirect = (to, headers = {}) => new Response(null, { status: 303, headers: { location: to, ...headers } });

const loginPage = (note = "", status = 200) =>
  page(
    "Sign in",
    `<h1>Research digest</h1>${note && `<p>${escapeHtml(note)}</p>`}<form method="post" action="/login"><label for="p">Password</label>
<input id="p" name="password" type="password" autocomplete="current-password" required autofocus> <button>Sign in</button></form>`,
    { status }
  );

async function feed(url, api, token) {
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

    if (password.length < MIN_PASSWORD)
      return page("Almost there", `<h1>Almost there</h1><p>Set APP_PASSWORD to at least ${MIN_PASSWORD} characters and deploy again. It keeps strangers from spending your credits.</p>`, { status: 503 });

    const session = await sign(password, "session");
    const feedToken = (await sign(password, "feed")).slice(0, 32);

    if (pathname === "/feed.xml") {
      if (!(await same(password, url.searchParams.get("token") ?? "", feedToken))) return new Response("Not found", { status: 404 });
      return feed(url, digests(env, fetcher));
    }

    const post = request.method === "POST";
    if (post && request.headers.get("sec-fetch-site") === "cross-site") return new Response("Not allowed", { status: 403 });

    if (pathname === "/login" && post) {
      const given = String((await request.formData()).get("password") ?? "");
      if (!(await same(password, given, password))) return loginPage("That password is not right.", 401);
      const secure = url.hostname === "localhost" ? "" : " Secure;";
      return redirect("/", { "set-cookie": `session=${session}; HttpOnly;${secure} SameSite=Lax; Path=/; Max-Age=2592000` });
    }

    const cookie = /(?:^|;\s*)session=([0-9a-f]+)/.exec(request.headers.get("cookie") ?? "")?.[1] ?? "";
    if (!(await same(password, cookie, session))) return loginPage();

    const api = digests(env, fetcher);
    if (pathname === "/run" && post) return redirect(`/digest/${await api.run()}`);

    if (pathname === "/") {
      const all = await api.list();
      const days = all
        .map((d) => `<li><a href="/digest/${encodeURIComponent(d.id)}">${d.date}</a><span class="muted">${STATUS[d.status] ?? escapeHtml(d.status)}</span></li>`)
        .join("");
      return page(
        "Research digest",
        `<h1>Research digest</h1><p>Your topics:</p><ul>${topics(env).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
<form method="post" action="/run"><button>Write today's digest</button></form>
${days ? `<h2>Digests</h2><ul class="days">${days}</ul>` : "<p>No digest yet. The first one is written at the next daily run, or now with the button.</p>"}
<p class="muted"><a href="/feed.xml?token=${feedToken}">RSS feed</a>. Its address is private: whoever has it can read your digests.</p>`
      );
    }

    const id = /^\/digest\/([\w-]+)$/.exec(pathname)?.[1];
    const digest = id && (await api.get(id));
    if (!digest) return page("Not found", '<h1>Not found</h1><p><a href="/">All digests</a></p>', { status: 404 });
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
