import assert from 'node:assert/strict';
import test from 'node:test';
import { createStreamRedactor } from '../../lib/desktop-account.mjs';

const credential = 'fixture-credential';

test('redacts a known credential at every split, including one character per write', () => {
  for (let split = 0; split <= credential.length; split++) {
    const stream = createStreamRedactor(new Set([credential]));
    assert.equal(stream.write(credential.slice(0, split)) + stream.write(credential.slice(split)) + stream.flush(), '[REDACTED]');
  }
  const stream = createStreamRedactor(new Set([credential]));
  assert.equal([...credential].map(char => stream.write(char)).join('') + stream.flush(), '[REDACTED]');
});

test('streams ordinary text immediately and retains only a possible credential prefix', () => {
  const stream = createStreamRedactor(new Set([credential]));
  assert.equal(stream.write('ordinary text'), 'ordinary text');
  assert.equal(stream.write(' and fixture-'), ' and ');
  assert.equal(stream.write('X'), 'fixture-X');
  assert.equal(stream.write(' more text'), ' more text');
  assert.equal(stream.flush(), '');
});

test('flush emits an incomplete prefix exactly once and rechecks newly known credentials', () => {
  const secrets = new Set([credential]);
  const stream = createStreamRedactor(secrets);
  assert.equal(stream.write('ending fixture-'), 'ending ');
  assert.equal(stream.flush(), 'fixture-');
  assert.equal(stream.flush(), '');
  assert.equal(stream.write('fixture-'), '');
  secrets.add('fixture-');
  assert.equal(stream.flush(), '[REDACTED]');
});

test('overlapping keys and prefixes cannot cause a complete credential to be emitted', () => {
  const stream = createStreamRedactor(new Set(['abcd', 'de', 'abcdef']));
  assert.equal(stream.write('abcd'), '[REDACTED]');
  assert.equal(stream.write(' abcdef de'), ' [REDACTED] [REDACTED]');
  assert.equal(stream.flush(), '');
});
