/**
 * Tmux transport helpers.
 *
 * This module owns the low-level execution path that talks to the
 * script-backed bin/pi-tmux helper. The extension layer should depend on this
 * transport interface rather than on shell details so a future control-mode
 * backend can swap in without changing the public rail surface.
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

export interface TmuxRunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface TmuxTransport {
  run(args: string[], signal?: AbortSignal): Promise<TmuxRunResult>;
}

export function createScriptedTmuxTransport(
  pi: ExtensionAPI,
  scriptPath: string,
): TmuxTransport {
  return {
    run(args: string[], signal?: AbortSignal): Promise<TmuxRunResult> {
      return pi.exec("bash", [scriptPath, ...args], { signal });
    },
  };
}

export function outputText(stdout: string, stderr: string): string {
  const text = stdout.trim() || stderr.trim();
  return text.length > 0 ? text : "(no output)";
}

export function extractWatchLock(text: string): string | undefined {
  return text.match(/lock '([^']+)'/)?.[1];
}
