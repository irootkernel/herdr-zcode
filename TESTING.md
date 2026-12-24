# Testing Contract and Verification Guide

This document enrolls `herdr-zcode` in `aquarium-test-contract/v2` and records the repository's three disjoint verification tiers, unified clean-tree release packaging gate, outer-layer Gaori mapping, E2E isolation boundaries, coverage traceability, and Master-approved zero-dependency waivers.

## Contract

- Contract: aquarium-test-contract/v2
- Profile: make
- Enrollment status: Active (`Makefile` is the sole top-level test and release orchestration authority with `.NOTPARALLEL:` and zero `gaori` invocations inside Make recipes).

## Canonical Commands

Prepare the pinned development toolchain once after checkout or after updating [`toolchains.env`](toolchains.env):

- `./dev setup` — prepares the SHA-512-verified `npm` archive declared in `toolchains.env` under `${HERDR_ZCODE_TOOLCHAIN_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/herdr-zcode/toolchains}` after the declared `nvm` Node version is installed.
- `./dev doctor [--desktop]` — reports declared and actual `node`/`npm` versions, executable real paths, and optional Desktop bundle inspection.

Run automated verification and packaging exclusively through root Make targets (invoked via outer-layer `$use-gaori` in Aquarium workflows):

- `make test` — Tier-1 everyday development and per-task offline gate (`test-prepare` -> `test-unit` -> `test-int` -> `test-e2e` serially with zero Make prerequisites).
- `make test-prepare` — read-only toolchain pin, `package.json` manifest, `Makefile`/`.gaori/tester.yaml`/`TESTING.md`/`.gitignore` structural conformance, Markdown relative link and `#heading-anchor` verification, and `git --no-pager diff --check`.
- `make test-unit` — pure in-memory unit suites (`tests/unit/*.test.mjs`).
- `make test-int` — local filesystem, `O_NOFOLLOW`/FIFO/`0600` zero-fill auth projection, Keychain cipher, and fake app-server/reporter integration suites (`tests/integration/*.test.mjs`).
- `make test-e2e` — black-box CLI execution of `bin/herdr-zcode` symlinks, `--check-desktop --json`, `prepare-isolated`, Perl shell bootstrap, and `./dev` pin enforcement (`tests/e2e/*.test.mjs`).
- `make test-deploy` — Tier-2 Epic and Initiative closeout gate (`tests/deploy/*.test.mjs`): dirty/staged-worktree-safe `/tmp` candidate snapshot, real pinned `npm pack`, standalone `--prefix` installation, 3-way manifest/archive/install byte parity, runtime SHA-256 fingerprinting, empty-`HOME` standalone CLI checks, and 18 `AQTEST-014` negative mutation sentinels.
- `make test-release` — Tier-3 version-release verification gate (`tests/release/*.test.mjs`): independent double-pack archive and fingerprint reproducibility plus multi-session `core`/`tui` turn, crash, quota, and `SIGHUP`/`SIGTERM` signal-storm soak.
- `make release-preflight` — verifies clean committed Git worktree (`git status --porcelain` empty), 3-part SemVer `package.json` and `toolchains.env` declarations, and optional `RELEASE_TAG=v<version>` parity.
- `make release` — unified clean-tree release gate (`release-preflight` -> `test` -> `test-deploy` -> `test-release` -> `scripts/release-pack.mjs`), writing `<name>-<version>.tgz`, `SHA256SUMS`, and `release-manifest.json` into gitignored `RELEASE_DIR` (default `release/`).

Retired legacy commands (`./dev test`, `./dev pack`, `dist*`, `DIST_DIR`, `test-offline`, `test-online`) are prohibited and fail closed.

## Stage Mapping

`make test`, `make test-deploy`, and `make test-release` are pairwise disjoint, run under `NO_NETWORK_ENV` (`NPM_CONFIG_OFFLINE=true`, `GIT_TERMINAL_PROMPT=0`, `GIT_ALLOW_PROTOCOL=file`, `CI=1`, `NO_COLOR=1`), and leave zero unstaged tracked diffs or untracked worktree files (`TIDE-2` clean).

