---
name: use-herdr-zcode
description: Operate the herdr-zcode executor in a terminal, an assigned Herdr TUI pane or tab, or herdr-core, including Tether-supervised sessions and Rendezvous Room collaboration. Use for authorized ZCode executor launches, task delivery, status, interaction handling, cancellation, and session recovery.
---

# Use herdr-zcode

Use ZCode as an executor. Choose a Codex, Claude, or Gemini agent to coordinate the work and a different agent from that same set to evaluate the result and evidence independently.

Include the task scope in the assignment. Tell ZCode and its native children to request any additional executors from the coordinator and to leave wrapper launches and terminal/pane allocation to that coordinator. The parent executor collects the native children's results and reports on the assignment.

## Start or resume an interactive session

Resolve the intended `herdr-zcode` executable (normally `"$HOME/.local/bin/herdr-zcode"`) and check its `--version --json` when the installed build is uncertain. `herdr-zcode --check-desktop --json` checks Desktop compatibility offline.

- Primary workflow (`herdr-core`, `hc 0.1.20+`, calibrated against `hc 0.1.23`; live certification recorded separately): follow the sections below.
- Isolated execution and projected credentials (`--auth-file`, `--consume-auth-file`, `--catalog-file`, `prepare-isolated`): read [herdr-core and isolated execution](references/herdr-core.md).
- Legacy `herdr 0.9.5` TUI panes (`HERDR_ENV=1`): read [legacy herdr-tui](references/herdr-tui.md).

When `--runtime` is omitted, `herdr-zcode` selects `core` automatically inside `herdr-core` (`HC_TERMINAL_ID` set and non-blank, with `HERDR_ENV` not equal to `1`) and `tui` otherwise. Pass `--runtime core` explicitly in automation and supervisor commands so runtime selection stays unambiguous; `--runtime auto` is rejected. Switching an omitted-`--runtime` call inside `herdr-core` from legacy `tui` to `core` writes OSC 7501 frames to stdout even without a TTY, fails `--non-interactive` startup when an explicit reasoning effort is unconfirmed, keeps startup `auth`/`quota`/`rate_limit` blocks observable for up to 5 seconds (unless interrupted), and skips session shutdown RPCs on `SIGHUP`/`SIGTERM`. Callers inside `herdr-core` that capture raw stdout or require legacy TUI teardown semantics must pass `--runtime tui` explicitly.

Use the assigned working directory when starting from an ordinary terminal.

```sh
herdr-zcode --cwd "$project_dir"
```

ZCode selects the session model and effort. Read the model and `reasoning:` value from `Selected:`. Report any missing value as unconfirmed. Record the session ID and verify input readiness before submitting work.

To resume, use the observed session ID and its original working directory. After a Herdr server restart or forced termination, check the previous wrapper and app-server before deciding whether to resume.

```sh
herdr-zcode --cwd "$project_dir" --resume "$zcode_session"
```

For a long interactive assignment, pass `--prompt-file "$task_file"` at startup or use one bracketed paste in a running TUI. Use an absolute `task_file` path for both forms. Ordinary piped input submits one turn per line.

## Work in herdr-core (primary)

These examples target `hc 0.1.20+` (calibrated against `hc 0.1.23`; live certification recorded separately). Set `executor` to the absolute path of the installed `herdr-zcode` (normally `"$HOME/.local/bin/herdr-zcode"`) and `project_dir` to the task directory.

### Start with the Desktop login

Run as the signed-in ZCode Desktop user to start an interactive Core session and attach when a human or operator interacts directly:

```sh
hc run --bg --json --cwd "$project_dir" -- "$executor" --runtime core --cwd "$project_dir"
hc attach "$terminal"
```

Use the returned terminal address as `terminal`. Check `Selected:` and wait for ZCode's input prompt before sending work. Use `/exit` when finished.

### Launch from an external supervisor

External supervisors such as `tether` scrub inherited caller variables (`AQUARIUM_CONTEXT`, `HERDR_PANE_ID`, `HERDR_TAB_ID`, `HERDR_WORKSPACE_ID`) before launching `hc`, isolate ownership with `--no-parent --no-notify` and an explicit label such as `--label owner=tether`, and drive the terminal without `hc attach`:

```sh
hc run --bg --json --cwd "$project_dir" --no-parent --no-notify --label owner=tether -- \
  "$executor" --runtime core --non-interactive --cwd "$project_dir"
```

Add `--outlive-parent` only when the executor must keep running after its parent terminal's program ends (by default in `hc 0.1.23`, child terminals end with their parent). Omit `--no-parent` when coordinating direct child helpers with `hc wait --children any|all`.

