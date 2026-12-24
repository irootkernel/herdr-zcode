import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createCipheriv, createHash } from 'node:crypto';
import fs, { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { CODING_PLAN_ACCESS } from '../../lib/desktop-catalog.mjs';
import { desktopCatalogCachePath } from '../../lib/desktop-runtime.mjs';
import { preparationNow, projectIsolated, runPreparation } from '../../lib/prepare-isolated.mjs';
import { readToolchains } from '../../lib/toolchain.mjs';
import { createTestScratch } from '../helpers/scratch.mjs';

const exec = promisify(execFile);
const source = fileURLToPath(new URL('../../', import.meta.url));
const versions = readToolchains();
const app = '4.0.0';
const providerId = 'account:zai-individual-coding-plan';
const identity = 'fixture-user-visible-only-in-auth-file';
const apiKey = 'fixture-key-visible-only-in-auth-file';
const login = { providerId, identity, apiKey };
const sha256 = value => createHash('sha256').update(value).digest('hex');
const shell = value => "'" + value.replaceAll("'", "'\\''") + "'";

function catalog(revision, baseUrl = 'https://fixture.invalid/api') {
  const value = { schemaVersion: 1, revision, config: { modelConfigRules: {}, providerConfigRules: {
    providerRules: [{ providerId, config: { access: CODING_PLAN_ACCESS, api: { type: 'anthropic', baseUrl },
      builtinModelIds: revision > 44 ? ['GLM-5.3', 'GLM-5.4'] : ['GLM-5.3'] } }],
  } } };
  return { catalog: value, bytes: Buffer.from(JSON.stringify(value, null, 2) + '\n') };
}

function credentials(profile = JSON.stringify({ id: identity }), key = apiKey) {
  return { 'oauth:zai:user_info': profile,
    [`account-provider:coding-plan:${providerId}:account:${encodeURIComponent(identity)}:api-key`]: key };
}

async function fixture(t) {
  const root = await createTestScratch(t, 'hz-prepare-test-');
  const outDir = join(root, 'private-output');
  const home = join(root, 'host-home');
  const appBundle = join(root, 'Fixture ZCode.app');
  const account = join(home, '.zcode/v2');
  const creds = join(account, 'credentials.json');
  const bundled = catalog(44);
  const cache = desktopCatalogCachePath(home, app);
  await Promise.all([mkdir(outDir, { mode: 0o700 }), mkdir(appBundle), mkdir(dirname(cache), { recursive: true })]);
  const settings = JSON.stringify({ providerFamilyDomain: 'zai', providerFamilyConnectionSelections: { zai: { kind: 'individual-coding-plan' } } });
  const settingsPath = join(account, 'setting.json');
  await writeFile(settingsPath, settings);
  await writeFile(creds, JSON.stringify(credentials()), { mode: 0o600 });
  const inspect = async () => ({ app, bundle: appBundle, minimum: versions.ZCODE_APP_MIN_VERSION, catalogSnapshot: bundled });
  const options = { outDir, appBundle, home, signal: new AbortController().signal, versions };
  return { root, home, appBundle, outDir, creds, settingsPath, settings, cache, bundled, inspect, options };
}

async function run(t, f, { startedAt, project, argv, env } = {}) {
  let stdout = '';
  const args = argv ?? ['prepare-isolated', '--out-dir', f.outDir, '--app-bundle', f.appBundle];
  const output = { write: text => { stdout += text; } };
  const code = await runPreparation({ argv: args, env: env ?? { HOME: f.home }, output, startedAt, project });
  assert.match(stdout, /^[^\n]+\n$/);
  assert.doesNotMatch(stdout, new RegExp(`${identity}|${apiKey}`));
  return { code, json: JSON.parse(stdout) };
}

async function installLauncher(f, { stallProbe = false, runtimeNode } = {}) {
  const packageDir = join(f.root, 'prefix/lib/node_modules/herdr-zcode');
  const binary = join(f.root, 'prefix/bin/herdr-zcode');
  const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
  const libraries = (await readdir(join(source, 'lib'))).filter(name => name.endsWith('.mjs')).map(name => 'lib/' + name);
  const required = ['bin/herdr-zcode', 'bin/herdr-zcode-app.mjs', 'toolchains.env', 'scripts/toolchain.sh',
    'scripts/tool-bin/npm', 'scripts/tool-bin/npx', 'scripts/desktop-bootstrap.pl', ...libraries];
  for (const runtime of required) assert.ok(manifest.files.includes(runtime), `Missing package runtime file ${runtime}`);
  for (const file of ['package.json', ...manifest.files]) {
    const destination = join(packageDir, file);
    await mkdir(dirname(destination), { recursive: true });
    await cp(join(source, file), destination);
  }
  await mkdir(dirname(binary), { recursive: true });
  await symlink('../lib/node_modules/herdr-zcode/bin/herdr-zcode', binary);
  const executable = join(f.appBundle, 'Contents/MacOS/ZCode');
  const launcher = join(f.appBundle, 'Contents/Resources/glm/zcode.cjs');
  const catalogPath = join(f.appBundle, 'Contents/Resources/config/provider/zcode-builtin.json');
  const probeMarker = join(f.root, 'probe-pid');
  const bootstrapMarker = join(f.root, 'bootstrap-started');
  const jsExitMarker = join(f.root, 'embedded-js-exit');
  const preload = join(f.root, 'test-electron.mjs');
  await Promise.all([executable, launcher, catalogPath].map(path => mkdir(dirname(path), { recursive: true })));
  await writeFile(join(f.appBundle, 'Contents/Info.plist'),
    '<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>4.0.0</string><key>CFBundleVersion</key><string>fixture-1</string></dict></plist>');
  await writeFile(launcher, 'throw new Error("app-server must not start");');
  await writeFile(catalogPath, f.bundled.bytes);
  await writeFile(preload, `import { writeFileSync } from 'node:fs';
Object.defineProperty(process.versions, 'electron', { value: '44.7.0' });
${runtimeNode ? `Object.defineProperty(process.versions, 'node', { value: ${JSON.stringify(runtimeNode)} });` : ''}
process.once('exit', code => writeFileSync(${JSON.stringify(jsExitMarker)}, String(code)));
`);
  const probe = stallProbe ? `printf 'partial ${apiKey}' >&2; exec /bin/sleep 60` :
    `printf '%s\\n' ${shell(JSON.stringify({ node: '20.19.0', electron: '44.7.0', execPath: executable }))}`;
  await writeFile(executable, `#!/bin/sh
[ "\${ELECTRON_RUN_AS_NODE:-}" = 1 ] || exit 91
case "\${1:-}" in
  -p) printf '%s' "$$" > ${shell(probeMarker)}; ${probe} ;;
  */bin/herdr-zcode-app.mjs) printf '%s' started > ${shell(bootstrapMarker)}; exec ${shell(process.execPath)} --import ${shell(preload)} "$@" ;;
  *) exit 92 ;;
esac
`, { mode: 0o755 });
  return { binary, packageDir, executable, catalogPath, probeMarker, bootstrapMarker, jsExitMarker,
    args: ['prepare-isolated', '--out-dir', f.outDir, '--app-bundle', f.appBundle],
    options: { cwd: '/private/var/empty', env: { HOME: f.home, PATH: '/usr/bin:/bin', TMPDIR: f.root }, timeout: 17000 } };
}

function safeResponse(stdout, stderr) {
  assert.equal(stderr, '');
  assert.match(stdout, /^[^\n]+\n$/);
  assert.doesNotMatch(stdout, new RegExp(`${identity}|${apiKey}`));
  return JSON.parse(stdout);
}

async function launcherFailure(launcher, reason, { executable = launcher.binary, args = launcher.args, env = launcher.options.env } = {}) {
  const outcome = await exec(executable, args, { ...launcher.options, env }).catch(error => {
    if (typeof error.code !== 'number') throw error;
    return error;
  });
  assert.equal(outcome.code, 1);
  const result = safeResponse(outcome.stdout, outcome.stderr);
  assert.deepEqual(Object.keys(result).sort(), ['message', 'reason']);
  assert.equal(result.reason, reason);
  return result;
}

test('installed prepare-isolated produces a private receipt and one safe JSON error for each failure layer', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f);
  const call = (...args) => exec(launcher.binary, args, launcher.options).catch(error => {
    if (typeof error.code !== 'number') throw error;
    return error;
  });
  const fail = async (args, reason) => {
    const result = await call(...args);
    assert.equal(result.code, 1);
    const json = safeResponse(result.stdout, result.stderr);
    assert.deepEqual(Object.keys(json).sort(), ['message', 'reason']);
    assert.equal(json.reason, reason);
  };
  for (const args of [['prepare-isolated'], [...launcher.args, '--runtime', 'core'], [...launcher.args, '--out-dir', f.outDir]]) {
    await fail(args, 'invalid_arguments');
  }
  await fail(['prepare-isolated', '--out-dir', f.outDir, '--app-bundle', join(f.root, 'absent.app')], 'app_bundle_missing');
  await fail(['prepare-isolated', '--out-dir', join(f.root, 'missing'), '--app-bundle', f.appBundle], 'output_dir_invalid');
  const result = await call(...launcher.args);
  const receipt = safeResponse(result.stdout, result.stderr);
  assert.equal(receipt.catalogSHA256, sha256(f.bundled.bytes));
  assert.equal(receipt.accountIdentitySHA256, sha256(identity));
  assert.deepEqual(await readdir(f.outDir).then(paths => paths.sort()), ['auth.json', 'catalog.json']);
  await fail([...launcher.args, '--json'], 'output_exists');
  await rm(receipt.authFile);
  await rm(receipt.catalogFile);
  await writeFile(f.creds, 'broken credentials');
  await fail([...launcher.args, '--json'], 'desktop_account_unavailable');
  await writeFile(launcher.catalogPath, '{}');
  await fail(launcher.args, 'catalog_invalid');
  await writeFile(launcher.catalogPath, f.bundled.bytes);
  await writeFile(launcher.executable, '#!/missing-interpreter\nexit 91\n');
  await fail(launcher.args, 'embedded_runtime_invalid');
  assert.deepEqual(await readdir(f.outDir), []);
});

