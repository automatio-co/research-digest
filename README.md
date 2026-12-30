# Research digest

A small web app that has an AI agent write you a daily digest on the topics you follow, with a link to the source of every point.

Every morning the app gives an [Automatio](https://automatio.ai) agent your list of topics. The agent searches the web, reads the pages, and writes what is new. You read it on a private page or in your RSS reader.

![A digest with two topics, each with sources](docs/digest.png)

- No database: the digests stay in your Automatio account, and the app finds them there.
- No build step and no dependencies: a few hundred lines of JavaScript that run on Node, Cloudflare Workers, Vercel, Netlify and Deno.
- Behind a password, so nobody else spends your credits.

## Deploy

| Host | | Daily run |
|---|---|---|
| Vercel | [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fautomatio-co%2Fresearch-digest&env=AUTOMATIO_API_KEY,APP_PASSWORD,TOPICS,CRON_SECRET&envDescription=Your%20Automatio%20key%2C%20a%20password%20of%2012%20characters%20or%20more%2C%20your%20topics%20separated%20by%20%3B%20and%20a%20random%20secret%20for%20the%20daily%20run&envLink=https%3A%2F%2Fgithub.com%2Fautomatio-co%2Fresearch-digest%23settings) | `vercel.json` |
| Netlify | [![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/automatio-co/research-digest) | `netlify/functions/daily.mjs` |
| Cloudflare Workers | [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/automatio-co/research-digest) | `wrangler.jsonc` |
| Railway | [![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/research-digest-by-automatio) | in `server.js` |
| Render | [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/automatio-co/research-digest) | in `server.js`, see the note |
| DigitalOcean | [![Deploy to DigitalOcean](https://www.deploytodo.com/do-btn-blue.svg)](https://cloud.digitalocean.com/apps/new?repo=https://github.com/automatio-co/research-digest/tree/main) | in `server.js` |
| Deno Deploy | entry point `deno.js` | `Deno.cron` in `deno.js` |
| Docker | `docker build -t research-digest . && docker run -p 3000:3000 --env-file .env research-digest` | in `server.js` |

CapRover: in the one-click apps choose **>> TEMPLATE <<** and paste [deploy/caprover.yml](deploy/caprover.yml). It needs CapRover 1.17 or newer.

The daily run is at 06:00 UTC. A host that puts an idle server to sleep, such as Render's free plan, starts the digest when somebody next opens the page after that hour.

Any machine with Node 20.6 or newer runs it with one command. Without a key it shows the demo at http://localhost:3000:

```bash
npx @automatio-ai/research-digest
```

## Settings

| Variable | |
|---|---|
| `AUTOMATIO_API_KEY` | Make a key at [automatio.ai/integrations](https://automatio.ai/integrations?tab=api-keys) and switch on agent runs for it. An account starts free with 1,000 credits and no card. |
| `APP_PASSWORD` | At least 12 characters. The app stays closed without it. |
| `TOPICS` | What to follow, separated by `;` or one per line. |
| `CRON_SECRET` | Vercel only: a long random text. Vercel sends it with the daily call. |
| `DIGEST_HOUR_UTC` | Node and Docker only: the hour of the daily run. Default `6`. |

Without `AUTOMATIO_API_KEY` the app is a demo: it shows the saved digest in `src/demo.js` and starts nothing of its own. A visitor can try it with a key of their own, which stays in a cookie of their browser.

A digest costs what the agent uses: more topics, more credits. Give the key a daily limit when you make it, and the app can never spend more than that.

## Run it at home

```bash
cp .env.example .env    # fill in the three values
npm run dev             # http://localhost:3000, needs Node 20.6 or newer
npm test
```

## How it works

`src/digest.js` starts one task a day:

```js
const { jobId } = await api.start(goal, `digest-${date}-${hash}-${failed}`);
```

The second value is the idempotency key. The API returns the same task for the same key, so a timer that fires twice, or a click on the button after the daily run, never pays for a second digest. The app then asks for the task until it is done. The text of the job is in `goalFor`: change it to make a weekly report, a list of competitors' news or a reading list.

The list shows the digests among your account's last 100 tasks.

MIT licence. API documentation: [automatio.ai/api-docs](https://automatio.ai/api-docs). Questions: support@automatio.ai
