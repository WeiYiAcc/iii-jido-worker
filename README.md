# iii-jido-worker

One repository for the Jido side of the iii stack:

| Path | What it is |
|---|---|
| `src/`, `iii.worker.yaml` | the [iii](https://iii.dev) worker: exposes the Jido HTTP API as `jido::*` functions |
| `service/` | `jido_service`, the standalone Elixir service (Bandit + Plug, no Phoenix) the worker calls |

They ship together because they are one contract: the worker is a thin seam over the
service's HTTP API, and a change on either side almost always needs the other. Pushing them
as separate repositories meant version skew with no way to see it.

## The worker

| Function | Payload | Backend call |
|---|---|---|
| `jido::health` | `{}` | `GET /api/health` |
| `jido::memory::remember` | `{ summary }` | `POST /api/memory/remember` |
| `jido::memory::recall` | `{ query?, limit? }` | `POST /api/memory/recall` |
| `jido::runner::run` | `{ task, runner?, conversation? }` | `POST /api/runner/run` (long: up to 10 min) |

`JIDO_API` points at the service (default `http://127.0.0.1:4801`).

## The service (`service/`)

Jido owns the conversation: an Agent, its Session and its Thread. The *model* is a
replaceable `Jido.AI.InferenceClient` implementation, so `pi` / `codex` / `claude` are one
string (`model`) apart, not three code paths.

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | liveness |
| `POST /api/memory/remember` | write a memory record (Ash + SQLite) |
| `POST /api/memory/recall` | read recent / matching memories |
| `POST /api/runner/run` | one conversation turn: `{ task, conversation?, model? }` |
| `GET /api/conversation/:key` | audit: persisted `rev`, entry count, projected messages |
| `/mcp` | ArborMCP server (stdio and HTTP), 4 memory tools |

Run it:

```sh
cd service
export PATH=$HOME/.nix-profile/bin:$HOME/.local/share/mise/shims:$PATH
export ELIXIR_ERL_OPTIONS=+fnu LIBRARY_PATH=/usr/lib64:/lib64 CPATH=/usr/include
mix deps.get && mix compile
mix run --no-halt          # listens on 4801
```

State lives in `service/data/` (SQLite memory DB + `jido_agents/` agent records). It is
git-ignored on purpose: it holds conversation transcripts and memory records.

## Design decisions worth knowing

- **A CLI is a model, not a runner.** `pi` / `codex` are `Jido.AI.InferenceClient`
  implementations (`InferenceClient.CLI`), not a separate execution path. Conversation
  state therefore stays in Jido's Thread and survives backend swaps.
- **Output cleaning lives in the adapter.** `Jido.AI.InferenceClient`'s 24 callbacks are all
  capability slots — there is no postprocess/clean/sanitize hook, and `Jido.Harness.TextTail`
  only truncates bytes. So the CLI's stdout-to-completion conversion (banners, ANSI,
  progress lines) is our responsibility: `clean_text/1` + `@noise_prefixes` in
  `service/lib/jido_service/inference_client_cli.ex`. It is a private function, not a
  configurable official parameter.
- **Persistence needs an explicit revision.** `Jido.Persistence.save_agent/3` defaults
  `revision` to 0 and `check_revision/3` requires the new revision to exceed the stored one,
  so a plain load-modify-save always returns `{:error, :conflict}`. Always read with
  `load_agent_with_revision/4` and save with `revision: rev + 1, expected_revision: rev`.
- `service/lib/jido_service/tool_sources/runner.ex` is an *optional* tool source (the agent
  does not mount it): the backend CLI does the file and command work itself.