| Make Target | Boundary & Isolation | Owned Suites / Verifiers |
| --- | --- | --- |
| `test-prepare` | Read-only static/structural check (`git status --porcelain` unchanged; zero network) | `tests/prepare/verify-repo-hygiene.mjs`, `git --no-pager diff --check` |
| `test-unit` | Pure in-memory ESM functions, state machines, and stream redactors (zero child processes, zero filesystem writes) | `tests/unit/cli-and-catalog-rules.test.mjs`, `tests/unit/osc7501-reporter.test.mjs`, `tests/unit/runtime-profile.test.mjs`, `tests/unit/stream-redaction.test.mjs` |
| `test-int` | Local `TMPDIR` physical adapter invariants (`O_NOFOLLOW`, `0600` zero-fill before `unlink`, `0400` catalog descriptor rechecks, FIFOs, hardlinks/symlinks) and local fake NDJSON app-server/reporter subprocesses | `tests/integration/app-server-concurrency.test.mjs`, `tests/integration/app-server-terminal.test.mjs`, `tests/integration/app-server-transport.test.mjs`, `tests/integration/desktop-account.test.mjs`, `tests/integration/desktop-runtime.test.mjs`, `tests/integration/herdr-reporter.test.mjs`, `tests/integration/prepare-isolated.test.mjs`, `tests/integration/stream-redaction-entrypoint.test.mjs` |
| `test-e2e` | Black-box CLI boundary on `bin/herdr-zcode` symlinks, `/usr/bin/perl` `desktop-bootstrap.pl`, embedded Electron Node fallback, and `./dev` toolchain guards | `tests/e2e/bin-symlink.test.mjs`, `tests/e2e/desktop-check-cli.test.mjs`, `tests/e2e/prepare-isolated-cli.test.mjs`, `tests/e2e/toolchain-cli.test.mjs` |
| `test-deploy` | Dirty-worktree-safe `/tmp` candidate snapshot tarball packaging, disposable standalone installation, runtime fingerprint verification, and isolated negative mutation sentinels | `tests/deploy/package-install-conformance.test.mjs`, `tests/deploy/guardrail-negative-sentinels.test.mjs` |
| `test-release` | Independent double-pack archive reproducibility and multi-session `core`/`tui` concurrent turn, crash, and signal-storm soak | `tests/release/release-soak-and-reproducibility.test.mjs` |
| `release` | Clean-tree preflight, full 3-tier verification, and release bundle emission into gitignored `release/` | `scripts/release-pack.mjs` (`--preflight` and `--release-dir`) |

### Coverage Traceability Matrix (`AQTEST-015`)

