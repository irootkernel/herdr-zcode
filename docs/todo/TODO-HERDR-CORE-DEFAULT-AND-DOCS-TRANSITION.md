# herdr-core Default Runtime and Core-First Transition Execution Dossier

- **Roadmap Authority:** [`docs/roadmap/README.md`](../roadmap/README.md) (sole owner of Epic/Task IDs, execution order, dependencies, and lifecycle status)
- **Owning Epic:** [`EPIC-004`](../roadmap/README.md#epic-004-environment-aware-herdr-core-runtime-selection-and-core-first-operations-transition) (`TASK-014` through `TASK-015`)
- **Dossier Index:** [`docs/todo/README.md`](README.md)

This temporary execution dossier defines the runtime-resolution contract, test-environment isolation requirements, live harness version alignment, Core-first documentation/skill restructuring map, and verification gates for `EPIC-004`. Do not record lifecycle status checkboxes or duplicate status tables in this file; update status solely in [`docs/roadmap/README.md`](../roadmap/README.md).

## 1. Background and Problem Statement

Aquarium completed a cross-repository readiness audit for migrating primary operator workflows from `herdr-tui` (`herdr 0.9.5`) to `herdr-core` (`hc 0.1.23`) and sent advisory context via Sorage handoff `daa477eb-ec1d-4af7-9aac-432063ecf196` (no Sorage reply or acceptance required). Local inspection confirmed those findings and surfaced two additional engineering items:

1. **Silent no-op reporting and detached orphan risk when `--runtime` is omitted inside `herdr-core`:**
   - `parseArgs` in [`bin/herdr-zcode-app.mjs`](../../bin/herdr-zcode-app.mjs) initializes `runtime: 'tui'` and ignores `HC_TERMINAL_ID`.
   - Inside a `herdr-core` terminal (`HERDR_ENV !== '1'`), [`createHerdrReporter`](../../lib/herdr-reporter.mjs) silently becomes a no-op (zero OSC 7501 frames; `hc get` stays `reported: false`; `hc wait` and `hc send --wait` miss lifecycle transitions).
   - [`lib/runtime-profile.mjs`](../../lib/runtime-profile.mjs) keeps `detached: true` and `fastTeardown: false`. On Unix, `hc kill` (confirmed on `hc 0.1.23`) does not sweep detached processes, allowing `ZCode app-server` to survive as an orphan.
2. **TUI-first docs and skill layout calibrated to `hc 0.1.20`:**
   - [`HERDR.md`](../../HERDR.md) documents only `herdr-tui` (`HERDR_ENV=1`, `dev-herdr --subagent-pane`).
   - [`skills/use-herdr-zcode/SKILL.md`](../../skills/use-herdr-zcode/SKILL.md) foregrounds `herdr-tui` in its main body while placing `herdr-core` procedures in [`skills/use-herdr-zcode/references/herdr-core.md`](../../skills/use-herdr-zcode/references/herdr-core.md), currently calibrated to `hc 0.1.20` rather than `hc 0.1.20+` (observed host version: `hc 0.1.23`, adding `--outlive-parent` and keeping `--no-parent`, `--no-notify`, and `--if idle` behavior).
3. **Offline integration tests inherit ambient `process.env`:**
   - [`tests/integration/app-server-terminal.test.mjs`](../../tests/integration/app-server-terminal.test.mjs) (`launch()` and five direct `main()` calls) and [`tests/integration/app-server-concurrency.test.mjs`](../../tests/integration/app-server-concurrency.test.mjs) inherit `process.env` without scrubbing `HC_*` or `HERDR_*`. Running `make test` inside a `herdr-core` terminal would flip default-runtime TUI tests to `core` and fail unless scrubbed.
4. **Exact `hc 0.1.20` equality check in live Core certification:**
   - [`tests/live-herdr-core.mjs`](../../tests/live-herdr-core.mjs) asserts `version.trim() === 'hc 0.1.20'` and hardcodes `hc: '0.1.20'` in its output, blocking authorized live certification on `hc 0.1.23`.

## 2. Architectural Decisions and Invariants

### Runtime Resolution Policy (Option A)

Keep the CLI flag grammar strictly `--runtime <tui|core>` (`--runtime auto` remains rejected). When `--runtime` is omitted, resolve the runtime deterministically from `env` via pure `resolveRuntime(explicitRuntime, env = {})`:

| `explicitRuntime` | `env.HC_TERMINAL_ID` | `env.HERDR_ENV` | Resolved Runtime |
| --- | --- | --- | --- |
| `'tui'` | any | any | `'tui'` |
| `'core'` | any | any | `'core'` |
| other / empty | any | any | Throws `'Use runtime tui or core'` |
| `undefined` | non-blank string | anything except `'1'` | `'core'` |
| `undefined` | non-blank string | `'1'` | `'tui'` |
| `undefined` | unset, empty, or whitespace | any | `'tui'` |

Invariants:
- **Superseding `EPIC-001` default policy:** `EPIC-004` supersedes `EPIC-001`'s omitted-`--runtime` `tui` default (`docs/roadmap/README.md`) solely when launched inside `herdr-core` (`HC_TERMINAL_ID` non-blank and `HERDR_ENV !== '1'`). Historical `EPIC-001` records remain unchanged, explicit `--runtime <tui|core>` stays deterministic, and the omitted-flag default stays `tui` outside `herdr-core` and inside `herdr-tui`.
- Use `HC_TERMINAL_ID` (never `HC_SOCKET` alone) as the `herdr-core` signal, because `HC_TERMINAL_ID` is preserved in both ordinary `hc` terminals and Seatbelt `paneexec` while avoiding false positives from ambient socket variables.
- Keep `parseArgs(argv, env = {})` pure (never reading global `process.env` implicitly); `main()` passes its `env` parameter.
- Preserve `--version --json` (`runtimes: ['tui', 'core']`, `osc7501: true`, `capabilities`) unchanged for Mulgae and Aquarium compatibility.
- Preserve `RUNTIMES`, `INPUT_REQUIRED`, `mapCanonicalToLegacyState`, `adaptLegacyReporter`, and `createRuntimeProfile` contracts in [`lib/runtime-profile.mjs`](../../lib/runtime-profile.mjs).
- Keep [`skills/use-herdr-zcode/references/herdr-core.md`](../../skills/use-herdr-zcode/references/herdr-core.md) at its existing path and preserve the `#collaborate-in-tether-rendezvous-rooms` heading anchor in [`skills/use-herdr-zcode/SKILL.md`](../../skills/use-herdr-zcode/SKILL.md).
- Leave historical [`docs/mulgae-herdr-zcode-gap-analysis.md`](../mulgae-herdr-zcode-gap-analysis.md) untouched.

### Behavioral Trade-Offs for Omitted `--runtime` Inside `herdr-core`

Callers inside a `herdr-core` terminal that previously omitted `--runtime` (including non-interactive agent shells where `HC_TERMINAL_ID` is inherited) transition from no-op `tui` to `core`, introducing four intentional behavior changes:
- **OSC 7501 frames on stdout even without a TTY** (`lib/runtime-profile.mjs:30-33`): control sequences are written directly to stdout after flushing redacted output.
- **Strict startup reasoning failure in `--non-interactive`** (`bin/herdr-zcode-app.mjs:357, 387-395`): an explicit reasoning effort that is not confirmed fails startup instead of being dropped silently.
- **Up to 5s exit delay on startup blocks** (`bin/herdr-zcode-app.mjs:414-430`): startup `auth`, `quota`, and `rate_limit` blocks remain observable for up to 5 seconds (unless interrupted) before exiting.
- **Fast signal teardown** (`bin/herdr-zcode-app.mjs:273-283`): `SIGHUP` and `SIGTERM` skip session shutdown RPCs and terminate the direct child app-server immediately.

Scripts or callers inside `herdr-core` that capture raw stdout or require legacy TUI teardown semantics must pass `--runtime tui` explicitly.

### Non-Goals

- No Sorage reply, acceptance, or comment on handoff `daa477eb-ec1d-4af7-9aac-432063ecf196`.
- No automatic execution of live tests (`test:live-*`) inside Make or Gaori gates.
- No local installation (`./dev install` into `~/.local/bin/herdr-zcode`, copying `skills/use-herdr-zcode/` to `~/.agents/skills/use-herdr-zcode/`, or syncing `~/HERDR.md`) as part of repository verification; those remain separate post-verification steps.
- No changes to Mulgae, Aquarium, or `package.json` `files` (since `skills/` is distributed separately and all modified runtime/doc files are already listed in `package.json` `files`).

## 3. Detailed Task Specifications

### `TASK-014`: Runtime Auto-Selection, Test Env Isolation, and Live `hc` SemVer Check

Target files:
- [`lib/runtime-profile.mjs`](../../lib/runtime-profile.mjs)
- [`bin/herdr-zcode-app.mjs`](../../bin/herdr-zcode-app.mjs)
- [`tests/unit/runtime-profile.test.mjs`](../../tests/unit/runtime-profile.test.mjs)
- [`tests/integration/app-server-terminal.test.mjs`](../../tests/integration/app-server-terminal.test.mjs)
- [`tests/integration/app-server-concurrency.test.mjs`](../../tests/integration/app-server-concurrency.test.mjs)
- [`tests/live-herdr-core.mjs`](../../tests/live-herdr-core.mjs)
- [`README.md`](../../README.md) (same-change runtime-selection sentence at lines 70-72)
- [`docs/app-server.md`](../app-server.md) (same-change runtime-selection and live-`hc` prerequisite sentences at lines 42, 121, 143)

Implementation contract:
1. **`lib/runtime-profile.mjs`:** Export `resolveRuntime(explicitRuntime, env = {})` implementing the truth table in Section 2.
2. **`bin/herdr-zcode-app.mjs`:**
   - Import `resolveRuntime` from `../lib/runtime-profile.mjs`.
   - Change `parseArgs(argv, env = {})` to track `let explicitRuntime;`, validate `--runtime` against `RUNTIMES`, and assign `options.runtime = resolveRuntime(explicitRuntime, env);` before return.
   - Pass `env` at the `parseArgs(argv, env)` call site inside `main()`.
   - Update `--help` text from `The default runtime is tui.` to:
     `When --runtime is omitted, core is selected inside herdr-core (HC_TERMINAL_ID set and HERDR_ENV!=1) and tui otherwise.`
3. **`tests/unit/runtime-profile.test.mjs`:**
   - Import `resolveRuntime` and verify empty env (`tui`), `{ HC_TERMINAL_ID: 't7' }` (`core`), `{ HC_TERMINAL_ID: 't7', HERDR_ENV: '0' }` (`core`), empty/whitespace `HC_TERMINAL_ID` (`tui`), `{ HERDR_ENV: '1' }` (`tui`), `{ HC_TERMINAL_ID: 't7', HERDR_ENV: '1' }` (`tui`), explicit `--runtime tui` with `HC_TERMINAL_ID` (`tui`), explicit `--runtime core` with `HERDR_ENV: '1'` (`core`), `--runtime auto` rejection with `HC_TERMINAL_ID`, direct `resolveRuntime` edge cases, and updated `--help` text.
4. **`tests/integration/app-server-terminal.test.mjs`:**
   - In `launch()`, clone `process.env` and delete `HC_TERMINAL_ID`, `HC_TERMINAL_SOCKET`, `HC_SOCKET`, `HERDR_ENV`, `HERDR_PANE_ID`, `HERDR_BIN_PATH`, and `HERDR_SOCKET_PATH` before applying caller `options.env` overrides.
   - Remove the `...process.env` spreads from the `launch(...)` options at lines `136` and `314` so caller overrides cannot re-inject `HC_TERMINAL_ID` after `launch()` scrubs the base environment (without that removal, line 313-314 omits `--runtime`, flips to `core`, omits `[reporter released]`, and fails `clean()` at line 46).
   - Pass `env: {}` explicitly to all five direct `main()` call sites (lines 485, 630, 696, 747, and 922 in the pre-`TASK-014` baseline).
   - During implementation, also observe and record whether `hc run` launched from inside a `herdr-tui` pane inherits `HERDR_ENV=1` (`RT-F3` note).
   - Add integration tests proving:
     - omitted `--runtime` with `env: { HC_TERMINAL_ID: 't7' }` emits OSC 7501 (`idle`, `working`, `done`), runs non-detached (`childPgId === wrapperPgId`) with fast `SIGHUP` teardown, and emits zero legacy TUI `[report ...]` lines;
     - omitted `--runtime` with `env: { HC_TERMINAL_ID: 't7', HERDR_ENV: '1' }` selects `tui` (`[report idle ...]`, zero OSC 7501 frames);
     - explicit `--runtime tui` with `env: { HC_TERMINAL_ID: 't7' }` stays on `tui` (`[report idle ...]`, zero OSC 7501 frames).
5. **`tests/integration/app-server-concurrency.test.mjs`:**
   - Delete `HC_TERMINAL_ID`, `HC_TERMINAL_SOCKET`, `HC_SOCKET`, `HERDR_ENV`, `HERDR_PANE_ID`, `HERDR_BIN_PATH`, and `HERDR_SOCKET_PATH` in `launch()` before spawning concurrent fake executors.
6. **`tests/live-herdr-core.mjs`:**
   - Define `MIN_HC_VERSION = '0.1.20'` and validate `hc --version` strictly against `^hc (\d+\.\d+\.\d+)$` using BigInt tuple comparison matching [`lib/toolchain.mjs`](../../lib/toolchain.mjs) (`>= 0.1.20`).
   - Update the missing-binary diagnostic message and record the actual observed version string in `result.hc` instead of hardcoded `'0.1.20'`.
7. **Same-change canonical doc updates (`README.md` & `docs/app-server.md`, per `docs/README.md`):**
   - Update `README.md:70-72` and `docs/app-server.md:42, 121, 143` alongside the behavioral change so no sentence contradicts `resolveRuntime` or `hc >= 0.1.20` between `TASK-014` and `TASK-015`, documenting the four behavioral trade-offs in Section 2 and the `--runtime tui` override for stdout-capturing callers inside `herdr-core` (calibrated against `hc 0.1.23`; live certification recorded separately).

### `TASK-015`: Core-First Skill, Operating Guide, and Canonical Docs Transition

Target files:
- [`skills/use-herdr-zcode/SKILL.md`](../../skills/use-herdr-zcode/SKILL.md)
- `skills/use-herdr-zcode/references/herdr-tui.md` (new file created during `TASK-015`)
- [`skills/use-herdr-zcode/references/herdr-core.md`](../../skills/use-herdr-zcode/references/herdr-core.md)
- [`HERDR.md`](../../HERDR.md)
- [`README.md`](../../README.md)
- [`docs/app-server.md`](../app-server.md)

Content migration contract:
1. **`skills/use-herdr-zcode/SKILL.md`:**
   - Promote `herdr-core` (`hc 0.1.20+`, calibrated against `hc 0.1.23`; live certification recorded separately) to the primary main-body workflow: automatic `core` selection when `HC_TERMINAL_ID` is set (`HERDR_ENV !== '1'`), explicit `--runtime core` guidance for automation/supervisors, `--runtime tui` workaround for stdout-capturing callers, Desktop-login `hc run --bg --json` and `hc attach`, supervisor flags (`--no-parent`, `--no-notify`, `--outlive-parent`, `--label`), readiness checks (`hc get --json`, `hc read`), multi-turn `hc send` rules (`--if idle` before turn 1 only; `hc send --force` warning not to bypass approvals), interactive commands vs `--non-interactive`, and fast `hc kill` + `hc rm` cleanup.
   - Explicitly **retain all runtime-common rules in `SKILL.md` main body**: coordinator/independent-evaluator split and no-child-wrapper delegation (`SKILL.md:8-10`); version/Desktop checks, `Selected:`/session ID recording, `--resume`, and `--prompt-file` (`SKILL.md:14-30`); interactive request inspection, approval/control command table (`/status`, `/allow`, `/deny`, `/choose`, `/answer`, `/stop`, `/exit`), and `cancellation unconfirmed` recovery (`SKILL.md:74-87`, shared by interactive Core and TUI); inherited caller-variable scrubbing (`references/herdr-core.md:23`); OSC 7501 pure-stdout reporting and child `HC_*`/`HERDR_*` stripping (`references/herdr-core.md:30`); and `--non-interactive` newline-per-turn vs interactive slash-command handling (`references/herdr-core.md:43`).
   - Link to [`references/herdr-core.md`](../../skills/use-herdr-zcode/references/herdr-core.md) for isolated/projected execution and to `references/herdr-tui.md` (created in `TASK-015`) for legacy `herdr 0.9.5` TUI pane operations.
   - Preserve the `#collaborate-in-tether-rendezvous-rooms` section and heading anchor unchanged.
2. **`skills/use-herdr-zcode/references/herdr-tui.md` (new):**
   - Move strictly legacy `herdr 0.9.5` TUI pane procedures from `SKILL.md` without losing rules: named-session isolation (`herdr --session ... tab create`), keeping `HERDR_*` inside the target pane shell, `pane send-text` / `pane send-keys` / bracketed paste (`\033[200~...\033[201~`), `pane read --source recent-unwrapped`, `pane process-info`, TUI `idle`/`done` screen verification (`[turn completed]`), and clean `/exit` teardown before closing detached process groups.
3. **`skills/use-herdr-zcode/references/herdr-core.md`:**
   - Keep existing path; focus on isolated execution and projected credentials (`--auth-file`, `--consume-auth-file`, `--catalog-file`, `prepare-isolated`), non-interactive failure handling, and cleanup; calibrate `hc 0.1.20` references to `hc 0.1.20+` (calibrated against `hc 0.1.23`; live certification recorded separately), including `--outlive-parent` and `--force` notes, while keeping the link back to `../SKILL.md#collaborate-in-tether-rendezvous-rooms` valid and coordinating any duplicated Core launch bullets with `SKILL.md`.
4. **`HERDR.md`:**
   - Retain the Roles table (Coordinator / Executor / Evaluator) and shared coordination principles.
   - Make `herdr-core` (`hc`) the primary operating section (`$HC_TERMINAL_ID`, `hc run --bg --name <role> --cwd "$PWD"`, `--no-parent`/`--no-notify`/`--outlive-parent`, `hc wait`/`hc get`/`hc read`/`hc send`/`hc kill`/`hc rm`, automatic `core` runtime selection).
   - Move `herdr-tui` (`HERDR_ENV=1`, `dev-herdr --subagent-pane`, `--session`, `dev-herdr --identify-caller`) into a clearly labeled Legacy section.
5. **`README.md` & `docs/app-server.md`:**
   - Complete the Core-first documentation pass beyond the same-change sentences moved to `TASK-014`: update `README.md`'s `"Use with Herdr"` section (`README.md:154-160`) to cover `herdr-core` terminal usage and OSC 7501 states (`idle`, `working`, `done`, `blocked`, `error`) alongside legacy TUI states, keep Option A behavioral trade-offs and `--runtime tui` override guidance clear, and state `"calibrated against hc 0.1.23; live certification recorded separately"` rather than claiming unexecuted live verification.

## 4. Anti-Regression Guardrails and Verification Contract

Verify `EPIC-004` exclusively through the repository's `aquarium-test-contract/v2` Make gates (see [`TESTING.md`](../../TESTING.md)) both outside and inside `herdr-core`:

```sh
env -u HC_TERMINAL_ID -u HERDR_ENV TERM=xterm-256color make test
HC_TERMINAL_ID=t999 TERM=xterm-256color make test
env -u HC_TERMINAL_ID -u HERDR_ENV make test-deploy
HC_TERMINAL_ID=t999 make test-deploy
env -u HC_TERMINAL_ID -u HERDR_ENV make test-release
HC_TERMINAL_ID=t999 make test-release
git status --porcelain
```

- Pass `TERM=xterm-256color` when running `make test` from a `TERM=dumb` non-interactive shell, because two pre-existing synthetic `PassThrough` TTY Ctrl-C tests in `tests/integration/app-server-terminal.test.mjs` require non-`dumb` `readline` handling.
- `make test-prepare` must pass all Markdown relative link and `#heading-anchor` checks across `AGENTS.md`, `README.md`, `HERDR.md`, `GLOBAL-SETUP.md`, `TESTING.md`, `docs/**/*.md`, and `skills/**/*.md`, plus `git --no-pager diff --check`.
- Before referencing the new `skills/use-herdr-zcode/references/herdr-tui.md` via a Markdown link, ensure that file exists so `verify-repo-hygiene.mjs` stays green.
- Upon closeout after explicit `EPIC-004` acceptance: promote durable outcomes into canonical docs, remove this dossier and its [`docs/todo/README.md`](README.md) entry, replace `Detailed SOT` with `Canonical Outcomes` in [`docs/roadmap/README.md`](../roadmap/README.md), and mark `EPIC-004` `Completed`.
