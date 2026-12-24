import { chmod, lstat, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function restoreWritableAndRemove(target) {
  async function restore(current) {
    let info;
    try {
      info = await lstat(current);
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    if (info.isSymbolicLink()) return;
    if (info.isDirectory()) {
      await chmod(current, (info.mode & 0o777) | 0o700).catch(() => {});
      const entries = await readdir(current).catch(() => []);
      await Promise.all(entries.map(name => restore(join(current, name))));
    } else {
      await chmod(current, (info.mode & 0o777) | 0o200).catch(() => {});
    }
  }
  await restore(target);
  await rm(target, { recursive: true, force: true });
}

export async function createTestScratch(t, prefix = 'herdr-zcode-test-') {
  const base = process.env.TEST_TMP_ROOT || tmpdir();
  const directory = await realpath(await mkdtemp(join(base, prefix)));
  t.after(async () => {
    if (t.passed === false) {
      console.error(`herdr-zcode: preserved failed test scratch at ${directory}`);
      return;
    }
    await restoreWritableAndRemove(directory);
  });
  return directory;
}
