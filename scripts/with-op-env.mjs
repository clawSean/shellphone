#!/usr/bin/env node
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readOpToken } from '../src/a2a.mjs';
import { setting } from '../src/config.mjs';

const TOKEN_LITERAL = /^[A-Za-z0-9_./+=:-]+$/;
const MAX_ENV_BYTES = 1024 * 1024;
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

// Deliberately not a shell parser: only the generated literal token assignment
// is accepted. Nothing from another variable or a shell expression is evaluated.
export function parseBootstrapToken(source) {
  const matches = source.split(/\r?\n/).filter(line => /^\s*(?:export\s+)?OP_SERVICE_ACCOUNT_TOKEN\s*=/.test(line));
  if (matches.length !== 1) throw new Error('Expected exactly one bootstrap token assignment');
  let value = matches[0].replace(/^\s*(?:export\s+)?OP_SERVICE_ACCOUNT_TOKEN\s*=\s*/, '').trim();
  if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) value = value.slice(1, -1);
  if (!TOKEN_LITERAL.test(value)) throw new Error('Bootstrap token must be a nonempty literal');
  return value;
}

export async function loadBootstrapToken(filename) {
  if (typeof process.getuid !== 'function' || !constants.O_NOFOLLOW) throw new Error('Private env bootstrap requires POSIX ownership and no-follow support');
  let handle;
  try {
    handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
    const info = await handle.stat();
    if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) || info.size > MAX_ENV_BYTES) throw new Error('Unsafe bootstrap env file');
    const bytes = Buffer.alloc(MAX_ENV_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > MAX_ENV_BYTES) throw new Error('Bootstrap env file too large');
    return parseBootstrapToken(bytes.subarray(0, length).toString('utf8'));
  } catch {
    // Filesystem errors may include private paths; never print source or errors.
    throw new Error('Cannot load bootstrap token from private owner-only env file');
  } finally {
    await handle?.close();
  }
}

export async function prepareEnvironment(inputEnv, { a2aToken = false, defaultEnvFile = join(homedir(), '.openclaw/service-env/ai.openclaw.gateway.env') } = {}) {
  const env = { ...inputEnv };
  if (!env.OP_SERVICE_ACCOUNT_TOKEN) env.OP_SERVICE_ACCOUNT_TOKEN = await loadBootstrapToken(env.OPENCLAW_SERVICE_ENV_FILE || defaultEnvFile);
  if (a2aToken) {
    const opBin = setting(env, 'OP_BIN') || 'op';
    // Which Gateway placeholder receives the peer token. The default matches the original install.
    const target = env.SHELLPHONE_PEER_TOKEN_ENV || 'A2A_CODEX_LOCAL_TOKEN';
    if (!ENV_NAME.test(target)) throw new Error('Invalid peer token variable name');
    env[target] = await readOpToken(setting(env, 'TOKEN_OP_REF'), opBin, env);
    // Optional second peer kept for the original two-peer install.
    if (env.ASK_SEAN_CLAWDIA_TOKEN_OP_REF) env.A2A_CLAWDIA_TOKEN = await readOpToken(env.ASK_SEAN_CLAWDIA_TOKEN_OP_REF, opBin, env);
    if (env.SHELLPHONE_EXTRA_PEER_TOKEN_OP_REFS) {
      const refs = JSON.parse(env.SHELLPHONE_EXTRA_PEER_TOKEN_OP_REFS);
      if (!refs || Array.isArray(refs) || typeof refs !== 'object') throw new Error('Invalid extra peer token references');
      for (const [name, ref] of Object.entries(refs)) {
        if (!ENV_NAME.test(name) || name in env || typeof ref !== 'string' || !ref.startsWith('op://')) throw new Error('Invalid extra peer token reference');
        env[name] = await readOpToken(ref, opBin, env);
      }
    }
  }
  return env;
}

export function parseArguments(args) {
  let a2aToken = false;
  if (args[0] === '--a2a-token') { a2aToken = true; args = args.slice(1); }
  if (args[0] === '--') args = args.slice(1);
  const [command, ...commandArgs] = args;
  if (!command || !isAbsolute(command)) throw new Error('An absolute command path is required');
  return { command, commandArgs, a2aToken };
}

async function main() {
  try {
    const { command, commandArgs, a2aToken } = parseArguments(process.argv.slice(2));
    if (typeof process.execve !== 'function') throw new Error('Node execve unavailable');
    const env = await prepareEnvironment(process.env, { a2aToken });
    process.execve(command, [command, ...commandArgs], env);
  } catch {
    console.error('with-op-env: startup failed. Check absolute command, private bootstrap environment, and 1Password configuration.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main();
