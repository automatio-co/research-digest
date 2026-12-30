// Netlify: the daily run, at 06:00 UTC.
import { createApp } from "../../src/app.js";

export default async () => {
  await createApp(process.env).run();
};
export const config = { schedule: "0 6 * * *" };
