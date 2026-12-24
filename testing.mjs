// Shared by the tests: is a process alive, and waiting with a bound.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { until } from './3-bounded-loop/until.mjs';

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** Ends a process by its id: only one a test has just seen, since an old id may be someone else's by now. */
export const kill = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };
/** True when `check` holds within `ms`. */
export const soon = async (check, ms = 10_000) => (await until(check, { tries: Math.ceil(ms / 50), everyMs: 50, deadlineMs: ms })).ok;
export function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agents-that-stop-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}
