import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { CODING_PLAN_ACCESS } from '../../lib/desktop-catalog.mjs';
import { readToolchains } from '../../lib/toolchain.mjs';
import {
  materializeCandidateSnapshot,
  packAndQualifyCandidate,
  resolvePinnedNpmCli,
} from '../../scripts/release-pack.mjs';
import { createTestScratch } from '../helpers/scratch.mjs';

const exec = promisify(execFile);
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const versions = readToolchains();
const shell = value => "'" + value.replaceAll("'", "'\\''") + "'";

async function createDesktopBundleFixture(root, name = 'Deploy Fixture ZCode.app') {
  const bundle = join(root, name);
  const executable = join(bundle, 'Contents/MacOS/ZCode');
  const launcher = join(bundle, 'Contents/Resources/glm/zcode.cjs');
  const catalogPath = join(bundle, 'Contents/Resources/config/provider/zcode-builtin.json');
  const preload = join(root, 'electron-preload.mjs');
  await Promise.all([executable, launcher, catalogPath].map(path => mkdir(dirname(path), { recursive: true })));

  const catalog = {
    schemaVersion: 1,
    revision: 48,
    config: {
      modelConfigRules: {},
      providerConfigRules: {
        providerRules: [{
          providerId: 'account:zai-individual-coding-plan',
          config: {
            access: CODING_PLAN_ACCESS,
            api: { type: 'anthropic', baseUrl: 'https://fixture.invalid/coding-plan' },
            builtinModelIds: ['GLM-5.4', 'GLM-5.3'],
          },
        }],
      },
    },
  };
  await writeFile(
    join(bundle, 'Contents/Info.plist'),
    `<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>4.2.1</string><key>CFBundleVersion</key><string>deploy-fixture</string></dict></plist>`,
  );
  await writeFile(launcher, 'process.exit(97);\n');
  await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
  await writeFile(preload, "Object.defineProperty(process.versions, 'electron', { value: '44.7.0' });\n");
  const probe = JSON.stringify({ node: '20.19.0', electron: '44.7.0', execPath: executable });
  await writeFile(executable, `#!/bin/sh
[ "\${ELECTRON_RUN_AS_NODE:-}" = 1 ] || exit 91
case "\${1:-}" in
  -p) printf '%s\\n' ${shell(probe)} ;;
  */bin/herdr-zcode-app.mjs) exec ${shell(process.execPath)} --import ${shell(preload)} "$@" ;;
  *) exit 92 ;;
esac
`, { mode: 0o755 });
  return { bundle, catalogPath };
}

