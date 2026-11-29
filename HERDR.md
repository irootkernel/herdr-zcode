# Herdr operating guide

These rules apply to coordination and task execution inside Herdr. To make them available across projects, see [global setup](GLOBAL-SETUP.md).

## Roles and pane allocation

| Role | Agent | Responsibility |
| --- | --- | --- |
| Coordinator | Codex, Claude, or Gemini | Divide work, assign executors, track progress, and collect results. |
| Executor | An agent selected by the coordinator | Implement, investigate, or test within the assigned scope. |
| Evaluator | Codex, Claude, or Gemini | Independently assess requirements, changes, and validation. |

Before controlling Herdr, read the shared Herdr skill installed for your agent. Operate from a verified Herdr context with `HERDR_ENV=1`. Keep the main tab unsplit and allocate helpers through the existing allocator, using a distinct, stable name for each concurrent executor:

```sh
dev-herdr --subagent-pane implementation --cwd "$PWD"
dev-herdr --subagent-pane verification --cwd "$PWD"
```

Use the returned `.result.pane.pane_id` and `.result.session`. If a session is returned, pass it to subsequent commands with `--session`. An existing allocation with the same name may be returned; read its output before reusing it. Each coordinator must use its own verified caller and allocation results.

If caller verification fails, follow the shared skill's `dev-herdr --identify-caller` recovery procedure. Do not infer identity from focus, working directory, or inherited pane IDs, create substitute panes, or share a pending probe. Existing session, login-service, and running-view configuration remains governed by the local Herdr installation.

## Task delivery, results, and cleanup

Task assignments must state the goal, allowed files, preservation requirements, completion criteria, and validation. Result reports must identify changes, checks actually run, and remaining issues. Confirm delivery and inspect progress before retrying a timed-out request. The evaluator checks the actual changes and evidence before accepting the result.

Each coordinator tracks their executors and file ownership. Panes in the same working tree share file changes. Agree on ownership before concurrent work. Read result reports and questions first. Use recent output for progress and detailed logs for investigation. Close only helpers whose results have been read and which will not be reused. Preserve shared tabs with active helpers and existing user sessions.
