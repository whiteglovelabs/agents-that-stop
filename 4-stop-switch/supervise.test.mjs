import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { alive, folder, kill, soon } from '../testing.mjs';

const file = (name) => fileURLToPath(new URL(name, import.meta.url));
const stop = (...args) => spawnSync(process.execPath, [file('./stop.mjs'), ...args], { encoding: 'utf8', timeout: 10_000, windowsHide: true });

// An agent that ignores a polite request to end, with a child of its own. It writes both ids to a file.
const STUBBORN = `
  process.on('SIGTERM', () => {});
  const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  require('node:fs').writeFileSync(process.argv[1], process.pid + ' ' + c.pid);
  setInterval(() => {}, 1000)`;

function supervise(t, dir, minutes, ...command) {
  const child = spawn(process.execPath, [file('./supervise.mjs'), join(dir, 'STOP'), String(minutes), '--', process.execPath, ...command], { stdio: 'ignore', windowsHide: true });
  t.after(() => child.kill('SIGKILL'));
  return child;
}
async function pidsOf(t, path) {
  assert.ok(await soon(() => existsSync(path) && /^\d+ \d+$/.test(readFileSync(path, 'utf8'))));
  const pids = readFileSync(path, 'utf8').split(' ').map(Number);
  t.after(() => { if (!t.passed) pids.forEach(kill); });
  return pids;
}

test('the switch ends the agent and its child, and nothing starts until it is off', async (t) => {
  const dir = folder(t), pids = join(dir, 'pids');
  const running = supervise(t, dir, 1, '-e', STUBBORN, pids);
  const [agent, child] = await pidsOf(t, pids);
  assert.ok(alive(agent) && alive(child));

  assert.match(stop(join(dir, 'STOP'), 'on', 'too many calls').stdout, /on: too many calls/);
  assert.ok(await soon(() => running.exitCode === 3));
  assert.ok(await soon(() => !alive(agent) && !alive(child)));

  const refused = supervise(t, dir, 1, '-e', 'require("node:fs").writeFileSync(process.argv[1], "")', join(dir, 'ran'));
  assert.ok(await soon(() => refused.exitCode === 3));
  assert.ok(!existsSync(join(dir, 'ran')));

  assert.match(stop(join(dir, 'STOP'), 'off').stdout, /off/);
  const again = supervise(t, dir, 1, '-e', 'process.exit(5)');
  assert.ok(await soon(() => again.exitCode === 5));
});

test('a supervisor that is told to end takes its agent along', { skip: process.platform === 'win32' && 'Windows ends a process without telling it' }, async (t) => {
  await Promise.all(['SIGHUP', 'SIGINT', 'SIGQUIT', 'SIGTERM'].map(async (signal) => {
    const dir = folder(t), pids = join(dir, 'pids');
    const running = supervise(t, dir, 1, '-e', STUBBORN, pids);
    const both = await pidsOf(t, pids);
    running.kill(signal);
    assert.ok(await soon(() => !both.some(alive)), signal);
  }));
});

test('a switch in a folder that does not exist is on, and a time no timer can hold is refused', async (t) => {
  const dir = folder(t), lost = join(dir, 'mistyped');
  const refused = supervise(t, lost, 1, '-e', '');
  const tooLong = supervise(t, dir, 40_000, '-e', '');
  assert.ok(await soon(() => refused.exitCode === 3 && tooLong.exitCode === 2));
  assert.match(stop(join(lost, 'STOP'), 'status').stdout, /^on: the folder/);
  assert.equal(stop(join(lost, 'STOP'), 'on', 'x').status, 1);
});

test('an agent that runs too long is ended with its child', async (t) => {
  const dir = folder(t), pids = join(dir, 'pids');
  const running = supervise(t, dir, 0.05, '-e', STUBBORN, pids);
  const both = await pidsOf(t, pids);
  assert.ok(await soon(() => running.exitCode === 4));
  assert.ok(await soon(() => !both.some(alive)));
});
