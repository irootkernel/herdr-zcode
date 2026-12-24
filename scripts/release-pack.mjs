import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNode, readToolchains } from '../lib/toolchain.mjs';

const defaultRoot = fileURLToPath(new URL('../', import.meta.url));

export function resolvePinnedNpmCli(versions = readToolchains(), env = process.env) {
  const cacheRoot = env.HERDR_ZCODE_TOOLCHAIN_CACHE ||
    join(env.XDG_CACHE_HOME || join(env.HOME, '.cache'), 'herdr-zcode/toolchains');
  const npmCli = join(cacheRoot, `node-${versions.NODE_VERSION}`, `npm-${versions.NPM_VERSION}`, 'package/bin/npm-cli.js');
  if (!existsSync(npmCli)) {
    throw new Error(`Pinned npm ${versions.NPM_VERSION} is missing at ${npmCli}; run ./dev setup`);
  }
  const actual = execFileSync(process.execPath, [npmCli, '--version'], { env, encoding: 'utf8', timeout: 10000 }).trim();
  if (actual !== versions.NPM_VERSION) {
    throw new Error(`Expected pinned npm ${versions.NPM_VERSION}; actual ${actual} at ${npmCli}`);
  }
  return npmCli;
}

export async function listFilesRecursive(rootDir) {
  const found = [];
  async function walk(current) {
    const entries = (await readdir(current)).sort();
    for (const name of entries) {
      const full = join(current, name);
      const info = lstatSync(full);
      if (info.isDirectory() && !info.isSymbolicLink()) await walk(full);
      else found.push(relative(rootDir, full));
    }
  }
  await walk(rootDir);
  return found.sort();
}

export async function computeRuntimeFingerprint(installedPackageDir, manifestFiles) {
  const runtimeFiles = manifestFiles.filter(entry => !entry.endsWith('.md')).sort();
  const hash = createHash('sha256');
  for (const relPath of runtimeFiles) {
    const bytes = await readFile(join(installedPackageDir, relPath));
    const fileDigest = createHash('sha256').update(bytes).digest('hex');
    hash.update(`${relPath}:${fileDigest}\n`);
  }
  return hash.digest('hex');
}

export async function materializeCandidateSnapshot(sourceRoot, destinationRoot) {
  const raw = execFileSync('git', ['-C', sourceRoot, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    encoding: 'buffer',
    maxBuffer: 16 * 1024 * 1024,
  });
  const excludedTopDirs = new Set([
    '.git', 'release', 'dist', 'node_modules', '.mulgae', '.gaori', '.podway', '.sorage', '.omc',
  ]);
  const paths = raw.toString('utf8').split('\0').filter(Boolean);
  for (const relPath of paths) {
    const top = relPath.split('/')[0];
    if (excludedTopDirs.has(top)) continue;
    const src = join(sourceRoot, relPath);
    if (!existsSync(src)) continue;
    const info = lstatSync(src);
    if (info.isSymbolicLink() || !info.isFile()) continue;
    const dst = join(destinationRoot, relPath);
    await mkdir(dirname(dst), { recursive: true });
    await cp(src, dst, { preserveTimestamps: true });
  }
}

export async function packAndQualifyCandidate({
  sourceRoot,
  scratchRoot,
  versions,
  npmCli,
  env = process.env,
}) {
  const pkg = JSON.parse(await readFile(join(sourceRoot, 'package.json'), 'utf8'));
  const packDir = join(scratchRoot, 'pack-out');
  const extractDir = join(scratchRoot, 'extracted');
  const installPrefix = join(scratchRoot, 'prefix');
  const emptyHome = join(scratchRoot, 'empty-home');
  await Promise.all([mkdir(packDir, { recursive: true }), mkdir(extractDir, { recursive: true }),
    mkdir(installPrefix, { recursive: true }), mkdir(emptyHome, { recursive: true })]);

  const childEnv = {
    ...env,
    NPM_CONFIG_OFFLINE: 'true',
    PATH: [join(sourceRoot, 'scripts/tool-bin'), dirname(process.execPath), env.PATH || '/usr/bin:/bin'].join(':'),
  };

  execFileSync(process.execPath, [npmCli, 'pack', '--ignore-scripts=false', '--pack-destination', packDir], {
    cwd: sourceRoot,
    env: childEnv,
    stdio: 'pipe',
    timeout: 60000,
  });

  const packedFiles = (await readdir(packDir)).filter(name => name.endsWith('.tgz'));
  if (packedFiles.length !== 1) {
    throw new Error(`Expected exactly 1 packed .tgz archive; found ${packedFiles.length}`);
  }
  const tarballName = packedFiles[0];
  const tarballPath = join(packDir, tarballName);
  const archiveBytes = await readFile(tarballPath);
  const archiveSHA256 = createHash('sha256').update(archiveBytes).digest('hex');

  execFileSync('/usr/bin/tar', ['-xzf', tarballPath, '-C', extractDir], { timeout: 30000 });
  const unpackedPackageDir = join(extractDir, 'package');
  const archivedFiles = await listFilesRecursive(unpackedPackageDir);
  const expectedSet = new Set(['package.json', ...pkg.files]);
  if (existsSync(join(sourceRoot, 'docs/README.md'))) expectedSet.add('docs/README.md');
  const expectedFiles = [...expectedSet].sort();
  if (JSON.stringify(archivedFiles) !== JSON.stringify(expectedFiles)) {
    throw new Error(`Packed archive entries mismatch package.json files.\nExpected: ${expectedFiles.join(', ')}\nActual: ${archivedFiles.join(', ')}`);
  }

  execFileSync(process.execPath, [
    npmCli, 'install', '--global', '--prefix', installPrefix, '--no-audit', '--no-fund', tarballPath,
  ], {
    cwd: scratchRoot,
    env: childEnv,
    stdio: 'pipe',
    timeout: 60000,
  });

  const installedPackageDir = join(installPrefix, 'lib/node_modules/herdr-zcode');
  const installedBin = join(installPrefix, 'bin/herdr-zcode');
  const installedFiles = await listFilesRecursive(installedPackageDir);
  if (JSON.stringify(installedFiles) !== JSON.stringify(expectedFiles)) {
    throw new Error(`Installed package entries mismatch packed archive.\nExpected: ${expectedFiles.join(', ')}\nActual: ${installedFiles.join(', ')}`);
  }

  for (const relPath of expectedFiles) {
    const sourceBytes = await readFile(join(unpackedPackageDir, relPath));
    const installedBytes = await readFile(join(installedPackageDir, relPath));
    if (!sourceBytes.equals(installedBytes)) {
      throw new Error(`Installed file bytes differ from archive for ${relPath}`);
    }
  }

  const runtimeFingerprintSHA256 = await computeRuntimeFingerprint(installedPackageDir, pkg.files);

  const nvmRoot = env.NVM_DIR || join(env.HOME, '.nvm');
  const versionOut = execFileSync(installedBin, ['--version', '--json'], {
    cwd: emptyHome,
    env: { HOME: emptyHome, PATH: '/usr/bin:/bin', TMPDIR: scratchRoot, NVM_DIR: nvmRoot },
    encoding: 'utf8',
    timeout: 10000,
  });
  const parsedVersion = JSON.parse(versionOut);
  if (parsedVersion.name !== pkg.name || parsedVersion.version !== pkg.version ||
      parsedVersion.minZcodeAppVersion !== versions.ZCODE_APP_MIN_VERSION) {
    throw new Error(`Installed --version --json mismatch: ${versionOut.trim()}`);
  }

  return {
    pkg,
    tarballName,
    tarballPath,
    archiveSHA256,
    runtimeFingerprintSHA256,
    expectedFiles,
    installedBin,
    installedPackageDir,
    unpackedPackageDir,
  };
}

