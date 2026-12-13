import { registerWorker } from 'iii-sdk';
import type { RegisterFunctionFormat } from 'iii-sdk/protocol';

/**
 * jido worker — exposes the Jido app's JSON API as iii functions.
 *
 * The backend URL is the only thing that ties this worker to a runtime, so an
 * A/B swap (Jido <-> Rivet) changes `JIDO_API`, not the worker's interface.
 */
const API = process.env.JIDO_API ?? 'http://100.107.149.34:4801';

async function post(path: string, body: unknown, timeoutMs = 30_000) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    // 409 means another turn is already running on that conversation. Hand the
    // service envelope back instead of throwing, so a caller can retry later
    // rather than treat it as a failure.
    if (res.status === 409) return parsed as Record<string, unknown>;
    throw new Error(`Jido ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  }
  return parsed as Record<string, unknown>;
}

const OK: RegisterFunctionFormat = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
};

const worker = registerWorker(process.env.III_URL ?? 'ws://localhost:49134', {
  workerName: 'jido',
});

worker.registerFunction(
  'jido::health',
  async () => {
    const res = await fetch(`${API}/api/health`, { signal: AbortSignal.timeout(5_000) });
    return { ...(await res.json()), api: API };
  },
  { description: 'Probe the Jido backend behind this worker.', response_format: OK },
);

worker.registerFunction(
  'jido::memory::remember',
  async (payload: { summary: string }) => post('/api/memory/remember', { summary: payload.summary }),
  {
    description: 'Store one durable fact in Jido memory.',
    request_format: {
      type: 'object',
      properties: { summary: { type: 'string', description: 'One self-contained sentence.' } },
      required: ['summary'],
    },
    response_format: OK,
  },
);

worker.registerFunction(
  'jido::memory::recall',
  async (payload: { query?: string; limit?: number }) => post('/api/memory/recall', payload ?? {}),
  {
    description: 'Recall Jido memories, newest first, optionally filtered by substring.',
    request_format: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Substring filter.' },
        limit: { type: 'number', description: 'How many to return (default 5).' },
      },
    },
  },
);

worker.registerFunction(
  'jido::runner::run',
  async (payload: { task: string; runner?: string; conversation?: string }) =>
    post(
      '/api/runner/run',
      {
        task: payload.task,
        runner: payload.runner ?? 'pi',
        conversation: payload.conversation ?? 'default',
      },
      600_000,
    ),
  {
    description:
      'Run a coding task through the Jido service (pi/codex/claude) inside a named conversation. Long: up to 10 minutes.',
    request_format: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Self-contained coding task.' },
        runner: { type: 'string', description: 'pi | codex | claude (default pi).' },
        conversation: {
          type: 'string',
          description:
            'Conversation key held by the Jido service (default "default"). Reusing a key continues that conversation: the service keeps one Harness session per key and seeds it from the Jido Thread after a restart. The reply carries turn_id, usage, tool_calls, thread_rev and session_entries. One turn at a time per key: an overlapping call returns {ok:false, error:"conversation busy..."} instead of running.',
        },
      },
      required: ['task'],
    },
  },
);

console.log(`jido worker started (api=${API})`);
