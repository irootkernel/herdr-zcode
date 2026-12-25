# Legacy herdr-tui (herdr 0.9.5)

Use this reference only for legacy `herdr 0.9.5` TUI pane workflows (`HERDR_ENV=1`). For primary `herdr-core` (`hc`) workflows, see [SKILL.md](../SKILL.md); for isolated execution and projected credentials, see [herdr-core and isolated execution](herdr-core.md).

## Allocate and isolate a TUI pane

For in-pane Herdr coordination, follow the shared `herdr` skill and any configured `HERDR.md`, using `herdr_session` and `pane` from the coordinator's verified allocation (omitting `--session` only when the allocator returns no session).

When an external host supervisor such as `tether` targets named sessions (for example `rk-aquarium` or `rk-product`), scrub inherited caller variables (`AQUARIUM_CONTEXT`, `HERDR_PANE_ID`, `HERDR_TAB_ID`, `HERDR_WORKSPACE_ID`) on the outer caller process, always pass `--session "$herdr_session"`, and create an isolated tab:

```sh
herdr --session "$herdr_session" tab create --workspace "$ws_id" --cwd "$project_dir" --no-focus
```

Use the created tab's root `pane_id` as `pane`. Do not unset `HERDR_ENV`, `HERDR_BIN_PATH`, `HERDR_PANE_ID`, or `HERDR_SOCKET_PATH` inside that target pane's shell: the target Herdr server injects pane-local values there so `--runtime tui` can report `idle`, `working`, and `blocked` to the owning session socket, while `herdr-zcode` strips `HERDR_*` and `HC_*` from its child `ZCode app-server`.

## Start and verify readiness

Start `herdr-zcode` in the available pane shell via `pane run` or `pane send-text` plus `enter`. Substitute the actual shell-quoted executable and project path. Pass `--runtime tui` explicitly when targeting a legacy TUI pane (or when overriding automatic `core` selection inside `herdr-core` for raw stdout capture or legacy TUI teardown semantics).

```sh
herdr --session "$herdr_session" pane send-text "$pane" '"$HOME/.local/bin/herdr-zcode" --runtime tui --cwd "/absolute/path/to/project"'
herdr --session "$herdr_session" pane send-keys "$pane" enter
herdr --session "$herdr_session" pane read "$pane" --source recent-unwrapped --lines 20
herdr --session "$herdr_session" pane process-info --pane "$pane"
```

Wait until `pane read "$pane" --source recent-unwrapped` shows `Selected:`, `ZCode session: <id>`, and `Type /help for commands.`, and confirm the executor owns the foreground process before sending input. Waiting for the startup banner ensures TTY bracketed paste mode (`\x1b[?2004h`) is active before pasted text arrives. On Herdr 0.9.5, use pane input for this custom agent, including after a rename.

## Send prompts and control commands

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

Relay the shared interactive control commands (`/status`, `/allow <id>`, `/deny <id>`, `/choose <id> <option>`, `/answer <id> <text>`, `/stop`, `/exit`) through `pane send-text` and press Enter with `pane send-keys`. Expand `--lines` on `pane read --source recent-unwrapped` if any part of a pending request block, `Updated proposed input`, or `Child origin` is cut off. See [Handle interactive requests and finish](../SKILL.md#handle-interactive-requests-and-finish) for the full command table and approval rules. Handle a pending request within the user's authorization before sending new work.

## Verify turn outcomes and tear down cleanly

In the interactive TUI, `idle` or Herdr's `done` means ready for input, not turn success: completed, cancelled, and failed turns all return TUI `State` to `idle`. Always verify `[turn completed]` (versus `[turn completed: cancelled]` or `[turn failed]`) in `pane read --source recent-unwrapped`, along with the parent executor's artifacts and verification. `working` covers submitted or active work and background activity. `blocked` means there is a pending interaction. Read the screen when the state is `unknown` or stale.

Before closing a dedicated tab or reusing a pane, send `/exit`, wait for the foreground shell to return in `pane process-info --pane "$pane"`, and verify that the wrapper and its owned app-server exited. Exiting cleanly before closing the tab avoids racing a forced pane teardown against `session/close`, detached `-groupPid` termination, and `release-agent`. The TUI app-server runs in a separate process group and may outlive a force-terminated wrapper; identify that process before taking further cleanup action. Follow the shared Herdr guidance for pane disposition.
