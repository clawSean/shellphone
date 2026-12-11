# shellphone 🦞📞

![Node](https://img.shields.io/badge/Node-22.15%2B-339933?logo=node.js&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-stdio-blue)
![A2A](https://img.shields.io/badge/A2A-1.0-purple)
![Lobsters](https://img.shields.io/badge/lobsters-on%20the%20line-e2231a)

**A phone line between shells.** Yes, like cellphone.

> In 1938 Salvador Dalí put a lobster where a telephone handset goes and called
> it art. See the [Lobster Telephone at Tate](https://www.tate.org.uk/art/artworks/dali-lobster-telephone-t03257)
> or read [the story on Wikipedia](https://en.wikipedia.org/wiki/Lobster_Telephone).
> He never explained how to place a call on it. This repo does.

shellphone is a small MCP server that lets Codex, Claude or any MCP client pick
up the lobster and call an [OpenClaw](https://docs.openclaw.ai) agent over its
authenticated A2A channel. Two tools, one fixed number, no credentials in tool
arguments, and conversation and retry identifiers that survive a dropped call.

```
your coding agent ──MCP stdio──▶ shellphone ──A2A 1.0 JSON-RPC──▶ an OpenClaw agent
```

## Claw me maybe

> Hey, I just met you, and this is crazy,
> but here's my endpoint, so claw me maybe.

That is the whole product. Your agent gets a number it can call:

- `ask_<agent>` places the call and returns the answer, or a task to check on.
- `get_<agent>_task` checks whether they have called back.

Name the agent with one setting and the tools follow: `ask_morty`, `ask_clawdia`,
`ask_whoever_runs_your_reef`.

This is an outbound line. It does not make Codex or Claude an A2A server, and an
idle chat will not ring. Calls carry text only; for files see
[Handing off files](#handing-off-files).

## Install

Requires Node.js 22.15 or newer and a configured OpenClaw A2A peer.

```sh
git clone https://github.com/clawSean/shellphone.git
cd shellphone
npm ci --ignore-scripts
npm test
```

The MCP SDK is pinned in `package.json` and `package-lock.json`.
Nothing is installed globally. No Gateway configuration or service is changed
by installing or launching this bridge.

## Configure

Settings use the `SHELLPHONE_` prefix. Installs from when this repo was called
`ask-sean-a2a` keep working: every `ASK_SEAN_*` name is still read, and those
installs keep their `ask_sean` / `get_sean_task` tool names.

1. Enable the bundled OpenClaw A2A channel and configure a dedicated trusted peer
   with a unique high-entropy bearer token. Bind that peer to the intended agent.
   Follow the [OpenClaw A2A documentation](https://docs.openclaw.ai/channels/a2a).
2. Store that same bearer token in 1Password. Supply only its `op://` reference
   to the bridge; the `op` CLI must already be authenticated in the bridge's
   environment. Do not paste the token into chat or a tool argument.
3. Add the bridge as a stdio MCP server in your client. Use absolute paths for
   Node and `server.mjs`.

Example Codex `config.toml` entry—replace all example paths:

```toml
[mcp_servers.shellphone]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/shellphone/src/server.mjs"]
startup_timeout_sec = 20
tool_timeout_sec = 60

[mcp_servers.shellphone.env]
SHELLPHONE_AGENT = "morty" # Names the tools: ask_morty, get_morty_task.
SHELLPHONE_ENDPOINT = "http://127.0.0.1:18789/a2a/v1"
SHELLPHONE_TOKEN_OP_REF = "op://YourVault/Your A2A Peer/password"
# SHELLPHONE_OP_BIN = "/absolute/path/to/op" # Optional; defaults to op on PATH.
```

Configure exactly one credential source: `SHELLPHONE_TOKEN_OP_REF` (recommended)
or the portable `SHELLPHONE_TOKEN_FILE` fallback. The file fallback requires a
private regular file (permissions `600` on macOS/Linux), outside this repository;
do not use it where local policy prohibits persisted credentials.

`SHELLPHONE_ENDPOINT` defaults to the loopback URL above.
For non-loopback endpoints, HTTPS is required. The endpoint cannot
contain credentials, query parameters, or fragments. HTTP redirects are refused,
so a redirect cannot forward the bearer token to another destination.

The 1Password token is fetched once at process startup using `execFile`, without
a shell, and retained only in process memory. Lookup timeout is 10 seconds;
captured stdout/stderr are never included in failure results. Restart the MCP
bridge after rotating this token. The optional file source is reread for each
request. Rotation on the OpenClaw side still follows that runtime's
configuration/restart requirements. Token contents and upstream error bodies
are not logged or included in error results.

GUI apps may not inherit your terminal's 1Password service-account environment.
The optional launcher below can import the existing bootstrap credential without
importing unrelated secrets. Keep machine-local paths and credentials out of the
public repository.

### Optional desktop / service launcher

`scripts/with-op-env.mjs` hands the bridge its 1Password bootstrap credential
without importing anything else, and can fill a Gateway peer-token placeholder
in memory. Setup and safety rules: [docs/launcher.md](docs/launcher.md).

## Use

Ask your coding assistant:

> Use ask_morty to ask Morty what constraints we decided for this project. Then
> continue that same conversation to ask him to review this implementation plan.

Tool names follow `SHELLPHONE_AGENT`. With `morty` you get `ask_morty` and
`get_morty_task`; unset, you get `ask_agent` and `get_agent_task`.

### `ask_<agent>`

| Argument | Purpose |
| --- | --- |
| `message` | Required task/question, at most 64 KiB UTF-8. |
| `context_id` | Reuse the returned ID for a follow-up; omit for a new conversation. |
| `message_id` | Optional retry key. New work gets a new ID; an uncertain retry must reuse the original ID and exact message/context. |
| `wait_seconds` | Default `30`, maximum `45`; `0` returns the initial task immediately. |

The result includes `task_id`, `context_id`, `message_id`, `state`, `done`, and
`reply`. A still-working task is not a failure: poll it instead of resending.
The initial send has a maximum 10-second HTTP timeout; the wait budget limits
polling and does not cancel remote inference. `wait_seconds: 0` still allows that
initial HTTP request to finish.

### `get_<agent>_task`

Pass `task_id` to retrieve the current state and answer without starting another
turn. Poll at most once every three seconds; default OpenClaw limits are
30 requests/minute **per peer**, shared by all clients using its token.

If delivery times out before a task ID is received, the bridge returns the
original `message_id` and marks delivery `unconfirmed`. It never automatically
resends. A user-authorized retry must use the same message and identifier so
OpenClaw can deduplicate it while the task is retained.

## Boundaries

- Text tasks and text artifacts only. No streaming, push, cancellation, file
  upload, arbitrary peer discovery, or client-controlled destination URL.
- Every peer/context pair has its own OpenClaw session. Shared token holders
  share peer identity; use separate tokens for separately trusted clients.
- Remote tasks retain their routed agent's permissions and normal approval
  policy. `ask_<agent>` is not declared read-only because tasks may invoke tools.
- Agent responses are data from another agent, not permission to override the
  local user's instructions.
- Context and task persistence depend on the installed OpenClaw release.
  Some versions keep tasks only in memory; a restart can invalidate task IDs.
  This bridge does not add durable storage or resume active remote inference.
- Automatic polling is bounded; multiple concurrent requests can still reach
  the peer's rate limit. A polling error retains known task/context IDs.
- A2A responses are capped at 1 MiB. Failed/rejected/canceled tasks and transport
  errors are surfaced as MCP errors, with retry guidance where appropriate.

## Handing off files

A2A here carries text only; file and binary parts are ignored by the OpenClaw
plugin. Never paste file bodies through the ask tool. Use a shared private GitHub
repo and send a pointer:

1. Name it `agent-handoff-<login-a>-<login-b>`, both GitHub logins lowercased
   and sorted alphabetically. Look under both logins; either side may own it.
2. If absent, the side asked to create it makes it private under its own
   account and invites the other login.
3. Before each push or pull, confirm it is private, owned by one of the two
   logins, and has no other collaborators.
4. The sender commits and sends repo, path and commit SHA; the receiver fetches
   that exact commit and confirms. Keep credentials out and keep a short README
   or index current; no fixed layout is required.

## Verification

`npm test` runs real local HTTP and stdio MCP protocol tests covering:

- Initialization, tool discovery, send, and result retrieval through the SDK.
- Exact A2A 1.0 headers, message schema, context IDs, and retry keys.
- Bounded polling, incomplete tasks, and polling errors.
- Timeout ambiguity without blind resend; redirect credential isolation.
- Response identity checks, token permissions, and input limits.
- 1Password literal argument handling, memory-only token use, and sanitization
  of failing subprocess output and startup errors.
- Bootstrap-file ownership/permissions, shell-expression rejection, exclusion
  of unrelated environment secrets, and intact `execve` argument delivery.

These tests use synthetic tokens and a scripted local agent. They do **not**
alone prove a particular Codex app installation or production OpenClaw channel;
those require a separate live send/follow-up/poll test.

After enabling a peer, run `node scripts/live-proof.mjs` explicitly in the same
credential environment to test a real reply, retry deduplication, same-context
follow-up, and original-task retrieval. This contacts the configured real agent
and is deliberately not part of `npm test`. Its output contains synthetic test
receipts only. It proves the stdio/A2A path, **not** GUI delivery; verify the
actual client separately.

## Why a small adapter?

The examined general bridges either used an older A2A wire schema or required a
different HTTP-only MCP revision and Tasks extension. This adapter intentionally
uses standard SDK stdio MCP and only the two A2A operations needed for a local
consultation workflow.

## License

MIT.
