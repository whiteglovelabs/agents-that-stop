import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { watch } from './watch.mjs';
import { folder, soon } from '../testing.mjs';

const WATCHER = fileURLToPath(new URL('./watcher.mjs', import.meta.url));
const start = (t, args, env = {}) => {
  const child = spawn(process.execPath, args, { stdio: 'ignore', windowsHide: true, env: { ...process.env, ...env } });
  t.after(() => child.kill('SIGKILL'));
  return child;
};
const deadPid = () => spawnSync(process.execPath, ['-e', ''], { windowsHide: true, timeout: 10_000 }).pid;
const base = (dir, more) => ({ name: 'builds', ownerPid: process.pid, everyMs: 20, maxMs: 10_000, poll: () => {}, dir, ...more });

test('when the session ends, its watcher ends by itself', async (t) => {
  const dir = folder(t);
  const session = start(t, ['-e', 'setInterval(() => {}, 1000)']);
  const watcher = start(t, [WATCHER, 'builds', String(session.pid), '0.2', '1', process.execPath, '-e', ''], { TEMP: dir, TMP: dir, TMPDIR: dir });
  const lock = join(dir, process.getuid ? `watchers-${process.getuid()}` : 'watchers', 'builds.lock');
  assert.ok(await soon(() => existsSync(lock)));
  assert.equal(watcher.exitCode, null);
  session.kill('SIGKILL');
  assert.ok(await soon(() => watcher.exitCode === 0));
  assert.ok(!existsSync(lock));
});

test('a second watcher of the same thing leaves at once', async (t) => {
  const dir = folder(t);
  let polls = 0;
  const first = watch(base(dir, { maxMs: 400, poll: () => { polls++; } }));
  assert.equal(await watch(base(dir, { poll: () => assert.fail('it polled') })), 'already watched');
  assert.equal(await watch(base(dir, { name: 'other/thing', maxMs: 30 })), 'too old');
  assert.equal(await first, 'too old');
  assert.ok(polls > 1);
});

test('a lock whose holder is dead is taken over, and nothing stays behind', async (t) => {
  const dir = folder(t);
  const later = Date.now() + 60_000;
  // The second holder is alive but past its time: its id now belongs to another process.
  for (const lock of [`${deadPid()} ${later}`, `${process.pid} ${Date.now() - 1}`]) {
    writeFileSync(join(dir, 'builds.lock'), lock);
    assert.equal(await watch(base(dir, { maxMs: 30 })), 'too old');
    assert.deepEqual(readdirSync(dir), []);
  }
});

test('a watcher whose lock went to another leaves, and leaves that lock alone', async (t) => {
  const dir = folder(t), lock = join(dir, 'builds.lock');
  assert.equal(await watch(base(dir, { poll: () => writeFileSync(lock, 'another') })), 'already watched');
  assert.ok(existsSync(lock));
});

test('a long pause does not pass the age limit', async (t) => {
  const began = Date.now();
  assert.equal(await watch(base(folder(t), { everyMs: 60_000, maxMs: 100 })), 'too old');
  assert.ok(Date.now() - began < 5000);
});

test('the command says what went wrong, through a linked folder too', (t) => {
  const dir = folder(t), link = join(dir, 'link');
  symlinkSync(dirname(WATCHER), link, 'junction');
  const env = { ...process.env, TEMP: dir, TMP: dir, TMPDIR: dir };
  const cli = (...args) => spawnSync(process.execPath, [join(link, 'watcher.mjs'), ...args], { encoding: 'utf8', env, timeout: 20_000, windowsHide: true });
  const failed = cli('builds', String(process.pid), '1', '0.001', process.execPath, '-e', 'console.error("not logged in"); process.exitCode = 4');
  assert.match(failed.stderr, /not logged in[^]*the command failed \(4\)[^]*too old/);
  const wrong = cli('builds');
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /usage/);
});

test('a poll that fails does not end the watcher', async (t) => {
  let polls = 0;
  t.mock.method(console, 'error', () => {});
  assert.equal(await watch(base(folder(t), { maxMs: 200, poll: () => { polls++; throw new Error('offline'); } })), 'too old');
  assert.ok(polls > 1);
});

test('an owner that is already gone is never polled for', async (t) => {
  assert.equal(await watch(base(folder(t), { ownerPid: deadPid(), poll: () => assert.fail('it polled') })), 'owner ended');
});

test('no owner or no age limit, no watcher', async (t) => {
  await assert.rejects(watch(base(folder(t), { ownerPid: undefined })), TypeError);
  await assert.rejects(watch(base(folder(t), { maxMs: undefined })), TypeError);
  await assert.rejects(watch(base(folder(t), { everyMs: 2 ** 31 })), TypeError);
});
