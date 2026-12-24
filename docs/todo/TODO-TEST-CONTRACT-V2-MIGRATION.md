# Aquarium Test Contract v2 Migration Execution Dossier

- **Roadmap Authority:** [`docs/roadmap/README.md`](../roadmap/README.md) (sole owner of Epic/Task IDs, execution order, dependencies, and lifecycle status)
- **Owning Epic:** [`EPIC-003`](../roadmap/README.md#epic-003-adopt-aquarium-test-contract-v2-make-owned-three-tier-verification-and-gaori-outer-layer-orchestration) (`TASK-010` through `TASK-013`)
- **Dossier Index:** [`docs/todo/README.md`](README.md)

This temporary execution dossier defines the engineering contract, stage bijection, waiver boundaries, negative mutation sentinels, and release packaging specifications for migrating `herdr-zcode` from `./dev test` and `./dev pack` (`dist/`) to **`Contract: aquarium-test-contract/v2`** (`AQTEST-001` through `AQTEST-015`). Do not record lifecycle status checkboxes or duplicate status tables in this file; update status solely in [`docs/roadmap/README.md`](../roadmap/README.md).

## 1. Architectural Decisions and Invariants

1. **Root `Makefile` Sole Orchestration & `./dev` Narrowing (`AQTEST-001`, `AQTEST-002`):**
   - Root `Makefile` declares `.NOTPARALLEL:` and `.PHONY` targets `test`, `test-prepare`, `test-unit`, `test-int`, `test-e2e`, `test-deploy`, `test-release`, `release-preflight`, and `release` (plus convenience aliases `setup`, `doctor`, and `install` delegating to `./dev`).
   - Aggregate targets (`test` and `release`) declare zero Make prerequisites and invoke sub-stages solely via plain recursive lines (`@$(MAKE) --no-print-directory <stage>`).
   - `./dev test` and `./dev pack` are retired in `scripts/toolchain.sh` and `scripts/dev.mjs` and fail closed with explicit pointers to `make test` and `make release`.
   - `./dev setup`, `./dev doctor [--desktop]`, `./dev run`, `./dev install [--prefix]`, `./dev node`, `./dev npm`, and installed `bin/herdr-zcode` (`scripts/toolchain.sh run`) remain intact to preserve `toolchains.env` runtime pinning without touching ambient `PATH` Node/npm.
   - `dist/` is permanently retired in favor of gitignored `RELEASE_DIR ?= release` (`/release/` in `.gitignore`).
   - `Makefile` recipes invoke `./scripts/toolchain.sh node` directly under `NO_NETWORK_ENV` (`NPM_CONFIG_OFFLINE=true`, `GIT_TERMINAL_PROMPT=0`, `GIT_ALLOW_PROTOCOL=file`, `CI=1`, `NO_COLOR=1`), contain zero `gaori` invocations, and avoid opaque `$` shell expansions inside test-runner stage recipes so static inspectors (`inspect_testing.py` / `gaori doctor --contract`) remain verifiable.
2. **Hermetic Read-Only `test-prepare` (`AQTEST-003`):**
   - `tests/prepare/verify-repo-hygiene.mjs` runs read-only (`git status --porcelain` unchanged) and validates:
     - `toolchains.env` 3-part pins, active pinned Node runtime match, and prepared SHA-512-verified cached `npm` version match;
     - `package.json` `files` manifest completeness (every declared entry exists as a regular non-symlink file; every runtime launcher, bootstrap helper, toolchain script, and `lib/*.mjs` module is included);
     - `Makefile`, `.gaori/tester.yaml` (`version: 2`), `TESTING.md` (`Contract: aquarium-test-contract/v2`, `Profile: make`, 8 required `##` headings), and `.gitignore` (`/release/`, `.gaori/*` + `!.gaori/tester.yaml`, absence of `dist/`) conformance;
     - stage test-file bijection (zero orphan `tests/*.test.mjs` files, pairwise disjoint `tests/{unit,integration,e2e,deploy,release}/` directories);
     - relative Markdown link and `#heading-anchor` reachability across `AGENTS.md`, `README.md`, `HERDR.md`, `GLOBAL-SETUP.md`, `TESTING.md`, `docs/**/*.md`, and `skills/**/*.md` (excluding fenced code blocks).
   - `make test-prepare` also executes `git --no-pager diff --check`.
3. **Out-of-Worktree Failure-Only Scratch Preservation (`AQTEST-011`):**
   - `tests/helpers/scratch.mjs` allocates disposable directories under `TEST_TMP_ROOT` or OS `tmpdir()`. On passing tests (`t.passed === true`), it restores owner write permissions (`chmod` `u+w`) recursively and removes the scratch tree; on failure, it preserves the scratch directory out of worktree and emits one compact diagnostic path line without polluting the Git worktree (`TIDE-2` clean).
4. **Installed Binary Override & Live Suite Separation (`AQTEST-006`, `AGENTS.md`):**
   - `test-e2e`, `test-deploy`, and `test-release` honor `HERDR_ZCODE_TEST_INSTALLED_BINARY` when supplied for sealed-binary verification.
   - Seatbelt-restricted environments blocking setuid `/bin/ps` fall back cleanly to non-setuid POSIX `getpgid`/`getsid` inspection in `app-server-terminal` signal-group verification without weakening the process-group/session assertion.
   - Live account, model, and Herdr suites (`tests/live-*.mjs` via `test:live-account`, `test:live-herdr`, `test:live-herdr-core`, `test:live-reporter`) remain strictly behind explicit `--authorize-live` / `--authorize-herdr` invocation and never execute inside `make test`, `make test-deploy`, `make test-release`, or `make release`.
5. **Master-Approved Zero-Dependency Waivers (`AQTEST-008`, `AQTEST-009`):**
   - `AQ-WAIVER-001` (`AQTEST-008`): Retains `toolchains.env` (`nvm` Node + SHA-512-verified cached `npm`) and Node black-box CLI E2E in place of `bun.lock` / `packageManager: "bun@..."` / Python `pytest` E2E so the standalone package remains 100% zero-dependency and executes tests on the exact pinned Node runtime used in production.
   - `AQ-WAIVER-002` (`AQTEST-009`): Retains Node.js standard-library `node:test` (`parser: node-test`) across `unit`, `int`, `e2e`, `deploy`, and `test-release` rather than adding external `vitest` / `node_modules`.

## 2. Three-Tier Stage Allocation & Coverage Traceability (`AQTEST-010`, `AQTEST-015`)

| Legacy Test Path | Target Stage & Path | Boundary & Split Rationale |
| --- | --- | --- |
| `tests/runtime-profile.test.mjs` | `test-unit` -> `tests/unit/runtime-profile.test.mjs` | Pure in-memory `parseArgs`, `classifyFailure`, `AppServerController`, and `createRuntimeProfile` transitions. |
| `tests/osc7501-reporter.test.mjs` | `test-unit` -> `tests/unit/osc7501-reporter.test.mjs` | Pure in-memory OSC 7501 framing, turn deduplication, and stream-redactor prefix buffering. |
| `tests/stream-redaction.test.mjs` (cases 1–4) | `test-unit` -> `tests/unit/stream-redaction.test.mjs` | Pure in-memory `createStreamRedactor` arbitrary chunk-split and prefix-retention invariants. |
| `tests/stream-redaction.test.mjs` (cases 5–6) | `test-int` -> `tests/integration/stream-redaction-entrypoint.test.mjs` | Spawns a local Node NDJSON fake app-server child wired to `main()` streaming output. |
| `tests/app-server-terminal.test.mjs` (pure `parseArgs` & in-memory `controllerFixture` unit cases) | `test-unit` -> `tests/unit/cli-and-catalog-rules.test.mjs` (CLI flag cases) & retained controller integration | Pure synchronous `parseArgs` mode/session-scope grammar moves to `test-unit`; fake-server & TTY/signal integration remains in `tests/integration/app-server-terminal.test.mjs`. |
| `tests/app-server-transport.test.mjs` | `test-int` -> `tests/integration/app-server-transport.test.mjs` | Local NDJSON stdio transport and Unix detached process-group signal teardown with local child processes. |
| `tests/app-server-concurrency.test.mjs` | `test-int` -> `tests/integration/app-server-concurrency.test.mjs` | Four concurrent local `fixtures/app-server-entry.mjs` child processes verifying request-ID isolation. |
| `tests/herdr-reporter.test.mjs` | `test-int` -> `tests/integration/herdr-reporter.test.mjs` | Local `fixtures/fake-herdr-reporter.mjs` subprocesses, socket routing, coalescing, and bounded hang teardown. |
| `tests/desktop-account.test.mjs` | `test-unit` (`cli-and-catalog-rules.test.mjs` pure `parseArgs`/`codingPlanRule`) + `test-int` -> `tests/integration/desktop-account.test.mjs` | Pure synchronous rule/flag checks run in `test-unit`; filesystem `O_NOFOLLOW`/FIFO/mode-`0600` zero-fill wipe, Keychain cipher child, and fake-server projected-auth flows run in `test-int`. |
| `tests/toolchain.test.mjs` | `test-unit` (`cli-and-catalog-rules.test.mjs` `readToolchains`/`assertNode`) + `test-int` (`tests/integration/desktop-runtime.test.mjs`) + `test-e2e` (`tests/e2e/toolchain-cli.test.mjs`) | Splits pure pin assertions (`unit`), local Desktop bundle `prepareDesktopRuntime`/`inspectDesktop` (`int`), and black-box `./dev` / `scripts/toolchain.sh` decoy-`PATH` & retired-subcommand CLI execution (`e2e`). |
| `tests/prepare-isolated.test.mjs` | `test-int` (`tests/integration/prepare-isolated.test.mjs`) + `test-e2e` (`tests/e2e/prepare-isolated-cli.test.mjs`) | Splits `projectIsolated`/`runPreparation` local filesystem, atomic wipe, and shared deadline integration (`int`) from `installLauncher` shell/Perl bootstrap, signal-forwarding, and embedded-Node black-box CLI (`e2e`). |
| `tests/bin-symlink.test.mjs` | `test-e2e` -> `tests/e2e/bin-symlink.test.mjs` | Black-box symlinked `bin/herdr-zcode` CLI execution in empty `HOME` / minimal `PATH` (`HERDR_ZCODE_TEST_INSTALLED_BINARY` aware). |
| `tests/desktop-check.test.mjs` | `test-e2e` -> `tests/e2e/desktop-check-cli.test.mjs` | Black-box installed `herdr-zcode --check-desktop --json` and `./dev doctor --desktop` parity across compatible, invalid, missing-helper, and stalled-probe bundles. |
| *(New)* `tests/deploy/package-install-conformance.test.mjs` | `test-deploy` | Dirty/staged-worktree-safe `/tmp` candidate snapshot -> real pinned `npm pack` -> disposable `--prefix` standalone install -> 3-way `package.json` `files` / archive / installed-tree parity + SHA-256 runtime fingerprint -> empty-`HOME` CLI smoke & read-only host `/Applications/ZCode.app` check when accessible. |
| *(New)* `tests/deploy/guardrail-negative-sentinels.test.mjs` | `test-deploy` | Isolated `/tmp` negative mutation sentinels (`AQTEST-014`) proving `verify-repo-hygiene.mjs` fails closed on `dist*`/`test-offline`, missing `.NOTPARALLEL:`, `gaori` in `Makefile`, `.gaori/tester.yaml` timeout/ID violations, `TESTING.md` contract drift, `package.json` `files` omission, and broken Markdown links/anchors. |
| *(New)* `tests/release/release-soak-and-reproducibility.test.mjs` | `test-release` | Double-pack archive & runtime-fingerprint reproducibility across two independent `/tmp` snapshots + multi-session `core`/`tui` concurrent turn, crash, and rapid `SIGHUP`/`SIGTERM`/`SIGINT` storm soak (`ESRCH` descendant absence, zero `TMPDIR` or `auth.json` leaks). |

## 3. Task Execution Boundaries (`TASK-010` through `TASK-013`)

### `TASK-010` — Root `Makefile`, `./dev test`/`pack` Retirement, Hygiene Verifier, and 4-Stage Offline Split
- Create `.NOTPARALLEL:` root `Makefile` (`RELEASE_DIR ?= release`, `NO_NETWORK_ENV` exports, 9 `.PHONY` `v2` targets + `setup`/`doctor`/`install` helpers).
- Retire `test` and `pack` commands in `scripts/toolchain.sh` and `scripts/dev.mjs`; update `.gitignore` (`dist/` -> `/release/`) and `package.json` (`"test": "make test"`, keeping `files` synchronized).
- Add `tests/helpers/scratch.mjs` (preserve-on-failure `/tmp` helper) and `tests/prepare/verify-repo-hygiene.mjs` (`--root` support).
- Relocate all 12 existing `tests/*.test.mjs` files into `tests/unit/`, `tests/integration/`, and `tests/e2e/` per Section 2 with zero lost coverage and Seatbelt-compatible process-group inspection in `tests/integration/app-server-terminal.test.mjs`.

### `TASK-011` — Dirty-Worktree-Safe `make test-deploy`, `make test-release` Soak/Reproducibility, and `make release`
- Implement `tests/deploy/package-install-conformance.test.mjs` and `tests/deploy/guardrail-negative-sentinels.test.mjs` wired to `make test-deploy`.
- Implement `tests/release/release-soak-and-reproducibility.test.mjs` wired to `make test-release`.
- Implement `scripts/release-pack.mjs` (`--preflight` for `make release-preflight` and packaging mode for `make release`, writing `<name>-<version>.tgz`, `SHA256SUMS`, and `release-manifest.json` into `RELEASE_DIR`).

### `TASK-012` — `.gaori/tester.yaml` (`v2` 8-Command Hierarchy) and Root `TESTING.md`
- Upgrade `.gaori/tester.yaml` (`version: 2`) to declare `full`, `prepare`, `unit`, `int`, `e2e`, `deploy`, `test-release`, and `release` wrapping `["make", "<target>"]` with `generic` / `node-test` parsers, `timeout_sec(parent) >= sum(sequential_children)`, and credential `redaction.patterns`.
- Author root `TESTING.md` (`Contract: aquarium-test-contract/v2`, `Profile: make`, all 8 required `##` sections, `AQ-WAIVER-001`, `AQ-WAIVER-002`, `AQTEST-015` traceability table, and opt-in `live-*` authorization rules) and tighten `verify-repo-hygiene.mjs` + negative sentinels to enforce both files fail-closed.

### `TASK-013` — Canonical Documentation Sync, Full-Tier Verification, and Closeout Preparation
- Synchronize `AGENTS.md` (`<= 12,288` B), `README.md`, `docs/README.md`, `docs/toolchains.md`, and `docs/app-server.md` with `make test`, `make test-deploy`, `make test-release`, `make release` (`release/`), and outer-layer `$use-gaori` workflows while preserving historical `EPIC-001`/`EPIC-002` roadmap entries and `docs/mulgae-herdr-zcode-gap-analysis.md`.
- Run full verification across `make test`, `make test-deploy`, `make test-release`, disposable clean-tree `make release`, Markdown link/anchor verification, and `git --no-pager diff --check`, and prepare `EPIC-003` for explicit closeout acceptance.
