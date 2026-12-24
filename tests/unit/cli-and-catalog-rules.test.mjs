import assert from 'node:assert/strict';
import test from 'node:test';
import { parseArgs } from '../../bin/herdr-zcode-app.mjs';
import { safeErrorSummary } from '../../lib/app-server-client.mjs';
import { codingPlanRule, compatibleCodingPlanRule } from '../../lib/desktop-catalog.mjs';

const providerId = 'account:zai-individual-coding-plan';
const accountAccess = { type: 'zhipu-account', mode: 'individual-coding-plan', accountType: 'zai' };

function explicitFixture(revision = 48) {
  return {
    schemaVersion: 1,
    revision,
    config: {
      modelConfigRules: {},
      providerConfigRules: {
        providerRules: [{
          providerId,
          config: {
            access: accountAccess,
            api: { type: 'anthropic', baseUrl: 'https://fixture.invalid/coding/plan' },
            builtinModelIds: revision === 44 ? ['GLM-5.3'] : ['GLM-5.3', 'GLM-5.4'],
          },
        }],
      },
    },
  };
}

test('CLI defaults to build and accepts user-explicit native modes while refusing unknown arguments', () => {
  assert.equal(parseArgs([]).mode, 'build');
  assert.equal(parseArgs(['--mode', 'yolo']).mode, 'yolo');
  assert.equal(parseArgs(['--mode', 'auto']).mode, 'auto');
  assert.throws(() => parseArgs(['--mode', 'invented']));
  assert.throws(() => parseArgs(['--unknown']));
  assert.throws(() => parseArgs(['--cwd']));
});

test('a $level suffix on --model parses model and reasoning effort grammar in isolation', () => {
  const plain = parseArgs(['--model', 'account:zai/GLM-5.3']);
  assert.equal(plain.model, 'account:zai/GLM-5.3');
  assert.equal(plain.reasoning, undefined);
  const leveled = parseArgs(['--model', 'account:zai/GLM-5.3$high']);
  assert.equal(leveled.model, 'account:zai/GLM-5.3');
  assert.equal(leveled.reasoning, 'high');
  assert.equal(parseArgs(['--model', 'GLM-5.3$low']).reasoning, 'low');
  const trailing = parseArgs(['--model', 'account:zai/GLM-5.3$']);
  assert.equal(trailing.model, 'account:zai/GLM-5.3$');
  assert.equal(trailing.reasoning, undefined);
  const leading = parseArgs(['--model', 'account:zai/$high']);
  assert.equal(leading.model, 'account:zai/$high');
  assert.equal(leading.reasoning, undefined);
});

test('session scope parsing distinguishes omitted and empty lists and rejects incompatible flags', () => {
  assert.deepEqual(parseArgs([]).sessionScope, {});
  assert.deepEqual(parseArgs(['--tool-allowlist', '', '--tool-denylist', '']).sessionScope, { toolAllowlist: [], toolDenylist: [] });
  assert.equal(parseArgs(['--non-interactive']).interactionPolicy, 'block');
  assert.equal(parseArgs(['--thought-level', 'high']).reasoning, 'high');
  assert.equal(parseArgs(['--model', 'GLM-5.3$high', '--reasoning-effort', 'high']).reasoning, 'high');
  for (const args of [
    ['--tool-allowlist', 'Read,,Write'], ['--tool-denylist', '   '], ['--tool-allowlist', '--disable-mcp'],
    ['--non-interactive', '--interaction-policy', 'interactive'], ['--interaction-policy', 'allow'],
    ['--persistence', 'later'], ['--reasoning-effort', ' '], ['--reasoning-effort', ''],
    ['--resume', 's', '--tool-allowlist', ''], ['--resume', 's', '--disable-mcp'],
    ['--model', 'GLM-5.3$low', '--reasoning-effort', 'high'],
  ]) assert.throws(() => parseArgs(args), args.join(' '));
  assert.throws(() => parseArgs(['--model', 'GLM-5.3$low', '--reasoning-effort', 'high']), /Conflicting reasoning effort values/);
  const supported = Array.from({ length: 256 }, () => ['--additional-dir', 'inputs']).flat();
  assert.equal(parseArgs(supported).sessionScope.additionalDirectories.length, 256);
  assert.throws(() => parseArgs([...supported, '--additional-dir', 'outputs']), /at most 256/);
  assert.throws(() => parseArgs(['--additional-dir', 'bad\0path']), /NUL character/);
  assert.deepEqual(parseArgs(['--cwd', '/tmp', '--additional-dir', '  ']).sessionScope.additionalDirectories, ['/tmp/  ']);
});

test('--consume-auth-file and --catalog-file require projected --auth-file at argument parsing', () => {
  assert.throws(() => parseArgs(['--consume-auth-file']), /requires --auth-file/);
  assert.throws(() => parseArgs(['--catalog-file', 'catalog.json']), /requires --auth-file/);
  assert.equal(parseArgs(['--catalog-file', 'catalog.json', '--auth-file', 'auth.json'])['catalog-file'], 'catalog.json');
});

test('shared Coding Plan rule validation safely rejects missing catalog shape and non-HTTPS in isolation', () => {
  const catalog = explicitFixture();
  const rejected = { code: 'catalog_invalid' };
  assert.equal(codingPlanRule(catalog).providerId, providerId);
  assert.throws(() => codingPlanRule(null), rejected);
  assert.throws(() => codingPlanRule({ config: { providerConfigRules: { providerRules: {} } } }), rejected);
  assert.throws(() => compatibleCodingPlanRule(catalog, undefined, providerId), rejected);
  catalog.config.providerConfigRules.providerRules[0].config.api.baseUrl = 'http://fixture.invalid/coding/plan';
  assert.throws(() => codingPlanRule(catalog, providerId), rejected);
});

test('diagnostics keep native lowercase model codes and safe reasons while rejecting arbitrary secret fields', () => {
  assert.equal(
    safeErrorSummary({ code: 'model_rate_limited', attribution: { providerErrorCode: '1308', statusCode: 429, reason: 'rate_limited' } }),
    'code=model_rate_limited; provider_code=1308; HTTP 429; reason=usage limit',
  );
  assert.equal(
    safeErrorSummary({ code: 'credential-secret', safeSummary: 'credential-secret', reason: 'credential-secret', data: { headers: 'credential-secret' } }),
    '',
  );
  assert.match(safeErrorSummary({ message: 'Provider error code: 1308; credential-secret' }), /provider_code=1308/);
});
