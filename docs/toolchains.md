# Toolchain management

`toolchains.env` pins the development versions of Node and npm and declares the minimum version of ZCode Desktop. Use three numeric components for each declaration. `package.json`'s `engines.node` describes package compatibility. The project uses Node.js standard libraries and has no dependency lockfile.

## Prepare and inspect

Install nvm separately using its official instructions. Run `./dev setup` from the checkout. If Node is missing, run the exact `nvm install` command printed by setup, then repeat setup. Only setup downloads tools. It obtains the exact npm archive from the official registry, verifies its SHA-512 integrity, and stores an integrity receipt with the installation. It never upgrades global npm or changes shell startup files.

The nvm Node location is `${NVM_DIR:-$HOME/.nvm}/versions/node/v<declared-version>/bin/node`. npm lives in `${XDG_CACHE_HOME:-$HOME/.cache}/herdr-zcode/toolchains/node-<version>/npm-<version>`. `HERDR_ZCODE_TOOLCHAIN_CACHE` can select a different cache root. `./dev` and `scripts/toolchain.sh` enforce the Node pin, and npm commands also require the prepared npm cache.

The installed `herdr-zcode` checks the same nvm location first. If that executable is absent, it runs the selected ZCode Desktop binary in Electron Node mode with Node 20 or newer. `--app-bundle` takes precedence over `HERDR_ZCODE_APP_BUNDLE`, which defaults to `/Applications/ZCode.app`. The Electron fallback clears `NODE_OPTIONS` and `NODE_PATH` and works with an empty `HOME` and no `NVM_DIR`. The launcher never searches `PATH` for Node.

`./dev doctor` reports declared versions, actual versions, and executable paths. `./dev doctor --desktop` and `herdr-zcode --check-desktop --json` share the same bundle checks. They validate the plist, executable, app-server entry, and bundled Coding Plan catalog, check `ZCODE_APP_MIN_VERSION`, and probe the embedded Node and Electron versions without accessing credentials or starting a model session. The standalone check accepts `--app-bundle <path>` and uses `HERDR_ZCODE_APP_BUNDLE` or `/Applications/ZCode.app` when the flag is omitted.

Use the standalone check by itself. Success exits `0` and returns `compatible: true` with the app version, build, declared minimum, resolved bundle path, and runtime versions. Failure exits `1` and returns `compatible: false`, `reason`, a safe `message`, `appVersion` (the observed version or `null`), `minZcodeAppVersion`, and the resolved `appBundle`. The order is `app_bundle_missing`, `app_bundle_invalid`, `app_version_below_minimum`, `embedded_runtime_invalid`. A usage error reports `invalid_arguments`. If the embedded runtime cannot start, the installed launcher classifies what it can check without it.

The `0.2.1` package advertises `runtimes: ["core"]`, `osc7501: true`, and `capabilities: ["core", "osc7501", "catalogFile", "prepareIsolated", "checkDesktop"]` in `--version --json`. It ships `25` `package.json` `files` entries, `27` archived/installed files (`25` `files` plus `package.json` and `docs/README.md`), `20` non-`.md` `release-pack.mjs` `runtimeFingerprintSHA256` inputs, and `19` Mulgae `zcodeRuntimeFiles` companion runtime files. The standalone diagnostic and preparation commands include `scripts/desktop-bootstrap.pl` in the installed runtime. `make test-deploy` automates the installed-candidate conformance check on a disposable worktree snapshot, and `make release` packages the clean committed tree into gitignored `release/` alongside `SHA256SUMS` and `release-manifest.json` (recording commit SHA, version, archive SHA-256, and runtime fingerprint). Include the launcher, toolchain scripts, bootstrap helper, and runtime modules in the file list used for package fingerprinting.

Installed `prepare-isolated` uses the selected Desktop bundle's embedded runtime even when a pinned nvm Node is available. It takes the bundle from `--app-bundle` or `/Applications/ZCode.app` and ignores `HERDR_ZCODE_APP_BUNDLE`.

## Commands

Root `Makefile` owns automated verification and release packaging under [`TESTING.md`](../TESTING.md) (`Contract: aquarium-test-contract/v2`), while `./dev` provides toolchain setup, Desktop inspection, local execution, and standalone installation:

| Command | Purpose |
| --- | --- |
| `make test` | Run the offline Tier-1 gate (`test-prepare` -> `test-unit` -> `test-int` -> `test-e2e`) |
| `make test-deploy` | Run the offline Tier-2 snapshot tarball install, runtime-fingerprint, and negative-sentinel gate |
| `make test-release` | Run the offline Tier-3 double-pack reproducibility and multi-session signal/crash soak gate |
| `make release` | Run `release-preflight`, all three verification tiers, and emit `.tgz`, `SHA256SUMS`, and `release-manifest.json` in `release/` |
| `./dev help` | Show `./dev` toolchain commands without requiring tools to be installed |
| `./dev setup` | Prepare exact SHA-512-verified npm after the declared Node has been installed |
| `./dev doctor [--desktop]` | Inspect and validate pinned development tools and optional ZCode Desktop compatibility |
| `./dev run [arguments]` | Run the CLI from the checkout using pinned Node |
| `./dev install [--prefix path]` | Install a standalone package copy; default prefix is `~/.local` |
| `./dev node [arguments]` | Invoke pinned Node directly |
| `./dev npm [arguments]` | Invoke pinned npm directly |

Legacy `./dev test` and `./dev pack` (`dist/`) are retired and fail closed.

`./dev npm run test:live-account` and `./dev npm run test:live-herdr-core` are explicit integration checks. They are never part of setup, doctor, or automatic Make/Gaori gates. Live account/model checks can consume usage. See the [live Core prerequisites](app-server.md#live-herdr-core-certification) for Desktop authentication, the credential override, and the installed-candidate option.

`make test-prepare`, the live test scripts, and `prepack` check actual Node/npm versions in the command body, including when the user's npm configuration disables lifecycle hooks. `make release` and `make test-deploy` validate pinned npm and run `npm pack --ignore-scripts=false` so the local `prepack` guard executes. Raw npm with lifecycle hooks disabled can bypass `prepack`; always use `make release` for release archives. The direct JavaScript CLI entry checks Node as well. The installed shell launcher selects its own package's policy, independently of the current directory and `--cwd`.

To smoke-test the installed fallback manually, use a disposable installation prefix and an empty `HOME` (automated in `make test-deploy`). Run the absolute installed launcher under `env -i HOME=<empty-directory> PATH=/usr/bin:/bin` with `--version`, `--version --json`, and `--help`. These metadata checks need ZCode Desktop and do not open an account session.

## Explicit upgrades

1. Edit the relevant values in `toolchains.env` when changing the pinned development tools. When adapting to a new ZCode Desktop release, set `ZCODE_APP_MIN_VERSION` to the release verified with that adapter. Newer releases can run the same compatibility checks. The embedded Node and Electron runtimes ship with ZCode Desktop.
2. Run `./dev setup` for development tool upgrades. Install the exact Node version printed by setup through nvm if needed.
3. Run `./dev doctor --desktop`, `make test`, and `make test-deploy` (or `make release` on a clean committed release tree) to verify the selected tools and packaged candidate.
4. Reinstall a standalone copy explicitly with `./dev install` when ready. Updating a checkout does not update an installed copy or published release assets.

Test-owned scratch roots use unique directories under `/tmp` (or `TEST_TMP_ROOT`), cleaned on pass and preserved out of worktree on failure. System Node, global npm, and shell defaults are not project version declarations. TypeScript, Bun, Deno, Go, Python, Rust, and Ruby are not used by the repository's product or release entrypoints.
