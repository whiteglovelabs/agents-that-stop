// The watcher as a command.
// node watcher.mjs <name> <owner pid> <every seconds> <max minutes> <command> [arguments]
import { run } from '../1-bounded-child/bounded.mjs';
import { watch } from './watch.mjs';

const [name, owner, seconds, minutes, command, ...args] = process.argv.slice(2);
const everyMs = Number(seconds) * 1000;

async function poll() {
  const r = await run(command, args, { timeoutMs: Math.max(everyMs, 1000) });
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  if (r.timedOut) throw new Error('the command took too long and was ended');
  if (r.code !== 0) throw new Error(`the command failed (${r.signal ?? r.code})`);
}

try {
  if (!command) throw new TypeError('no command');
  console.error(`${name}: ${await watch({ name, ownerPid: Number(owner), everyMs, maxMs: Number(minutes) * 60_000, poll })}`);
} catch (e) {
  if (!(e instanceof TypeError)) throw e;
  console.error(`${e.message}\nusage: watcher.mjs <name> <owner pid> <every seconds> <max minutes> <command> [arguments]`);
  process.exitCode = 2;
}
