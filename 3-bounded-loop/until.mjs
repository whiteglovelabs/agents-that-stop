// A loop that cannot be written without a bound and a pause.
import { setTimeout as sleep } from 'node:timers/promises';

const positive = (n) => Number.isFinite(n) && n > 0;

/** Calls `check(n, signal)` until it gives something truthy, `tries` run out or `deadlineMs` passes. A throw from `check` goes to the caller. */
export async function until(check, { tries, everyMs, deadlineMs, backoff = 1, maxMs = Infinity } = {}) {
  if (!Number.isInteger(tries) || tries < 1) throw new TypeError('until: tries is required, a whole number above 0');
  if (!positive(everyMs) || !positive(deadlineMs)) throw new TypeError('until: everyMs and deadlineMs are required, numbers above 0');
  if (!(Number.isFinite(backoff) && backoff >= 1) || !(maxMs > 0)) throw new TypeError('until: backoff is at least 1, maxMs above 0');
  if (deadlineMs > 2 ** 31 - 1) throw new TypeError('until: deadlineMs is at most 2147483647, the longest a timer can hold');
  const end = Date.now() + deadlineMs;
  const stop = new AbortController();
  let timer;
  // A check that hangs loses this race, so the deadline holds for it too.
  const deadline = new Promise((resolve) => { timer = setTimeout(() => { resolve(stop); stop.abort(); }, deadlineMs); });
  try {
    for (let n = 1, pause = Math.min(everyMs, maxMs); ; n++, pause = Math.min(pause * backoff, maxMs)) {
      const value = await Promise.race([check(n, stop.signal), deadline]);
      if (value === stop) return { ok: false, why: 'deadline', tries: n };
      if (value) return { ok: true, value, tries: n };
      if (n === tries) return { ok: false, why: 'tries', tries: n };
      if (Date.now() + pause >= end) return { ok: false, why: 'deadline', tries: n };
      await sleep(pause);
    }
  } finally { clearTimeout(timer); }
}
