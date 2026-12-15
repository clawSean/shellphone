# Configuration

Everything shellphone reads, on both ends of the line. Back to the
[README](../README.md). All values below are examples; keep real tokens,
vault names and private hostnames out of tracked files.

## Bridge settings (the calling side)

Set these in the MCP server's environment.

| Setting | Required | Default | Purpose |
| --- | --- | --- | --- |
| `SHELLPHONE_AGENT` | no | `agent` | Names the tools: `ask_<agent>` and `get_<agent>_task`. Letters, numbers, underscores; 32 characters at most. |
| `SHELLPHONE_ENDPOINT` | no | `http://127.0.0.1:18789/a2a/v1` | The agent's A2A JSON-RPC URL. HTTPS unless loopback. No credentials, query or fragment. Redirects are refused. |
| `SHELLPHONE_TOKEN_OP_REF` | one of two | none | 1Password `op://` reference to the peer bearer token. Read once at startup, held in memory. |
| `SHELLPHONE_TOKEN_FILE` | one of two | none | Path to a private (`600`) file holding the token. Reread on every request. |
| `SHELLPHONE_OP_BIN` | no | `op` on `PATH` | Absolute path to the 1Password CLI. |
| `SHELLPHONE_PEER_TOKEN_ENV` | no | `A2A_CODEX_LOCAL_TOKEN` | Launcher only: which Gateway placeholder `--a2a-token` fills. |
| `SHELLPHONE_EXTRA_PEER_TOKEN_OP_REFS` | no | none | Launcher only: JSON object mapping additional Gateway placeholder names to 1Password `op://` refs. Names must be uppercase environment variables and cannot overwrite existing ones. |

Configure exactly one token source. Restart the bridge after rotating a
1Password token.

### Older installs

This repo used to be `ask-sean-a2a`. Every setting is still read under its
`ASK_SEAN_` name, and an install that sets only those names keeps the tool
names `ask_sean` and `get_sean_task`. A `SHELLPHONE_` value wins when both are
set. To move an install over, rename the settings and set `SHELLPHONE_AGENT`.

## Client examples

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.shellphone]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/shellphone/src/server.mjs"]
startup_timeout_sec = 20
tool_timeout_sec = 60

[mcp_servers.shellphone.env]
SHELLPHONE_AGENT = "morty"
SHELLPHONE_ENDPOINT = "https://agent.example.com/a2a/v1"
SHELLPHONE_TOKEN_OP_REF = "op://YourVault/Your A2A Peer/password"
```

Claude Code and other clients that take a JSON MCP entry:

```json
{
  "mcpServers": {
    "shellphone": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/shellphone/src/server.mjs"],
      "env": {
        "SHELLPHONE_AGENT": "morty",
        "SHELLPHONE_ENDPOINT": "https://agent.example.com/a2a/v1",
        "SHELLPHONE_TOKEN_FILE": "/absolute/path/outside/the/repo/peer.token"
      }
    }
  }
}
```

Set `tool_timeout_sec` (or your client's equivalent) above the 45-second
maximum wait so a slow answer is not cut off by the client.

## Gateway settings (the answering side)

The OpenClaw Gateway needs the bundled A2A channel enabled and one peer per
caller. Full reference: [OpenClaw A2A](https://docs.openclaw.ai/channels/a2a).

```json5
{
  channels: {
    a2a: {
      enabled: true,
      advertisedUrl: "https://agent.example.com",
      peers: {
        "codex-local": { token: "${A2A_CODEX_LOCAL_TOKEN}" },
      },
    },
  },
}
```

- Give every caller its own peer and its own high-entropy token. Callers that
  share a token share an identity and a rate limit (30 requests a minute by
  default).
- A peer that only calls in needs `token` and nothing else. `url` and
  `outboundToken` are for the Gateway calling out.
- Route a peer to a specific agent with a normal agent binding that uses the
  peer name as the direct-peer ID.
- Token changes need the Gateway's environment updated and a restart. That is
  the Gateway owner's call, not something this bridge does.

## Checking a new install

1. `npm test` passes offline with synthetic tokens.
2. `node scripts/live-proof.mjs`, run in the bridge's real environment, places
   one real call and checks the reply, retry deduplication, a same-conversation
   follow-up and task retrieval.
3. Ask from the actual client app. Step 2 does not prove the GUI is wired up.
