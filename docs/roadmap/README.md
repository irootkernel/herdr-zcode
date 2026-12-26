# herdr-zcode roadmap

This roadmap owns the identity, status, dependencies, and ordering of planned `herdr-zcode` work. Current runtime behavior remains authoritative in source code, tests, and the canonical documents indexed from [docs/README.md](../README.md).

## Status vocabulary

- `Planned`: adopted and specified, not yet started.
- `In Progress`: implementation is active.
- `In Review`: implementation is complete and acceptance is being verified.
- `Completed`: explicit Epic or Task acceptance is complete.
- `Deferred`: intentionally postponed pending a stated prerequisite or decision.
- `Blocked`: progress cannot continue until a stated blocker is resolved.

Epic status is independent of child Task status. Completing every member Task does not complete an Epic without explicit Epic acceptance.

## Epic summary

| Epic | Status | Goal |
| --- | --- | --- |
| [EPIC-001](#epic-001-shared-core-herdr-core-runtime-and-mulgae-integration-support) | Completed | Add explicit `--runtime core` (`herdr-core 0.1.20` OSC 7501 + fast non-detached teardown) alongside default `--runtime tui` over a shared core, make `herdr-zcode` directly executable in isolated/sandboxed environments without `nvm`, and add sandbox auth projection, session tool scoping, non-interactive fail-closed handling, and independent reasoning effort control for Mulgae integration. |
| [EPIC-002](#epic-002-isolated-zcode-desktop-companion-cli) | Completed | Enable GLM-5.4 with projected credentials and provide host preparation and offline compatibility checks so isolated callers can use ZCode without managing Desktop internals. |
| [EPIC-003](#epic-003-adopt-aquarium-test-contract-v2-make-owned-three-tier-verification-and-gaori-outer-layer-orchestration) | Completed | Replace `./dev test` and `./dev pack` (`dist/`) with a root `.NOTPARALLEL:` `Makefile`, three disjoint verification tiers (`make test`, `make test-deploy`, `make test-release`), unified `make release` (`release/`), `TESTING.md` (`aquarium-test-contract/v2`), and outer-layer Gaori `v2` configuration while preserving the zero-dependency Node.js runtime. |
| [EPIC-004](#epic-004-environment-aware-herdr-core-runtime-selection-and-core-first-operations-transition) | Completed | Auto-select the `core` runtime when `--runtime` is omitted inside `herdr-core` (`HC_TERMINAL_ID` set and `HERDR_ENV !== '1'`) while preserving explicit `--runtime <tui\|core>`, isolate test environments from ambient `HC_*`/`HERDR_*` variables, align `tests/live-herdr-core.mjs` to `hc >= 0.1.20`, and restructure `HERDR.md`, `skills/use-herdr-zcode/`, `README.md`, and `docs/app-server.md` around `herdr-core` (`hc 0.1.20+`, calibrated on `0.1.23`) as the primary runtime. |
| [EPIC-005](#epic-005-retire-legacy-herdr-tui-runtime-and-finalize-single-herdr-core-v020-package) | In Progress | Retire the legacy `herdr-tui` (`--runtime tui`, `lib/herdr-reporter.mjs`, `skills/use-herdr-zcode/references/herdr-tui.md`, and `HERDR_ENV` runtime branching) surface, unify `herdr-zcode` on the single `core` runtime (`hc >= 0.1.20`, OSC 7501, non-detached fast `SIGHUP` teardown) with `--version --json` reporting `runtimes: ["core"]` (`package.json` `files` `26 -> 25`, `28 -> 27` archived/installed files, `21 -> 20` non-`.md` release fingerprint inputs, `20 -> 19` Mulgae companion runtime files), and finalize the `v0.2.0` release candidate for lockstep `mulgae` `TASK-137` adoption. |

## Adopted execution order

Execute `EPIC-001` Tasks sequentially in table order (`TASK-001` through `TASK-006`). Each Task after `TASK-001` depends on completion and verification of the preceding Task.

`EPIC-002` builds on the completed `EPIC-001`. Execute `TASK-007`, then `TASK-008`, then `TASK-009`. Each Task after `TASK-007` depends on completion and verification of the preceding Task.

`EPIC-003` builds on the completed `EPIC-001` and `EPIC-002`. Execute `TASK-010`, then `TASK-011`, then `TASK-012`, then `TASK-013`. Each Task after `TASK-010` depends on completion and verification of the preceding Task.

`EPIC-004` builds on the completed `EPIC-001`, `EPIC-002`, and `EPIC-003`. Execute `TASK-014`, then `TASK-015`. `TASK-015` depends on completion and verification of `TASK-014`.

`EPIC-005` builds on the completed `EPIC-001`, `EPIC-002`, `EPIC-003`, and `EPIC-004`. Execute `TASK-016`, then `TASK-017`. `TASK-017` depends on completion and verification of `TASK-016`. Keep host `~/.local/bin/herdr-zcode` untouched while `Gul INIT-08` is active so installed `mulgae` (`v0.1.28`) preserves its 20-file companion package digest until `mulgae` `TASK-137` adopts the 19-file `v0.2.0` manifest in lockstep.

`Planned` records an approved work definition; moving a Task or Epic to `In Progress`, `In Review`, or `Completed` requires implementation and recorded verification evidence. Release, npm packing/installation, commits, pushes, and downstream `mulgae` integration remain separate from individual Task completion.

---

## EPIC-001: Shared-core herdr-core runtime and Mulgae integration support

Status: Completed

Canonical Outcomes: [CLI and automation](../../README.md), [Herdr operations](../../HERDR.md), [app-server architecture and certification](../app-server.md), and [toolchain and standalone installation](../toolchains.md).

Goal: evolve `herdr-zcode` into a dual-runtime standalone CLI supporting both legacy `herdr 0.9.5` (`--runtime tui`, default) and `herdr-core 0.1.20` (`--runtime core`) over one shared protocol/controller/account core with minimal runtime adapters, while satisfying every runtime, security, lifecycle, and session-control requirement needed for `mulgae` to run ZCode inside isolated `herdr-core` + Seatbelt panes using Grok-parity `Read`/`Write` scratch delivery.

The [app-server architecture](../app-server.md) and [CLI guide](../../README.md) document these architectural boundaries.

- **Explicit runtime selection (`--runtime <tui|core>`, default `tui`, no `auto`)**: omitting `--runtime` preserves existing legacy `herdr 0.9.5` TUI behavior 100%; `--runtime core` deterministically enables OSC 7501 reporting, non-detached child ownership, and fast `SIGHUP`/`SIGTERM` teardown without ambient environment-variable guessing.
- **Shared core + thin runtime adapters (no duplicated controller/entrypoint/client)**: one `bin/herdr-zcode-app.mjs`, one `AppServerController` computing one canonical structured status snapshot, one `AppServerClient`, one `desktop-account.mjs` overlay/redactor engine, and one `desktop-runtime.mjs`. Runtime differences stay confined to `lib/runtime-profile.mjs` and the two thin reporter adapters (`lib/herdr-reporter.mjs` for `tui`, `lib/osc7501-reporter.mjs` for `core`).
- **Standalone direct CLI launch**: `./dev` keeps strict `toolchains.env` `nvm` Node/npm pinning for development, tests, and packaging, while installed `bin/herdr-zcode` falls back deterministically from pinned `nvm` Node to `ZCode.app/Contents/MacOS/ZCode` (`ELECTRON_RUN_AS_NODE=1`) with zero ambient `PATH` Node lookup, allowing direct `herdr-zcode` execution in empty-`HOME` / `PATH=/usr/bin:/bin` sandboxes.
- **Grok-parity delivery (keep `herdr-zcode` thin)**: no `mulgae`-specific `--output-file`, `--output-mode`, or `--completion-nonce` logic inside `herdr-zcode`. Under `mulgae`, ZCode receives `terminal.send` instructions to `Read` `prompt.md` and `Write` the staged output file while outer macOS Seatbelt `ReadOnlyRoots` enforces read-only protection on the target repository.
- **Repository boundary (non-goals)**: no modifications to `mulgae` (`BashGate` regex narrowing, `zcodeTerminalProfile`, host Keychain projection, `doctor`, `qualifier`); those belong to a separate downstream `mulgae` Epic.

| Task | Status | Objective | Verification |
| --- | --- | --- | --- |
| TASK-001 | Completed | Introduce `lib/runtime-profile.mjs` and `--runtime <tui|core>` (default `tui`, no `auto`); extract shared failure classification (`classifyFailure`) and canonical rich status (`starting`, `idle`, `working`, `done`, `blocked` + `kind`, `error`, `unknown`) in `AppServerController` (keeping backward-compatible `controller.state()` and legacy `tui` reporter adapter while fixing `turn.failed` / `error_*` false-success reporting). | All existing offline suites (`./dev test`) pass unchanged; new unit/entrypoint tests verify `--runtime` validation, canonical transitions (`idle -> working -> done`, cancelled `-> idle`, `turn.failed` / `1308` / `1302` / `429` / `401` / `auth_failed` / `error_*` -> `blocked(kind)` or `error`), and legacy `tui` mapping. |
| TASK-002 | Completed | Add thin `lib/osc7501-reporter.mjs` emitting `\x1b]7501;state=...[:kind=...]\x07` after redactor flush with sanitized, secret-free payloads; parameterize `AppServerClient` (`detached`, `terminateTimeout`, immediate signal teardown) and `bin/herdr-zcode-app.mjs` so `core` runs non-detached (`detached: false`, same PGID/SID), completes `SIGHUP`/`SIGTERM` teardown well under 150ms with zero orphan descendants, and reports non-interactive startup auth/config failures via OSC 7501 instead of silent pre-report exit. | Offline OSC 7501 emitter/redaction-split tests; fake-app-server `core` lifecycle tests (`idle -> working -> done`, `blocked:kind=quota\|rate_limit\|auth`, `error`, startup auth block); real child-process `SIGHUP` timing (<100ms) and `ESRCH` descendant-absence tests; `tui` detached-group tests remain green. |
| TASK-003 | Completed | Make `bin/herdr-zcode` directly runnable without `nvm`/`$HOME` by falling back from pinned `nvm` Node to `ZCode.app/Contents/MacOS/ZCode` (`ELECTRON_RUN_AS_NODE=1`, honoring `--app-bundle` / `HERDR_ZCODE_APP_BUNDLE`) while keeping `./dev` strict `toolchains.env` pins intact; update `assertNode({ allowEmbeddedElectron })` and add `--version --json`; fix `lib/desktop-runtime.mjs` to prefer `--runtime-dir`/`TMPDIR` over `/Volumes/RootKernel/tmp`, support `--no-copy-catalog` and `--skip-desktop-inspect`, and strip **both `HC_*` and `HERDR_*`** from child env. | Offline tests under empty `HOME`, unset `NVM_DIR`, `PATH=/usr/bin:/bin` (including decoy `node` on `PATH` and symlinked `bin/herdr-zcode`); existing `tests/toolchain.test.mjs` pin guards stay green; `HC_*` stripping, `--version --json`, `--runtime-dir`/`TMPDIR` scratch-root, and `--no-copy-catalog` tests pass. |
| TASK-004 | Completed | Refactor `lib/desktop-account.mjs` to share catalog-overlay construction, provider matching, header dispatch, and `createStreamRedactor` between Desktop storage and sandboxed projected credentials; add `--auth-file <path>` and `--consume-auth-file` with fail-closed `0600` owner-only regular non-symlink validation, zero-fill + `unlink` before spawning `ZCode`, and zero `~/.zcode`, Keychain, or `codesign` access. | Offline tests for valid/malformed/wrong-mode/symlink `--auth-file`, proof that `--consume-auth-file` unlinks before child spawn, stream redaction of projected keys across split chunks, `builtinRevision` alignment with `configPath`, and zero reads of `~/.zcode` or Keychain; existing `tests/desktop-account.test.mjs` stays green. |
| TASK-005 | Completed | Add ZCode `0.17.1` `session/create` scoping flags (`--tool-allowlist <csv>` preserving `""` as `[]`, `--tool-denylist <csv>`, `--disable-mcp`, `--disable-title-gen`, `--disable-offpeak`, `--disable-dynamic-workflow`, repeatable `--additional-dir <path>`, `--persistence <immediate\|deferred>`), `--non-interactive` + `--interaction-policy <deny\|block>` + `--auto-resolve-questions` (covering `alwaysAsk`/`userInteraction` precedence over `yolo`, disabling slash-command hijacking and interactive chrome), and independent `--reasoning-effort` (`--thought-level` + `session/setThoughtLevel` + `reasoningLevel` response verification + `--preserve-default-model` / default-model preservation when `--model` omitted in non-interactive mode). | Offline fake-app-server tests covering empty `toolAllowlist: []`, Grok-parity tool sets (`Read,Grep,Glob,Write`, `Read,Bash,Write`, `Read,Write`), `toolDenylist`, `mcpServers: []`, `titleGenerationEnabled: false`, `additionalDirectories`, `alwaysAsk`/`userInteraction` handling in `deny` and `block` policies, slash-prefixed prompt passthrough, independent `--reasoning-effort` and mismatch rejection, and unchanged `tui` defaults. |
| TASK-006 | Completed | Update `package.json` `files` manifest for all new modules; add opt-in live certification harness (`tests/live-herdr-core.mjs`, `test:live-herdr-core`) against real `herdr-core 0.1.20` (`hc`) and `ZCode.app >= 3.18.2` verifying OSC 7501 `reported == true` / `turn >= 1`, `--auth-file`, tool scoping, out-of-`--cwd` `Read` + `Write` under `mode: yolo` + `--additional-dir`, and zero-orphan `hc kill` teardown; verify `./dev test`, `./dev pack`, and `./dev install`; promote durable outcomes to canonical docs (`README.md`, `HERDR.md`, `docs/app-server.md`, `docs/toolchains.md`) and prepare Epic closeout. | `./dev test`, `./dev pack`, standalone `./dev install` smoke (`--version`, `--version --json`, `--help` in empty `HOME`), live `test:live-herdr-core` against isolated `HC_SESSION` (never touching the operator's default `herdr-core`), zero `tui` regression, relative link & `git diff --check` verification. |

### Epic acceptance

- [x] Every member Task (`TASK-001` through `TASK-006`) is implemented and verified with recorded evidence matching its verification criteria.
- [x] `tui` (`--runtime tui` and default omitted flag) preserves 100% backward compatibility with legacy `herdr 0.9.5` and all pre-existing offline tests (`./dev test`), with zero duplicated controller/client/entrypoint code between `tui` and `core`.
- [x] `herdr-zcode --runtime core` runs directly via the installed `herdr-zcode` executable under empty `HOME`, unset `NVM_DIR`, and `PATH=/usr/bin:/bin`, emits valid OSC 7501 state/blocked/error transitions (`Terminal.reported == true`, `turn >= 1`), never emits `idle` on turn failure, strips `HC_*` and `HERDR_*` from child env, and leaves zero surviving `ZCode` processes after `SIGHUP`/`hc kill` (<150ms teardown budget).
- [x] Sandbox-safe execution (`--auth-file --consume-auth-file`, `--runtime-dir`/`TMPDIR`, `--tool-allowlist`, `--tool-denylist`, `--disable-mcp`, `--disable-title-gen`, `--non-interactive`, `--additional-dir`, `--reasoning-effort`) is verified offline and in live `herdr-core 0.1.20` + `ZCode.app >= 3.18.2` certification (including out-of-`--cwd` scratch `Read` + `Write` under `mode: yolo`).
- [x] `package.json` `files`, `./dev pack`, and `./dev install` bundle every new module cleanly without breaking `./dev` toolchain pinning.
- [x] Durable behavior, architecture, CLI contracts, and testing guidance are promoted into `README.md`, `HERDR.md`, `docs/app-server.md`, and `docs/toolchains.md`; `Detailed SOT` is replaced with `Canonical Outcomes`; the temporary dossier and its `docs/todo/README.md` entry are removed upon closeout; and explicit Epic acceptance is granted.

---

## EPIC-002: Isolated ZCode Desktop companion CLI

Status: Completed

Canonical Outcomes: [CLI and automation](../../README.md), [Herdr operations](../../HERDR.md), [app-server architecture and certification](../app-server.md), and [toolchain and standalone installation](../toolchains.md).

Goal: support GLM-5.4 with projected credentials and make `herdr-zcode` responsible for Desktop bundle inspection, active catalog selection, and trusted-host credential projection. Mulgae owns the outer sandbox, review workflow, and downstream integration qualification.

| Task | Status | Objective | Verification |
| --- | --- | --- | --- |
| TASK-007 | Completed | Add `--catalog-file` to projected `tui` and `core` sessions. Bind the same validated catalog to account/model selection and the app-server, with exact Coding Plan API matching. Fail closed on unverified explicit reasoning in noninteractive Core. | Projected rev `48` selects GLM-5.4; invalid files or catalogs fail before app-server launch with no fallback; omitted model and effort preserve fresh-session defaults; explicit effort is verified before prompt delivery. |
| TASK-008 | Completed | Add offline `--check-desktop --json`, with structured failures from both shell bootstrap and the JavaScript toolchain guard. Reuse Desktop inspection across entry points. | Installed-launcher tests with empty `HOME` and minimal `PATH` cover compatible, missing, invalid, below-minimum, and invalid embedded-runtime fixtures. The probe performs no account or Keychain access, app-server launch, or network calls. |
| TASK-009 | Completed | Add trusted-host `prepare-isolated`, advertise the companion CLI, package the `0.2.0` candidate, and extend the live Core harness for the installed GLM-5.4 path. | Verify private projection, catalog and receipt integrity, deadline and cleanup, tarball-to-install provenance and fingerprint coverage, and standalone command smoke tests. |

### Epic acceptance

- [x] All three Tasks are verified with recorded evidence. The final candidate passes the offline suite, package-content checks, and installed smoke checks.
- [x] The offline launch-adapter test observes authentication-file consumption before app-server spawn. The exact installed candidate completes one authorized real GLM-5.4 / `max` turn with ZCode.app `4.0.0` and `hc 0.1.20`. Live evidence includes auth-file absence before prompt delivery, unchanged native Desktop state, and confirmed absence of all owned processes after cleanup.
- [x] The installed candidate's Git SHA, version, package fingerprint, and verification results are recorded for Mulgae `EPIC-019`. Mulgae owns the separate `TASK-095` Seatbelt and BashGate qualification.
- [x] Durable outcomes are promoted into the canonical CLI, operations, architecture, and toolchain documents. Explicit Epic acceptance governs the status transition and dossier retirement.

The verified producer is version `0.2.0` at `16e2647b396fa84c62086ae9766bacdf4fe334a6`. The archive SHA-256 is `9bca9ae6132e26b43c31c3329c287f98b375ee9905aca32eddb0521c21e53511`. The installed runtime fingerprint for Mulgae is `e23505b5eac11bac202461fad2c1882e61347edfc21c9e658a499510bc794111`. The disposable installation matched all 28 archived files and passed the CLI smoke checks. The installed candidate completed a real GLM-5.4 max turn with matching output, pre-prompt auth consumption, unchanged Desktop state, and all owned processes gone after cleanup.

---

## EPIC-003: Adopt Aquarium Test Contract v2, Make-Owned Three-Tier Verification, and Gaori Outer-Layer Orchestration

Status: Completed

Canonical Outcomes: [Make targets](../../Makefile), [test contract and waivers](../../TESTING.md), [Gaori v2 runner mapping](../../.gaori/tester.yaml), [CLI and automation](../../README.md), [toolchain and standalone installation](../toolchains.md), and [app-server architecture and certification](../app-server.md).

Goal: unify `herdr-zcode`'s verification and release packaging UX onto `Contract: aquarium-test-contract/v2` (`AQTEST-001` through `AQTEST-015`) with a root `.NOTPARALLEL:` `Makefile` (`make test`, `make test-deploy`, `make test-release`, and `make release` into `release/`), retire `./dev test`, `./dev pack`, and `dist/`, track outer-layer `.gaori/tester.yaml` (`version: 2`, 8 canonical commands), and preserve the zero-dependency Node.js standard-library runtime and `toolchains.env` pins.

| Task | Status | Objective | Verification |
| --- | --- | --- | --- |
| TASK-010 | Completed | Introduce `.NOTPARALLEL:` root `Makefile` with `NO_NETWORK_ENV`, retire `./dev test` and `./dev pack` (`dist/` -> `/release/`), add failure-preserving `/tmp` scratch helper and read-only `verify-repo-hygiene.mjs`, and split the 12 existing offline test suites into `tests/{unit,integration,e2e}/` with 1-to-1 bijection and Seatbelt-compatible process-group inspection. | `make test` (`test-prepare` -> `test-unit` -> `test-int` -> `test-e2e`) passes with zero lost assertions; `./dev test` and `./dev pack` fail closed; `./dev doctor`, `./dev run`, and `bin/herdr-zcode` remain unbroken; `git status --porcelain` stays clean. |
| TASK-011 | Completed | Implement dirty/staged-worktree-safe `make test-deploy` (disposable `/tmp` candidate snapshot, pinned `npm pack`, standalone `--prefix` install, 3-way `package.json` `files`/archive/install parity, SHA-256 runtime fingerprint, empty-`HOME` CLI smoke, and `AQTEST-014` negative mutation sentinels), `make test-release` (double-pack reproducibility and multi-session `core`/`tui` signal-storm soak), and `make release` (`release-preflight` + `scripts/release-pack.mjs` writing into `release/`). | `make test-deploy` passes on both clean and dirty worktrees; negative mutation sentinels fail closed; `make test-release` passes with zero orphan PIDs or scratch leaks; disposable clean-tree `make release` produces `.tgz`, `SHA256SUMS`, and `release-manifest.json` in `release/`. |
| TASK-012 | Completed | Upgrade `.gaori/tester.yaml` (`version: 2`) to the 7 mandatory `v2` short command IDs (`full`, `prepare`, `unit`, `int`, `e2e`, `deploy`, `test-release`) plus `release` with `node-test`/`generic` parsers, valid timeout hierarchy, and secret redaction, and author root `TESTING.md` (`Contract: aquarium-test-contract/v2`, `Profile: make`, Master-approved `AQ-WAIVER-001` and `AQ-WAIVER-002`, and `AQTEST-015` traceability matrix). | `.gaori/tester.yaml` and `TESTING.md` pass `verify-repo-hygiene.mjs` structural checks, timeout-hierarchy checks, waiver completeness checks, and negative mutation sentinels. |
| TASK-013 | Completed | Synchronize `AGENTS.md` (`<= 12,288` B), `README.md`, `docs/README.md`, `docs/toolchains.md`, and `docs/app-server.md` with Make/Gaori `v2` verification and `release/` packaging, verify all tiers end-to-end, and prepare `EPIC-003` closeout. | `make test`, `make test-deploy`, `make test-release`, and clean-tree `make release` pass with zero worktree residue; all Markdown relative links and `#heading-anchor` targets resolve; `git --no-pager diff --check` passes. |

### Epic acceptance

- [x] Every member Task (`TASK-010` through `TASK-013`) is implemented and verified with recorded evidence.
- [x] Root `Makefile` owns `.NOTPARALLEL:` serial execution across `test` (`test-prepare` -> `test-unit` -> `test-int` -> `test-e2e`), `test-deploy`, `test-release`, and `release` (`release-preflight` -> `test` -> `test-deploy` -> `test-release` -> `release/`), and `./dev test`, `./dev pack`, and `dist/` are retired.
- [x] `./dev setup`, `./dev doctor [--desktop]`, `./dev install`, `./dev run`, and installed `bin/herdr-zcode` (`--runtime tui|core`, `--check-desktop --json`, `prepare-isolated`) preserve existing runtime behavior and `toolchains.env` pins without external package dependencies.
- [x] `TESTING.md` (`Contract: aquarium-test-contract/v2`, `Profile: make`, `AQ-WAIVER-001`, `AQ-WAIVER-002`, `AQTEST-015` traceability) and `.gaori/tester.yaml` (`version: 2`, 8 canonical IDs, timeout hierarchy, redaction) pass all structural and behavioral gates while leaving the Git worktree untracked-clean.
- [x] Durable outcomes are promoted into canonical documentation, and explicit Epic acceptance governs `Detailed SOT` retirement and `Completed` transition.

---

## EPIC-004: Environment-Aware herdr-core Runtime Selection and Core-First Operations Transition

Status: Completed

Canonical Outcomes: [CLI and automation](../../README.md), [Herdr operations](../../HERDR.md), [executor skill](../../skills/use-herdr-zcode/SKILL.md), [app-server architecture and certification](../app-server.md), and [runtime profile](../../lib/runtime-profile.mjs).

Goal: eliminate silent no-op reporting and detached orphan `ZCode app-server` hazards when `herdr-zcode` is launched inside `herdr-core` without `--runtime core`, keep offline test suites deterministic under ambient `herdr-core` environments, align live Core certification to `hc >= 0.1.20`, and transition canonical operating guides and the paired `use-herdr-zcode` skill to `herdr-core` (`hc 0.1.20+`, calibrated on `0.1.23`) as the primary runtime while retaining legacy `herdr-tui` (`herdr 0.9.5`) compatibility. This Epic supersedes `EPIC-001`'s omitted-`--runtime` `tui` default solely when launched inside `herdr-core` (`HC_TERMINAL_ID` non-blank and `HERDR_ENV !== '1'`), leaving historical `EPIC-001` records untouched while preserving explicit `--runtime <tui|core>` and the `tui` default outside `herdr-core` and inside `herdr-tui`.

| Task | Status | Objective | Verification |
| --- | --- | --- | --- |
| TASK-014 | Completed | Add pure `resolveRuntime(explicitRuntime, env = {})` in `lib/runtime-profile.mjs` and thread `env` into `parseArgs(argv, env = {})` in `bin/herdr-zcode-app.mjs` so omitting `--runtime` selects `core` when `HC_TERMINAL_ID` is non-blank and `HERDR_ENV !== '1'` and `tui` otherwise (keeping explicit `--runtime <tui\|core>` deterministic and rejecting `--runtime auto`); update `--help` text; scrub ambient `HC_*`/`HERDR_*` in integration test harnesses (`tests/integration/app-server-terminal.test.mjs` including removing `...process.env` overrides at lines 136 and 314, and `tests/integration/app-server-concurrency.test.mjs`); add unit and integration tests for auto-selection, tie-breaking, and explicit overrides; relax `tests/live-herdr-core.mjs` from exact `hc 0.1.20` equality to 3-part SemVer `>= 0.1.20` while recording the observed `hc` version; and update directly affected runtime-selection and live-`hc` prerequisite sentences in `README.md` and `docs/app-server.md` in the same change (including behavioral trade-offs and `--runtime tui` override guidance for stdout-capturing callers inside `herdr-core`). | `env -u HC_TERMINAL_ID -u HERDR_ENV TERM=xterm-256color make test` and `HC_TERMINAL_ID=t999 TERM=xterm-256color make test` (`test-prepare`, `test-unit`, `test-int`, `test-e2e`) pass cleanly; `--version --json` schema stays unchanged; unit and integration tests prove OSC 7501 + non-detached fast `SIGHUP` teardown on omitted `--runtime` under `HC_TERMINAL_ID` and `tui` behavior on explicit `--runtime tui` or `HERDR_ENV=1`. |
| TASK-015 | Completed | Restructure `skills/use-herdr-zcode/SKILL.md` around `herdr-core` (`hc 0.1.20+`, calibrated against `hc 0.1.23`), retaining runtime-common rules (coordinator/evaluator split, `--version`/`--check-desktop`/`--resume`/`--prompt-file`, interactive approval/control table, and `cancellation unconfirmed` handling) in `SKILL.md` while extracting legacy `herdr 0.9.5` TUI mechanics into `skills/use-herdr-zcode/references/herdr-tui.md`; focus `skills/use-herdr-zcode/references/herdr-core.md` on isolated/projected execution calibrated against `hc 0.1.23` (live certification recorded separately); promote `herdr-core` (`hc`) as primary in `HERDR.md` alongside a Legacy `herdr-tui` section; update `README.md` (including its `"Use with Herdr"` section for `herdr-core` and OSC 7501 states `idle`/`working`/`done`/`blocked`/`error`) and `docs/app-server.md` with Core-first guidance and `--runtime tui` trade-off notes; and run full 3-tier offline verification. | `make test`, `make test-deploy`, and `make test-release` pass both outside (`env -u HC_TERMINAL_ID -u HERDR_ENV`) and inside (`HC_TERMINAL_ID=t999`) `herdr-core` (with `TERM=xterm-256color` for `make test`) with zero worktree residue (`git status --porcelain` clean of untracked artifacts); `make test-prepare` validates every Markdown relative link and `#heading-anchor` target (preserving `#collaborate-in-tether-rendezvous-rooms`) and passes `git --no-pager diff --check`. |

### Epic acceptance

- [x] Every member Task (`TASK-014` and `TASK-015`) is implemented and verified with recorded evidence.
- [x] Omitting `--runtime` inside `herdr-core` (`HC_TERMINAL_ID` non-blank and `HERDR_ENV !== '1'`) deterministically selects `core` (OSC 7501 reporting, `detached: false`, `fastTeardown: true`), while plain terminals, `herdr-tui` (`HERDR_ENV=1`), and explicit `--runtime tui` / `--runtime core` behave deterministically and `--runtime auto` remains rejected.
- [x] `--version --json` schema (`runtimes: ['tui', 'core']`, `capabilities`) and `package.json` `files` packaging parity remain unbroken, and all three offline tiers (`make test`, `make test-deploy`, `make test-release`) pass deterministically both outside (`env -u HC_TERMINAL_ID -u HERDR_ENV`) and inside (`HC_TERMINAL_ID=t999`) a `herdr-core` environment (with `TERM=xterm-256color` for `make test`).
- [x] `tests/live-herdr-core.mjs` validates `hc >= 0.1.20` SemVer and reports the observed `hc` version without executing live tests during automatic Make/Gaori gates.
- [x] `HERDR.md`, `skills/use-herdr-zcode/` (`SKILL.md`, `references/herdr-core.md`, `references/herdr-tui.md`), `README.md`, and `docs/app-server.md` reflect `herdr-core` (`hc 0.1.20+`, calibrated against `hc 0.1.23`; live certification recorded separately) as primary while preserving legacy `herdr-tui` guidance; all 3 offline tiers pass; and explicit Epic acceptance governs `Detailed SOT` retirement and `Completed` transition.

---

## EPIC-005: Retire Legacy herdr-tui Runtime and Finalize Single herdr-core v0.2.0 Package

Status: In Progress

Detailed SOT: [TODO-HERDR-CORE-SINGLE-RUNTIME.md](../todo/TODO-HERDR-CORE-SINGLE-RUNTIME.md).

Goal: complete `herdr-zcode`'s transition to the `Aquarium First Impact` single-multiplexer architecture (`herdr-core` only) ahead of the `v0.2.0` release by retiring `--runtime tui`, deleting `lib/herdr-reporter.mjs` and `skills/use-herdr-zcode/references/herdr-tui.md`, updating `package.json` `files` (`26 -> 25` entries; `28 -> 27` archived/installed files; `21 -> 20` non-`.md` `release-pack.mjs` runtime fingerprint inputs; `20 -> 19` Mulgae `zcodeRuntimeFiles` entries) and `--version --json` (`runtimes: ["core"]`), preserving explicit `--runtime core` compatibility for `mulgae`, and recording the exact package SHA-256 fingerprints for lockstep `mulgae` `TASK-137` adoption without mutating host `~/.local/bin/herdr-zcode` while `Gul INIT-08` runs.

| Task | Status | Objective | Verification |
| --- | --- | --- | --- |
| TASK-016 | Completed | Retire the `tui` runtime profile in `lib/runtime-profile.mjs` and `bin/herdr-zcode-app.mjs` (`RUNTIMES = ['core']`, defaulting unconditionally to `core`, accepting optional explicit `--runtime core`, and failing closed with `exit 1` on `--runtime tui`, `--runtime auto`, or unknown values per existing CLI argument error handling while continuing to strip `HC_*`/`HERDR_*` from child environments); delete `lib/herdr-reporter.mjs` and remove it from `package.json` `files` (`26 -> 25` entries; `28 -> 27` archived/installed files; `20 -> 19` Mulgae runtime files) plus retire TUI-only scripts/test fixtures; update `--version --json` to emit `runtimes: ["core"]` with all five companion `capabilities` intact; and realign unit, integration, E2E, `test-deploy`, and `test-release` suites onto the single `core` runtime. | `make test`, `make test-deploy` (including 3-way `27`-file `package.json`/archive/install parity and `AQTEST-014` negative mutation sentinels), and `make test-release` pass cleanly in disposable `/tmp` roots with host `~/.local/bin/herdr-zcode` untouched; `--runtime tui` and `--runtime auto` fail closed with `exit 1` before app-server launch. |
| TASK-017 | Completed | Delete `skills/use-herdr-zcode/references/herdr-tui.md` and reconcile `skills/use-herdr-zcode/SKILL.md`, `skills/use-herdr-zcode/references/herdr-core.md`, `HERDR.md`, `GLOBAL-SETUP.md`, `README.md`, `docs/app-server.md`, `docs/toolchains.md`, `TESTING.md`, and `AGENTS.md` (`<= 12,288` B) to the single `herdr-core` runtime (`[C] <role>-<id>` / `c-<role>-<id>` naming and updated package counts), verify clean-tree `make release` in a disposable `/tmp` clone (`20` non-`.md` `runtimeFingerprintSHA256` inputs), and record the `v0.2.0` archive and `19`-file Mulgae companion SHA-256 fingerprints for lockstep `mulgae` `TASK-137` handoff. | `make test`, `make test-deploy`, `make test-release`, and disposable clean-tree `make release` pass with zero broken Markdown relative links or `#heading-anchor` targets, zero `git --no-pager diff --check` issues, and untouched `~/.local/bin/herdr-zcode`. |

### Epic acceptance

- [ ] `TASK-016` and `TASK-017` are implemented and verified across `make test`, `make test-deploy`, `make test-release`, and disposable clean-tree `make release` with zero worktree residue.
- [ ] `herdr-zcode` defaults unconditionally to `core` (`RUNTIMES = ['core']`, OSC 7501 reporting, `detached: false`, `fastTeardown: true`), accepts explicit `--runtime core` for `mulgae` compatibility, rejects `--runtime tui` and `--runtime auto` with `exit 1`, and reports `runtimes: ["core"]` plus `capabilities: ["core", "osc7501", "catalogFile", "prepareIsolated", "checkDesktop"]` on `--version --json`.
- [ ] `lib/herdr-reporter.mjs` and `skills/use-herdr-zcode/references/herdr-tui.md` are deleted, `package.json` `files` (`25` entries) passes 3-way `27`-file archive/install parity (`20` non-`.md` `release-pack.mjs` fingerprint inputs), and the `19`-file companion runtime SHA-256 fingerprint is recorded for lockstep `mulgae` `TASK-137` adoption.
- [ ] Host `~/.local/bin/herdr-zcode` remains untouched until `Gul INIT-08` completes and `mulgae` `TASK-137` is ready for Sync Window 1 lockstep installation; canonical docs are reconciled, `Detailed SOT` is replaced with `Canonical Outcomes`, and the temporary dossier is retired upon Master's explicit Epic acceptance.
