# Agents that stop

One day in December we found 160 leftover watchers on one computer, all asking GitHub for news. We were using up to 31,000 API calls an hour. Our limit was 15,000, and it had run out four times in five hours.

Two days later the same computer had 56 git commands that had timed out and were still there, 168 processes in all, with 3 to 7 more every hour. Our coding agents and their hooks had started all of this, and nothing had ended it.

These are the four patterns that came out of it, each with a test. They are small rewrites of what we run ourselves, in plain Node with no packages to install. They work on Windows, macOS and Linux.

```
git clone https://github.com/whiteglovelabs/agents-that-stop
cd agents-that-stop
node --test
```

It needs Node 22 or later and takes about ten seconds. The tests start real processes and end them.

## 1. A child process has a deadline and ends with everything it started

A `git fetch` that hangs has a helper process below it. The timeout in Node ends `git` and leaves the helper running. The first test in `1-bounded-child` shows that happening.

```js
import { run } from './1-bounded-child/bounded.mjs';

const r = await run('git', ['fetch'], { timeoutMs: 60_000 });
if (r.timedOut) console.error('git took over a minute and was ended');
```

There is no default deadline. Leave it out and `run` throws.

## 2. A watcher ends when the session that wanted it ends

Our 160 watchers were four watchers, started again and again. Each new session started its own, and none of them noticed when that session was gone.

This one looks at its owner before every poll, and a second watcher of the same thing leaves at once.

```
node 2-watcher/watcher.mjs builds <owner process id> 60 480 gh run list --limit 5
```

It polls every 60 seconds, for 480 minutes at most. The owner is the process of the session itself. When an agent runs the command, the shell it uses is usually gone a second later, so that shell is the wrong owner. To watch for as long as a terminal is open, give the id of its shell: `$$` in bash and zsh, `$PID` in PowerShell, `$(cat /proc/$$/winpid)` in Git Bash.

## 3. Every loop has a bound and a pause

"Wait until the build is green" never ends if the build never turns green.

```js
import { until } from './3-bounded-loop/until.mjs';

const r = await until(buildIsGreen, { tries: 20, everyMs: 15_000, deadlineMs: 600_000 });
if (!r.ok) console.error(`gave up after ${r.tries} tries (${r.why})`);
```

All three limits are required. A check that hangs also ends at the deadline.

## 4. The stop switch is outside the agent

An agent that has gone wrong is a poor judge of whether to stop. Here a supervisor starts the agent, looks at a file every second, and ends the agent with everything below it when the file appears.

```
node 4-stop-switch/supervise.mjs ../STOP 120 -- claude -p "fix the failing test"
node 4-stop-switch/stop.mjs ../STOP on "too many API calls"
```

While the switch is on, nothing new starts. `stop.mjs ../STOP off` turns it off. A switch that cannot be read counts as on, and so does one whose folder does not exist. The 120 is the most minutes the agent may run. In real use, keep the file in a folder the agent's account cannot write to.

## What these do not do

- A process that moves to its own process group escapes on macOS and Linux. For agents you do not trust, use a container.
- A supervisor or script that is itself killed by force (`kill -9`) cannot take its children along.
- On Windows, a command that ends in time can leave something in the background, and it stays. Looking for it takes about a second, too long for every call.
- On Windows, the search follows each process to its parent. When a process in the middle has already gone, what it started is not found.
- On Windows, `npm` and other commands that are `.cmd` files need `cmd /c` before them.
- They prevent new leftovers. To find and end the ones you already have, use the commands in [our article](https://www.whiteglovelabs.ai/insights/stop-agents-leaving-processes-running?utm_source=github&utm_medium=repository&utm_campaign=marketing-21), or try [claude-load](https://github.com/Gerrux/claude-load), a pane in Claude Code for Windows, macOS and Linux, or [cc-reaper](https://github.com/theQuert/cc-reaper) for macOS and Linux, which cleans up when a Claude Code session ends. We tried claude-load 1.2.0 on Windows with three leftovers we had made. It listed the one of 270 MB and neither of the two idle ones of 60 MB. By its code, it lists developer tools started in a git repository, from 150 MB or 0.3% of the processor. Our watchers were the small kind.

## Who made this

[WhiteGlove Labs](https://www.whiteglovelabs.ai/services/managed-agentops?utm_source=github&utm_medium=repository&utm_campaign=marketing-21) in Ottawa. Our own business runs on AI agents. If one of these fails on your computer, please open an issue.

MIT licence.
