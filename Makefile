RELEASE_DIR ?= release

export NPM_CONFIG_OFFLINE := true
export GIT_TERMINAL_PROMPT := 0
export GIT_ALLOW_PROTOCOL := file
export CI := 1
export NO_COLOR := 1

.NOTPARALLEL:
.PHONY: test test-prepare test-unit test-int test-e2e test-deploy test-release release-preflight release setup doctor install

test:
	@$(MAKE) --no-print-directory test-prepare
	@$(MAKE) --no-print-directory test-unit
	@$(MAKE) --no-print-directory test-int
	@$(MAKE) --no-print-directory test-e2e

test-prepare:
	@./scripts/toolchain.sh node tests/prepare/verify-repo-hygiene.mjs
	@git --no-pager diff --check

test-unit:
	@./scripts/toolchain.sh node --test tests/unit/*.test.mjs

test-int:
	@./scripts/toolchain.sh node --test tests/integration/*.test.mjs

test-e2e:
	@./scripts/toolchain.sh node --test tests/e2e/*.test.mjs

test-deploy:
	@echo "herdr-zcode: test-deploy suite is scheduled for TASK-011" >&2; exit 1

test-release:
	@echo "herdr-zcode: test-release suite is scheduled for TASK-011" >&2; exit 1

release-preflight:
	@echo "herdr-zcode: release-preflight is scheduled for TASK-011" >&2; exit 1

release:
	@$(MAKE) --no-print-directory release-preflight
	@$(MAKE) --no-print-directory test
	@$(MAKE) --no-print-directory test-deploy
	@$(MAKE) --no-print-directory test-release

setup:
	@./dev setup

doctor:
	@./dev doctor --desktop

install:
	@./dev install
