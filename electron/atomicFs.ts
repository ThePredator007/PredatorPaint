import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Atomically writes buffer or UTF-8 string to targetPath via a sibling temp file + fsync + rename,
 * ensuring interrupted writes never leave corrupted or half-written files on disk.
 */
export async function atomicWriteFile(
  targetPath: string,
  data: Buffer | Uint8Array | string
): Promise<void> {
  const resolved = path.resolve(targetPath);
  const dir = path.dirname(resolved);
  await fs.mkdir(dir, { recursive: true });

  const tmpPath = `${resolved}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  const handle = await fs.open(tmpPath, 'w', 0o600);
  try {
    if (typeof data === 'string') {
      await handle.writeFile(data, 'utf-8');
    } else {
      await handle.writeFile(data);
    }
    await handle.sync();
  } finally {
    await handle.close();
  }

  try {
    await fs.rename(tmpPath, resolved);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

export async function atomicWriteDataUrlOrText(
  filePath: string,
  payload: { content?: string; base64DataUrl?: string }
): Promise<void> {
  if (payload.base64DataUrl) {
    const base64 = payload.base64DataUrl.replace(/^data:[^;]+;base64,/, '');
    await atomicWriteFile(filePath, Buffer.from(base64, 'base64'));
    return;
  }
  await atomicWriteFile(filePath, payload.content ?? '');
}