| Pre-v2 Suite (`tests/*.test.mjs`) | v2 Stage & Destination | Disposition Rationale |
| --- | --- | --- |
| `tests/runtime-profile.test.mjs` | `test-unit` -> `tests/unit/runtime-profile.test.mjs` | Retained 100% of pure in-memory runtime profile, failure classification, and controller state transitions. |
| `tests/osc7501-reporter.test.mjs` | `test-unit` -> `tests/unit/osc7501-reporter.test.mjs` | Retained 100% of pure in-memory OSC 7501 framing, flush ordering, and prefix-buffering assertions. |
| `tests/stream-redaction.test.mjs` | `test-unit` -> `tests/unit/stream-redaction.test.mjs` (4 unit cases); `test-int` -> `tests/integration/stream-redaction-entrypoint.test.mjs` (2 NDJSON child cases) | Separated pure `createStreamRedactor` split logic from local child-process NDJSON streaming tests. |
| `tests/app-server-transport.test.mjs` | `test-unit` -> `tests/unit/cli-and-catalog-rules.test.mjs` (`safeErrorSummary`); `test-int` -> `tests/integration/app-server-transport.test.mjs` | Shifted pure diagnostic summary unit checks down to `test-unit`; retained NDJSON wire and detached process-group teardown tests in `test-int`. |
| `tests/app-server-terminal.test.mjs` | `test-unit` -> `tests/unit/cli-and-catalog-rules.test.mjs` (pure `parseArgs` mode & session-scope cases); `test-int` -> `tests/integration/app-server-terminal.test.mjs` | Shifted pure argument grammar down to `test-unit`; retained fake-server, TTY paste, and `SIGHUP`/`SIGTERM` reaping in `test-int` with Seatbelt-compatible `getpgid`/`getsid` fallback. |
| `tests/app-server-concurrency.test.mjs` | `test-int` -> `tests/integration/app-server-concurrency.test.mjs` | Retained 4-process concurrent request-ID and shutdown isolation integration suite. |
| `tests/herdr-reporter.test.mjs` | `test-int` -> `tests/integration/herdr-reporter.test.mjs` | Retained fake Herdr writer subprocess, burst coalescing, retry backoff, and bounded hang teardown suite with failure-only scratch preservation. |
| `tests/desktop-account.test.mjs` | `test-unit` -> `tests/unit/cli-and-catalog-rules.test.mjs` (`--consume-auth-file`/`--catalog-file` `parseArgs` & `codingPlanRule`); `test-int` -> `tests/integration/desktop-account.test.mjs` | Shifted pure synchronous rule checks to `test-unit`; retained `O_NOFOLLOW`/FIFO/mode-`0600` zero-fill wipe, Keychain cipher, and fake-server projected-auth flows in `test-int`. |
| `tests/toolchain.test.mjs` | `test-int` -> `tests/integration/desktop-runtime.test.mjs`; `test-e2e` -> `tests/e2e/toolchain-cli.test.mjs` | Separated Desktop bundle/runtime adapter integration from black-box `./dev` CLI pin enforcement and retired `./dev test`/`pack` refusal checks. |
| `tests/prepare-isolated.test.mjs` | `test-int` -> `tests/integration/prepare-isolated.test.mjs`; `test-e2e` -> `tests/e2e/prepare-isolated-cli.test.mjs` | Separated `projectIsolated`/`runPreparation` filesystem and deadline integration from installed-launcher Perl/shell bootstrap and signal-interruption E2E tests. |
| `tests/bin-symlink.test.mjs` | `test-e2e` -> `tests/e2e/bin-symlink.test.mjs` | Retained symlink chain and embedded Electron Node fallback black-box CLI suite with `HERDR_ZCODE_TEST_INSTALLED_BINARY` support. |
| `tests/desktop-check.test.mjs` | `test-e2e` -> `tests/e2e/desktop-check-cli.test.mjs` | Retained installed `--check-desktop --json` and `./dev doctor --desktop` black-box CLI parity suite. |

## Test Frameworks

- Product & test language: Node.js standard-library ES modules (`"type": "module"`, `engines.node >= 20`, zero `dependencies` or `devDependencies`).
- Toolchain authority: [`toolchains.env`](toolchains.env) (`NODE_VERSION`, `NPM_VERSION`, `ZCODE_APP_MIN_VERSION`) enforced by [`scripts/toolchain.sh`](scripts/toolchain.sh), [`scripts/check-toolchain.mjs`](scripts/check-toolchain.mjs), and [`lib/toolchain.mjs`](lib/toolchain.mjs) (`AQ-WAIVER-001`).
- Test framework across `test-unit`, `test-int`, `test-e2e`, `test-deploy`, and `test-release`: Node.js built-in `node:test` and `node:assert/strict` executed via `./scripts/toolchain.sh node --test <layer>/*.test.mjs` (`AQ-WAIVER-002`).

## Gaori Mapping

Tracked [`.gaori/tester.yaml`](.gaori/tester.yaml) (`version: 2`) wraps root Make targets directly as the outer execution and evidence layer:

