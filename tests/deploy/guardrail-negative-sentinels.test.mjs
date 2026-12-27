import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { materializeCandidateSnapshot } from '../../scripts/release-pack.mjs';
import { createTestScratch } from '../helpers/scratch.mjs';

const exec = promisify(execFile);
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const hygieneScript = join(repoRoot, 'tests/prepare/verify-repo-hygiene.mjs');
const releasePackScript = join(repoRoot, 'scripts/release-pack.mjs');

const validTestingDoc = `# Testing Contract

## Contract

- Contract: aquarium-test-contract/v2
- Profile: make

## Canonical Commands

- \`make test\`
- \`make test-deploy\`
- \`make test-release\`
- \`make release\`

## Stage Mapping

Disjoint tiers.

## Test Frameworks

Node.js \`node:test\`.

## Gaori Mapping

8 canonical short IDs.

## E2E Environment

Isolated scratch directories.

## Language Diagnostics

Strict ESM and process exit checks.

## Legacy Waivers

- \`AQ-WAIVER-001\` (\`AQTEST-008\`): Approved by Master.
- \`AQ-WAIVER-002\` (\`AQTEST-009\`): Approved by Master.
`;

const validGaoriConfig = `version: 2
commands:
  base:
    command: ["make", "test"]
    tags: [base, make]
    parser: generic
    timeout_sec: 900
  prepare:
    command: ["make", "test-prepare"]
    tags: [make, prepare]
    parser: generic
    timeout_sec: 120
  unit:
    command: ["make", "test-unit"]
    tags: [unit]
    parser: node-test
    timeout_sec: 180
  int:
    command: ["make", "test-int"]
    tags: [integration]
    parser: node-test
    timeout_sec: 300
  e2e:
    command: ["make", "test-e2e"]
    tags: [e2e]
    parser: node-test
    timeout_sec: 300
  deploy:
    command: ["make", "test-deploy"]
    tags: [deploy, make]
    parser: node-test
    timeout_sec: 600
  test-release:
    command: ["make", "test-release"]
    tags: [release, test]
    parser: node-test
    timeout_sec: 900
  release:
    command: ["make", "release"]
    tags: [release, package]
    parser: generic
    timeout_sec: 2700
redaction:
  patterns:
    - name: credential-assignment
      regex: '(?i)\\b(authorization|api[_-]?key|token|secret|password)=\\S+'
      replace: '$1=<redacted>'
`;

async function createHygieneFixture(scratch, name) {
  const dir = join(scratch, name);
  await mkdir(dir, { recursive: true });
  await materializeCandidateSnapshot(repoRoot, dir);
  await mkdir(join(dir, '.gaori'), { recursive: true });
  await writeFile(join(dir, '.gaori/tester.yaml'), await readFile(join(repoRoot, '.gaori/tester.yaml'), 'utf8'));
  return dir;
}

async function expectHygienePass(dir) {
  const { stdout } = await exec(process.execPath, [hygieneScript, '--root', dir, '--no-runtime-probe']);
  assert.match(stdout, /verified/);
}

async function expectHygieneFail(dir, pattern) {
  await assert.rejects(
    exec(process.execPath, [hygieneScript, '--root', dir, '--no-runtime-probe']),
    error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, pattern);
      return true;
    },
  );
}

