# herdr-core and isolated execution

Use an owned herdr-core terminal and `--runtime core` for OSC 7501 status. These examples use herdr-core 0.1.20.

## Start with the Desktop login

Run this as the signed-in ZCode Desktop user. Set `executor` to the absolute path of the installed `herdr-zcode` (normally `"$HOME/.local/bin/herdr-zcode"`) and `project_dir` to the task directory.

```sh
hc run --bg --json --cwd "$project_dir" -- "$executor" --runtime core --cwd "$project_dir"
```

Use the returned terminal address as `terminal` and attach to interact.

```sh
hc attach "$terminal"
```

Check `Selected:` and wait for ZCode's input prompt before sending work. Use `/exit` when finished.

## Drive a headless Core session

External supervisors such as `tether` scrub inherited caller variables (`AQUARIUM_CONTEXT`, `HERDR_PANE_ID`, `HERDR_TAB_ID`, `HERDR_WORKSPACE_ID`) before launching `hc`, isolate terminal ownership with `--no-parent --no-notify` and an explicit label such as `--label owner=tether`, and drive the terminal without `hc attach`:

```sh
hc run --bg --json --cwd "$project_dir" --no-parent --no-notify --label owner=tether -- \
  "$executor" --runtime core --non-interactive --cwd "$project_dir"
```

`--runtime core` reports status strictly by writing OSC 7501 frames (`\x1b]7501;state=<idle|working|done|blocked|error>[:kind=<auth|quota|rate_limit|permission|question>]\x07`) to stdout after flushing redacted output. It never invokes `hc` or mutates terminal metadata, and `herdr-zcode` strips all `HC_*` and `HERDR_*` variables from its child `ZCode app-server`, so `hc` labels such as `owner=tether` remain intact throughout the terminal's lifetime. Add `--non-interactive` when the supervisor needs pre-ready startup failures (`blocked:kind=auth|quota|rate_limit` or `error`) emitted over OSC 7501 instead of an unreported non-zero exit.

Inspect readiness, send turns, and stop the terminal with `hc`:

```sh
hc get --json "$terminal"
hc read --lines 30 "$terminal"
hc send --json --wait "$terminal" "$task"
hc kill "$terminal"
```

- **Startup readiness**: Wait for `reported: true`, `status.state: idle`, and `turn: 0` in `hc get --json "$terminal"`, and read `Selected:` and `ZCode session:` from `hc read --lines 30 "$terminal"`.
- **Multi-turn `hc send` state rules**: Turn `0` starts from `idle`, and each completed turn emits `done` (incrementing `turn` and unblocking `hc send --wait`). In `hc 0.1.20`, `--if idle` succeeds only before the first turn because a completed terminal stays in `done` until the next prompt begins; for multi-turn sessions, verify `status.state` is `idle` or `done` and call `hc send --json [--wait] "$terminal" "$task"` without `--if idle` on follow-up turns.
- **Input and interaction modes**: With `--non-interactive`, `herdr-zcode` disables slash commands and TTY bracketed paste, so each newline in `task` submits a separate turn; pass a single nonempty line (or reference a prompt file for ZCode to `Read`) and configure an authorized `--mode` when tools would prompt in `build` mode. Without `--non-interactive`, Core reports `blocked` (`kind: permission` or `question`) on pending requests and accepts `/allow <id>`, `/choose <id> <option>`, `/answer <id> <text>`, `/deny <id>`, `/status`, `/stop`, and `/exit` via `hc send --json "$terminal" ...`.
- **Fast `hc kill` teardown**: `--runtime core` runs `ZCode app-server` in the terminal's process group (`detached: false`) and handles `SIGHUP` and `SIGTERM` by skipping session shutdown RPCs and escalating `terminateFast` (`< 150ms`), reaping both processes cleanly on `hc kill "$terminal"`.

