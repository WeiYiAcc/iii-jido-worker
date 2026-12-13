# iii-jido-worker

An [iii](https://iii.dev) worker that exposes a **Jido** application as iii functions.

Jido owns the long-term memory and the coding harness; iii owns the bus, the tasks and the
observability. The worker is the thin seam: it turns a Jido JSON API into
`jido::*` functions that any other worker, agent or bot can call.

## Functions

| Function | Payload | Backend call |
|---|---|---|
| `jido::health` | `{}` | `GET /api/health` |
| `jido::memory::remember` | `{ summary }` | `POST /api/memory/remember` |
| `jido::memory::recall` | `{ query?, limit? }` | `POST /api/memory/recall` |
| `jido::runner::run` | `{ task, runner?, conversation? }` | `POST /api/runner/run` (long: up to 10 min) |

`jido::runner::run` asks the Jido service to run one turn of a coding agent → the `pi` /
`codex` / `claude` CLI. The task carries a *task pack* (task + recalled memory + repo rules +
required REPORT shape), and the result's `remember:` lines are written back into Jido memory.
Jido is the only owner of long-term memory; the CLI is a stateless executor.

`conversation` is the key of the thread this turn belongs to (default `"default"`). Jido's
`Session`/`Thread` is the authority on the dialog, so the same key continues the same
conversation across calls and across a restart of the service, while `runner` only decides
who executes the turn. The reply is the service's own envelope, so a caller also gets
`conversation`, `thread_rev`, `session_entries` and `session_before` / `session_after` —
enough to tell whether the turn advanced the thread.

## Configuration

| Env | Default | Meaning |
|---|---|---|
| `JIDO_API` | `http://100.107.149.34:4801` | Base URL of the Jido service (`WeiYiAcc/jido-service`) |
| `III_URL` | `ws://localhost:49134` | iii engine websocket |

The Jido app must expose the four `/api/*` endpoints. They are plain JSON so any runtime
(Rivet, Phoenix, a script) can satisfy the same contract — see
[iii-rivet-worker](https://github.com/WeiYiAcc/iii-rivet-worker) for the A/B twin.

The service lives in its own repository,
[WeiYiAcc/jido-service](https://github.com/WeiYiAcc/jido-service), and `openapi.yaml` there is
the contract this worker is written against: the service changes, this worker follows.

## Run it

```bash
npm install
npm run start          # tsx watch, needs III_URL pointing at an engine
```

Or add it through the project's Compose daemon:

```bash
iii call compose::add worker=./workers/jido
```

> When Compose starts the container it does not inherit your shell PATH. If `node`/`npm`
> live in a version manager (mise, nvm, asdf), set `environment.PATH` on the container entry:
> `"environment": {"PATH": "$HOME/.local/share/mise/installs/node/latest/bin:/usr/local/bin:/usr/bin:/bin"}`.
> Without it the worker exits with `npm: command not found`.

## Licence

Apache-2.0.

## Turn response

`jido::runner::run` returns the service envelope unchanged: `ok`, `status`, `output`,
`backend`, `conversation`, `turn_id`, `provider_session_id`, `usage`, `tool_calls`, `events`,
`thread_rev`, `session_entries`, `session_before`, `session_after`, `saved`.

`ok` is true only when the turn completed. `provider_session_id` is for auditing: resuming a
session with it is not supported by the service (the backend replays earlier answers).

One turn at a time per conversation. A `409` is returned as
`{ok: false, error: "conversation busy: another turn is running"}` rather than thrown, so a
caller can retry.
