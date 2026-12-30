// What a digest is: one Automatio task a day. The tasks themselves are the storage,
// so the app needs no database: a digest is found again by the first words of its goal.
import { automatio } from "./automatio.js";

const PREFIX = "Research digest for ";
const TITLE = /^Research digest for (\d{4}-\d{2}-\d{2})/;

export function topics(env) {
  return (env.TOPICS ?? "")
    .split(/[\n;]/)
    .map((topic) => topic.trim())
    .filter(Boolean);
}

export function goalFor(date, list) {
  return `${PREFIX}${date}

Find what is new on each topic below since the day before this date. When a topic has nothing new, look at the last seven days, and say so.

Topics:
${list.map((topic) => `- ${topic}`).join("\n")}

Write the digest in Markdown. Give each topic a heading and up to five bullet points. Each point is one or two plain sentences, with the date of the news and a link to the page you read it on. Leave out what you could not confirm on a page. Use no tables and no pictures. Start with the first heading.`;
}

async function sha256(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function digests(env, fetcher) {
  if (!env.AUTOMATIO_API_KEY) throw new Error("Set AUTOMATIO_API_KEY.");
  const api = automatio(env.AUTOMATIO_API_KEY.trim(), fetcher);

  const list = async () =>
    (await api.list()).flatMap((job) => {
      const date = TITLE.exec(job.title ?? "")?.[1];
      return date ? [{ id: job.jobId, date, status: job.status }] : [];
    });

  return {
    list,
    /** One digest, or null when the id belongs to another task of the same account. */
    async get(id) {
      const found = (await list()).find((digest) => digest.id === id);
      return found ? { ...found, ...(await api.get(id)) } : null;
    },
    /** Starts today's digest. A second call on the same day returns the same one, unless it failed. */
    async run(now = new Date()) {
      const wanted = topics(env);
      if (wanted.length === 0) throw new Error("Set TOPICS, one topic per line.");
      const date = now.toISOString().slice(0, 10);
      const goal = goalFor(date, wanted);
      const failed = (await list()).filter(
        (digest) => digest.date === date && ["failed", "cancelled"].includes(digest.status)
      ).length;
      const hash = (await sha256(goal)).slice(0, 16);
      const { jobId } = await api.start(goal, `digest-${date}-${hash}-${failed}`);
      return jobId;
    },
  };
}