test('installed prepare-isolated --json uses embedded Node even when a pinned nvm executable exists', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f);
  const nvm = join(f.root, 'nvm');
  const pinned = join(nvm, 'versions/node', 'v' + versions.NODE_VERSION, 'bin/node');
  await mkdir(dirname(pinned), { recursive: true });
  await writeFile(pinned, '#!/bin/sh\nexit 96\n', { mode: 0o755 });
  const { stdout, stderr } = await exec(launcher.binary, [...launcher.args, '--json'], {
    ...launcher.options, env: { ...launcher.options.env, NVM_DIR: nvm },
  });
  const receipt = safeResponse(stdout, stderr);
  assert.equal(receipt.authFile, join(f.outDir, 'auth.json'));
  assert.equal(receipt.catalogFile, join(f.outDir, 'catalog.json'));
  assert.equal(receipt.catalogSHA256, sha256(f.bundled.bytes));
  assert.equal(await readFile(launcher.bootstrapMarker, 'utf8'), 'started');
});

test('installed preparation reports clock, helper and path-discovery failures before starting the Desktop probe', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f);
  const startupFailure = { reason: 'embedded_runtime_invalid', message: 'ZCode Desktop embedded runtime is unavailable or incompatible.' };
  const beforeCredentials = await readFile(f.creds);
  const expectBootstrapFailure = async (env = launcher.options.env) => {
    const outcome = await exec(launcher.binary, launcher.args, { ...launcher.options, env }).catch(error => error);
    assert.equal(outcome.code, 1);
    assert.deepEqual(safeResponse(outcome.stdout, outcome.stderr), startupFailure);
    await assert.rejects(lstat(launcher.probeMarker), { code: 'ENOENT' });
    assert.deepEqual(await readFile(f.creds), beforeCredentials);
    assert.deepEqual(await readdir(f.outDir), []);
  };

  const bootstrap = join(launcher.packageDir, 'scripts/desktop-bootstrap.pl');
  const helper = await readFile(bootstrap);
  if (process.getuid() !== 0) {
    await chmod(bootstrap, 0);
    try { await expectBootstrapFailure(); }
    finally { await chmod(bootstrap, 0o644); }
  }
  await rm(bootstrap);
  await expectBootstrapFailure();
  await writeFile(bootstrap, helper);

  const mocks = join(f.root, 'early-shell-fixtures');
  await mkdir(mocks);
  const readlink = join(mocks, 'readlink');
  await writeFile(readlink, `#!/bin/sh\nprintf '%s' ${shell(apiKey)} >&2\nexit 31\n`, { mode: 0o755 });
  await expectBootstrapFailure({ ...launcher.options.env, PATH: `${mocks}:/usr/bin:/bin` });

  // Inject a failing protected clock dependency only into this disposable
  // launcher copy. The product has no environment override for that binary.
  const copiedLauncher = join(launcher.packageDir, 'bin/herdr-zcode');
  const clock = join(mocks, 'clock');
  const shellSource = await readFile(copiedLauncher, 'utf8');
  const clockPrefix = '/usr/bin/perl -MTime::HiRes=clock_gettime,CLOCK_MONOTONIC_RAW';
  assert.ok(shellSource.includes(clockPrefix));
  await writeFile(copiedLauncher, shellSource.replace(clockPrefix, `${shell(clock)} -MTime::HiRes=clock_gettime,CLOCK_MONOTONIC_RAW`));
  for (const code of [31, 0]) {
    await writeFile(clock, `#!/bin/sh\nprintf '%s' invalid-clock\nprintf '%s' ${shell(apiKey)} >&2\nexit ${code}\n`, { mode: 0o755 });
    await expectBootstrapFailure();
  }
});

