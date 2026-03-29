/**
 * Tmux orchestration rail (script-backed).
 *
 * Delegates tmux mechanics to a dedicated transport so the public tool surface
 * stays policy-light and can swap to a future control-mode backend without
 * changing callers.
 */

import * as path from "node:path";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import { Type, type Static } from "@sinclair/typebox";
import {
  createScriptedTmuxTransport,
  extractWatchLock,
  outputText,
} from "./tmux-transport";

const TMUX_SCRIPT = path.resolve(__dirname, "../bin/pi-tmux");

function isTmuxAvailable(): boolean {
  return !!process.env.TMUX;
}

const tmuxLaunchIntentParams = Type.Union([
  Type.Object({
    kind: Type.Literal("shell"),
  }),
  Type.Object({
    kind: Type.Literal("command"),
    argv: Type.Array(
      Type.String({
        description: "Command argument. The first item is the executable.",
      }),
      {
        description: "Structured argv for the command to run.",
        minItems: 1,
      },
    ),
  }),
]);
export type TmuxLaunchIntentInput = Static<typeof tmuxLaunchIntentParams>;

const tmuxLaunchParams = Type.Object({
  name: Type.String({
    description: "Lock name for the spawned tmux pane",
  }),
  cwd: Type.String({
    description: "Working directory for the new tmux pane",
  }),
  intent: tmuxLaunchIntentParams,
});
export type TmuxLaunchInput = Static<typeof tmuxLaunchParams>;

type TmuxCaptureDetails = {
  code: number;
  args: string[];
  watchLock?: string;
  ansi?: boolean;
  lineCount?: number;
};

function renderTmuxCaptureSummary(result: any): string {
  const details = result.details as TmuxCaptureDetails | undefined;
  const lineCount =
    details?.lineCount ??
    (result.content[0]?.type === "text"
      ? result.content[0].text.split("\n").length
      : 0);
  const parts = [`Captured ${String(lineCount)} line${lineCount === 1 ? "" : "s"}`];

  if (details?.ansi === true) {
    parts.push("ANSI preserved");
  }

  if (details?.watchLock) {
    parts.push(`watch lock: ${details.watchLock}`);
  }

  return parts.join(" · ");
}

const tmuxBashParams = Type.Object({
  name: Type.String({
    description: "Lock name for the spawned tmux pane",
  }),
  command: Type.String({
    description: "Command to execute in the tmux pane",
  }),
});
export type TmuxBashInput = Static<typeof tmuxBashParams>;

const tmuxInspectParams = Type.Object({
  name: Type.String({
    description: "Lock name or pane id (e.g., worker or %12)",
  }),
});
export type TmuxInspectInput = Static<typeof tmuxInspectParams>;

const tmuxFocusTargetParams = Type.Union([
  Type.Object({
    kind: Type.Literal("pane"),
    name: Type.String({ description: "Lock name or pane id to focus" }),
  }),
  Type.Object({
    kind: Type.Literal("window"),
    name: Type.String({
      description: "Lock name or pane id whose window should be focused",
    }),
  }),
]);
export type TmuxFocusTargetInput = Static<typeof tmuxFocusTargetParams>;

const tmuxFocusParams = Type.Object({
  target: tmuxFocusTargetParams,
});
export type TmuxFocusInput = Static<typeof tmuxFocusParams>;

const tmuxCaptureParams = Type.Object({
  name: Type.String({
    description: "Lock name or pane id (e.g., worker or %12)",
  }),
  lines: Type.Optional(
    Type.Number({ description: "Number of lines to capture (default: 500)" }),
  ),
  ansi: Type.Optional(
    Type.Boolean({
      description:
        "Preserve ANSI escape sequences from the tmux pane and render them in Pi.",
    }),
  ),
  watch: Type.Optional(
    Type.String({
      description:
        "Regex pattern — sets up a semaphore_wait lock that releases when the pattern appears in new pane output.",
    }),
  ),
});
export type TmuxCaptureInput = Static<typeof tmuxCaptureParams>;

const tmuxSendParams = Type.Object({
  name: Type.String({ description: "Lock name or pane id" }),
  text: Type.String({
    description:
      "Text or keys to send (e.g., 'ls -la', 'Enter', 'C-c' for Ctrl+C)",
  }),
  enter: Type.Optional(
    Type.Boolean({
      description: "Whether to press Enter after sending text (default: true)",
    }),
  ),
});
export type TmuxSendInput = Static<typeof tmuxSendParams>;

const tmuxWatchParams = Type.Object({
  name: Type.String({ description: "Lock name or pane id" }),
  pattern: Type.String({
    description:
      "Bounded regex pattern to watch for in recent pane output before returning the semaphore lock",
  }),
});
export type TmuxWatchInput = Static<typeof tmuxWatchParams>;