For `$use-tether` Rendezvous Room discussions (`tether room wait` and `tether room turn --body-file`), follow [Collaborate in Tether Rendezvous Rooms](../SKILL.md#collaborate-in-tether-rendezvous-rooms).

## Run with projected credentials

The remaining steps cover the first task in a fresh noninteractive terminal. Scope the working directory, tool allowlist and any `--additional-dir` paths to the authorized task.

`--non-interactive` treats each input line as a prompt, disables slash controls and enables ZCode's question auto-resolution preference. With the default `block` interaction policy, a permission request or question that still reaches the wrapper is declined. The wrapper closes input and ends the run with a `blocked` result. Use `build` unless the user authorizes another mode. A permission request in `build` can end the run.

Projected `--auth-file` sessions rewrite the child `HOME`, `XDG_DATA_HOME`, and `ZCODE_DATA_BASE_DIR` to a disposable private `/tmp/herdr-zcode-*` directory. Tools executed inside ZCode's `Bash` tool therefore do not inherit the host user's `HOME` unless explicit host paths are supplied (see [Collaborate in Tether Rendezvous Rooms](../SKILL.md#collaborate-in-tether-rendezvous-rooms)).

## Prepare projected inputs

Run preparation on the trusted host as the signed-in ZCode Desktop user, with that user's `HOME`. Use the verified absolute `executor` path and a fresh, empty, owner-only `0700` directory with a stable path and ancestors.

```sh
PATH=/usr/bin:/bin TMPDIR=/tmp "$executor" prepare-isolated --out-dir "$private_dir" --json
```

Read `authFile` and `catalogFile` from the successful receipt. Keep the account identity hash and credentials out of general-purpose logs. The example below passes the two disposable files from the same receipt.

## Launch and send the first task

Set `project_dir` and `allowed_tools` from the authorized task and `auth_file` and `catalog_file` from the receipt. Record the terminal address returned by `hc run`. If you add `--no-copy-catalog`, keep the catalog path and contents stable until the app-server exits.

```sh
hc run --bg --json --cwd "$project_dir" --no-parent --no-notify -- "$executor" \
  --runtime core --non-interactive --cwd "$project_dir" \
  --tool-allowlist "$allowed_tools" \
  --auth-file "$auth_file" --consume-auth-file --catalog-file "$catalog_file"
```

```sh
hc get --json "$terminal"
hc read --lines 30 "$terminal"
```

Before sending work, require `reported: true`, `status.state: idle` and `turn: 0`. Verify that the disposable auth path is absent. Check `Selected:` in the startup output for the session model and its `reasoning:` value. Report any missing value as unconfirmed. Require confirmation of any explicitly requested effort before delivery.

Set `task` to one nonempty line. Embedded newlines may produce multiple turns. Keep the prompt out of the launch command so the caller can check readiness and auth consumption before sending.

```sh
hc send --json --if idle --wait "$terminal" "$task"
```

Confirm that the wait and a fresh terminal observation report `done` for the expected turn. Check the result artifacts before acceptance. The `--if idle` guard is for this first delivery. With hc 0.1.20, a terminal reporting `done` fails that guard.

## Handle a failed run and clean up

Read the observed status and recent output for `blocked`, `error` or an uncertain send outcome. A noninteractive block is terminal for the run. Keep approval commands out of Core input. For a new authorized attempt, prepare fresh projected files. Check whether a timed-out send arrived before sending again.

Identify the wrapper and its owned app-server before stopping an owned terminal. After `hc kill "$terminal"`, verify that both processes have exited and check the terminal process group for any surviving owned descendants. The Core app-server shares that group. On hangup or termination, the wrapper skips session shutdown RPCs and terminates its app-server directly. Identify and handle any surviving processes within the authorized cleanup scope.

After the owned processes stop, check the private preparation directory. Dispose of any surviving auth file according to the applicable credential-handling rules. Remove the owned catalog and the directory created for that run when finished.
