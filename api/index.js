// Vercel. The daily run is the cron in vercel.json; it needs CRON_SECRET.
import { createApp } from "../src/app.js";

const app = createApp(process.env);
export const GET = (request) => app.fetch(request);
export const POST = (request) => app.fetch(request);