test('installed preparation emits one safe fallback when the bootstrap exec handoff fails', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f);
  const copiedLauncher = join(launcher.packageDir, 'bin/herdr-zcode');
  const original = await readFile(copiedLauncher, 'utf8');
  const takeover = 'command exec /usr/bin/perl /dev/fd/3';
  const fallback = `printf '%s\\n' '{"reason":"embedded_runtime_invalid"`;
  assert.ok(original.includes(takeover) && original.includes(fallback));
  // Fail the actual exec call without tampering with the protected interpreter
  // or its availability check, and deliver extra catchable signals at emission.
  await writeFile(copiedLauncher, original.replace(takeover, `command exec ${shell(join(f.root, 'missing-perl'))} /dev/fd/3`)
    .replace(fallback, () => `kill -TERM "$$"; kill -HUP "$$"; kill -INT "$$"\n    ${fallback}`));
  assert.deepEqual(await launcherFailure(launcher, 'embedded_runtime_invalid'), {
    reason: 'embedded_runtime_invalid', message: 'ZCode Desktop embedded runtime is unavailable or incompatible.',
  });
  await assert.rejects(lstat(launcher.bootstrapMarker), { code: 'ENOENT' });
  assert.deepEqual(await readdir(f.outDir), []);
});

test('installed preparation emits one typed error for shell interruption during symlink resolution', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f);
  const mocks = join(f.root, 'shell-resolution-fixtures');
  await mkdir(mocks);
  const marker = join(mocks, 'readlink-entered');
  const release = join(mocks, 'release-readlink');
  const readlink = join(mocks, 'readlink');
  await writeFile(readlink, `#!/bin/sh
printf '%s' waiting > ${shell(marker)}
while [ ! -f ${shell(release)} ]; do /bin/sleep 0.01; done
exec /usr/bin/readlink "$@"
`, { mode: 0o755 });
  const beforeCredentials = await readFile(f.creds);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    await t.test(signal, async () => {
      await rm(marker, { force: true });
      await rm(release, { force: true });
      const child = spawn(launcher.binary, launcher.args, { cwd: launcher.options.cwd,
        env: { ...launcher.options.env, PATH: `${mocks}:/usr/bin:/bin` }, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '', stderr = '', settled = false;
      child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
      const exit = once(child, 'close').then(result => { settled = true; return result; });
      try {
        const until = Date.now() + 5000;
        let observed = false;
        while (!settled && !observed && Date.now() < until) {
          observed = await lstat(marker).then(() => true, error => {
            if (error.code === 'ENOENT') return false;
            throw error;
          });
          if (!observed) await pause(15);
        }
        assert.equal(observed, true);
        assert.equal(child.kill(signal), true);
        for (const extra of ['SIGINT', 'SIGTERM', 'SIGHUP'].filter(value => value !== signal)) child.kill(extra);
        await writeFile(release, 'continue');
        assert.deepEqual(await exit, [1, null]);
        assert.deepEqual(safeResponse(stdout, stderr), { reason: 'preparation_interrupted', message: 'Input preparation was interrupted.' });
        await assert.rejects(lstat(launcher.probeMarker), { code: 'ENOENT' });
        assert.deepEqual(await readFile(f.creds), beforeCredentials);
        assert.deepEqual(await readdir(f.outDir), []);
      } finally {
        await writeFile(release, 'continue');
        if (!settled) { child.kill('SIGTERM'); await exit; }
      }
    });
  }
});

