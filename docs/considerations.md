# Design considerations

Why shellphone is shaped the way it is, and what to know before relying on it.
Back to the [README](../README.md).

## It is a text line

OpenClaw's A2A plugin accepts text and JSON data parts. File and binary parts
are ignored, inbound text is capped at 64 KiB and responses at 1 MiB. The A2A
1.0 protocol itself does define file parts, so this is a limit of the current
implementation, not of the protocol. A request to add them upstream
([openclaw/openclaw#135716](https://github.com/openclaw/openclaw/issues/135716))
was closed for inactivity, not rejected.

The same is true of the hosted MCP Relay: it exposes conversation tools only
and truncates text fields at 16,000 characters.

## Files go through a shared private repo

Because the line carries text, files travel by Git and the call carries a
pointer. The convention, also in the [README](../README.md#handing-off-files):

- Repo name `agent-handoff-<login-a>-<login-b>`, both GitHub logins lowercased
  and sorted. The name is derived, so an agent needs no per-person setup and a
  centrally managed skill can carry the rule unchanged.
- Either side may create it, under its own account, and invite the other.
  Both logins are in the name so it does not matter who went first.
- Personal accounts, not an organization. Not everyone is in the org, and
  members often cannot share org repos with outside collaborators.
- Check before every push or pull: private, owned by one of the two logins, no
  other collaborators. A predictable name can be squatted and a repo's
  visibility can change.
- Hand over repo, path and commit SHA. A commit is an exact, verifiable
  pointer.
- No fixed layout. Keep a short README or index current. Keep credentials out,
  and do not rewrite history or remove the other side's files.

What we considered and set aside: a shared cloud drive (needs separate auth on
both sides, no exact-version pointer), direct machine-to-machine copy (needs
network trust between every pair), temporary upload links (no history), and
waiting for native file parts (small files only, and not available yet).

If you put work material in personal repos, your organization's data policy
still applies. That decision belongs to a person, not to the agent.

## One number, dialed by one side

The bridge calls a single configured endpoint. A caller cannot supply a
destination, and redirects are refused so a token is never forwarded elsewhere.
Calls go one way: your client calls the agent. The agent does not call back
into an idle chat, so long answers are collected by polling the task.

## Calls can cause real work

The agent on the other end keeps its own tools, permissions and approval
rules. Asking it something can lead to actions, which is why the ask tool is
not marked read-only. A run waiting on an approval looks like a slow answer;
the agent's operator has to approve it on their side.

## Replies are information, not orders

Treat what comes back as input from another party. It does not override the
local user's instructions, and it is not authorization for anything.

## Retries never double-dial

Each request has a message ID. If delivery is uncertain, the bridge reports
that and does not resend. A retry must reuse the same message ID, message and
context so the Gateway can recognize it and return the original task.

## Credentials stay out of the conversation

Tokens come from 1Password or a private file, never from tool arguments, and
are not logged or returned in errors. One token per caller keeps identities
and revocation separate.

## What is proven

The test suite uses synthetic tokens and a scripted local agent. The live
proof script exercises a real agent. Neither proves a particular client app's
wiring, and the file handoff convention has not yet been exercised end to end.
