import { test } from 'node:test';
import assert from 'node:assert/strict';
import { until } from './until.mjs';

const LIMITS = { tries: 5, everyMs: 10, deadlineMs: 5000 };

test('it ends when the check holds', async () => {
  assert.deepEqual(await until((n) => n === 3 && 'done', LIMITS), { ok: true, value: 'done', tries: 3 });
});

test('it ends when the tries run out', async () => {
  let calls = 0;
  assert.deepEqual(await until(() => { calls++; }, LIMITS), { ok: false, why: 'tries', tries: 5 });
  assert.equal(calls, 5);
});

test('it ends before a pause that would pass the deadline', async () => {
  const began = Date.now();
  assert.deepEqual(await until(() => false, { tries: 9, everyMs: 60_000, deadlineMs: 1000 }), { ok: false, why: 'deadline', tries: 1 });
  assert.ok(Date.now() - began < 900);
});

test('a check that hangs ends at the deadline and is told so', async () => {
  let told = false;
  const r = await until((_, signal) => new Promise(() => signal.addEventListener('abort', () => { told = true; })), { ...LIMITS, deadlineMs: 100 });
  assert.deepEqual([r.why, told], ['deadline', true]);
});

test('the pause grows, up to its cap', async () => {
  const at = [];
  await until(() => { at.push(Date.now()); }, { tries: 4, everyMs: 50, backoff: 4, maxMs: 200, deadlineMs: 10_000 });
  const gaps = at.slice(1).map((x, i) => x - at[i]);
  assert.ok(gaps[0] >= 45 && gaps[1] >= 195 && gaps[2] >= 195 && gaps[2] < 700, String(gaps));
});

test('a throw goes to the caller', async () => {
  await assert.rejects(until(() => { throw new Error('no'); }, LIMITS), /no/);
});

test('no bound or no pause, no loop', async () => {
  for (const left of ['tries', 'everyMs', 'deadlineMs']) await assert.rejects(until(() => true, { ...LIMITS, [left]: undefined }), TypeError);
  await assert.rejects(until(() => true, { ...LIMITS, everyMs: 0 }), TypeError);
  await assert.rejects(until(() => true, { ...LIMITS, tries: Infinity }), TypeError);
  await assert.rejects(until(() => true, { ...LIMITS, deadlineMs: 2 ** 31 }), TypeError);
});
