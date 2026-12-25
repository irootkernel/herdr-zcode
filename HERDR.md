# Herdr operating guide

These rules apply to coordination and task execution inside Herdr (`herdr-core` primary; legacy `herdr-tui` below). To make them available across projects, see [global setup](GLOBAL-SETUP.md).

## Roles

| Role | Agent | Responsibility |
| --- | --- | --- |
| Coordinator | Codex, Claude, or Gemini | Divide work, assign executors, track progress, and collect results. |
| Executor | An agent selected by the coordinator | Implement, investigate, or test within the assigned scope. |
| Evaluator | Codex, Claude, or Gemini | Independently assess requirements, changes, and validation. |

## Primary: herdr-core (`hc`)

Operate from a verified `herdr-core` context with non-blank `$HC_TERMINAL_ID` (and `HERDR_ENV` not equal to `1`). Commands below target `hc 0.1.20+` (calibrated against `hc 0.1.23`; live certification recorded separately).

When `--runtime` is omitted inside `herdr-core`, `herdr-zcode` automatically selects `core` and reports status over OSC 7501 (`idle`, `working`, `done`, `blocked`, `error`). Automation and supervisors should still pass `--runtime core` explicitly. Callers inside `herdr-core` that capture raw stdout or need legacy TUI teardown semantics must pass `--runtime tui`.

Allocate helpers with a distinct, stable `--name` for each concurrent executor:

```sh
hc run --bg --json --name implementation --cwd "$PWD" -- "$executor" --runtime core --cwd "$PWD"
hc run --bg --json --name verification --cwd "$PWD" -- "$executor" --runtime core --cwd "$PWD"
```

- Use `--no-parent`, `--no-notify`, and `--label key=value` when an external supervisor owns the terminal independently of the caller.
- Add `--outlive-parent` only when a helper must keep running after its parent terminal's program ends (by default in `hc 0.1.23`, child terminals end with their parent).
- Wait for readiness or completion with `hc wait`, inspect status with `hc get --json <terminal>`, and read recent output with `hc read --lines 30 <terminal>`.
- Deliver prompts with `hc send --json [--wait] <terminal> "$task"`. Use `--if idle` only before turn 1 (a completed terminal remains in `done` until the next prompt begins). Do not use `--force` to bypass a `blocked` approval or question dialog.
- When finished, terminate with `hc kill <terminal>`, verify owned processes exited, and remove the finished terminal with `hc rm <terminal>`.

See [`skills/use-herdr-zcode/SKILL.md`](skills/use-herdr-zcode/SKILL.md) for detailed `herdr-zcode` Core launch, interaction, and recovery steps.

## Task delivery, results, and cleanup

Task assignments must state the goal, allowed files, preservation requirements, completion criteria, and validation. Result reports must identify changes, checks actually run, and remaining issues. Confirm delivery and inspect progress before retrying a timed-out request. The evaluator checks the actual changes and evidence before accepting the result.

Each coordinator tracks their executors and file ownership. Terminals and panes in the same working tree share file changes. Agree on ownership before concurrent work. Read result reports and questions first. Use recent output for progress and detailed logs for investigation. Close only helpers whose results have been read and which will not be reused. Preserve shared tabs with active helpers and existing user sessions.

## Legacy: herdr-tui (`herdr 0.9.5`)

Before controlling legacy `herdr-tui`, read the shared Herdr skill installed for your agent. Operate from a verified Herdr context with `HERDR_ENV=1`. Keep the main tab unsplit and allocate helpers through the existing allocator, using a distinct, stable name for each concurrent executor:

```sh
dev-herdr --subagent-pane implementation --cwd "$PWD"
dev-herdr --subagent-pane verification --cwd "$PWD"
```

Use the returned `.result.pane.pane_id` and `.result.session`. If a session is returned, pass it to subsequent commands with `--session`. An existing allocation with the same name may be returned; read its output before reusing it. Each coordinator must use its own verified caller and allocation results.

If caller verification fails, follow the shared skill's `dev-herdr --identify-caller` recovery procedure. Do not infer identity from focus, working directory, or inherited pane IDs, create substitute panes, or share a pending probe. Existing session, login-service, and running-view configuration remains governed by the local Herdr installation.

For legacy `herdr 0.9.5` pane input, bracketed paste, screen verification, and `/exit` teardown procedures, see [`skills/use-herdr-zcode/references/herdr-tui.md`](skills/use-herdr-zcode/references/herdr-tui.md).