`--runtime core` reports status strictly by writing OSC 7501 frames (`\x1b]7501;state=<idle|working|done|blocked|error>[:kind=<auth|quota|rate_limit|permission|question>]\x07`) to stdout after flushing redacted output. It never invokes `hc` or mutates terminal metadata, and `herdr-zcode` strips all `HC_*` and `HERDR_*` variables from its child `ZCode app-server`, so `hc` labels such as `owner=tether` remain intact throughout the terminal's lifetime. Add `--non-interactive` when the supervisor needs pre-ready startup failures (`blocked:kind=auth|quota|rate_limit` or `error`) emitted over OSC 7501 instead of an unreported non-zero exit.

### Check readiness and send turns

Inspect readiness, send turns, and inspect output with `hc`:

```sh
hc get --json "$terminal"
hc read --lines 30 "$terminal"
hc send --json --wait "$terminal" "$task"
```

- **Startup readiness**: Wait for `reported: true`, `status.state: idle`, and `turn: 0` in `hc get --json "$terminal"`, and read `Selected:` and `ZCode session:` from `hc read --lines 30 "$terminal"`.
- **Multi-turn `hc send` state rules**: Turn `0` starts from `idle`, and each completed turn emits `done` (incrementing `turn` and unblocking `hc send --wait`). In `hc 0.1.20+` (calibrated against `hc 0.1.23`), `--if idle` succeeds only before the first turn because a completed terminal stays in `done` until the next prompt begins; for multi-turn sessions, verify `status.state` is `idle` or `done` and call `hc send --json [--wait] "$terminal" "$task"` without `--if idle` on follow-up turns.
- **`hc send --force` warning**: In `hc 0.1.23`, plain `hc send` refuses input while a terminal is `blocked` (exit code `9`), and `--force` types even when `blocked` (which may answer its dialog). Never use `--force` to bypass pending approvals or questions; inspect the request first and handle an authorized response by attaching to the verified owned terminal (`hc attach "$terminal"`).
- **Interactive commands vs `--non-interactive`**: With `--non-interactive`, `herdr-zcode` disables slash commands and TTY bracketed paste, so each newline in `task` submits a separate turn; pass a single nonempty line (or reference a prompt file for ZCode to `Read`) and configure an authorized `--mode` when tools would prompt in `build` mode. Without `--non-interactive`, Core reports `blocked` (`kind: permission` or `question`) on pending requests: plain `hc send` refuses input with exit code `9` in `blocked` state, so enter `/allow <id>`, `/choose <id> <option>`, `/answer <id> <text>`, or `/deny <id>` in an attended TTY via `hc attach "$terminal"` on the verified owned terminal (keep `--force` off). When not `blocked`, `/status`, `/stop`, and `/exit` can be sent via `hc send --json "$terminal" ...`.

On a timeout, re-read `hc get --json "$terminal"` and `hc read --lines 30 "$terminal"` before resending.

### Clean up a Core terminal

```sh
hc kill "$terminal"
hc rm "$terminal"
```

`--runtime core` runs `ZCode app-server` in the terminal's process group (`detached: false`) and handles `SIGHUP` and `SIGTERM` by skipping session shutdown RPCs and escalating `terminateFast` (`< 150ms`), reaping both processes cleanly on `hc kill "$terminal"`. Verify that both owned processes exited (and check for surviving descendants if termination was uncertain), then call `hc rm "$terminal"` to remove the finished terminal record.

## Handle interactive requests and finish

These rules apply to both interactive `herdr-core` sessions and legacy `herdr-tui` panes.

Use `/status` to see the session state, queue and background counts, and pending request IDs (`State: <state>; queued: <n>; pending: <ids|none>; background: <n>`). For each pending ID, read the full request block and any later `Updated proposed input` or `Child origin` for that request. Expand `--lines` on `hc read` (or `pane read --source recent-unwrapped` in legacy TUI) if any part is cut off. Base a decision on the current input, origin and options. If an update leaves those details unclear, leave the request pending for clarification or decline it within the user's authorization. Use the default `build` mode unless the user authorizes a different mode. Keep automatic approvals off. `guarded` automatically allows ordinary operations.

| Input | Action |
| --- | --- |
| `/allow <id>` | Select the advertised one-time approval when authorized. |
| `/deny <id>` | Decline the pending permission or question. |
| `/choose <id> <option>` | Select an authorized option from the request. |
| `/answer <id> <text>` | Answer the question. For multiple questions, supply a JSON object keyed by question text with an answer for each question. |
| `/stop` | Request cancellation of active work, decline pending interactions and discard queued prompts. |
| `/exit` | Cancel work, close the session and clean up the executor. |

Handle a pending request within the user's authorization before sending new work. In `herdr-core`, plain `hc send` refuses input while `blocked` (exit code `9`), so keep `--force` off and enter pending approval or question responses in an attended TTY via `hc attach "$terminal"` on the verified owned terminal; when not `blocked`, `/status`, `/stop`, and `/exit` work via `hc send --json "$terminal" ...`. In legacy TUI, relay control commands via `pane send-text` + `pane send-keys` (see [legacy herdr-tui](references/herdr-tui.md)).

