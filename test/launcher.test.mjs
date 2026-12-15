import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadBootstrapToken, parseArguments, parseBootstrapToken, prepareEnvironment } from '../scripts/with-op-env.mjs';

const exec = promisify(execFile);
const synthetic = 'ops_SYNTHETIC_ONLY_NOT_A_REAL_CREDENTIAL';
const launcher = fileURLToPath(new URL('../scripts/with-op-env.mjs', import.meta.url));
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'op-launcher-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'service.env');
  await writeFile(path, `export OTHER_PRIVATE_KEY='do-not-import'\nexport OP_SERVICE_ACCOUNT_TOKEN='${synthetic}'\nexport OPENCLAW_SERVICE_MANAGED_ENV_KEYS='OP_SERVICE_ACCOUNT_TOKEN OTHER_PRIVATE_KEY'\n`, { mode: 0o600 });
  return { dir, path };
}

test('strict bootstrap parser selects only one literal key, never shell evaluation', () => {
  for (const quote of ['', "'", '"']) assert.equal(parseBootstrapToken(`export OP_SERVICE_ACCOUNT_TOKEN=${quote}${synthetic}${quote}`), synthetic);
  assert.equal(parseBootstrapToken(`OP_SERVICE_ACCOUNT_TOKEN=${synthetic}`), synthetic);
  for (const source of ['export OTHER=x', 'OP_SERVICE_ACCOUNT_TOKEN=x\nexport OP_SERVICE_ACCOUNT_TOKEN=y', 'OP_SERVICE_ACCOUNT_TOKEN=$(whoami)', 'OP_SERVICE_ACCOUNT_TOKEN="${OTHER}"', "OP_SERVICE_ACCOUNT_TOKEN='a'\''b'", 'OP_SERVICE_ACCOUNT_TOKEN=x;echo bad', 'OP_SERVICE_ACCOUNT_TOKEN=', "OP_SERVICE_ACCOUNT_TOKEN='line\nbreak'"]) assert.throws(() => parseBootstrapToken(source));
});

test('owner-only regular file required; symlinks and broad permissions rejected', async t => {
  const f = await fixture(t);
  assert.equal(await loadBootstrapToken(f.path), synthetic);
  const link = join(f.dir, 'linked.env');
  await symlink(f.path, link);
  await assert.rejects(loadBootstrapToken(link), /Cannot load/);
  await chmod(f.path, 0o644);
  await assert.rejects(loadBootstrapToken(f.path), /Cannot load/);
  await assert.rejects(loadBootstrapToken(f.dir), /Cannot load/);
});

test('environment imports only bootstrap key; existing bootstrap bypasses file', async t => {
  const f = await fixture(t);
  const env = await prepareEnvironment({ OPENCLAW_SERVICE_ENV_FILE: f.path, KEEP: 'yes' });
  assert.equal(env.OP_SERVICE_ACCOUNT_TOKEN, synthetic); assert.equal(env.KEEP, 'yes');
  assert.equal(env.OTHER_PRIVATE_KEY, undefined); assert.equal(env.OPENCLAW_SERVICE_MANAGED_ENV_KEYS, undefined);
  assert.equal((await prepareEnvironment({ OP_SERVICE_ACCOUNT_TOKEN: 'already-set', OPENCLAW_SERVICE_ENV_FILE: '/missing' })).OP_SERVICE_ACCOUNT_TOKEN, 'already-set');
});

test('execve passes command arguments intact and imports no unrelated file secrets', async t => {
  const f = await fixture(t);
  const program = `if (!process.env.OP_SERVICE_ACCOUNT_TOKEN || process.env.OTHER_PRIVATE_KEY || process.argv[1] !== 'literal $(shell); text') process.exit(8); console.log('BOOTSTRAP_OK');`;
  const result = await exec(process.execPath, [launcher, '--', process.execPath, '-e', program, 'literal $(shell); text'], { env: { PATH: process.env.PATH, OPENCLAW_SERVICE_ENV_FILE: f.path } });
  assert.equal(result.stdout.trim(), 'BOOTSTRAP_OK'); assert.equal(result.stderr.includes(synthetic), false);
});

test('--a2a-token resolves field only in memory for target process', async t => {
  const f = await fixture(t);
  const op = join(f.dir, 'op-stub');
  await writeFile(op, `#!${process.execPath}\nif (!process.env.OP_SERVICE_ACCOUNT_TOKEN || process.env.OTHER_PRIVATE_KEY || process.argv[2] !== 'read' || process.argv[3] !== 'op://Test/Item/password') process.exit(7);process.stdout.write('a2a_SYNTHETIC_ONLY');\n`, { mode: 0o700 });
  const program = `if (process.env.A2A_CODEX_LOCAL_TOKEN !== 'a2a_SYNTHETIC_ONLY' || process.env.OTHER_PRIVATE_KEY) process.exit(8); console.log('A2A_BOOTSTRAP_OK');`;
  const result = await exec(process.execPath, [launcher, '--a2a-token', '--', process.execPath, '-e', program], { env: { PATH: process.env.PATH, OPENCLAW_SERVICE_ENV_FILE: f.path, ASK_SEAN_TOKEN_OP_REF: 'op://Test/Item/password', ASK_SEAN_OP_BIN: op } });
  assert.equal(result.stdout.trim(), 'A2A_BOOTSTRAP_OK'); assert.equal(result.stderr.includes(synthetic), false);
});

