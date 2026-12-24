import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNode, readToolchains } from '../../lib/toolchain.mjs';

const defaultRoot = fileURLToPath(new URL('../../', import.meta.url));

function parseArgs(argv) {
  let repoRoot = defaultRoot;
  let checkActiveRuntime = true;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root' && argv[i + 1]) {
      repoRoot = resolve(argv[++i]);
    } else if (argv[i] === '--no-runtime-probe') {
      checkActiveRuntime = false;
    } else {
      throw new Error(`Invalid verify-repo-hygiene argument: ${argv[i]}`);
    }
  }
  return { repoRoot, checkActiveRuntime };
}

function assertRegularFile(root, relPath, label = relPath) {
  const full = join(root, relPath);
  if (!existsSync(full)) throw new Error(`Missing required file: ${label}`);
  const info = lstatSync(full);
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error(`Expected regular non-symlink file: ${label}`);
  }
  return full;
}

function verifyToolchains(repoRoot, checkActiveRuntime) {
  const manifestPath = assertRegularFile(repoRoot, 'toolchains.env');
  const versions = readToolchains(manifestPath);
  if (!checkActiveRuntime) return versions;
  assertNode();
  if (process.versions.node !== versions.NODE_VERSION) {
    throw new Error(`Expected active Node ${versions.NODE_VERSION}; actual ${process.versions.node}`);
  }
  const cacheRoot = process.env.HERDR_ZCODE_TOOLCHAIN_CACHE ||
    join(process.env.XDG_CACHE_HOME || join(process.env.HOME, '.cache'), 'herdr-zcode/toolchains');
  const npmCli = join(cacheRoot, `node-${versions.NODE_VERSION}`, `npm-${versions.NPM_VERSION}`, 'package/bin/npm-cli.js');
  if (!existsSync(npmCli)) {
    throw new Error(`Pinned npm ${versions.NPM_VERSION} is missing at ${npmCli}; run ./dev setup`);
  }
  const actualNpm = execFileSync(process.execPath, [npmCli, '--version'], { encoding: 'utf8', timeout: 10000 }).trim();
  if (actualNpm !== versions.NPM_VERSION) {
    throw new Error(`Expected pinned npm ${versions.NPM_VERSION}; actual ${actualNpm}`);
  }
  return versions;
}

function verifyPackageManifest(repoRoot) {
  const pkgPath = assertRegularFile(repoRoot, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(String(pkg.version || ''))) {
    throw new Error(`package.json version must be 3-part SemVer; got ${pkg.version}`);
  }
  if (!Array.isArray(pkg.files) || pkg.files.length === 0) {
    throw new Error('package.json files array must be non-empty');
  }
  const seen = new Set();
  for (const entry of pkg.files) {
    if (typeof entry !== 'string' || !entry.trim() || entry.startsWith('/') || entry.includes('..')) {
      throw new Error(`Invalid package.json files entry: ${entry}`);
    }
    if (seen.has(entry)) throw new Error(`Duplicate package.json files entry: ${entry}`);
    seen.add(entry);
    assertRegularFile(repoRoot, entry, `package.json files entry ${entry}`);
  }
  const libModules = readdirSync(join(repoRoot, 'lib'))
    .filter(name => name.endsWith('.mjs'))
    .sort()
    .map(name => `lib/${name}`);
  const requiredRuntime = [
    'bin/herdr-zcode',
    'bin/herdr-zcode-app.mjs',
    'toolchains.env',
    'scripts/toolchain.sh',
    'scripts/desktop-bootstrap.pl',
    'scripts/tool-bin/npm',
    'scripts/tool-bin/npx',
    ...libModules,
  ];
  for (const required of requiredRuntime) {
    if (!seen.has(required)) {
      throw new Error(`package.json files array omits runtime file ${required}`);
    }
  }
  if (pkg.scripts?.test !== 'make test') {
    throw new Error('package.json scripts.test must forward to "make test"');
  }
  return pkg;
}