Ctrl-C requests cancellation during active work and exits when idle. SIGTERM and SIGHUP take the cleanup path (`core` skips session shutdown RPCs for fast teardown; `tui` runs session shutdown RPCs). Wait for the terminal events after requesting a stop. Treat a timeout or `cancellation unconfirmed` as uncertain and inspect the owned processes before reuse.

For legacy `herdr 0.9.5` TUI turn verification (`[turn completed]` vs `[turn completed: cancelled]` or `[turn failed]`) and clean `/exit` teardown before closing detached process groups, follow [legacy herdr-tui](references/herdr-tui.md).

## Collaborate in Tether Rendezvous Rooms

`tether` exposes no local STDIO MCP server (`surfaces.mcp.supported: false`). To participate in a multi-round Rendezvous Room design or review discussion with remote Gemini (`$use-tether`), ZCode invokes the local CLI (`"$HOME/.local/bin/tether" room <list|read|wait|turn>`) over the `0600` Unix domain socket `"$HOME/.root-kernel/tether/run/tether.sock"`. Passing `--disable-mcp` to `herdr-zcode` does not affect `tether`.

Configure delegated Rendezvous Room sessions so tool scoping, permission mode, and `HOME` resolution do not block multi-round CLI turns:

- **Tool allowlist and denylist**: If `--tool-allowlist` is used, include `Bash` (to run `tether room wait --room <slug> --after-seq <n> --json` and `tether room turn --room <slug> --handle <handle> --after-seq <n> --body-file <path> --json`), `Write` (to stage multiline `--body-file` payloads safely), and `Read` (plus `Grep,Glob` when inspecting repository files). Never use a shell-free allowlist or `--tool-denylist Bash`. In `--non-interactive` runs that omit `--tool-allowlist`, pass `--tool-denylist "AskUserQuestion,ExitPlanMode"` so ZCode raises questions inside the room turn rather than triggering a local user-input block.
- **Scratch `--body-file` directory**: Stage `--body-file` drafts in a private scratch directory outside `--cwd` (for example under `/tmp`) so room turns do not dirty the repository worktree, and register out-of-`--cwd` paths with `--additional-dir "$scratch_dir"` and `--additional-dir "$HOME/.agents/skills/use-tether"`.
- **Mode and `--non-interactive` policy**: Default `--mode build` requests permission for `Bash` and `Write`. With `--non-interactive` (default `--interaction-policy block`), the first `Write` or `Bash` request terminates the session with `blocked:kind=permission` (exit `1`), while `--interaction-policy deny` declines `Bash` and prevents `tether` from running. Interactive `build` sessions work only if the coordinator approves each round's tool requests. For unattended multi-round room discussions, use user-authorized `--mode guarded` (with `--additional-dir` covering out-of-`--cwd` paths) or `--mode yolo` when explicitly authorized.
- **Desktop login versus `--auth-file` and outer sandboxes**: Prefer Desktop-login sessions (without `--auth-file`) on the trusted host so the child keeps the host user's `HOME` and resolves `"$HOME/.local/bin/tether"`, `"$HOME/.agents/skills/use-tether"`, and `"$HOME/.root-kernel/tether/run/tether.sock"`. Invoke `"$HOME/.local/bin/tether"` by absolute path if `"$HOME/.local/bin"` may be absent from `PATH`. Projected `--auth-file` sessions rewrite the child `HOME`, `XDG_DATA_HOME`, and `ZCODE_DATA_BASE_DIR` to a disposable `/tmp/herdr-zcode-*` directory; if `--auth-file` is used on a trusted host, pass explicit host paths (`HOME="$host_home" "$host_home/.local/bin/tether" room ...`). Do not delegate Rendezvous Room turns inside outer macOS Seatbelt sandboxes that deny outbound Unix domain sockets (such as Mulgae `BashGate`).
- **Wait timeouts**: `herdr-zcode` imposes no turn-duration cap while ZCode waits on `tether room wait`, but each ZCode `Bash` tool call and any outer `hc send --wait --timeout` have independent limits. Keep individual `tether room wait` calls within a single `Bash` timeout budget (re-polling per `$use-tether`) and size outer waits for multi-round exchanges.

Example headless Core launch for a user-authorized `guarded` Rendezvous Room delegation:

```sh
scratch_dir=$(mktemp -d "${TMPDIR:-/tmp}/zcode-tether.XXXXXX")
hc run --bg --json --cwd "$project_dir" --no-parent --no-notify --label owner=tether -- \
  "$HOME/.local/bin/herdr-zcode" --runtime core --non-interactive --mode guarded --disable-mcp \
  --cwd "$project_dir" \
  --tool-allowlist "Read,Grep,Glob,Write,Bash" \
  --additional-dir "$scratch_dir" \
  --additional-dir "$HOME/.agents/skills/use-tether"
```
