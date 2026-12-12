# jido_service

Standalone Jido service: conversation control plane over HTTP + MCP, no Phoenix.

- `lib/jido_service/coding_agent.ex` — `use Jido.AI.Agent` (ReAct); Session/Thread are Jido's.
- `lib/jido_service/inference_client_cli.ex` — `Jido.AI.InferenceClient` implementation that
  runs an external CLI (`pi` / `codex` / `claude`) and returns a `ReqLLM.Response`.
- `lib/jido_service/router.ex` — Plug routes; one turn = load agent → `request_signal!` →
  `cmd` → save agent.
- `lib/jido_service/memory/` — Ash resources (SQLite) for long-term memory; also exposed as
  MCP tools in `lib/jido_service/mcp/server.ex`.

Endpoints and run instructions are in the repository README (`../README.md`).

Notes:

- Persisted agent records live in `data/jido_agents/` (git-ignored).
- Saving requires an explicit revision: `load_agent_with_revision/4` then
  `save_agent(..., revision: rev + 1, expected_revision: rev)`.
