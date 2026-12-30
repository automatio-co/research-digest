// Cloudflare Workers. The daily run is the cron trigger in wrangler.jsonc.
import { createApp } from "./src/app.js";

export default {
  fetch: (request, env) => createApp(env).fetch(request),
  scheduled: (_event, env) => createApp(env).run(),
};
