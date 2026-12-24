// A watcher that ends with the session that wanted it, one per thing watched.
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { LONGEST } from '../1-bounded-child/bounded.mjs';

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

/** A lock is its holder's process id and the time it must be gone by. The time matters when the id has been given to another process. */
const held = (lock) => { const [pid, until] = lock.split(' ').map(Number); return Date.now() < until && alive(pid); };

/** Takes the lock, or gives false while a living process holds it. */
function take(file, me) {
  const mine = `${file}.${process.pid}`;
  for (let i = 0; i < 5; i++) {
    // Written first and linked after, so nobody reads a lock that is still empty; a link fails when the name exists.
    writeFileSync(mine, me);
    try { linkSync(mine, file); return true; } catch (e) { if (e.code !== 'EEXIST') throw e; } finally { rmSync(mine, { force: true }); }
    const holder = read(file);
    if (holder === null) continue;
    if (held(holder)) return false;
    // Its holder is dead. Of two that see this, one rename wins; a new lock moved by mistake goes back.
    try { renameSync(file, mine); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    if (read(mine) !== holder) { renameSync(mine, file); return false; }
  }
  return false;
}

// One folder per user: on Linux all users share the temporary folder.
const DIR = join(tmpdir(), process.getuid ? `watchers-${process.getuid()}` : 'watchers');

/** Polls until its owner ends or it is too old. Resolves with the reason it ended. */
export async function watch({ name, ownerPid, everyMs, maxMs, poll, dir = DIR }) {
  if (!name || !Number.isInteger(ownerPid) || ownerPid < 1 || typeof poll !== 'function') throw new TypeError('watch: name, ownerPid and poll are required');
  if (![everyMs, maxMs].every((n) => Number.isFinite(n) && n > 0)) throw new TypeError('watch: everyMs and maxMs are required, numbers above 0');
  if (everyMs > LONGEST) throw new TypeError(`watch: everyMs is at most ${LONGEST}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = join(dir, `${encodeURIComponent(name)}.lock`);
  const end = Date.now() + maxMs;
  // A minute more than its age limit, for a last poll that is still running.
  const me = `${process.pid} ${end + everyMs + 60_000} ${Math.random()}`;
  if (!take(lock, me)) return 'already watched';
  try {
    while (alive(ownerPid)) {
      // The cap also covers an owner id that the system has given to another process.
      if (Date.now() >= end) return 'too old';
      // Three that take over a dead lock in the same instant can leave two holders. The one whose lock was replaced leaves here.
      if ((read(lock) ?? me) !== me) return 'already watched';
      try { await poll(); } catch (e) { console.error(`${name}: ${e.message}`); }
      await sleep(Math.max(1, Math.min(everyMs, end - Date.now())));
    }
    return 'owner ended';
  } finally { if (read(lock) === me) rmSync(lock, { force: true }); }
}
