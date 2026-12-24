// A child process with a deadline that ends its whole tree.
// Node's own `timeout` ends only the child it started. What that child started lives on.
import { spawn, spawnSync } from 'node:child_process';

const windows = process.platform === 'win32';
/** The longest wait a timer can hold, about 24 days. Node turns a longer one into 1 ms. */
export const LONGEST = 2 ** 31 - 1;
/** The signals that end a process politely, with the exit code of each. A closed terminal sends SIGHUP. */
export const SIGNALS = { SIGHUP: 129, SIGINT: 130, SIGQUIT: 131, SIGTERM: 143, ...(windows && { SIGBREAK: 149 }) };

// Windows has no process group to end, only a note on each process of who started it. The note outlives the parent, and the parent's id
// is given out again, so `taskkill /T` can miss a tree whose root has gone, and can end a stranger's. Here a child counts only when it is
// younger than its parent. A root that has gone is looked under and never ended: its id may already be someone else's.
const walk = (pid, since, gone) => `
  $ErrorActionPreference = 'Stop'
  $below = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate | Group-Object ParentProcessId -AsHashTable -AsString
  $queue = New-Object Collections.Queue
  $queue.Enqueue(@(${pid}, [DateTimeOffset]::FromUnixTimeMilliseconds(${since - 1000}).LocalDateTime))
  $ended = @{}
  while ($queue.Count) {
    $id, $born = $queue.Dequeue()
    if ($ended["$id"]) { continue }
    $ended["$id"] = $true
    foreach ($p in $below["$id"]) { if ($p.CreationDate -ge $born) { $queue.Enqueue(@($p.ProcessId, $p.CreationDate)) } }
    if ($id -ne ${gone ? pid : 0}) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
  }
  exit 0`;

/** Ends `child` and everything below it. `since` is the time just before it was started. Off Windows it must lead its own process group (the `detached` option of spawn). */
export function killTree(child, since) {
  if (!child.pid) return;
  if (!windows) {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH' && e.code !== 'EPERM') throw e; }
    return;
  }
  const gone = child.exitCode !== null || child.signalCode !== null;
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', walk(child.pid, since, gone)], { windowsHide: true, timeout: 30_000 });
  if (r.status !== 0 && !gone) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10_000 });
}

// If this process ends first, what it still runs ends with it.
const live = new Map();
process.on('exit', () => { for (const [child, since] of live) killTree(child, since); });
let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  for (const [signal, code] of Object.entries(SIGNALS)) process.once(signal, () => process.exit(code));
}

/** Runs a command. Settles at the deadline, or a few seconds after it while the tree is ended, whatever the command or its children do. */
export function run(cmd, args = [], { timeoutMs, ...options } = {}) {
  if (!(timeoutMs > 0 && timeoutMs <= LONGEST)) throw new TypeError(`run: timeoutMs is required, above 0 and at most ${LONGEST}`);
  listen();
  return new Promise((resolve, reject) => {
    const since = Date.now();
    const child = spawn(cmd, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !windows });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    live.set(child, since);
    let timer = setTimeout(() => {
      timedOut = true;
      killTree(child, since);
      child.stdout.destroy();
      child.stderr.destroy();
      // A child this account may not end (one under sudo) never closes. The caller gets its answer all the same.
      timer = setTimeout(() => { child.unref(); done(null, null); }, 1000);
    }, timeoutMs);
    const done = (code, signal) => { clearTimeout(timer); live.delete(child); resolve({ code, signal, timedOut, stdout, stderr }); };
    child.on('error', (e) => { clearTimeout(timer); live.delete(child); reject(e); });
    // `close`, not `exit`: a grandchild can hold the pipes long after the child has gone.
    child.on('close', (code, signal) => {
      // What was left in the background goes too. On Windows it stays: looking for it takes a second, too long for every call.
      if (!windows) killTree(child, since);
      done(code, signal);
    });
  });
}
