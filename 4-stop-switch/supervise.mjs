// A stop switch outside the agent: a file that a supervisor reads, never the agent.
// node supervise.mjs <switch file> <max minutes> -- <command> [arguments]
// Exit: the command's own code, or 1 when a signal ended it; 3 stopped by the switch; 4 out of time; 127 not found.
import { spawn } from 'node:child_process';
import { killTree, LONGEST, SIGNALS } from '../1-bounded-child/bounded.mjs';
import { stopped } from './switch.mjs';

const [file, minutes, dashes, command, ...args] = process.argv.slice(2);
const maxMs = Number(minutes) * 60_000;
if (dashes !== '--' || !command || !(maxMs > 0 && maxMs <= LONGEST)) {
  console.error('usage: supervise.mjs <switch file> <max minutes, up to 35000> -- <command> [arguments]');
  process.exit(2);
}

const already = stopped(file);
if (already) { console.error(`not started: ${already}`); process.exit(3); }

const windows = process.platform === 'win32';
const since = Date.now();
const agent = spawn(command, args, { stdio: 'inherit', windowsHide: true, detached: !windows });
const end = (code, why) => { if (why) console.error(`stopped: ${why}`); killTree(agent, since); process.exit(code); };
setInterval(() => { const why = stopped(file); if (why) end(3, why); }, 1000);
setTimeout(() => end(4, `ran for ${minutes} minutes`), maxMs);
for (const [signal, code] of Object.entries(SIGNALS)) process.on(signal, () => end(code));
agent.on('error', (e) => { console.error(e.message); process.exit(127); });
agent.on('exit', (code) => { if (!windows) killTree(agent, since); process.exit(code ?? 1); });
