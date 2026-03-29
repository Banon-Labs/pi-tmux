# Agent Instructions

This file supplements `/home/choza/projects/AGENTS.md`; the workspace-root policy remains binding.

## Repo-specific notes

- After any code change, run `npx tsc --noEmit`.
- Keep TypeScript strict and prefer named exports in new utility modules.
- Keep extension logic in `extensions/` and shell behavior in `bin/pi-tmux`.
- Use script-backed tmux operations and keep a named `TmuxTransport` seam between the extension surface and the shell helper.
- Preserve non-interactive shell behavior in scripts and hooks.

## Ralph hygiene

- Treat `.ralphi/config.yaml`, `.ralphi/prd.json`, and `.ralphi/progress.txt` as the reviewable Ralph setup/state.
- Ignore only ephemeral Ralph runtime files such as `.ralphi/.last-branch` and `.ralphi/runtime-state.json`.
- Keep `tasks/` for scratch/generated PRD material only; the canonical PRD lives in `.ralphi/prd.json`.
- Do not add a local git-push requirement here; follow the workspace-root Beads/Dolt policy instead.