test('dirty-worktree-safe snapshot tarball packs, installs cleanly, matches manifest bytes, and runs standalone in empty HOME', async t => {
  const scratch = await createTestScratch(t, 'hz-deploy-conformance-');
  const snapshotDir = join(scratch, 'snapshot');
  const buildScratch = join(scratch, 'build');
  await Promise.all([mkdir(snapshotDir, { recursive: true }), mkdir(buildScratch, { recursive: true })]);

  await materializeCandidateSnapshot(repoRoot, snapshotDir);
  // Inject untracked non-packaged workspace clutter inside the snapshot to prove
  // npm pack honors package.json "files" strictly without leaking worktree artifacts.
  await writeFile(join(snapshotDir, 'UNTRACKED_WORKTREE_NOTE.tmp'), 'dirty-worktree-sentinel\n');

  const npmCli = resolvePinnedNpmCli(versions, process.env);
  const qualified = await packAndQualifyCandidate({
    sourceRoot: snapshotDir,
    scratchRoot: buildScratch,
    versions,
    npmCli,
    env: process.env,
  });

  assert.match(qualified.archiveSHA256, /^[0-9a-f]{64}$/);
  assert.match(qualified.runtimeFingerprintSHA256, /^[0-9a-f]{64}$/);
  assert.equal(qualified.pkg.files.length, 25);
  assert.equal(qualified.expectedFiles.length, 27);
  for (const forbiddenPrefix of ['tests/', 'docs/roadmap/', 'docs/todo/', '.gaori/', '.mulgae/', '.podway/']) {
    assert.equal(
      qualified.expectedFiles.some(entry => entry.startsWith(forbiddenPrefix)),
      false,
      `Packaged archive must not ship ${forbiddenPrefix}`,
    );
  }
  for (const forbiddenFile of ['Makefile', 'TESTING.md', 'AGENTS.md', 'dev', 'UNTRACKED_WORKTREE_NOTE.tmp']) {
    assert.equal(qualified.expectedFiles.includes(forbiddenFile), false, `Packaged archive must not ship ${forbiddenFile}`);
  }

  const targetBinary = process.env.HERDR_ZCODE_TEST_INSTALLED_BINARY || qualified.installedBin;
  const emptyHome = join(scratch, 'isolated-home');
  const hostHome = join(scratch, 'desktop-home');
  const outDir = join(scratch, 'prepared-out');
  await Promise.all([
    mkdir(emptyHome, { recursive: true }),
    mkdir(join(hostHome, '.zcode/v2'), { recursive: true }),
    mkdir(outDir, { mode: 0o700, recursive: true }),
  ]);
  const { bundle } = await createDesktopBundleFixture(scratch);

  const isolatedEnv = {
    HOME: emptyHome,
    PATH: '/usr/bin:/bin',
    TMPDIR: scratch,
    HERDR_ZCODE_APP_BUNDLE: bundle,
  };

  const versionJson = JSON.parse((await exec(targetBinary, ['--version', '--json'], {
    cwd: emptyHome,
    env: isolatedEnv,
    timeout: 15000,
  })).stdout);
  assert.deepEqual(versionJson, {
    name: 'herdr-zcode',
    version: qualified.pkg.version,
    runtimes: ['core'],
    osc7501: true,
    minZcodeAppVersion: versions.ZCODE_APP_MIN_VERSION,
    capabilities: ['core', 'osc7501', 'catalogFile', 'prepareIsolated', 'checkDesktop'],
  });

  const helpOut = (await exec(targetBinary, ['--help'], {
    cwd: emptyHome,
    env: isolatedEnv,
    timeout: 15000,
  })).stdout;
  assert.match(helpOut, /--runtime core/);
  await assert.rejects(exec(targetBinary, ['--runtime', 'tui'], {
    cwd: emptyHome,
    env: isolatedEnv,
    timeout: 15000,
  }), { code: 1, stderr: /Use runtime core/ });

  const desktopCheck = JSON.parse((await exec(targetBinary, ['--check-desktop', '--json', '--app-bundle', bundle], {
    cwd: emptyHome,
    env: { HOME: '', PATH: '/usr/bin:/bin', TMPDIR: scratch },
    timeout: 15000,
  })).stdout);
  assert.equal(desktopCheck.compatible, true);
  assert.equal(desktopCheck.appVersion, '4.2.1');

  await writeFile(
    join(hostHome, '.zcode/v2/setting.json'),
    JSON.stringify({ providerFamilyDomain: 'zai', providerFamilyConnectionSelections: { zai: { kind: 'individual-coding-plan' } } }),
  );
  await writeFile(
    join(hostHome, '.zcode/v2/credentials.json'),
    JSON.stringify({
      'oauth:zai:user_info': JSON.stringify({ id: 'deploy-user' }),
      'account-provider:coding-plan:account:zai-individual-coding-plan:account:deploy-user:api-key': 'deploy-secret-key',
    }),
    { mode: 0o600 },
  );
  const prepOut = (await exec(targetBinary, ['prepare-isolated', '--out-dir', outDir, '--app-bundle', bundle, '--json'], {
    cwd: emptyHome,
    env: { HOME: hostHome, PATH: '/usr/bin:/bin', TMPDIR: scratch },
    timeout: 15000,
  })).stdout;
  assert.doesNotMatch(prepOut, /deploy-secret-key|deploy-user/);
  const prepReceipt = JSON.parse(prepOut);
  assert.equal((await lstat(prepReceipt.authFile)).mode & 0o777, 0o600);
  assert.equal((await lstat(prepReceipt.catalogFile)).mode & 0o777, 0o400);

  // When host /Applications/ZCode.app is readable outside a sandbox, run a
  // read-only compatibility probe with empty HOME (zero Keychain or ~/.zcode access).
  const hostBundleAccessible = await access('/Applications/ZCode.app/Contents/Info.plist', constants.R_OK)
    .then(() => true, () => false);
  if (hostBundleAccessible) {
    const hostProbe = await exec(targetBinary, ['--check-desktop', '--json', '--app-bundle', '/Applications/ZCode.app'], {
      cwd: emptyHome,
      env: { HOME: emptyHome, PATH: '/usr/bin:/bin', TMPDIR: scratch },
      timeout: 15000,
    }).catch(error => error);
    const parsedHost = JSON.parse(hostProbe.stdout);
    assert.equal(typeof parsedHost.compatible, 'boolean');
    assert.equal(parsedHost.appBundle, '/Applications/ZCode.app');
  }
});
