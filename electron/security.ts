import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { atomicWriteFile } from './atomicFs';

const SENSITIVE_KEYS = new Set([
  'apikey',
  'api_key',
  'token',
  'secret',
  'password',
  'authorization',
  'x-goog-api-key',
]);

export function getDefaultBridgeTokenPath(userDataDir?: string): string {
  if (process.env.PREDATORPAINT_TOKEN_PATH) {
    return path.resolve(process.env.PREDATORPAINT_TOKEN_PATH);
  }
  const base =
    userDataDir ||
    path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'predator-paint');
  return path.join(base, 'bridge.token');
}

export async function generateAndSaveBridgeToken(tokenFilePath: string): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  await atomicWriteFile(tokenFilePath, token);
  return token;
}

export async function readBridgeToken(tokenFilePath?: string): Promise<string> {
  const target = tokenFilePath ?? getDefaultBridgeTokenPath();
  const raw = await fs.readFile(target, 'utf-8');
  return raw.trim();
}

export function isTimingSafeEqualToken(expected: string, candidate: unknown): boolean {
  if (typeof candidate !== 'string' || !expected || candidate.length !== expected.length) {
    return false;
  }
  const a = Buffer.from(expected, 'utf-8');
  const b = Buffer.from(candidate, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Redacts API keys, tokens, and huge base64 blobs before logging to MCP activity logs.
 */
export function redactSensitiveForLog(input: unknown, maxDepth = 4): unknown {
  if (maxDepth <= 0 || input === null || input === undefined) return input;
  if (typeof input === 'string') {
    if (input.startsWith('data:') && input.length > 80) {
      return `<dataUrl:${input.length} chars>`;
    }
    if (/^AIza[0-9A-Za-z_-]{20,}/.test(input)) {
      return '[REDACTED_API_KEY]';
    }
    return input.length > 160 ? `${input.slice(0, 157)}...` : input;
  }
  if (Array.isArray(input)) {
    if (input.length > 12) {
      return `[Array(${input.length})]`;
    }
    return input.map((v) => redactSensitiveForLog(v, maxDepth - 1));
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveForLog(v, maxDepth - 1);
      }
    }
    return out;
  }
  return input;
}

export class WritePathPolicy {
  private allowedDirs = new Set<string>();

  constructor(initialDirs: string[] = []) {
    for (const d of initialDirs) {
      this.allowDirectory(d);
    }
    if (process.env.PREDATORPAINT_ALLOW_DIRS) {
      for (const part of process.env.PREDATORPAINT_ALLOW_DIRS.split(path.delimiter)) {
        if (part.trim()) this.allowDirectory(part.trim());
      }
    }
  }

  private normalizeDir(dirPath: string): string {
    const resolved = path.resolve(dirPath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }

  allowDirectory(dirPath: string): void {
    if (!dirPath) return;
    this.allowedDirs.add(this.normalizeDir(dirPath));
  }

  allowFileParent(filePath: string): void {
    if (!filePath) return;
    this.allowDirectory(path.dirname(path.resolve(filePath)));
  }

  isPathAllowed(targetPath: string): boolean {
    const resolved = path.resolve(targetPath);
    const normTarget = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    for (const allowed of this.allowedDirs) {
      if (normTarget === allowed) return true;
      const withSep = allowed.endsWith(path.sep) ? allowed : allowed + path.sep;
      if (normTarget.startsWith(withSep)) return true;
    }
    return false;
  }
}
