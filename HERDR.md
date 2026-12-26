# Herdr operating guide

These rules apply to coordination and task execution inside Herdr (`herdr-core`). To make them available across projects, see [global setup](GLOBAL-SETUP.md).

## Roles

| Role | Agent | Responsibility |
| --- | --- | --- |
| Coordinator | Codex, Claude, or Gemini | Divide work, assign executors, track progress, and collect results. |
| Executor | An agent selected by the coordinator | Implement, investigate, or test within the assigned scope. |
| Evaluator | Codex, Claude, or Gemini | Independently assess requirements, changes, and validation. |

## herdr-core (`hc`)

Operate from a verified `herdr-core` context with non-blank `$HC_TERMINAL_ID`. Commands below target `hc 0.1.20+` (calibrated against `hc 0.1.23`; live certification recorded separately).

`herdr-zcode` runs solely on the `core` runtime (`RUNTIMES = ['core']`, OSC 7501 `idle`, `working`, `done`, `blocked`, `error`, `detached: false`, `fastTeardown: true`, `< 150ms` `SIGHUP`/`SIGTERM` reap). `--runtime` is optional and defaults unconditionally to `core` regardless of `HC_TERMINAL_ID` or `HERDR_ENV`. Explicit `--runtime core` is accepted in automation and supervisor commands, while `--runtime tui`, `--runtime auto`, and unknown values fail closed with exit code `1` (`Use runtime core`) before spawning `ZCode`.

Allocate helpers with a distinct, stable `--name` following `c-<role>-<id>` (display label `[C] <role>-<id>`) for each concurrent executor:

```sh
hc run --bg --json --name c-impl-1 --cwd "$PWD" -- "$executor" --runtime core --cwd "$PWD"
hc run --bg --json --name c-verify-1 --cwd "$PWD" -- "$executor" --runtime core --cwd "$PWD"
```

- Use `--no-parent`, `--no-notify`, and `--label key=value` when an external supervisor owns the terminal independently of the caller.
- Add `--outlive-parent` only when a helper must keep running after its parent terminal's program ends (by default in `hc 0.1.23`, child terminals end with their parent).
- Wait for readiness or completion with `hc wait`, inspect status with `hc get --json <terminal>`, and read recent output with `hc read --lines 30 <terminal>`.
- Deliver prompts with `hc send --json [--wait] <terminal> "$task"`. Use `--if idle` only before turn 1 (a completed terminal remains in `done` until the next prompt begins). Do not use `--force` to bypass a `blocked` approval or question dialog.
- When finished, terminate with `hc kill <terminal>`, verify owned processes exited, and remove the finished terminal with `hc rm <terminal>`.

See [`skills/use-herdr-zcode/SKILL.md`](skills/use-herdr-zcode/SKILL.md) for detailed `herdr-zcode` Core launch, interaction, and recovery steps.

## Task delivery, results, and cleanup

Task assignments must state the goal, allowed files, preservation requirements, completion criteria, and validation. Result reports must identify changes, checks actually run, and remaining issues. Confirm delivery and inspect progress before retrying a timed-out request. The evaluator checks the actual changes and evidence before accepting the result.

Each coordinator tracks their executors and file ownership. Terminals in the same working tree share file changes. Agree on ownership before concurrent work. Read result reports and questions first. Use recent output for progress and detailed logs for investigation. Close only helpers whose results have been read and which will not be reused. Preserve shared tabs with active helpers and existing user sessions.
