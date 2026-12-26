import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { CODING_PLAN_ACCESS } from '../../lib/desktop-catalog.mjs';
import { readToolchains } from '../../lib/toolchain.mjs';
import {
  materializeCandidateSnapshot,
  packAndQualifyCandidate,
  resolvePinnedNpmCli,
} from '../../scripts/release-pack.mjs';
import { createTestScratch } from '../helpers/scratch.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const fakeServerPath = fileURLToPath(new URL('../fixtures/app-server-fake.mjs', import.meta.url));
const versions = readToolchains();
const providerId = 'account:zai-individual-coding-plan';
const shell = value => "'" + value.replaceAll("'", "'\\''") + "'";

test('independent candidate builds produce identical archive file trees, modes, bytes, and runtime fingerprints', async t => {
  const scratch = await createTestScratch(t, 'hz-release-repro-');
  const npmCli = resolvePinnedNpmCli(versions, process.env);
  const results = [];

  for (const label of ['run-a', 'run-b']) {
    const snap = join(scratch, `${label}-src`);
    const build = join(scratch, `${label}-build`);
    await Promise.all([mkdir(snap, { recursive: true }), mkdir(build, { recursive: true })]);
    await materializeCandidateSnapshot(repoRoot, snap);
    results.push(await packAndQualifyCandidate({
      sourceRoot: snap,
      scratchRoot: build,
      versions,
      npmCli,
      env: process.env,
    }));
  }

  const [first, second] = results;
  assert.deepEqual(first.expectedFiles, second.expectedFiles);
  assert.equal(first.runtimeFingerprintSHA256, second.runtimeFingerprintSHA256);
  for (const relPath of first.expectedFiles) {
    const [bytesA, bytesB, statA, statB] = await Promise.all([
      readFile(join(first.installedPackageDir, relPath)),
      readFile(join(second.installedPackageDir, relPath)),
      lstat(join(first.installedPackageDir, relPath)),
      lstat(join(second.installedPackageDir, relPath)),
    ]);
    assert.equal(bytesA.equals(bytesB), true, `Mismatched packaged bytes for ${relPath}`);
    assert.equal(statA.mode & 0o777, statB.mode & 0o777, `Mismatched file mode for ${relPath}`);
  }
});

async function createFakeSoakBundle(root, pidLogDir) {
  const bundle = join(root, 'Soak ZCode.app');
  const executable = join(bundle, 'Contents/MacOS/ZCode');
  const launcher = join(bundle, 'Contents/Resources/glm/zcode.cjs');
  const catalogPath = join(bundle, 'Contents/Resources/config/provider/zcode-builtin.json');
  const preload = join(root, 'soak-electron-preload.mjs');
  await Promise.all([executable, launcher, catalogPath, join(pidLogDir, '.keep')].map(p => mkdir(dirname(p), { recursive: true })));

  const catalog = {
    schemaVersion: 1,
    revision: 48,
    config: {
      modelConfigRules: {},
      providerConfigRules: {
        providerRules: [{
          providerId,
          config: {
            access: CODING_PLAN_ACCESS,
            api: { type: 'anthropic', baseUrl: 'https://fixture.invalid/coding/plan' },
            builtinModelIds: ['GLM-5.4', 'GLM-5.3'],
          },
        }],
      },
    },
  };
  await writeFile(
    join(bundle, 'Contents/Info.plist'),
    '<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>4.2.1</string><key>CFBundleVersion</key><string>soak-1</string></dict></plist>',
  );
  await writeFile(launcher, '// soak launcher placeholder\n');
  await writeFile(catalogPath, JSON.stringify(catalog));
  await writeFile(preload, "Object.defineProperty(process.versions, 'electron', { value: '44.7.0' });\n");
  const probe = JSON.stringify({ node: '20.19.0', electron: '44.7.0', execPath: executable });
  await writeFile(executable, `#!/bin/sh
set -eu
[ "\${ELECTRON_RUN_AS_NODE:-}" = 1 ] || exit 91
case "\${1:-}" in
  -p)
    printf '%s\\n' ${shell(probe)} ;;
  */bin/herdr-zcode-app.mjs)
    exec ${shell(process.execPath)} --import ${shell(pathToFileURL(preload).href)} "$@" ;;
  */Contents/Resources/glm/zcode.cjs)
    printf '%s\\n' "$$" > "${pidLogDir}/server-$$.pid"
    shift
    exec ${shell(process.execPath)} ${shell(fakeServerPath)} "$@" ;;
  *)
    exit 92 ;;
esac
`, { mode: 0o755 });
  return { bundle, catalog };
}

