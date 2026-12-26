# TODO-HERDR-CORE-SINGLE-RUNTIME: Single `herdr-core` Runtime and `v0.2.0` Package Execution Dossier

> **Adopted Execution Dossier (`EPIC-005`):** This execution dossier governs [`EPIC-005`](../roadmap/README.md#epic-005-retire-legacy-herdr-tui-runtime-and-finalize-single-herdr-core-v020-package) (`TASK-016` and `TASK-017`), retiring legacy `herdr-tui` (`herdr 0.9.5`) runtime code, references, and tests ahead of `herdr-zcode v0.2.0` and lockstep `mulgae v0.1.29` (`19`-file Mulgae companion runtime manifest). [`docs/roadmap/README.md`](../roadmap/README.md) owns Epic/Task IDs, ordering, and status; remove this temporary dossier at `EPIC-005` closeout after promoting durable outcomes.
>
> **`ADR-0008` Host-Safety Rule During Active `Gul INIT-08` (`Gate G1`):** Because installed `~/.local/bin/mulgae` (`v0.1.28`) hashes the exact `20`-file `herdr-zcode` runtime package in `~/.local`, **do not run `./dev install` or overwrite `~/.local/bin/herdr-zcode`** while `Gul INIT-08` is active. Verify packaging and installed-launcher smoke tests strictly inside disposable `/tmp` snapshots (`make test`, `make test-deploy`, `make test-release`), cut `herdr-zcode v0.2.0` via an independent `$aquarium:release-handler` step in Window 0, and defer host `~/.local` upgrade to Sync Window 1 (`Aquarium v0.1.25`).

## 1. Scope & Architectural Boundaries

1. **Retire `herdr-tui` Runtime Adapter, Flags, and `HERDR_ENV` Branches (Exact Package File Counts):**
   - Delete `lib/herdr-reporter.mjs` and remove `"lib/herdr-reporter.mjs"` from `package.json` `files`, updating the four distinct file-count invariants in lockstep:
     - `package.json` `files` array entries: `26 -> 25` (`skills/use-herdr-zcode/` is source-distributed outside `package.json` `files`).
     - 3-way archive/install parity (`tests/e2e/package-install-conformance.test.mjs`): `28 -> 27` archived/installed files (`25` `files` entries + `package.json` + `LICENSE`).
     - `make release` non-`.md` `runtimeFingerprintSHA256` inputs (`scripts/release-pack.mjs`): `21 -> 20` non-`.md` files.
     - `mulgae` `zcodeRuntimeFiles` companion manifest (`mulgae/internal/adapters/herdr/resolve_zcode_darwin.go`): `20 -> 19` runtime files.
   - Retire TUI-only npm scripts (`test:live-herdr`, `test:live-reporter`) and TUI-only test helpers/fixtures (`tests/integration/herdr-reporter.test.mjs`, `tests/fixtures/{fake-herdr-reporter,reporter-herdr-live}.mjs`, `tests/helpers/herdr-session.mjs`, `tests/live-herdr-app.mjs`, `tests/live-herdr-reporter.mjs`).
   - Unify `lib/runtime-profile.mjs` and `bin/herdr-zcode-app.mjs` strictly on **`RUNTIMES = ['core']`**:
     - Default unconditionally to `core` (`detached: false`, `fastTeardown: true`, `< 150ms` `SIGHUP`/`SIGTERM` reap, and unconditional OSC 7501 emission via `lib/osc7501-reporter.mjs`), accept optional explicit `--runtime core`, and fail closed with **`exit 1`** (`bin/herdr-zcode-app.mjs:188` CLI argument error contract; `TIDE-CLI` `exit 2` belongs to Wave 4A-3 `v0.3.0`) on `--runtime tui`, `--runtime auto`, or unknown values before spawning `ZCode`.
     - Preserve `Mulgae`-pinned `--version --json` diagnostic compatibility (`name: "herdr-zcode"`, `version`, `osc7501: true`, `runtimes: ["core"]`, and `capabilities: ["core", "osc7501", "catalogFile", "prepareIsolated", "checkDesktop"]` — verified directly against `ObserveZCodeCompanion` in `mulgae/internal/adapters/herdr/resolve_zcode_darwin.go:335-346`).
     - Keep stripping both `HC_*` and `HERDR_*` from spawned `ZCode` child environments in `lib/desktop-runtime.mjs`.

2. **Paired Skill, Documentation, and 3-Tier Verification Alignment:**
   - Delete `skills/use-herdr-zcode/references/herdr-tui.md` and remove all `--runtime tui` / `herdr 0.9.5` guidance across `skills/use-herdr-zcode/SKILL.md`, `skills/use-herdr-zcode/references/herdr-core.md`, `HERDR.md`, `GLOBAL-SETUP.md`, `README.md`, `docs/app-server.md`, `docs/toolchains.md`, `TESTING.md`, and `AGENTS.md` (`<= 12,288` B).
   - Update unit, integration, deploy (`package-install-conformance.test.mjs`, `guardrail-negative-sentinels.test.mjs`), and release (`release-soak-and-reproducibility.test.mjs` multi-session `core` signal-storm soak) suites so `make test`, `make test-deploy`, `make test-release`, and disposable clean-tree `make release` pass cleanly both outside and inside `HC_TERMINAL_ID` environments.

## 2. Ordered Task Breakdown (`EPIC-005`)

1. **`TASK-016`** — Delete `lib/herdr-reporter.mjs` and TUI test fixtures/scripts, unify `lib/runtime-profile.mjs` and `bin/herdr-zcode-app.mjs` on `RUNTIMES = ['core']` (failing closed with `exit 1` on `--runtime tui` / `--runtime auto`), update `package.json` `files` while preserving Mulgae's `ObserveZCodeCompanion` (`resolve_zcode_darwin.go:335-346`) `--version --json` & `--check-desktop --json` wire contract, and align unit/integration/deploy/release suites.
2. **`TASK-017`** — Delete `skills/use-herdr-zcode/references/herdr-tui.md`, synchronize `skills/use-herdr-zcode/`, `HERDR.md`, `GLOBAL-SETUP.md`, `README.md`, `docs/app-server.md`, `docs/toolchains.md`, `TESTING.md`, and `AGENTS.md` (`<= 12,288` B) onto single-runtime `herdr-core` operations, pass `make test` + `make test-deploy` + `make test-release` + disposable clean-tree `make release` (with zero `~/.local` host overwrite), and record the exact `19`-file companion runtime fingerprint for downstream `mulgae` `TASK-137`.
