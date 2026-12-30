// Deno Deploy, or `deno run -A --env-file deno.js` at home.
import { createApp } from "./src/app.js";

const app = createApp(Deno.env.toObject());
Deno.cron("Daily digest", "0 6 * * *", () => app.run());
Deno.serve(app.fetch);
