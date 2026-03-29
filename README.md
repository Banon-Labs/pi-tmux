# pi-tmux

Orchestration rails for [pi](https://github.com/badlogic/pi-mono) to supervise tmux work with explicit lock names and bounded control.

## Requirements

- Must be running inside a tmux session (`TMUX` env var set)
- tmux must be installed
- [pi-semaphore](https://github.com/offline-ant/pi-semaphore) should be installed

## Installation

```bash
pi install git:github.com/offline-ant/pi-tmux
```

Or try without installing:

```bash
pi -e git:github.com/offline-ant/pi-tmux
```

## Tools

| Tool | Description |
|------|-------------|
| `tmux-launch` | Preferred entry point for supervised work. Launch a shell or structured command argv in a new pane with an explicit lock name and working directory. |
| `tmux-bash` | Legacy convenience helper for launching a shell-oriented pane. Prefer `tmux-launch` for new orchestration flows. |
| `tmux-capture` | Capture output from a pane by lock name or pane id; set `ansi: true` to preserve escape sequences and render styled output in Pi |
| `tmux-inspect` | Inspect a pane by lock name or pane id and return observable state, including lifecycle/completion state, for safe targeting |
| `tmux-focus` | Focus a pane or its containing window by lock name or pane id |
| `tmux-send` | Send text or keys to a pane by lock name or pane id; for coordinated workflows, pair with `semaphore_wait` on the same lock name (unless the command launches a nested pi, then wait on the inner lock) |
| `tmux-watch` | Watch a pane or lock name for a bounded regex pattern and return the semaphore lock to wait on |
| `tmux-close` | Close a pane by lock name or pane id, cleaning lock and transient watch state even if it already exited |
| `tmux-kill` | Force-kill a pane by lock name or pane id and clean up lifecycle state |
| `tmux-coding-agent` | Spawn a pi coding agent in a pane and return startup output |

## Lock + Pane Mapping

`tmux-launch` creates a lock in `/tmp/pi-semaphores/<name>`.

- The lock file content is the tmux pane id (for example `%42`)
- Control tools resolve `<name> -> pane id` and target that pane
- When the launched command exits, the lock is removed and `idle:<name>` is written
- `tmux-inspect` reports `lifecycle_state: running|completed` so supervisors can detect completion explicitly
- `tmux-close` is idempotent and cleans up stale lock/watch state even when the pane already exited

This allows any agent in the same tmux server to control panes it did not spawn, as long as it knows the lock name.

## Focus targets

`tmux-focus` intentionally supports only two target kinds:

- `pane` uses `tmux select-pane` on the resolved pane.
- `window` uses `tmux select-window` on the resolved pane's window.

## Launch intents

`tmux-launch` keeps the launch surface structured:

- `shell` intent starts an interactive shell in the target directory
- `command` intent accepts an argv list, with the executable as the first item

## Policy boundary

- This package intentionally exposes an orchestration rail, not a full tmux API.
- Low-level tmux mechanics stay in `extensions/tmux-transport.ts` and `bin/pi-tmux`, which keeps the public tool surface policy-light and leaves room for a future control-mode-backed transport without changing external behavior.
- Raw tmux command strings and passthrough mode are intentionally not exposed through `tmux-launch`.

## Example

1. Start: `tmux-launch` with name `worker`, cwd `../project`, intent `command`, argv `npm run dev`
2. Watch: `tmux-watch` with name `worker` and pattern `ready`
3. Capture: `tmux-capture` with name `worker`
4. ANSI capture: `tmux-capture` with name `worker` and `ansi: true`
5. Send keys: `tmux-send` with name `worker` and text `C-c`
6. Close: `tmux-close` with name `worker`
7. Force cleanup if needed: `tmux-kill` with name `worker`

Spawn a coding agent:

1. `tmux-coding-agent` with name `reviewer`, folder `../project`
2. `tmux-send` with name `reviewer` and text `analyze lint failures`
3. `semaphore_wait` with name `reviewer`

## Safety Policy

This extension blocks `git restore` when invoked through:
- built-in `bash`
- `tmux-bash`
- `tmux-send`

Blocked calls are denied before execution. Other work might be in progress; ask the user to resolve the issue if necessary.

## Commands

- `/tmux-list` lists active tmux panes
- `/supervise <task>` spawns a supervised coding agent workflow: writes a task file to `./dev/scratch/<id>/task.md`, then turns the current agent into a supervisor that spawns a 'main' agent to do the work. The supervisor keeps the main agent on track, enforces the >78% context handoff rule, and ensures **architectural quality over speed** — nudging the main agent to investigate properly and build well-structured solutions rather than rushing to quick fixes. The main agent is unaware it has a supervisor.

## License

MIT