test('prepare-isolated reports embedded and pinned JS guard and Desktop metadata failures without producing inputs', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f, { runtimeNode: '19.0.0' });
  const before = await readFile(f.creds);
  await launcherFailure(launcher, 'embedded_runtime_invalid');
  await assert.rejects(lstat(launcher.probeMarker), { code: 'ENOENT' });

  const pinsFile = join(launcher.packageDir, 'toolchains.env');
  const declarations = await readFile(pinsFile, 'utf8');
  const direct = { executable: process.execPath, args: [join(launcher.packageDir, 'bin/herdr-zcode-app.mjs'), ...launcher.args] };
  await writeFile(pinsFile, 'NODE_VERSION=invalid\n');
  await launcherFailure(launcher, 'embedded_runtime_invalid', direct);
  await writeFile(pinsFile, declarations.replace(/^NODE_VERSION=.*$/m, 'NODE_VERSION=0.0.0'));
  await launcherFailure(launcher, 'embedded_runtime_invalid', direct);
  await writeFile(pinsFile, declarations);

  const plistPath = join(f.appBundle, 'Contents/Info.plist');
  const plist = await readFile(plistPath, 'utf8');
  await writeFile(plistPath, '{invalid plist');
  await launcherFailure(launcher, 'app_bundle_invalid');
  await launcherFailure(launcher, 'app_bundle_invalid', direct);
  await writeFile(plistPath, plist.replace(`<string>${app}</string>`, '<string>0.0.1</string>'));
  await launcherFailure(launcher, 'app_version_below_minimum');
  await launcherFailure(launcher, 'app_version_below_minimum', direct);
  await assert.rejects(lstat(launcher.probeMarker), { code: 'ENOENT' });
  assert.deepEqual(await readdir(f.outDir), []);
  assert.deepEqual(await readFile(f.creds), before);
});