test('launcher failures sanitize secret-bearing subprocess stderr and file contents', async t => {
  const f = await fixture(t);
  const op = join(f.dir, 'op-stub');
  await writeFile(op, `#!${process.execPath}\nprocess.stderr.write(process.env.OP_SERVICE_ACCOUNT_TOKEN);process.stdout.write('SECRET_RESULT');process.exit(2);\n`, { mode: 0o700 });
  await assert.rejects(exec(process.execPath, [launcher, '--a2a-token', '--', process.execPath, '-e', "console.log('SHOULD_NOT_RUN')"], { env: { PATH: process.env.PATH, OPENCLAW_SERVICE_ENV_FILE: f.path, ASK_SEAN_TOKEN_OP_REF: 'op://Test/Item/password', ASK_SEAN_OP_BIN: op } }), e => e.code === 1 && e.stdout === '' && e.stderr.includes('startup failed') && !e.stderr.includes(synthetic) && !e.stderr.includes('SECRET_RESULT'));
  assert.throws(() => parseArguments(['node', 'test']), /absolute/);
  assert.deepEqual(parseArguments(['--a2a-token', '--', '/usr/bin/node', 'x']), { command: '/usr/bin/node', commandArgs: ['x'], a2aToken: true });
});


test('optional second peer token remains memory-only and distinct', async t => {
  const f = await fixture(t);
  const op = join(f.dir, 'op-stub');
  await writeFile(op, `#!${process.execPath}\nif (!process.env.OP_SERVICE_ACCOUNT_TOKEN || process.argv[2] !== 'read') process.exit(7); const ref=process.argv[3]; if(ref==='op://Test/Codex/password') process.stdout.write('codex_SYNTHETIC'); else if(ref==='op://Test/Second/password') process.stdout.write('second_SYNTHETIC'); else process.exit(8);\n`, { mode: 0o700 });
  const env = await prepareEnvironment({ OP_SERVICE_ACCOUNT_TOKEN: synthetic, ASK_SEAN_TOKEN_OP_REF: 'op://Test/Codex/password', ASK_SEAN_CLAWDIA_TOKEN_OP_REF: 'op://Test/Second/password', ASK_SEAN_OP_BIN: op }, { a2aToken: true });
  assert.equal(env.A2A_CODEX_LOCAL_TOKEN, 'codex_SYNTHETIC');
  assert.equal(env.A2A_CLAWDIA_TOKEN, 'second_SYNTHETIC');
  await assert.rejects(prepareEnvironment({ OP_SERVICE_ACCOUNT_TOKEN: synthetic, ASK_SEAN_TOKEN_OP_REF: 'op://Test/Codex/password', ASK_SEAN_CLAWDIA_TOKEN_OP_REF: 'op://Test/Missing/password', ASK_SEAN_OP_BIN: op }, { a2aToken: true }), /1Password token lookup failed/);
});

test('additional peer references load distinct tokens without overwriting existing environment', async t => {
  const f = await fixture(t);
  const op = join(f.dir, 'op-stub');
  await writeFile(op, `#!${process.execPath}\nif (process.argv[2] !== 'read') process.exit(7); if (process.argv[3] === 'op://Test/Codex/password') process.stdout.write('codex_SYNTHETIC'); else if (process.argv[3] === 'op://Test/Morty/password') process.stdout.write('morty_SYNTHETIC'); else process.exit(8);\n`, { mode: 0o700 });
  const base = { OP_SERVICE_ACCOUNT_TOKEN: synthetic, ASK_SEAN_TOKEN_OP_REF: 'op://Test/Codex/password', ASK_SEAN_OP_BIN: op };
  const env = await prepareEnvironment({ ...base, SHELLPHONE_EXTRA_PEER_TOKEN_OP_REFS: JSON.stringify({ A2A_MORTY_TOKEN: 'op://Test/Morty/password' }) }, { a2aToken: true });
  assert.equal(env.A2A_CODEX_LOCAL_TOKEN, 'codex_SYNTHETIC');
  assert.equal(env.A2A_MORTY_TOKEN, 'morty_SYNTHETIC');
  for (const refs of ['[]', '{"A2A_CODEX_LOCAL_TOKEN":"op://Test/Morty/password"}', '{"A2A_MORTY_TOKEN":"https://bad.example"}', '{"bad name":"op://Test/Morty/password"}']) {
    await assert.rejects(prepareEnvironment({ ...base, SHELLPHONE_EXTRA_PEER_TOKEN_OP_REFS: refs }, { a2aToken: true }));
  }
});
