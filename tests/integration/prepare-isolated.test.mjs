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
const app = '4.2.1';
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

test('isolated preparation writes exact catalog bytes and verifies login with private modes and a safe receipt', async t => {
  const f = await fixture(t);
  const active = catalog(48);
  await writeFile(f.cache, active.bytes, { mode: 0o644 });
  const expectedCredentials = JSON.stringify(credentials());
  const result = await run(t, f, { project: options => projectIsolated(options, { inspect: f.inspect }) });
  assert.equal(result.code, 0);
  const { authFile, catalogFile } = result.json;
  assert.deepEqual(result.json, { authFile: join(f.outDir, 'auth.json'), catalogFile: join(f.outDir, 'catalog.json'),
    catalogRevision: 48, catalogSHA256: sha256(active.bytes), catalogSource: 'desktop-cache', appVersion: app,
    minZcodeAppVersion: versions.ZCODE_APP_MIN_VERSION, providerId, accountIdentitySHA256: sha256(identity) });
  assert.equal((await lstat(authFile)).mode & 0o777, 0o600);
  assert.equal((await lstat(catalogFile)).mode & 0o777, 0o400);
  assert.deepEqual(await readFile(catalogFile), active.bytes);
  assert.deepEqual(JSON.parse(await readFile(authFile, 'utf8')), { ...login, accountAccess: CODING_PLAN_ACCESS });
  assert.equal(await readFile(f.creds, 'utf8'), expectedCredentials);
  assert.equal(await readFile(f.settingsPath, 'utf8'), f.settings);
  assert.deepEqual(await readFile(f.cache), active.bytes);
});

test('isolated preparation falls back to validated bundled bytes when the cache is absent, invalid or no newer', async t => {
  for (const [name, bytes, mode] of [['absent', null], ['malformed', '{bad JSON'], ['older', catalog(43).bytes],
    ['equal', catalog(44).bytes], ['different API', catalog(48, 'https://different.invalid/api').bytes],
    ['other-writable', catalog(48).bytes, 0o666]]) {
    await t.test(name, async t => {
      const f = await fixture(t);
      if (bytes) {
        await writeFile(f.cache, bytes);
        if (mode) await chmod(f.cache, mode);
      }
      const result = await projectIsolated(f.options, { inspect: f.inspect });
      assert.equal(result.catalogSource, 'bundled');
      assert.equal(result.catalogRevision, 44);
      assert.deepEqual(await readFile(result.catalogFile), f.bundled.bytes);
    });
  }
});

test('isolated preparation removes reservations when projected credentials exceed 64 KiB', async t => {
  const f = await fixture(t);
  const result = await run(t, f, { project: options => projectIsolated(options, {
    inspect: f.inspect,
    readLogin: async () => ({ ...login, apiKey: 'x'.repeat(65536) }),
  }) });
  assert.equal(result.code, 1);
  assert.equal(result.json.reason, 'projection_failed');
  assert.deepEqual(await readdir(f.outDir), []);
});