test('prepare-isolated ignores HERDR_ZCODE_APP_BUNDLE in installed and direct JS paths without --app-bundle', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f);
  const defaultBundle = join(f.root, 'Absent default.app');
  const helper = join(launcher.packageDir, 'scripts/desktop-bootstrap.pl');
  const projection = join(launcher.packageDir, 'lib/prepare-isolated.mjs');
  for (const path of [helper, projection]) {
    const original = await readFile(path, 'utf8');
    assert.ok(original.includes('/Applications/ZCode.app'));
    await writeFile(path, original.replace('/Applications/ZCode.app', defaultBundle));
  }
  const args = ['prepare-isolated', '--out-dir', f.outDir];
  const env = { ...launcher.options.env, HERDR_ZCODE_APP_BUNDLE: f.appBundle };
  const before = await readFile(f.creds);
  await launcherFailure(launcher, 'app_bundle_missing', { args, env });
  await launcherFailure(launcher, 'app_bundle_missing', { executable: process.execPath,
    args: [join(launcher.packageDir, 'bin/herdr-zcode-app.mjs'), ...args], env });
  await assert.rejects(lstat(launcher.bootstrapMarker), { code: 'ENOENT' });
  await assert.rejects(lstat(launcher.probeMarker), { code: 'ENOENT' });
  assert.deepEqual(await readdir(f.outDir), []);
  assert.deepEqual(await readFile(f.creds), before);
});