test('negative mutation sentinels fail closed across Makefile, .gitignore, package.json, Markdown links, TESTING.md, and .gaori/tester.yaml', async t => {
  const scratch = await createTestScratch(t, 'hz-negative-sentinels-');

  const baseline = await createHygieneFixture(scratch, 'baseline');
  await expectHygienePass(baseline);

  const mutations = [
    ['missing TESTING.md', async dir => {
      await rm(join(dir, 'TESTING.md'));
    }, /Missing required file: TESTING\.md/],
    ['missing .gaori/tester.yaml', async dir => {
      await rm(join(dir, '.gaori/tester.yaml'));
    }, /Missing required file: \.gaori\/tester\.yaml/],
    ['prohibited dist target', async dir => {
      const path = join(dir, 'Makefile');
      await writeFile(path, (await readFile(path, 'utf8')) + '\ndist:\n\t@echo legacy\n');
    }, /prohibited legacy target: dist/],
    ['prohibited test-offline target', async dir => {
      const path = join(dir, 'Makefile');
      await writeFile(path, (await readFile(path, 'utf8')) + '\ntest-offline:\n\t@echo legacy\n');
    }, /prohibited legacy target: test-offline/],
    ['missing .NOTPARALLEL:', async dir => {
      const path = join(dir, 'Makefile');
      await writeFile(path, (await readFile(path, 'utf8')).replace('.NOTPARALLEL:\n', ''));
    }, /\.NOTPARALLEL:/],
    ['aggregate prerequisites on test:', async dir => {
      const path = join(dir, 'Makefile');
      await writeFile(path, (await readFile(path, 'utf8')).replace('\ntest:\n', '\ntest: test-prepare\n'));
    }, /zero prerequisites/],
    ['gaori embedded inside Makefile recipe', async dir => {
      const path = join(dir, 'Makefile');
      await writeFile(path, (await readFile(path, 'utf8')).replace('@git --no-pager diff --check', '@gaori run unit'));
    }, /must not invoke gaori inside Make recipes/],
    ['error suppression in Makefile recipe', async dir => {
      const path = join(dir, 'Makefile');
      await writeFile(path, (await readFile(path, 'utf8')).replace('@git --no-pager diff --check', '@git --no-pager diff --check || true'));
    }, /suppresses errors/],
    ['legacy dist/ in .gitignore', async dir => {
      const path = join(dir, '.gitignore');
      await writeFile(path, (await readFile(path, 'utf8')) + '\ndist/\n');
    }, /legacy dist\/ ignore entry/],
    ['missing runtime module in package.json files', async dir => {
      const path = join(dir, 'package.json');
      const pkg = JSON.parse(await readFile(path, 'utf8'));
      pkg.files = pkg.files.filter(item => item !== 'lib/osc7501-reporter.mjs');
      await writeFile(path, JSON.stringify(pkg, null, 2) + '\n');
    }, /omits runtime file lib\/osc7501-reporter\.mjs/],
    ['orphan root test file violating bijection', async dir => {
      await writeFile(join(dir, 'tests/orphan.test.mjs'), 'import test from "node:test"; test("x", () => {});\n');
    }, /Orphan root test files violate stage bijection/],
    ['broken relative Markdown link', async dir => {
      await writeFile(join(dir, 'README.md'), (await readFile(join(dir, 'README.md'), 'utf8')) + '\nSee [missing](docs/nonexistent.md).\n');
    }, /broken relative link/],
    ['broken Markdown heading anchor', async dir => {
      await writeFile(join(dir, 'README.md'), (await readFile(join(dir, 'README.md'), 'utf8')) + '\nSee [anchor](GLOBAL-SETUP.md#nonexistent-anchor).\n');
    }, /broken heading anchor/],
    ['legacy v1 contract marker in TESTING.md', async dir => {
      const path = join(dir, 'TESTING.md');
      await writeFile(path, (await readFile(path, 'utf8')).replaceAll('aquarium-test-contract/v2', 'aquarium-test-contract/v1'));
    }, /Contract: aquarium-test-contract\/v2/],
    ['missing required heading in TESTING.md', async dir => {
      const path = join(dir, 'TESTING.md');
      await writeFile(path, (await readFile(path, 'utf8')).replace('## Gaori Mapping', '## Custom Mapping'));
    }, /missing required section "## Gaori Mapping"/],
    ['base timeout smaller than stage sum in .gaori/tester.yaml', async dir => {
      const path = join(dir, '.gaori/tester.yaml');
      await writeFile(path, (await readFile(path, 'utf8')).replace('timeout_sec: 900', 'timeout_sec: 500'));
    }, /timeout_sec\(base\)=500 must be >= sum/],
    ['release timeout smaller than base+deploy+test-release in .gaori/tester.yaml', async dir => {
      const path = join(dir, '.gaori/tester.yaml');
      await writeFile(path, (await readFile(path, 'utf8')).replace('timeout_sec: 2700', 'timeout_sec: 2000'));
    }, /timeout_sec\(release\)=2000 must be >= base\+deploy\+test-release/],
    ['prohibited full command ID in .gaori/tester.yaml', async dir => {
      const path = join(dir, '.gaori/tester.yaml');
      await writeFile(path, (await readFile(path, 'utf8')).replace('  base:\n', '  full:\n'));
    }, /prohibited command ID: full/],
    ['prohibited integration command ID in .gaori/tester.yaml', async dir => {
      const path = join(dir, '.gaori/tester.yaml');
      await writeFile(path, (await readFile(path, 'utf8')).replace('  int:\n', '  integration:\n'));
    }, /prohibited command ID: integration/],
  ];

  let idx = 0;
  for (const [label, mutate, expectedPattern] of mutations) {
    await t.test(label, async () => {
      const dir = await createHygieneFixture(scratch, `mutation-${++idx}`);
      await mutate(dir);
      await expectHygieneFail(dir, expectedPattern);
      await rm(dir, { recursive: true, force: true });
    });
  }
});

test('release-preflight sentinel rejects dirty Git worktrees and mismatched RELEASE_TAG', async t => {
  const scratch = await createTestScratch(t, 'hz-preflight-sentinel-');
  const repo = await createHygieneFixture(scratch, 'git-repo');
  const gitEnv = {
    PATH: '/usr/bin:/bin',
    HOME: scratch,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
  };
  await exec('git', ['-C', repo, '-c', 'init.defaultBranch=main', 'init', '-q'], { env: gitEnv });
  await exec('git', ['-C', repo, 'add', '.'], { env: gitEnv });
  await exec('git', [
    '-C', repo,
    '-c', 'user.name=Fixture',
    '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false',
    'commit', '-qm', 'snapshot',
  ], { env: gitEnv });

  const preflightOk = await exec(process.execPath, [releasePackScript, '--preflight', '--root', repo], { env: process.env });
  assert.match(preflightOk.stdout, /release preflight verified/);

  await assert.rejects(
    exec(process.execPath, [releasePackScript, '--preflight', '--root', repo], {
      env: { ...process.env, RELEASE_TAG: 'v9.9.9' },
    }),
    error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /RELEASE_TAG \(v9\.9\.9\) does not match/);
      return true;
    },
  );

  await mkdir(dirname(join(repo, 'dirty.txt')), { recursive: true });
  await writeFile(join(repo, 'dirty.txt'), 'uncommitted\n');
  await assert.rejects(
    exec(process.execPath, [releasePackScript, '--preflight', '--root', repo], { env: process.env }),
    error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /clean committed Git worktree/);
      return true;
    },
  );
});
