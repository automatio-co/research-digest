// Netlify: every page of the app.
import { createApp } from "../../src/app.js";

export default (request) => createApp(process.env).fetch(request);
export const config = { path: "/*", preferStatic: true };