function runInstalledSession({ binary, args, env, stdinText, signalAfterText, signal = 'SIGTERM' }) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let signaled = false;
    const maybeSignal = () => {
      if (!signaled && signalAfterText && (stdout + stderr).includes(signalAfterText)) {
        signaled = true;
        child.kill(signal);
      }
    };
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; maybeSignal(); });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; maybeSignal(); });
    child.stdin.on('error', () => {});
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Soak session timed out\n${stdout}\n${stderr}`));
    }, 15000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', (code, termSignal) => {
      clearTimeout(timer);
      resolve({ pid: child.pid, code, termSignal, stdout, stderr });
    });
    if (stdinText !== null) {
      if (signalAfterText) child.stdin.write(stdinText);
      else child.stdin.end(stdinText);
    }
  });
}

test('installed candidate survives multi-session Core turns, crashes, and signal storms with zero leaked PIDs, scratch dirs, or auth files', async t => {
  const scratch = await createTestScratch(t, 'hz-release-soak-');
  const snap = join(scratch, 'snapshot');
  const build = join(scratch, 'build');
  const pidLogDir = join(scratch, 'pids');
  const runtimeTmp = join(scratch, 'runtime-scratch');
  const emptyHome = join(scratch, 'empty-home');
  const projectionDir = join(scratch, 'projections');
  await Promise.all([snap, build, pidLogDir, runtimeTmp, emptyHome, projectionDir].map(dir => mkdir(dir, { recursive: true })));

  await materializeCandidateSnapshot(repoRoot, snap);
  const npmCli = resolvePinnedNpmCli(versions, process.env);
  const qualified = await packAndQualifyCandidate({
    sourceRoot: snap,
    scratchRoot: build,
    versions,
    npmCli,
    env: process.env,
  });
  const binary = process.env.HERDR_ZCODE_TEST_INSTALLED_BINARY || qualified.installedBin;
  const { bundle, catalog } = await createFakeSoakBundle(scratch, pidLogDir);
  const catalogJson = JSON.stringify(catalog);
  const catalogBase64 = Buffer.from(catalogJson).toString('base64');

  const scenarios = [
    { id: 1, runtime: 'core', scenario: 'projected-auth', prompt: 'turn one\n', expectedCode: 0, nonInteractive: true },
    { id: 2, runtime: 'core', scenario: 'projected-auth', prompt: 'turn two\n', expectedCode: 0, nonInteractive: true },
    { id: 3, runtime: undefined, scenario: 'projected-auth', prompt: 'default core turn\n', expectedCode: 0, nonInteractive: false },
    { id: 4, runtime: 'core', scenario: 'crash', prompt: 'crash turn\n', expectedCode: 1, nonInteractive: true },
    { id: 5, runtime: 'core', scenario: 'quota', prompt: 'quota turn\n', expectedCode: 1, nonInteractive: true },
    { id: 6, runtime: 'core', scenario: 'projected-auth', prompt: 'hang\n', signalAfter: '\x1b]7501;state=working\x07', signal: 'SIGHUP', expectedCode: 129, nonInteractive: true },
    { id: 7, runtime: 'core', scenario: 'projected-auth', prompt: 'hang\n', signalAfter: '\x1b]7501;state=working\x07', signal: 'SIGTERM', expectedCode: 143, nonInteractive: true },
    { id: 8, runtime: 'core', scenario: 'projected-auth', prompt: 'hang\n', signalAfter: 'Type /help', signal: 'SIGTERM', expectedCode: 143, nonInteractive: false },
  ];

  const authFiles = [];
  const runs = await Promise.all(scenarios.map(async item => {
    const authPath = join(projectionDir, `auth-${item.id}.json`);
    const catPath = join(projectionDir, `catalog-${item.id}.json`);
    authFiles.push(authPath);
    await writeFile(authPath, JSON.stringify({
      providerId,
      identity: `soak-user-${item.id}`,
      apiKey: 'header-secret',
    }), { mode: 0o600 });
    await writeFile(catPath, catalogJson, { mode: 0o644 });

    return runInstalledSession({
      binary,
      args: [
        ...(item.runtime ? ['--runtime', item.runtime] : []),
        '--app-bundle', bundle,
        '--skip-desktop-inspect',
        '--runtime-dir', runtimeTmp,
        '--auth-file', authPath,
        '--consume-auth-file',
        '--catalog-file', catPath,
        '--model', `${providerId}/GLM-5.4`,
        ...(item.nonInteractive ? ['--non-interactive'] : []),
      ],
      env: {
        HOME: emptyHome,
        PATH: '/usr/bin:/bin',
        TMPDIR: runtimeTmp,
        TEST_SCENARIO: item.scenario,
        TEST_PROJECTED_AUTH_FILE: authPath,
        TEST_PROJECTED_CATALOG: catalogBase64,
        TEST_AUTO_RESOLVE_QUESTIONS: item.nonInteractive ? '1' : '0',
      },
      stdinText: item.prompt,
      signalAfterText: item.signalAfter,
      signal: item.signal,
    }).then(outcome => ({ item, outcome }));
  }));

  for (const { item, outcome } of runs) {
    assert.equal(outcome.code, item.expectedCode, `Scenario ${item.id} (${item.scenario}):\n${outcome.stdout}\n${outcome.stderr}`);
    assert.doesNotMatch(outcome.stdout + outcome.stderr, /header-secret|private-error|PRIVATE STACK/);
    assert.throws(() => process.kill(outcome.pid, 0), { code: 'ESRCH' });
  }

  for (const authPath of authFiles) {
    await assert.rejects(access(authPath), { code: 'ENOENT' });
  }

  const pidEntries = (await readdir(pidLogDir)).filter(name => name.endsWith('.pid'));
  assert.equal(pidEntries.length, scenarios.length);
  for (const entry of pidEntries) {
    const serverPid = Number((await readFile(join(pidLogDir, entry), 'utf8')).trim());
    assert.ok(Number.isSafeInteger(serverPid) && serverPid > 1);
    assert.throws(() => process.kill(serverPid, 0), { code: 'ESRCH' }, `Leaked fake app-server PID ${serverPid}`);
  }

  assert.deepEqual(await readdir(runtimeTmp), [], 'All per-session runtime scratch directories must be cleaned up');
});
