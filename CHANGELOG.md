# Changelog

## v0.2.2 - Unreleased

## v0.2.1 - 2026-12-27

### Added

- Add the standalone `use-herdr-zcode` agent skill and shared Herdr operating guides for `herdr-core` execution, Tether supervision, and Rendezvous Room collaboration.
- Add root `Makefile` verification targets (`make test`, `make test-deploy`, `make test-release`) and clean-tree `make release` packaging outputting tarballs, `SHA256SUMS`, and release manifests into `release/`.

### Changed

- Unify `herdr-zcode` unconditionally on the single `herdr-core` OSC 7501 runtime (`hc >= 0.1.20`) with fast non-detached teardown, accepting optional `--runtime core` and reporting `runtimes: ["core"]` in `--version --json`.
- Raise the minimum supported ZCode Desktop version to `4.2.1` and set the library default Coding Plan model (`DEFAULT_MODEL`) to `account:zai-individual-coding-plan/GLM-5.4` while keeping CLI runs without `--model` on ZCode Desktop's selection.
- Shrink the shipped companion runtime layout after removing the legacy TUI reporter, requiring downstream Mulgae companion digest updates before replacing an installed binary.

### Fixed

- Clear partial interactive input drafts on Ctrl-C even when `TERM=dumb` disables `readline` line-editing shortcuts.

### Removed

- Remove the legacy `herdr-tui` runtime (`--runtime tui`), causing `--runtime tui` and `--runtime auto` to fail closed with exit code `1` before launching ZCode.
- Retire `./dev test`, `./dev pack`, and `dist/` archive output in favor of root `Makefile` targets and `release/`.

## v0.2.0 - 2026-11-24

### Added

- Add `--runtime core` support for `herdr-core 0.1.20` with OSC 7501 status reporting, non-detached process ownership, and fast signal teardown while keeping interactive TUI as the default.
- Add isolated session inputs (`--auth-file`, `--consume-auth-file`, `--catalog-file`) and trusted-host `prepare-isolated` preparation with private file permissions.
- Add session scoping flags, non-interactive interaction policies, independent `--reasoning-effort` / `$level` selection, and newer compatible Desktop catalog loading for `GLM-5.4`.
- Add offline ZCode Desktop compatibility checks via `--check-desktop --json` and `--version --json` capability reporting.

### Changed

- Fall back from pinned nvm Node to ZCode Desktop's embedded Node runtime in the installed launcher when nvm is unavailable, and pin development toolchains in `toolchains.env`.

### Fixed

- Support ZCode Desktop `3.18.2+` Apple Silicon Keychain-backed credentials and fail closed on turn or startup errors instead of reporting false idle readiness.

## v0.1.0 - 2026-10-21

### Added

- Add the initial zero-dependency macOS terminal client for ZCode Desktop's app-server using an existing Z.AI Individual Coding Plan login.
- Support interactive prompts, multiline paste, `--prompt-file`, session resume (`--resume`), permission and question controls, cancellation, and Herdr `0.9.5` pane status reporting.
