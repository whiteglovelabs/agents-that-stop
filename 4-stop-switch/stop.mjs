// The switch itself. node stop.mjs <switch file> on "<reason>" | off | status
import { rmSync, writeFileSync } from 'node:fs';
import { stopped } from './switch.mjs';

const [file, act, ...reason] = process.argv.slice(2);
if (!file || !['on', 'off', 'status'].includes(act)) { console.error('usage: stop.mjs <switch file> on "<reason>" | off | status'); process.exit(2); }
try {
  if (act === 'on') writeFileSync(file, `${reason.join(' ') || 'no reason given'}\n`);
  if (act === 'off') rmSync(file, { force: true });
} catch (e) { console.error(`the switch was not changed: ${e.message}`); process.exitCode = 1; }
const why = stopped(file);
console.log(why ? `on: ${why}` : 'off');
