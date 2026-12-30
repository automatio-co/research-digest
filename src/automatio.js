// A small client for the Automatio API: https://automatio.ai/api-docs
const BASE_URL = "https://automatio.ai/api/v1";

export class AutomatioError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "AutomatioError";
    this.status = status;
  }
}

export function automatio(apiKey, fetcher = fetch) {
  async function call(path, body) {
    let response;
    try {
      response = await fetcher(BASE_URL + path, {
        method: body ? "POST" : "GET",
        headers: {
          authorization: `Bearer ${apiKey}`,
          accept: "application/json",
          ...(body && { "content-type": "application/json" }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new AutomatioError("Could not reach Automatio. Try again in a minute.");
    }
    const answer = await response.json().catch(() => null);
    if (!response.ok || !answer) {
      const said = typeof answer?.error === "string" ? answer.error : "The call was refused.";
      const fix = typeof answer?.remedy?.action === "string" ? ` ${answer.remedy.action}` : "";
      throw new AutomatioError(`Automatio (${response.status}): ${said}${fix}`, response.status);
    }
    return answer;
  }

  return {
    /** Starts a task. The same idempotencyKey returns the same task, never a second one. */
    start: (goal, idempotencyKey) => call("/agent", { goal, idempotencyKey }),
    get: (jobId) => call(`/agent/${encodeURIComponent(jobId)}`),
    list: async (limit = 100) => (await call(`/agent/jobs?limit=${limit}`)).jobs,
  };
}