const tmuxKillParams = Type.Object({
  name: Type.String({ description: "Lock name or pane id" }),
});
export type TmuxKillInput = Static<typeof tmuxKillParams>;

const tmuxCloseParams = tmuxKillParams;
export type TmuxCloseInput = Static<typeof tmuxCloseParams>;

const tmuxCodingAgentParams = Type.Object({
  name: Type.String({
    description: "Lock name for the coding agent",
  }),
  folder: Type.String({
    description: "Working directory for the pi instance (e.g., '../hppr')",
  }),
  piArgs: Type.Optional(
    Type.String({
      description:
        "Additional pi CLI arguments. To launch a codex agent, use '--provider openai-codex --model gpt-5.3-codex'. For thinking mode, use '--thinking high'.",
    }),
  ),
  contextAlertPercent: Type.Optional(
    Type.Number({
      description:
        "Context usage percentage (1-100) at which to release a <name>:context lock. " +
        "Use semaphore_wait with the context lock name to be notified when the agent's context is filling up.",
    }),
  ),
});
export type TmuxCodingAgentInput = Static<typeof tmuxCodingAgentParams>;

export default function (pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    if (!isTmuxAvailable()) {
      ctx.ui.notify(
        "tmux extension: Not running in tmux session (TMUX env not set)",
        "warning",
      );
    }
  });

  const tmux = createScriptedTmuxTransport(pi, TMUX_SCRIPT);

  pi.registerTool({
    name: "tmux-launch",
    label: "Tmux Launch",
    description:
      "Preferred entry point for supervised work. Launch a shell or structured command argv in a tmux pane with an explicit lock name and working directory.",
    parameters: tmuxLaunchParams,
    async execute(_toolCallId, params, signal, _onUpdate, _ctx) {
      const args = ["launch", params.name, params.cwd, params.intent.kind];
      if (params.intent.kind === "command") {
        args.push(...params.intent.argv);
      }

      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: { code: result.code, args },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args },
      };
    },
  });

  pi.registerTool({
    name: "tmux-focus",
    label: "Tmux Focus",
    description:
      "Focus a pane or its containing window by lock name or pane id using an explicit safe target kind.",
    parameters: tmuxFocusParams,
    async execute(_toolCallId, params, signal) {
      const args = ["focus", params.target.kind, params.target.name];
      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: { code: result.code, args },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args },
      };
    },
  });

  pi.registerTool({
    name: "tmux-bash",
    label: "Tmux Bash",
    description:
      "Create a new tmux pane with the given lock name and execute a command. Use ONLY for long-running processes (servers, watch commands, builds >30s). Prefer tmux-launch for structured supervised work.",
    parameters: tmuxBashParams,
    async execute(_toolCallId, params, signal) {
      const args = params.command
        ? ["bash", params.name, params.command]
        : ["bash", params.name];
      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text: text }],
          details: { code: result.code, args },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args },
      };
    },
  });

  pi.registerTool({
    name: "tmux-inspect",
    label: "Tmux Inspect",
    description:
      "Inspect a pane by lock name or pane id and return observable state, including lifecycle/completion state, for safe targeting.",
    parameters: tmuxInspectParams,
    async execute(_toolCallId, params, signal) {
      const args = ["inspect", params.name];
      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: { code: result.code, args },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args },
      };
    },
  });

  pi.registerTool<typeof tmuxCaptureParams, TmuxCaptureDetails>({
    name: "tmux-capture",
    label: "Tmux Capture",
    description:
      "Capture output from a tmux pane by lock name or pane id. Set ansi=true to preserve escape sequences and render styled output in Pi.",
    parameters: tmuxCaptureParams,
    async execute(_toolCallId, params, signal) {
      const args = [
        "capture",
        ...(params.ansi === true ? ["--ansi"] : []),
        params.name,
        String(params.lines ?? 500),
      ];
      const result = await tmux.run(args, signal);
      let text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: {
            code: result.code,
            args,
            watchLock: undefined,
            ansi: params.ansi === true,
          },
          isError: true,
        };
      }

      let watchLock: string | undefined;
      if (params.watch) {
        const watchArgs = ["watch", params.name, params.watch];
        const watchResult = await tmux.run(watchArgs, signal);
        const watchText = watchResult.stdout.trim();

        if (watchResult.code !== 0) {
          text += `\n\n⚠️ Watch setup failed: ${outputText(watchResult.stdout, watchResult.stderr)}`;
        } else {
          watchLock = extractWatchLock(watchText);
          text += `\n\n${watchText}`;
        }
      }

      const details = { code: result.code, args, watchLock };
      return {
        content: [{ type: "text", text }],
        details: {
          ...details,
          ansi: params.ansi === true,
          lineCount: text.split("\n").length,
        },
      };
    },
    renderCall(args, theme) {
      let text = theme.fg("toolTitle", theme.bold("tmux capture "));
      text += theme.fg("accent", args.name);
      text += theme.fg("dim", ` (${String(args.lines ?? 500)} lines)`);
      if (args.ansi === true) {
        text += theme.fg("success", " [ansi]");
      }
      if (args.watch) {
        text += theme.fg("warning", " [watch]");
      }
      return new Text(text, 0, 0);
    },
    renderResult(result, options, theme) {
      if (options.isPartial) {
        return new Text(theme.fg("warning", "Capturing..."), 0, 0);
      }

      const content = result.content[0];
      if (content?.type !== "text") {
        return new Text(theme.fg("error", "No content"), 0, 0);
      }

      if (options.expanded) {
        return new Text(content.text, 0, 0);
      }

      const details = result.details as TmuxCaptureDetails | undefined;
      if (details?.ansi === true) {
        const allLines = content.text.split("\n");
        const previewLines = allLines.slice(0, 8);
        const remainingLineCount = Math.max(0, allLines.length - previewLines.length);
        const preview =
          remainingLineCount > 0
            ? `${previewLines.join("\n")}\n${theme.fg("dim", `... ${String(remainingLineCount)} more lines`)}`
            : previewLines.join("\n");
        return new Text(preview, 0, 0);
      }

      const summary = renderTmuxCaptureSummary(result);
      const colorKey = ((result.details as TmuxCaptureDetails | undefined)?.code ?? 0) !== 0 ? "error" : "success";
      return new Text(theme.fg(colorKey, summary), 0, 0);
    },
  });

  pi.registerTool({
    name: "tmux-send",
    label: "Tmux Send",
    description:
      "Send text or keys to a tmux pane by lock name or pane id. For workflows that wait on completion, pair with semaphore_wait on the same lock name.",
    parameters: tmuxSendParams,
    async execute(_toolCallId, params, signal) {
      const args = [
        "send",
        params.name,
        ...(params.enter === false ? ["--no-enter"] : []),
        params.text,
      ];
      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: { code: result.code, args },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args },
      };
    },
  });

  pi.registerTool({
    name: "tmux-watch",
    label: "Tmux Watch",
    description:
      "Watch a pane or lock name for a bounded output pattern and return the semaphore lock to wait on.",
    parameters: tmuxWatchParams,
    async execute(_toolCallId, params, signal) {
      const args = ["watch", params.name, params.pattern];
      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);
      const watchLock = extractWatchLock(text);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: { code: result.code, args, watchLock },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args, watchLock },
      };
    },
  });

  pi.registerTool({
    name: "tmux-close",
    label: "Tmux Close",
    description:
      "Close a tmux pane by lock name or pane id, cleaning lock and transient watch state even if it already exited.",
    parameters: tmuxCloseParams,
    async execute(_toolCallId, params, signal) {
      const args = ["close", params.name];
      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: { code: result.code, args },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args },
      };
    },
  });

  pi.registerTool({
    name: "tmux-kill",
    label: "Tmux Kill",
    description: "Force-kill a tmux pane by lock name or pane id and clean up lifecycle state.",
    parameters: tmuxKillParams,
    async execute(_toolCallId, params, signal) {
      const args = ["kill", params.name];
      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: { code: result.code, args },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args },
      };
    },
  });

  pi.registerTool({
    name: "tmux-coding-agent",
    label: "Tmux Coding Agent",
    description:
      "Spawn a pi coding agent in a tmux pane using the given lock name and folder. " +
      "Send work via tmux-send('<name>'), wait for completion via semaphore_wait('<name>').",
    parameters: tmuxCodingAgentParams,
    async execute(_toolCallId, params, signal) {
      const args = ["coding-agent", params.name, params.folder];
      if (params.contextAlertPercent !== undefined) {
        args.push("--context-alert", String(params.contextAlertPercent));
      }
      if (params.piArgs) {
        args.push(params.piArgs);
      }

      const result = await tmux.run(args, signal);
      const text = outputText(result.stdout, result.stderr);

      if (result.code !== 0) {
        return {
          content: [{ type: "text", text }],
          details: { code: result.code, args },
          isError: true,
        };
      }

      return {
        content: [{ type: "text", text }],
        details: { code: result.code, args },
      };
    },
  });

  pi.registerCommand("tmux-list", {
    description: "List active tmux panes",
    handler: async (_args, ctx) => {
      const result = await tmux.run(["list"]);
      const text = outputText(result.stdout, result.stderr);
      ctx.ui.notify(text, result.code === 0 ? "info" : "error");
    },
  });
}