| Gaori ID | Wrapped Command | Output Format | Parser | `timeout_sec` |
| --- | --- | --- | --- | --- |
| `full` | `["make", "test"]` | Mixed `prepare` + 3 `node:test` stages | `generic` | `900` (`>= 120 + 180 + 300 + 300`) |
| `prepare` | `["make", "test-prepare"]` | Plain diagnostic + `git diff --check` | `generic` | `120` |
| `unit` | `["make", "test-unit"]` | Single `node:test` stream | `node-test` | `180` |
| `int` | `["make", "test-int"]` | Single `node:test` stream | `node-test` | `300` |
| `e2e` | `["make", "test-e2e"]` | Single `node:test` stream | `node-test` | `300` |
| `deploy` | `["make", "test-deploy"]` | Single `node:test` stream | `node-test` | `600` |
| `test-release` | `["make", "test-release"]` | Single `node:test` stream | `node-test` | `900` |
| `release` | `["make", "release"]` | Mixed preflight + 3 tiers + `release-pack.mjs` | `generic` | `2700` (`>= 900 + 600 + 900`) |

`.gitignore` keeps `.gaori/tester.yaml` tracked while ignoring `.gaori/*` runtime directories and `/release/`.

## E2E Environment

- **Artifacts & Public Interfaces:** `bin/herdr-zcode` (source checkout symlink or sealed tarball installation into a disposable `<scratch>/prefix/bin/herdr-zcode`) and `./dev` (`setup`, `doctor [--desktop]`, `run`, `install`, `node`, `npm`). Setting `HERDR_ZCODE_TEST_INSTALLED_BINARY` overrides the target binary across `test-e2e`, `test-deploy`, and `test-release`.
- **Identity, Setup, Seeds & Production Refusal:** Every integration, E2E, deploy, and release suite allocates a private scratch directory via [`tests/helpers/scratch.mjs`](tests/helpers/scratch.mjs) under `TEST_TMP_ROOT` or OS `tmpdir()`, injects an isolated `HOME` (or empty `HOME=""`), `TMPDIR`, `PATH=/usr/bin:/bin`, and synthetic `ZCode.app` bundles (`HERDR_ZCODE_APP_BUNDLE` / `--app-bundle`), and never reads or mutates the operator's `~/.zcode`, macOS Keychain, `~/.local`, or active Herdr sessions.
- **Failure Evidence & Teardown (`AQTEST-011`):** On test pass (`t.passed !== false`), `scratch.mjs` restores owner write bits (`chmod` `u+w`) on frozen `0400`/`0500` files and deletes the scratch directory; on failure, it preserves the out-of-worktree scratch path and prints a single diagnostic line (`herdr-zcode: preserved failed test scratch at <path>`). Child processes spawned in tests are tracked and reaped with `ESRCH` verification.
- **Separate Operator-Authorized Live Certification:** `tests/live-account.mjs`, `tests/live-herdr-app.mjs`, `tests/live-herdr-core.mjs`, and `tests/live-herdr-reporter.mjs` access real ZCode Desktop credentials, Coding Plan quota, or live `herdr`/`hc` daemons (`HERDR_ZCODE_LIVE_BINARY`, `ZCODE_CREDENTIAL_SECRET`, `HC_SESSION`). They refuse execution unless `--authorize-live` or `--authorize-herdr` is passed explicitly via `./dev npm run test:live-*` and are excluded from all automatic Make and Gaori targets.

## Language Diagnostics

- Exact runtime pin verification (`assertNode()` in `lib/toolchain.mjs` and `scripts/check-toolchain.mjs`) fails closed before startup or test execution on any Node or npm version mismatch.
- Strict ESM resolution (`"type": "module"`), `node:assert/strict` deep equality, descriptor-bound `O_RDONLY | O_NOFOLLOW | O_NONBLOCK` file checks, explicit child process-group `ESRCH` assertions, and `git --no-pager diff --check` whitespace/conflict hygiene run on every `make test`.
- TypeScript compiler (`tsc`), Go `-race`, Cargo sanitizers, and Python `pytest` diagnostics are not applicable because the repository contains zero TypeScript, Go, Rust, or Python product or test sources.

