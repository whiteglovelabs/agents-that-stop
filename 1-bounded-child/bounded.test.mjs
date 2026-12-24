import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { killTree, run } from './bounded.mjs';
import { alive, folder, kill, soon } from '../testing.mjs';

const windows = process.platform === 'win32';

// A child that starts a grandchild, which writes its own id and never ends. `then` is what the child does next.
// On Windows, Node ties an ordinary child to its own life, which git, bash and most programs do not; `detached` there gives the common case.
const tree = (path, then = '') => ['-e', `
  const g = require('node:child_process').spawn(process.execPath, ['-e', 'require("node:fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)', process.argv[1]],
    { stdio: 'inherit', windowsHide: true, detached: process.platform === 'win32' });
  ${then}`, path];
async function grandchild(t, path) {
  assert.ok(await soon(() => existsSync(path) && readFileSync(path, 'utf8') !== ''));
  const pid = Number(readFileSync(path, 'utf8'));
  t.after(() => { if (!t.passed) kill(pid); });
  return pid;
}

test('the fault: the timeout of spawnSync leaves the grandchild running', async (t) => {
  const path = join(folder(t), 'pid');
  const r = spawnSync(process.execPath, tree(path), { timeout: 1500, stdio: 'ignore', windowsHide: true });
  assert.equal(r.error?.code, 'ETIMEDOUT');
  const pid = await grandchild(t, path);
  assert.ok(alive(pid));
  kill(pid);
});

test('at the deadline the child and the grandchild are both ended', async (t) => {
  const path = join(folder(t), 'pid');
  const r = await run(process.execPath, tree(path), { timeoutMs: 1500 });
  const pid = await grandchild(t, path);
  assert.ok(r.timedOut, JSON.stringify(r));
  assert.ok(await soon(() => !alive(pid)));
});

test('a child that has already left does not save its grandchild', async (t) => {
  const path = join(folder(t), 'pid');
  const r = await run(process.execPath, tree(path, 'g.unref(); setTimeout(() => process.exit(0), 300)'), { timeoutMs: 2000 });
  const pid = await grandchild(t, path);
  assert.ok(r.timedOut, JSON.stringify(r));
  assert.ok(await soon(() => !alive(pid)));
});

test('Windows: a process older than its supposed parent is not its child', { skip: !windows }, async (t) => {
  const path = join(folder(t), 'pid');
  const since = Date.now();
  const child = spawn(process.execPath, tree(path), { stdio: 'ignore', windowsHide: true });
  t.after(() => child.kill('SIGKILL'));
  const pid = await grandchild(t, path);
  killTree(child, Date.now() + 60_000);
  assert.ok(await soon(() => child.signalCode !== null || child.exitCode !== null));
  assert.ok(alive(pid));
  killTree(child, since);
  assert.ok(await soon(() => !alive(pid)));
});

test('an ordinary command gives its output and its code', async () => {
  const r = await run(process.execPath, ['-e', 'console.log("hi"); process.exitCode = 7'], { timeoutMs: 10_000 });
  assert.deepEqual([r.stdout.trim(), r.code, r.timedOut], ['hi', 7, false]);
});

test('no deadline, no run', () => {
  assert.throws(() => run(process.execPath, ['-v']), TypeError);
  for (const timeoutMs of [Infinity, NaN, 0, 2 ** 31]) assert.throws(() => run(process.execPath, ['-v'], { timeoutMs }), TypeError);
});

test('a process that is told to end takes its running child along', { skip: windows && 'Windows ends a process without telling it' }, async (t) => {
  const dir = folder(t);
  await Promise.all(['SIGHUP', 'SIGINT', 'SIGQUIT', 'SIGTERM'].map(async (signal) => {
    const path = join(dir, signal);
    const caller = spawn(process.execPath, ['--input-type=module', '-e', `
      import { run } from ${JSON.stringify(new URL('./bounded.mjs', import.meta.url).href)};
      await run(process.execPath, ${JSON.stringify(tree(path))}, { timeoutMs: 60_000 });`], { stdio: 'ignore' });
    t.after(() => caller.kill('SIGKILL'));
    const pid = await grandchild(t, path);
    caller.kill(signal);
    assert.ok(await soon(() => !alive(pid)), signal);
  }));
});

test('an answer comes even when the child cannot be ended', { skip: windows && 'it stands in for a refused signal' }, async (t) => {
  const real = process.kill;
  let child;
  t.mock.method(process, 'kill', (pid, signal) => {
    if (pid < 0) { child = -pid; throw Object.assign(new Error('refused'), { code: 'EPERM' }); }
    return real.call(process, pid, signal);
  });
  const r = await run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeoutMs: 300 });
  kill(child);
  assert.ok(r.timedOut);
});
