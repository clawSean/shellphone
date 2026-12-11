# Desktop and service launcher

Optional 1Password bootstrap for GUI apps and services. Back to the [README](../README.md).

On macOS/Linux, `scripts/with-op-env.mjs` imports **only**
`OP_SERVICE_ACCOUNT_TOKEN` from a trusted existing service environment file when
that key is not already set. The file must be a non-symlink regular file owned
by the current user, with no group/other permission bits. Set
`OPENCLAW_SERVICE_ENV_FILE` explicitly, or use the conventional OpenClaw path
`~/.openclaw/service-env/ai.openclaw.gateway.env`.

Only a single literal `export OP_SERVICE_ACCOUNT_TOKEN='value'` assignment
(also double-quoted or unquoted) is accepted. It does not source the file,
evaluate shell expressions, or import any other key. The launcher replaces
itself with the target process using `execve`, preserving normal process/signal
ownership and argument boundaries. The target command must be an absolute path.

To bootstrap the MCP server, change its `args` to:

```toml
args = [
  "/absolute/path/to/shellphone/scripts/with-op-env.mjs",
  "--",
  "/absolute/path/to/node",
  "/absolute/path/to/shellphone/src/server.mjs"
]
```

For an explicitly authorized Gateway or CLI configuration using the
`${A2A_CODEX_LOCAL_TOKEN}` placeholder, `--a2a-token` additionally reads
`SHELLPHONE_TOKEN_OP_REF` through 1Password and sets that environment variable
**in memory only**, before executing the command. Set
`SHELLPHONE_PEER_TOKEN_ENV` to fill a differently named placeholder:

```sh
/absolute/path/to/node /absolute/path/to/shellphone/scripts/with-op-env.mjs \
  --a2a-token -- /absolute/path/to/command original arguments
```

This helper does not create the 1Password item, modify LaunchAgents, change live
config, install wrappers, or restart any service. Its caller owns those actions
and their authorization. A missing credential or unsafe bootstrap file fails
closed without printing captured secret-bearing error output.