test('isolated preparation ignores endpoint and credential overrides in the caller environment', async t => {
  const f = await fixture(t);
  const active = catalog(48);
  await writeFile(f.cache, active.bytes);
  const decoy = desktopCatalogCachePath(f.home, app, 'https://decoy.invalid');
  await mkdir(dirname(decoy));
  await writeFile(decoy, catalog(99).bytes);

  const fallback = `zcode-credential-fallback:${process.platform}:${f.home}:${userInfo().username}`;
  const iv = Buffer.alloc(12, 15);
  const cipher = createCipheriv('aes-256-gcm', createHash('sha256').update(fallback).digest(), iv);
  const ciphertext = Buffer.concat([cipher.update(apiKey), cipher.final()]);
  const key = 'enc:v1:' + [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64url')).join('.');
  await writeFile(f.creds, JSON.stringify(credentials(undefined, key)));
  const previous = process.env.ZCODE_CREDENTIAL_SECRET;
  process.env.ZCODE_CREDENTIAL_SECRET = 'ignore-this-fake-secret';
  try {
    const env = { HOME: f.home + '/', ZCODE_DATA_BASE_DIR: '/nonexistent-host-home', ZCODE_HOME: '/nonexistent-zcode-home',
      ZCODE_BASE_URL: 'https://decoy.invalid', ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: decoy, ZCODE_CREDENTIAL_SECRET: 'ignore-this-fake-secret',
      HERDR_ZCODE_APP_BUNDLE: '/nonexistent-app' };
    const result = await run(t, f, { env, project: options => projectIsolated(options, { inspect: async (bundle, versions, { env }) => {
      assert.equal(bundle, f.appBundle);
      assert.deepEqual(env, { HOME: f.home + '/', PATH: '/usr/bin:/bin', TMPDIR: '/tmp' });
      return f.inspect();
    } }) });
    assert.equal(result.code, 0);
    assert.equal(result.json.catalogRevision, 48);
    assert.equal(JSON.parse(await readFile(result.json.authFile, 'utf8')).apiKey, apiKey);
  } finally {
    if (previous === undefined) delete process.env.ZCODE_CREDENTIAL_SECRET;
    else process.env.ZCODE_CREDENTIAL_SECRET = previous;
  }
});

test('isolated preparation rejects nonprivate paths before account work and leaves existing outputs untouched', async t => {
  const f = await fixture(t);
  const linked = join(f.root, 'symlink-output');
  await symlink(f.outDir, linked);
  const readLogin = () => assert.fail('account work must not start for refused output');
  const runAt = outDir => projectIsolated({ ...f.options, outDir }, { inspect: f.inspect, readLogin });
  await assert.rejects(runAt(linked), { code: 'output_dir_invalid' });
  await assert.rejects(runAt(join(f.root, 'missing')), { code: 'output_dir_invalid' });
  await chmod(f.outDir, 0o755);
  await assert.rejects(runAt(f.outDir), { code: 'output_dir_invalid' });
  await chmod(f.outDir, 0o700);
  for (const name of ['catalog.json', 'auth.json']) {
    const existing = join(f.outDir, name);
    await writeFile(existing, 'pre-existing');
    await assert.rejects(runAt(f.outDir), { code: 'output_exists' });
    assert.deepEqual(await readdir(f.outDir), [name]);
    assert.equal(await readFile(existing, 'utf8'), 'pre-existing');
    await rm(existing);
  }
});

test('two isolated preparations leave the winner files untouched', async t => {
  const f = await fixture(t);
  let reads = 0;
  const start = () => projectIsolated(f.options, { inspect: f.inspect, readLogin: async () => { reads++; return login; } });
  const results = await Promise.allSettled([start(), start()]);
  const winner = results.find(result => result.status === 'fulfilled');
  const loser = results.find(result => result.status === 'rejected');
  assert.equal(reads, 1);
  assert.equal(loser?.reason.code, 'output_exists');
  assert.deepEqual(await readFile(winner.value.catalogFile), f.bundled.bytes);
  assert.equal(JSON.parse(await readFile(winner.value.authFile, 'utf8')).apiKey, apiKey);
});

test('isolated preparation wipes a partial auth write before removing its own outputs', async t => {
  const f = await fixture(t);
  const auth = join(f.outDir, 'auth.json');
  const open = fs.open, unlink = fs.unlink;
  let writes = 0, wiped;
  const openMock = t.mock.method(fs, 'open', async (path, ...args) => {
    const handle = await open(path, ...args);
    if (path === auth) {
      const write = handle.write.bind(handle);
      handle.write = (bytes, start, size, offset) => {
        writes++;
        if (writes === 1) return write(bytes, start, Math.min(size, 32), offset);
        if (writes === 2) throw new Error('Fixture write failure: ' + apiKey);
        return write(bytes, start, size, offset);
      };
    }
    return handle;
  });
  const unlinkMock = t.mock.method(fs, 'unlink', async path => {
    if (path === auth) wiped = await readFile(path);
    return unlink(path);
  });
  syncBuiltinESMExports();
  try {
    const outcome = await run(t, f, { project: options => projectIsolated(options, { inspect: f.inspect }) });
    assert.equal(outcome.code, 1);
    assert.equal(outcome.json.reason, 'projection_failed');
    assert.deepEqual(await readdir(f.outDir), []);
    assert.deepEqual(wiped, Buffer.alloc(32));
  } finally {
    openMock.mock.restore();
    unlinkMock.mock.restore();
    syncBuiltinESMExports();
  }
});

test('isolated preparation preserves an observed replacement while wiping its original owned auth inode', async t => {
  const f = await fixture(t);
  const auth = join(f.outDir, 'auth.json');
  const moved = join(f.root, 'moved-owned-auth');
  const open = fs.open;
  const openMock = t.mock.method(fs, 'open', async (path, ...args) => {
    const handle = await open(path, ...args);
    if (path === auth) {
      const write = handle.write.bind(handle);
      let modified = false;
      handle.write = async (...args) => {
        const result = await write(...args);
        if (!modified) {
          modified = true;
          await rename(auth, moved);
          await writeFile(auth, 'replacement');
        }
        return result;
      };
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(projectIsolated(f.options, { inspect: f.inspect }), { code: 'projection_failed' });
    assert.deepEqual(await readdir(f.outDir), ['auth.json']);
    assert.equal(await readFile(auth, 'utf8'), 'replacement');
    const original = await readFile(moved);
    assert.ok(original.length > 0);
    assert.deepEqual(original, Buffer.alloc(original.length));
  } finally { openMock.mock.restore(); syncBuiltinESMExports(); }
});

function waitForAbort(signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
}

test('isolated preparation uses one deadline through inspection and the signed credential-reader boundary', async t => {
  const f = await fixture(t);
  let workSignal;
  await writeFile(f.creds, JSON.stringify(credentials('enc:v2:os:synthetic')));
  const result = await run(t, f, { startedAt: preparationNow() - 9800, project: options => {
    workSignal = options.signal;
    return projectIsolated(options, { inspect: async (bundle, versions, { signal }) => {
      assert.equal(signal, workSignal);
      return f.inspect();
    }, keychainSource: (bundle, executable, { signal }) => {
      assert.equal(signal, workSignal);
      return async (_, useReader) => useReader(() => waitForAbort(signal));
    } });
  } });
  assert.equal(result.code, 1);
  assert.equal(result.json.reason, 'preparation_timeout');
  assert.deepEqual(await readdir(f.outDir), []);
  assert.equal(workSignal.aborted, true);
});

test('isolated preparation cleans output reservations when interrupted and emits no private exception text', async t => {
  const f = await fixture(t);
  const result = await run(t, f, { project: options => projectIsolated(options, { inspect: f.inspect, readLogin: async () => {
    assert.deepEqual((await readdir(f.outDir)).sort(), ['auth.json', 'catalog.json']);
    process.emit('SIGHUP');
    throw new Error(`private fixture details: ${identity} ${apiKey}`);
  } }) });
  assert.deepEqual(result, { code: 1, json: { reason: 'preparation_interrupted', message: 'Input preparation was interrupted.' } });
  assert.deepEqual(await readdir(f.outDir), []);
});

test('catchable interruption during the last descriptor close wipes both completed outputs before failure', async t => {
  const f = await fixture(t);
  const open = fs.open;
  let interrupted = false;
  const mock = t.mock.method(fs, 'open', async (path, ...args) => {
    const handle = await open(path, ...args);
    if (path === f.outDir) {
      const close = handle.close.bind(handle);
      handle.close = async () => {
        await close();
        if (!interrupted) {
          interrupted = true;
          process.emit('SIGTERM');
        }
      };
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    const result = await run(t, f, { project: options => projectIsolated(options, { inspect: f.inspect }) });
    assert.equal(interrupted, true);
    assert.equal(result.code, 1);
    assert.equal(result.json.reason, 'preparation_interrupted');
    assert.deepEqual(await readdir(f.outDir), []);
  } finally { mock.mock.restore(); syncBuiltinESMExports(); }
});

test('isolated preparation classifies unavailable account and signed Keychain failures safely', async t => {
  const f = await fixture(t);
  const project = options => projectIsolated(options, { inspect: f.inspect, keychainSource: () => async () => { throw new Error(apiKey); } });
  await writeFile(f.creds, '{bad password fixture');
  assert.equal((await run(t, f, { project })).json.reason, 'desktop_account_unavailable');
  await writeFile(f.creds, JSON.stringify(credentials('enc:v2:os:synthetic')));
  assert.equal((await run(t, f, { project })).json.reason, 'desktop_keychain_unavailable');
  assert.deepEqual(await readdir(f.outDir), []);
});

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
    '<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>4.2.1</string><key>CFBundleVersion</key><string>fixture-1</string></dict></plist>');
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

test('prepare-isolated reaps a stalled embedded probe when the shared work deadline expires', async t => {
  const f = await fixture(t);
  const launcher = await installLauncher(f, { stallProbe: true });
  const result = await run(t, f, { startedAt: preparationNow() - 9000 });
  assert.equal(result.code, 1);
  assert.equal(result.json.reason, 'preparation_timeout');
  const pid = Number(await readFile(launcher.probeMarker, 'utf8'));
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.deepEqual(await readdir(f.outDir), []);
});