export function runReleasePreflight(repoRoot = defaultRoot, env = process.env) {
  assertNode();
  const versions = readToolchains(join(repoRoot, 'toolchains.env'));
  resolvePinnedNpmCli(versions, env);
  const pkg = JSON.parse( execFileSync('/bin/cat', [join(repoRoot, 'package.json')], { encoding: 'utf8' }) );
  if (!/^\d+\.\d+\.\d+$/.test(String(pkg.version || ''))) {
    throw new Error(`Invalid package.json SemVer version: ${pkg.version}`);
  }
  if (env.RELEASE_TAG && env.RELEASE_TAG !== `v${pkg.version}`) {
    throw new Error(`RELEASE_TAG (${env.RELEASE_TAG}) does not match package.json version (v${pkg.version})`);
  }
  const porcelain = execFileSync('git', ['-C', repoRoot, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
  if (porcelain.length > 0) {
    throw new Error(`Release preflight requires a clean committed Git worktree:\n${porcelain}`);
  }
  const commit = execFileSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`Unable to resolve committed HEAD SHA; got "${commit}"`);
  }
  return { versions, version: pkg.version, commit };
}

async function runCli(argv) {
  let preflightOnly = false;
  let repoRoot = defaultRoot;
  let releaseDirArg = process.env.RELEASE_DIR || 'release';

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--preflight') {
      preflightOnly = true;
    } else if (argv[i] === '--root' && argv[i + 1]) {
      repoRoot = resolve(argv[++i]);
    } else if (argv[i] === '--release-dir' && argv[i + 1]) {
      releaseDirArg = argv[++i];
    } else {
      throw new Error(`Unknown release-pack option: ${argv[i]}`);
    }
  }

  const preflight = runReleasePreflight(repoRoot, process.env);
  if (preflightOnly) {
    console.log(`herdr-zcode: release preflight verified (${preflight.version} @ ${preflight.commit.slice(0, 12)})`);
    return;
  }

  const releaseDir = resolve(repoRoot, releaseDirArg);
  if (releaseDir === resolve(repoRoot)) {
    throw new Error('RELEASE_DIR must not resolve to the repository root');
  }
  const scratch = await realpath(await mkdtemp(join(process.env.TEST_TMP_ROOT || tmpdir(), 'hz-release-pack-')));
  try {
    const npmCli = resolvePinnedNpmCli(preflight.versions, process.env);
    const qualified = await packAndQualifyCandidate({
      sourceRoot: repoRoot,
      scratchRoot: scratch,
      versions: preflight.versions,
      npmCli,
      env: process.env,
    });
    await rm(releaseDir, { recursive: true, force: true });
    await mkdir(releaseDir, { recursive: true });
    const outputTarball = join(releaseDir, basename(qualified.tarballName));
    await cp(qualified.tarballPath, outputTarball);
    await writeFile(
      join(releaseDir, 'SHA256SUMS'),
      `${qualified.archiveSHA256}  ${basename(qualified.tarballName)}\n`,
    );
    const manifest = {
      name: qualified.pkg.name,
      version: qualified.pkg.version,
      commit: preflight.commit,
      tarball: basename(qualified.tarballName),
      archiveSHA256: qualified.archiveSHA256,
      runtimeFingerprintSHA256: qualified.runtimeFingerprintSHA256,
      fileCount: qualified.expectedFiles.length,
    };
    await writeFile(join(releaseDir, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`herdr-zcode: packaged ${manifest.tarball} (${manifest.archiveSHA256})`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli(process.argv.slice(2)).catch(error => {
    console.error(`herdr-zcode: ${error.message}`);
    process.exitCode = 1;
  });
}
