---
name: use-herdr-zcode
description: Operate the herdr-zcode executor in a terminal, an assigned Herdr TUI pane or tab, or herdr-core, including Tether-supervised sessions and Rendezvous Room collaboration. Use for authorized ZCode executor launches, task delivery, status, interaction handling, cancellation, and session recovery.
---

# Use herdr-zcode

Use ZCode as an executor. Choose a Codex, Claude, or Gemini agent to coordinate the work and a different agent from that same set to evaluate the result and evidence independently.

Include the task scope in the assignment. Tell ZCode and its native children to request any additional executors from the coordinator and to leave wrapper launches and pane allocation to that coordinator. The parent executor collects the native children's results and reports on the assignment.

## Start or resume an interactive session

Resolve the intended `herdr-zcode` executable (normally `"$HOME/.local/bin/herdr-zcode"`) and check its `--version --json` when the installed build is uncertain. `herdr-zcode --check-desktop --json` checks Desktop compatibility offline. For herdr-core or projected credentials, read [herdr-core and isolated execution](references/herdr-core.md).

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

## Work inside Herdr TUI

For in-pane Herdr coordination, follow the shared `herdr` skill and any configured `HERDR.md`, using `herdr_session` and `pane` from the coordinator's verified allocation (omitting `--session` only when the allocator returns no session).

When an external host supervisor such as `tether` targets named sessions (for example `rk-aquarium` or `rk-product`), scrub inherited caller variables (`AQUARIUM_CONTEXT`, `HERDR_PANE_ID`, `HERDR_TAB_ID`, `HERDR_WORKSPACE_ID`) on the outer caller process, always pass `--session "$herdr_session"`, and create an isolated tab:

```sh
herdr --session "$herdr_session" tab create --workspace "$ws_id" --cwd "$project_dir" --no-focus
```

Use the created tab's root `pane_id` as `pane`. Do not unset `HERDR_ENV`, `HERDR_BIN_PATH`, `HERDR_PANE_ID`, or `HERDR_SOCKET_PATH` inside that target pane's shell: the target Herdr server injects pane-local values there so `--runtime tui` can report `idle`, `working`, and `blocked` to the owning session socket, while `herdr-zcode` strips `HERDR_*` and `HC_*` from its child `ZCode app-server`.

Start `herdr-zcode` in the available pane shell via `pane run` or `pane send-text` plus `enter`. Substitute the actual shell-quoted executable and project path.

```sh
herdr --session "$herdr_session" pane send-text "$pane" '"$HOME/.local/bin/herdr-zcode" --runtime tui --cwd "/absolute/path/to/project"'
herdr --session "$herdr_session" pane send-keys "$pane" enter
herdr --session "$herdr_session" pane read "$pane" --source recent-unwrapped --lines 20
herdr --session "$herdr_session" pane process-info --pane "$pane"
```

Wait until `pane read "$pane" --source recent-unwrapped` shows `Selected:`, `ZCode session: <id>`, and `Type /help for commands.`, and confirm the executor owns the foreground process before sending input. Waiting for the startup banner ensures TTY bracketed paste mode (`\x1b[?2004h`) is active before pasted text arrives. On Herdr 0.9.5, use pane input for this custom agent, including after a rename.

```sh
herdr --session "$herdr_session" pane send-text "$pane" "$task"
herdr --session "$herdr_session" pane send-keys "$pane" enter
herdr --session "$herdr_session" pane read "$pane" --source recent-unwrapped --lines 20
```

Send multiline text as a single bracketed paste and then press Enter. Ensure `$task` does not contain literal `\033[201~`; use `--prompt-file` at launch if raw paste-end sequences could appear. `\033[201~` never submits by itself, and multiline bracketed pastes bypass slash-command parsing even when lines start with `/`.

```sh
task=$(cat "$task_file")
paste=$(printf '\033[200~%s\033[201~' "$task")
herdr --session "$herdr_session" pane send-text "$pane" "$paste"
herdr --session "$herdr_session" pane send-keys "$pane" enter
```

Observe acceptance and progress in the target pane. On a timeout, re-read before resending. Send task text only while the verified executor owns the foreground.

## Handle TUI interactions and finish

Use `/status` to see the session state, queue and background counts, and pending request IDs (`State: <state>; queued: <n>; pending: <ids|none>; background: <n>`). For each pending ID, read the full request block and any later `Updated proposed input` or `Child origin` for that request. Expand `--lines` on `pane read --source recent-unwrapped` if any part is cut off. Base a decision on the current input, origin and options. If an update leaves those details unclear, leave the request pending for clarification or decline it within the user's authorization. Use the default `build` mode unless the user authorizes a different mode. Keep automatic approvals off. `guarded` automatically allows ordinary operations.

| Input | Action |
| --- | --- |
| `/allow <id>` | Select the advertised one-time approval when authorized. |
| `/deny <id>` | Decline the pending permission or question. |
| `/choose <id> <option>` | Select an authorized option from the request. |
| `/answer <id> <text>` | Answer the question. For multiple questions, supply a JSON object keyed by question text with an answer for each question. |
| `/stop` | Request cancellation of active work, decline pending interactions and discard queued prompts. |
| `/exit` | Cancel work, close the session and clean up the executor. |

Relay a control command through `pane send-text` and press Enter with `pane send-keys`. Handle a pending request within the user's authorization before sending new work.

Ctrl-C requests cancellation during active work and exits when idle. SIGTERM and SIGHUP take the cleanup path. Wait for the terminal events after requesting a stop. Treat a timeout or `cancellation unconfirmed` as uncertain and inspect the owned processes before reuse.

In the interactive TUI, `idle` or Herdr's `done` means ready for input, not turn success: completed, cancelled, and failed turns all return TUI `State` to `idle`. Always verify `[turn completed]` (versus `[turn completed: cancelled]` or `[turn failed]`) in `pane read --source recent-unwrapped`, along with the parent executor's artifacts and verification. `working` covers submitted or active work and background activity. `blocked` means there is a pending interaction. Read the screen when the state is `unknown` or stale.

Before closing a dedicated tab or reusing a pane, send `/exit`, wait for the foreground shell to return in `pane process-info --pane "$pane"`, and verify that the wrapper and its owned app-server exited. Exiting cleanly before closing the tab avoids racing a forced pane teardown against `session/close`, detached `-groupPid` termination, and `release-agent`. The TUI app-server runs in a separate process group and may outlive a force-terminated wrapper; identify that process before taking further cleanup action. Follow the shared Herdr guidance for pane disposition.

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