test('installed prepare-isolated carries elapsed launcher time into graceful JS work-deadline cleanup', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f, { stallProbe: true });
  const copiedLauncher = join(launcher.packageDir, 'bin/herdr-zcode');
  const original = await readFile(copiedLauncher, 'utf8');
  const clock = 'clock_gettime(CLOCK_MONOTONIC_RAW) * 1000';
  assert.ok(original.includes(clock));
  // The scoped fixture age leaves JS about two seconds of work before the
  // shell's hard deadline. A SIGKILL cannot create the JS process exit marker.
  await writeFile(copiedLauncher, original.replace(clock, `${clock} - 8000`));
  await launcherFailure(launcher, 'preparation_timeout');
  assert.equal(await readFile(launcher.jsExitMarker, 'utf8'), '1');
  const pid = Number(await readFile(launcher.probeMarker, 'utf8'));
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.deepEqual(await readdir(f.outDir), []);
});

test('installed preparation stops before Node when interrupted between fork and child signal reset', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f);
  const bootstrap = join(launcher.packageDir, 'scripts/desktop-bootstrap.pl');
  const original = await readFile(bootstrap, 'utf8');
  const forkChild = 'if ($pid == 0) {';
  assert.ok(original.includes(forkChild));

  for (const signal of ['INT', 'TERM', 'HUP']) {
    await t.test(signal, async () => {
      // Inject into the installed fixture at the otherwise timing-dependent fork boundary.
      const interrupt = "        kill '" + signal + "', $$ if $forward_signals;";
      await writeFile(bootstrap, original.replace(forkChild, () => forkChild + '\n' + interrupt));
      await launcherFailure(launcher, 'preparation_interrupted');
      await assert.rejects(lstat(launcher.bootstrapMarker), { code: 'ENOENT' });
      await assert.rejects(lstat(launcher.probeMarker), { code: 'ENOENT' });
      assert.deepEqual(await readdir(f.outDir), []);
    });
  }
});

test('installed prepare-isolated forwards catchable interruption to its active embedded JS process', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f, { stallProbe: true });
  const child = spawn(launcher.binary, launcher.args, { ...launcher.options, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '', settled = false;
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const exit = once(child, 'close').then(result => { settled = true; return result; });
  try {
    const until = Date.now() + 5000;
    let mark;
    while (!settled && !mark && Date.now() < until) {
      mark = await readFile(launcher.probeMarker, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      });
      if (!mark) await pause(15);
    }
    const pid = Number(mark);
    assert.ok(Number.isSafeInteger(pid) && pid > 1);
    assert.equal(child.kill('SIGTERM'), true);
    assert.deepEqual(await exit, [1, null]);
    assert.equal(safeResponse(stdout, stderr).reason, 'preparation_interrupted');
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.deepEqual(await readdir(f.outDir), []);
  } finally {
    if (!settled) { child.kill('SIGTERM'); await exit; }
  }
});
