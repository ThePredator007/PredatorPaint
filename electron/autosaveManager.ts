import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { PredatorProject } from '../src/shared/types/scene';
import { migrateProjectToV3 } from '../src/shared/migration';
import { atomicWriteFile } from './atomicFs';

export interface AutosaveMeta {
  hadUncleanExit: boolean;
  savedAt: string;
  projectName: string;
  originalFilePath?: string;
}

export async function writeAutosaveSnapshot(
  autosaveDir: string,
  project: PredatorProject
): Promise<{ snapshotPath: string; metaPath: string }> {
  await fs.mkdir(autosaveDir, { recursive: true });
  const snapshotPath = path.join(autosaveDir, 'autosave_latest.ppaint');
  const metaPath = path.join(autosaveDir, 'autosave_meta.json');

  await atomicWriteFile(snapshotPath, JSON.stringify(project));
  const meta: AutosaveMeta = {
    hadUncleanExit: true,
    savedAt: new Date().toISOString(),
    projectName: project.name,
    originalFilePath: project.filePath,
  };
  await atomicWriteFile(metaPath, JSON.stringify(meta, null, 2));
  return { snapshotPath, metaPath };
}

export async function markAutosaveCleanShutdown(autosaveDir: string): Promise<void> {
  const metaPath = path.join(autosaveDir, 'autosave_meta.json');
  try {
    const raw = await fs.readFile(metaPath, 'utf-8');
    const meta = JSON.parse(raw) as AutosaveMeta;
    meta.hadUncleanExit = false;
    await atomicWriteFile(metaPath, JSON.stringify(meta, null, 2));
  } catch {
    // No autosave meta yet; safe to ignore
  }
}

export async function checkPendingCrashRecovery(
  autosaveDir: string
): Promise<{ recoverable: boolean; meta?: AutosaveMeta; project?: PredatorProject }> {
  const metaPath = path.join(autosaveDir, 'autosave_meta.json');
  const snapshotPath = path.join(autosaveDir, 'autosave_latest.ppaint');

  try {
    const rawMeta = await fs.readFile(metaPath, 'utf-8');
    const meta = JSON.parse(rawMeta) as AutosaveMeta;
    if (!meta.hadUncleanExit) {
      return { recoverable: false };
    }
    const rawProj = await fs.readFile(snapshotPath, 'utf-8');
    const project = migrateProjectToV3(JSON.parse(rawProj));
    return { recoverable: true, meta, project };
  } catch {
    return { recoverable: false };
  }
}

const FALLBACK_KEY_SALT = 'predatorpaint-local-keystore-v3';

export async function saveNamedSecretKey(
  userDataDir: string,
  fileName: string,
  secret: string,
  safeStorageApi?: { isEncryptionAvailable: () => boolean; encryptString: (v: string) => Buffer }
): Promise<void> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const target = path.join(userDataDir, safeName);
  if (!secret.trim()) {
    await fs.unlink(target).catch(() => {});
    return;
  }

  if (safeStorageApi?.isEncryptionAvailable()) {
    const enc = safeStorageApi.encryptString(secret.trim());
    await atomicWriteFile(target, Buffer.concat([Buffer.from('SAFE1:'), enc]));
    return;
  }

  // Fallback AES-256-GCM bound to local userData directory path when OS keychain isn't active (e.g. CI)
  const iv = crypto.randomBytes(12);
  const derivedKey = crypto.scryptSync(userDataDir, FALLBACK_KEY_SALT, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey, iv);
  const encrypted = Buffer.concat([cipher.update(secret.trim(), 'utf-8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  await atomicWriteFile(target, Buffer.concat([Buffer.from('AESG1:'), iv, tag, encrypted]));
}

export async function loadNamedSecretKey(
  userDataDir: string,
  fileName: string,
  safeStorageApi?: { isEncryptionAvailable: () => boolean; decryptString: (b: Buffer) => string }
): Promise<string> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const target = path.join(userDataDir, safeName);
  try {
    const buf = await fs.readFile(target);
    const prefix = buf.subarray(0, 6).toString('utf-8');
    if (prefix === 'SAFE1:' && safeStorageApi?.isEncryptionAvailable()) {
      return safeStorageApi.decryptString(buf.subarray(6));
    }
    if (prefix === 'AESG1:') {
      const iv = buf.subarray(6, 18);
      const tag = buf.subarray(18, 34);
      const payload = buf.subarray(34);
      const derivedKey = crypto.scryptSync(userDataDir, FALLBACK_KEY_SALT, 32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', derivedKey, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(payload), decipher.final()]).toString('utf-8');
    }
    return '';
  } catch {
    return '';
  }
}

export async function hasNamedSecretKey(userDataDir: string, fileName: string): Promise<boolean> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  try {
    await fs.access(path.join(userDataDir, safeName));
    return true;
  } catch {
    return false;
  }
}

export async function saveSecretKey(
  userDataDir: string,
  secret: string,
  safeStorageApi?: { isEncryptionAvailable: () => boolean; encryptString: (v: string) => Buffer }
): Promise<void> {
  return saveNamedSecretKey(userDataDir, 'gemini_key.enc', secret, safeStorageApi);
}

export async function loadSecretKey(
  userDataDir: string,
  safeStorageApi?: { isEncryptionAvailable: () => boolean; decryptString: (b: Buffer) => string }
): Promise<string> {
  return loadNamedSecretKey(userDataDir, 'gemini_key.enc', safeStorageApi);
}

export async function hasSavedSecretKey(userDataDir: string): Promise<boolean> {
  const key = await loadSecretKey(userDataDir);
  return key.length > 0;
}