function parseMakefileTargets(content) {
  const lines = content.split('\n');
  const logical = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const isRecipe = line.startsWith('\t');
    while (line.endsWith('\\') && i + 1 < lines.length) {
      i++;
      const next = lines[i];
      line = isRecipe ? `${line}\n${next.replace(/^\t/, '')}` : `${line.slice(0, -1).trimEnd()} ${next.trimStart()}`;
    }
    logical.push(line);
  }
  let notParallel = false;
  const phony = new Set();
  const targets = new Map();
  const variables = new Set();
  let active = null;
  for (const raw of logical) {
    const stripped = raw.split('#', 1)[0].trim();
    if (!stripped) continue;
    if (raw.startsWith('\t')) {
      if (active) active.recipe.push(raw.slice(1).trim());
      continue;
    }
    active = null;
    if (stripped === '.NOTPARALLEL:') {
      notParallel = true;
      continue;
    }
    if (stripped.startsWith('.PHONY:')) {
      for (const token of stripped.slice('.PHONY:'.length).trim().split(/\s+/).filter(Boolean)) phony.add(token);
      continue;
    }
    const varMatch = /^(?:(?:override|export)\s+)*([A-Za-z_][A-Za-z0-9_]*)\s*(?:\?=|\+=|:=|=)/.exec(stripped);
    if (varMatch) {
      variables.add(varMatch[1]);
      continue;
    }
    const targetMatch = /^([^\s:#=][^:=]*?):(?![=])(.*)$/.exec(raw);
    if (!targetMatch) continue;
    const names = targetMatch[1].trim().split(/\s+/).filter(name => !name.includes('%'));
    const prereqText = targetMatch[2].split(';', 1)[0].split('#', 1)[0].trim();
    const entry = {
      prerequisites: prereqText ? prereqText.split(/\s+/) : [],
      recipe: [],
    };
    for (const name of names) {
      if (targets.has(name)) throw new Error(`Duplicate Makefile target definition: ${name}`);
      targets.set(name, entry);
    }
    active = entry;
  }
  return { notParallel, phony, targets, variables };
}

function verifyMakefile(repoRoot) {
  const makefilePath = assertRegularFile(repoRoot, 'Makefile');
  const content = readFileSync(makefilePath, 'utf8');
  const { notParallel, phony, targets, variables } = parseMakefileTargets(content);
  if (!notParallel) throw new Error('Makefile must declare .NOTPARALLEL:');

  const prohibitedTargets = [
    'test-offline', 'test-online', 'dist', 'dist-patch',
    'dist-preflight', 'patch-release-preflight', 'release-prepare',
  ];
  for (const banned of prohibitedTargets) {
    if (targets.has(banned) || phony.has(banned)) {
      throw new Error(`Makefile declares prohibited legacy target: ${banned}`);
    }
  }
  if (variables.has('DIST_DIR') || /\bDIST_DIR\b/.test(content)) {
    throw new Error('Makefile uses prohibited legacy variable DIST_DIR');
  }

  const requiredTargets = [
    'test', 'test-prepare', 'test-unit', 'test-int', 'test-e2e',
    'test-deploy', 'test-release', 'release-preflight', 'release',
  ];
  for (const name of requiredTargets) {
    if (!targets.has(name)) throw new Error(`Makefile is missing required target: ${name}`);
    if (!phony.has(name)) throw new Error(`Makefile target must be declared .PHONY: ${name}`);
  }

  for (const [name, entry] of targets.entries()) {
    for (const line of entry.recipe) {
      if (/^\s*-/.test(line) || /\|\|\s*true\b/.test(line)) {
        throw new Error(`Makefile target ${name} suppresses errors in recipe: ${line}`);
      }
      if (/(?:^|[\s;&|()@+-])(?:\S*\/)?gaori(?:\s|$)/.test(line)) {
        throw new Error(`Makefile target ${name} must not invoke gaori inside Make recipes`);
      }
    }
  }

  const checkAggregate = (name, expectedStages, allowTrailingPackage = false) => {
    const entry = targets.get(name);
    if (entry.prerequisites.length > 0) {
      throw new Error(`Makefile aggregate target ${name} must have zero prerequisites`);
    }
    const stages = [];
    for (let i = 0; i < entry.recipe.length; i++) {
      const line = entry.recipe[i];
      const match = /^@?\$\(MAKE\)\s+--no-print-directory\s+([A-Za-z0-9_-]+)$/.exec(line);
      if (match) {
        stages.push(match[1]);
      } else if (!(allowTrailingPackage && i === entry.recipe.length - 1)) {
        throw new Error(`Makefile aggregate target ${name} contains non-recursive stage line: ${line}`);
      }
    }
    if (stages.join(',') !== expectedStages.join(',')) {
      throw new Error(`Makefile aggregate ${name} must delegate to [${expectedStages.join(', ')}]; got [${stages.join(', ')}]`);
    }
  };

  checkAggregate('test', ['test-prepare', 'test-unit', 'test-int', 'test-e2e']);
  checkAggregate('release', ['release-preflight', 'test', 'test-deploy', 'test-release'], true);
  return targets;
}

function verifyGitignore(repoRoot) {
  const gitignorePath = assertRegularFile(repoRoot, '.gitignore');
  const lines = readFileSync(gitignorePath, 'utf8')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  if (lines.includes('dist/') || lines.includes('/dist/') || lines.includes('dist')) {
    throw new Error('.gitignore must not retain legacy dist/ ignore entry');
  }
  if (!lines.includes('/release/') && !lines.includes('release/')) {
    throw new Error('.gitignore must ignore /release/');
  }
  const hasGaoriWildcard = lines.includes('.gaori/*') && lines.includes('!.gaori/tester.yaml');
  const hasExplicitGaori = lines.includes('!.gaori/tester.yaml') &&
    lines.includes('.gaori/runs/') && lines.includes('.gaori/stats/');
  if (!hasGaoriWildcard && !hasExplicitGaori) {
    throw new Error('.gitignore must keep .gaori/tester.yaml trackable while ignoring Gaori runtime dirs');
  }
}

function verifyStageBijection(repoRoot) {
  const testsRoot = join(repoRoot, 'tests');
  const rootEntries = readdirSync(testsRoot);
  const orphanRootTests = rootEntries.filter(name => name.endsWith('.test.mjs'));
  if (orphanRootTests.length > 0) {
    throw new Error(`Orphan root test files violate stage bijection: ${orphanRootTests.join(', ')}`);
  }
  for (const requiredLayer of ['unit', 'integration', 'e2e', 'deploy', 'release']) {
    const dir = join(testsRoot, requiredLayer);
    if (!existsSync(dir) || !lstatSync(dir).isDirectory()) {
      throw new Error(`Missing test layer directory: tests/${requiredLayer}`);
    }
    const files = readdirSync(dir).filter(name => name.endsWith('.test.mjs'));
    if (files.length === 0) {
      throw new Error(`Test layer tests/${requiredLayer} contains zero .test.mjs suites`);
    }
  }
}

function parseSimpleGaoriYaml(content) {
  const lines = content.split('\n');
  let version = null;
  let section = null;
  let currentId = null;
  const commands = new Map();
  let redactionPatterns = 0;

  for (const raw of lines) {
    const stripped = raw.replace(/\s+#.*$/, '').trimEnd();
    if (!stripped.trim() || stripped.trimStart().startsWith('#')) continue;
    const indent = raw.match(/^ */)[0].length;
    const trimmed = stripped.trim();

    if (indent === 0) {
      currentId = null;
      const verMatch = /^version:\s*(\d+)$/.exec(trimmed);
      if (verMatch) { version = Number(verMatch[1]); section = null; continue; }
      if (trimmed === 'commands:') { section = 'commands'; continue; }
      if (trimmed === 'redaction:') { section = 'redaction'; continue; }
      section = 'other';
      continue;
    }

    if (section === 'commands' && indent === 2 && trimmed.endsWith(':')) {
      currentId = trimmed.slice(0, -1);
      if (commands.has(currentId)) throw new Error(`Duplicate command ID in .gaori/tester.yaml: ${currentId}`);
      commands.set(currentId, { command: null, parser: null, timeout_sec: null });
      continue;
    }

    if (section === 'commands' && currentId && indent === 4) {
      const entry = commands.get(currentId);
      const cmdMatch = /^command:\s*\[([^\]]+)\]$/.exec(trimmed);
      if (cmdMatch) {
        entry.command = cmdMatch[1].split(',').map(part => part.trim().replace(/^["']|["']$/g, ''));
        continue;
      }
      const parserMatch = /^parser:\s*(\S+)$/.exec(trimmed);
      if (parserMatch) { entry.parser = parserMatch[1].replace(/^["']|["']$/g, ''); continue; }
      const timeoutMatch = /^timeout_sec:\s*(\d+)$/.exec(trimmed);
      if (timeoutMatch) { entry.timeout_sec = Number(timeoutMatch[1]); continue; }
    }

    if (section === 'redaction' && trimmed.startsWith('- name:')) {
      redactionPatterns++;
    }
  }
  return { version, commands, redactionPatterns };
}

function verifyGaoriAndTestingIfEnrolled(repoRoot, makefileTargets) {
  const testingPath = join(repoRoot, 'TESTING.md');
  if (!existsSync(testingPath)) return;
  assertRegularFile(repoRoot, 'TESTING.md');
  const testingContent = readFileSync(testingPath, 'utf8');
  let fence = '';
  const visible = [];
  for (const line of testingContent.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = '';
      continue;
    }
    if (!fence) visible.push(line);
  }
  const cleanText = visible.join('\n');
  const requiredHeadings = [
    'Contract', 'Canonical Commands', 'Stage Mapping', 'Test Frameworks',
    'Gaori Mapping', 'E2E Environment', 'Language Diagnostics', 'Legacy Waivers',
  ];
  for (const heading of requiredHeadings) {
    const regex = new RegExp(`^ {0,3}##[ \\t]+${heading}[ \\t]*#*[ \\t]*$`, 'm');
    if (!regex.test(cleanText)) {
      throw new Error(`TESTING.md is missing required section "## ${heading}"`);
    }
  }
  if (!/^ {0,3}(?:[-+*]\s+)?[`*_]*Contract:[`*_]*\s*[`*_]*aquarium-test-contract\/v2[`*_]*\s*$/m.test(cleanText)) {
    throw new Error('TESTING.md must declare Contract: aquarium-test-contract/v2');
  }
  if (!/^ {0,3}(?:[-+*]\s+)?[`*_]*Profile:[`*_]*\s*[`*_]*make[`*_]*\s*$/im.test(cleanText)) {
    throw new Error('TESTING.md must declare Profile: make');
  }
  for (const waiver of ['AQ-WAIVER-001', 'AQ-WAIVER-002']) {
    if (!cleanText.includes(waiver) || !cleanText.includes('Approved by Master')) {
      throw new Error(`TESTING.md must record Master-approved ${waiver}`);
    }
  }

  const gaoriPath = assertRegularFile(repoRoot, '.gaori/tester.yaml');
  const { version, commands, redactionPatterns } = parseSimpleGaoriYaml(readFileSync(gaoriPath, 'utf8'));
  if (version !== 2) throw new Error(`.gaori/tester.yaml must declare version: 2; got ${version}`);
  if (redactionPatterns < 1) throw new Error('.gaori/tester.yaml must declare at least one redaction pattern');

  const forbiddenIds = ['offline', 'online', 'test-offline', 'test-online', 'integration', 'dist', 'dist-patch'];
  for (const id of commands.keys()) {
    if (forbiddenIds.includes(id) || id.startsWith('dist')) {
      throw new Error(`.gaori/tester.yaml contains prohibited command ID: ${id}`);
    }
  }

  const expectedMap = new Map([
    ['full', 'test'],
    ['prepare', 'test-prepare'],
    ['unit', 'test-unit'],
    ['int', 'test-int'],
    ['e2e', 'test-e2e'],
    ['deploy', 'test-deploy'],
    ['test-release', 'test-release'],
    ['release', 'release'],
  ]);
  for (const [id, makeTarget] of expectedMap.entries()) {
    if (!commands.has(id)) throw new Error(`.gaori/tester.yaml is missing required command ID: ${id}`);
    const entry = commands.get(id);
    if (!Array.isArray(entry.command) || entry.command.length !== 2 ||
        entry.command[0] !== 'make' || entry.command[1] !== makeTarget) {
      throw new Error(`.gaori/tester.yaml command "${id}" must run ["make", "${makeTarget}"]`);
    }
    if (!makefileTargets.has(makeTarget)) {
      throw new Error(`.gaori/tester.yaml command "${id}" references missing Makefile target "${makeTarget}"`);
    }
    if (!entry.parser) throw new Error(`.gaori/tester.yaml command "${id}" is missing parser`);
    if (!Number.isInteger(entry.timeout_sec) || entry.timeout_sec <= 0) {
      throw new Error(`.gaori/tester.yaml command "${id}" must declare positive integer timeout_sec`);
    }
  }

  const fullTimeout = commands.get('full').timeout_sec;
  const stageSum = ['prepare', 'unit', 'int', 'e2e']
    .reduce((sum, id) => sum + commands.get(id).timeout_sec, 0);
  if (fullTimeout < stageSum) {
    throw new Error(`.gaori/tester.yaml timeout_sec(full)=${fullTimeout} must be >= sum(prepare,unit,int,e2e)=${stageSum}`);
  }
  const releaseTimeout = commands.get('release').timeout_sec;
  const releaseChildrenSum = fullTimeout + commands.get('deploy').timeout_sec + commands.get('test-release').timeout_sec;
  if (releaseTimeout < releaseChildrenSum) {
    throw new Error(`.gaori/tester.yaml timeout_sec(release)=${releaseTimeout} must be >= full+deploy+test-release=${releaseChildrenSum}`);
  }
}

function githubSlug(rawHeading) {
  return rawHeading
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function collectMarkdownFiles(repoRoot) {
  const results = [];
  const ignoredDirs = new Set(['.git', 'node_modules', 'release', 'dist', '.mulgae', '.gaori', '.podway', '.sorage', '.omc']);
  function walk(dir) {
    for (const entry of readdirSync(dir)) {
      if (ignoredDirs.has(entry)) continue;
      const full = join(dir, entry);
      const info = lstatSync(full);
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) walk(full);
      else if (info.isFile() && extname(entry) === '.md') results.push(full);
    }
  }
  walk(repoRoot);
  return results.sort();
}

function verifyMarkdownLinks(repoRoot) {
  const mdFiles = collectMarkdownFiles(repoRoot);
  const anchorCache = new Map();

  function anchorsFor(filePath) {
    if (anchorCache.has(filePath)) return anchorCache.get(filePath);
    const anchors = new Set();
    const counts = new Map();
    let fence = '';
    for (const line of readFileSync(filePath, 'utf8').split('\n')) {
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = '';
        continue;
      }
      if (fence) continue;
      const heading = /^ {0,3}#{1,6}\s+(.+?)\s*#*$/.exec(line);
      if (!heading) continue;
      const base = githubSlug(heading[1]);
      if (!base) continue;
      const seenCount = counts.get(base) || 0;
      counts.set(base, seenCount + 1);
      anchors.add(seenCount === 0 ? base : `${base}-${seenCount}`);
    }
    anchorCache.set(filePath, anchors);
    return anchors;
  }

  for (const filePath of mdFiles) {
    let fence = '';
    const lines = readFileSync(filePath, 'utf8').split('\n');
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = '';
        continue;
      }
      if (fence) continue;
      const strippedInlineCode = line.replace(/`[^`]*`/g, '');
      for (const match of strippedInlineCode.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
        const rawTarget = match[1].trim().split(/\s+/)[0];
        if (!rawTarget || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawTarget)) continue;
        const [pathPart, hashPart] = rawTarget.split('#');
        const resolvedPath = pathPart ? resolve(dirname(filePath), decodeURIComponent(pathPart)) : filePath;
        const relSource = relative(repoRoot, filePath);
        if (!existsSync(resolvedPath)) {
          throw new Error(`${relSource}:${index + 1} broken relative link "${rawTarget}"`);
        }
        if (hashPart !== undefined && hashPart.length > 0 && extname(resolvedPath) === '.md') {
          const targetAnchors = anchorsFor(resolvedPath);
          const decodedAnchor = decodeURIComponent(hashPart).toLowerCase();
          if (!targetAnchors.has(decodedAnchor)) {
            throw new Error(`${relSource}:${index + 1} broken heading anchor "#${hashPart}" in ${relative(repoRoot, resolvedPath)}`);
          }
        }
      }
    }
  }
}

try {
  const { repoRoot, checkActiveRuntime } = parseArgs(process.argv.slice(2));
  verifyToolchains(repoRoot, checkActiveRuntime);
  verifyPackageManifest(repoRoot);
  const targets = verifyMakefile(repoRoot);
  verifyGitignore(repoRoot);
  verifyStageBijection(repoRoot);
  verifyGaoriAndTestingIfEnrolled(repoRoot, targets);
  verifyMarkdownLinks(repoRoot);
  console.log('herdr-zcode: repository hygiene and structural contract verified');
} catch (error) {
  console.error(`herdr-zcode: hygiene check failed: ${error.message}`);
  process.exitCode = 1;
}