## Legacy Waivers

### `AQ-WAIVER-001`

- **Rule:** `AQTEST-008` (Toolchain & Package-Manager Pinning / Black-Box E2E Runner Profile)
- **Scope:** Repository-wide package/toolchain pinning ([`toolchains.env`](toolchains.env), [`scripts/toolchain.sh`](scripts/toolchain.sh), [`scripts/dev.mjs`](scripts/dev.mjs)) and Node.js black-box CLI E2E execution (`tests/e2e/*.test.mjs`, `tests/deploy/*.test.mjs`, `tests/release/*.test.mjs`).
- **Pre-existing implementation:** `herdr-zcode` ships zero external runtime or development npm packages (no `node_modules` tree and no `bun.lock` / `package-lock.json`), pins exact 3-part `NODE_VERSION`, `NPM_VERSION`, and `ZCODE_APP_MIN_VERSION` declarations in `toolchains.env`, verifies the cached `npm` tarball with SHA-512 integrity receipts in `./dev setup`, and executes black-box CLI E2E suites directly on the pinned Node runtime.
- **Equivalence evidence:** `scripts/toolchain.sh` and `tests/prepare/verify-repo-hygiene.mjs` reject ambient `PATH` Node/npm and missing or mismatched `toolchains.env` pins fail-closed; `NPM_CONFIG_OFFLINE=true` prevents network access across all Make test tiers; E2E and deploy suites invoke the real symlinked or tarball-installed `bin/herdr-zcode` binary as an OS subprocess under `HOME=""` and `PATH=/usr/bin:/bin`.
- **Migration risk:** Adopting `bun` (`bun.lock`) or a separate Python `pytest` E2E virtualenv would introduce second-language/runtime dependencies into a zero-dependency standalone package and create runtime divergence between the test runner and the pinned Node / ZCode embedded Electron Node (`ELECTRON_RUN_AS_NODE=1`) used in production.
- **Residual risk:** Low; `npm` registry fetching occurs exclusively during explicit `./dev setup` and is guarded by SHA-512 verification against `toolchains.env`.
- **Status:** Approved by Master (`EPIC-003` design approval, `2026-12-25`).
- **Revalidation triggers:** Adding any third-party npm dependency to `package.json`, changing the `toolchains.env` pinning mechanism, introducing TypeScript/Bun build steps, or altering the standalone `bin/herdr-zcode` launcher runtime contract.

### `AQ-WAIVER-002`

- **Rule:** `AQTEST-009` (Canonical Layer Frameworks)
- **Scope:** All Node.js automated test layers (`tests/unit/*.test.mjs`, `tests/integration/*.test.mjs`, `tests/e2e/*.test.mjs`, `tests/deploy/*.test.mjs`, `tests/release/*.test.mjs`).
- **Pre-existing implementation:** Built-in `node:test` and `node:assert/strict` from the pinned Node.js standard library (`parser: node-test` in `.gaori/tester.yaml`).
- **Equivalence evidence:** `node:test` runs natively under pinned `./scripts/toolchain.sh node --test` with subtest hierarchy, deterministic timer/method mocking (`t.mock`), per-test `t.passed` cleanup hooks, non-zero exit propagation on assertion or unhandled rejection failures, and native Gaori `node-test` parser extraction.
- **Migration risk:** Replacing `node:test` with `vitest` would add external `node_modules` dependencies and bundler/transform layers to a zero-dependency standard-library repository without increasing behavioral fidelity.
- **Residual risk:** Low; new tests across all five directories must continue using `node:test` and `node:assert/strict` uniformly rather than mixing test runners.
- **Status:** Approved by Master (`EPIC-003` design approval, `2026-12-25`).
- **Revalidation triggers:** Introducing an external JavaScript/TypeScript test runner, adding `devDependencies` to `package.json`, or changing the `node-test` output format in `.gaori/tester.yaml`.
