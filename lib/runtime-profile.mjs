import { createOsc7501Reporter } from './osc7501-reporter.mjs';

export const RUNTIMES = Object.freeze(['core']);
export const INPUT_REQUIRED = 'ZCode input required';

export function resolveRuntime(explicitRuntime) {
  if (explicitRuntime === undefined || explicitRuntime === 'core') return 'core';
  throw new Error('Use runtime core');
}

export function mapCanonicalToLegacyState(snapshot, unavailable) {
  if (snapshot.state === 'blocked' && snapshot.message === INPUT_REQUIRED) return 'blocked';
  if (unavailable || snapshot.state === 'starting') return 'unknown';
  if (snapshot.state === 'done' || snapshot.state === 'error') return 'idle';
  // TUI reports input readiness. A failed turn is distinct from a pending
  // interaction, including a turn that failed for lack of permission.
  if (snapshot.state === 'blocked') return 'idle';
  return snapshot.state;
}

export function createRuntimeProfile(runtime, { output = process.stdout, flushOutput = () => {}, adapters = {} } = {}) {
  if (runtime === 'core') {
    const createReporter = adapters.createOsc7501Reporter ?? createOsc7501Reporter;
    return { name: runtime, detached: false, fastTeardown: true, defaultModelEnabled: true, reportBeforeReady: false,
      createReporter: () => createReporter({ writeRaw: text => output.write(text), flushOutput }) };
  }
  throw new Error('Use runtime core');
}
