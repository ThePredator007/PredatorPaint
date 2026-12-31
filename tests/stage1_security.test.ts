import { describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { WebSocket } from 'ws';
import { startSecureBridgeServer } from '../electron/bridgeServer';
import {
  generateAndSaveBridgeToken,
  readBridgeToken,
  redactSensitiveForLog,
  WritePathPolicy,
} from '../electron/security';
import {
  checkPendingCrashRecovery,
  loadSecretKey,
  markAutosaveCleanShutdown,
  saveSecretKey,
  writeAutosaveSnapshot,
} from '../electron/autosaveManager';
import { atomicWriteFile } from '../electron/atomicFs';
import { exportNodeToSvg } from '../src/renderer/export/svgExporter';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { decodeProjectBuffer, encodeProjectBuffer } from '../src/shared/projectCodec';

describe('Stage 1: Security, Crash Recovery, SafeStorage & Atomic I/O', () => {
  it('rejects browser Origin headers and unauthenticated sockets, while accepting valid bridge tokens', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pp-sec-'));
    const tokenFile = path.join(tmpDir, 'bridge.token');
    const token = await generateAndSaveBridgeToken(tokenFile);
    const readBack = await readBridgeToken(tokenFile);
    expect(readBack).toBe(token);

    const bridge = await startSecureBridgeServer({
      port: 0,
      expectedToken: token,
      onAuthorizedRequest: (req, reply) => {
        reply({ requestId: req.requestId, ok: true, data: { echo: req.action } });
      },
    });

    try {
      // 1. Browser connection with Origin header MUST fail handshake
      await expect(
        new Promise((resolve, reject) => {
          const browserSock = new WebSocket(`ws://127.0.0.1:${bridge.port}`, {
            origin: 'https://malicious-site.example',
          });
          browserSock.once('open', () => resolve('OPENED'));
          browserSock.once('error', (err) => reject(err));
        })
      ).rejects.toThrow();

      // 2. Connection with wrong/missing token in first message MUST be rejected and closed
      const unauthReply = await new Promise<any>((resolve) => {
        const badSock = new WebSocket(`ws://127.0.0.1:${bridge.port}`);
        badSock.once('open', () => {
          badSock.send(JSON.stringify({ requestId: 'r1', action: 'get_studio_status' }));
        });
        badSock.once('message', (raw) => {
          resolve(JSON.parse(raw.toString()));
        });
      });
      expect(unauthReply.ok).toBe(false);
      expect(unauthReply.error).toMatch(/Unauthorized/i);

      // 3. Connection with valid token MUST receive auth_ok and execute commands
      const validResult = await new Promise<any>((resolve, reject) => {
        const goodSock = new WebSocket(`ws://127.0.0.1:${bridge.port}`);
        goodSock.once('open', () => {
          goodSock.send(JSON.stringify({ type: 'auth', token }));
        });
        goodSock.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'auth_ok') {
            goodSock.send(JSON.stringify({ requestId: 'req-42', action: 'ping_test' }));
          } else if (msg.requestId === 'req-42') {
            goodSock.close();
            resolve(msg);
          }
        });
        goodSock.once('error', reject);
      });
      expect(validResult).toEqual({ requestId: 'req-42', ok: true, data: { echo: 'ping_test' } });
    } finally {
      await bridge.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces allowed write directory boundaries and prevents traversal', () => {
    const policy = new WritePathPolicy(['C:/Users/dev/PredatorPaint/exports']);
    expect(policy.isPathAllowed('C:/Users/dev/PredatorPaint/exports/hud/menu.png')).toBe(true);
    expect(policy.isPathAllowed('C:/Users/dev/PredatorPaint/exports/../secret.txt')).toBe(false);
    expect(policy.isPathAllowed('C:/Windows/System32/cmd.exe')).toBe(false);
  });

  it('encrypts API keys at rest and redacts sensitive fields from MCP logs', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pp-key-'));
    try {
      const secret = 'AIzaSySuperSecretTestKey987654321';
      await saveSecretKey(tmpDir, secret);

      const rawDisk = await fs.readFile(path.join(tmpDir, 'gemini_key.enc'), 'utf-8');
      expect(rawDisk).not.toContain(secret);

      const decrypted = await loadSecretKey(tmpDir);
      expect(decrypted).toBe(secret);

      const redacted = redactSensitiveForLog({
        prompt: 'Make a sword logo',
        apiKey: secret,
        nested: { token: 'abc12345' },
      }) as any;
      expect(redacted.apiKey).toBe('[REDACTED]');
      expect(redacted.nested.token).toBe('[REDACTED]');
      expect(redacted.prompt).toBe('Make a sword logo');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('writes atomic files, detects unclean exit autosaves, and clears on clean shutdown', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pp-auto-'));
    try {
      const target = path.join(tmpDir, 'atomic_test.txt');
      await atomicWriteFile(target, 'predator-atomic-ok');
      expect(await fs.readFile(target, 'utf-8')).toBe('predator-atomic-ok');

      const proj = createStarterProject();
      proj.name = 'Hospital Cinematic Scene';
      await writeAutosaveSnapshot(tmpDir, proj);

      // Simulate forced crash recovery check on next launch
      const crashCheck = await checkPendingCrashRecovery(tmpDir);
      expect(crashCheck.recoverable).toBe(true);
      expect(crashCheck.project?.name).toBe('Hospital Cinematic Scene');
      expect(crashCheck.project?.version).toBe('3.0.0');

      // Clean shutdown clears recovery flag
      await markAutosaveCleanShutdown(tmpDir);
      const afterClean = await checkPendingCrashRecovery(tmpDir);
      expect(afterClean.recoverable).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('sanitizes malicious SVG path data and color attributes against injection', () => {
    const proj = createStarterProject();
    const menu = proj.nodes['frame-main-menu'];
    proj.nodes['evil-node'] = {
      id: 'evil" onload="alert(1)',
      name: '<script>evil()</script>',
      type: 'path',
      parentId: menu.id,
      childIds: [],
      visible: true,
      locked: false,
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      rotation: 0,
      sizingHorizontal: 'fixed',
      sizingVertical: 'fixed',
      opacity: 1,
      blendMode: 'normal',
      cornerRadius: 0,
      svgPath: 'M 0 0 L 50 50" onmouseover="evil()" <script>',
      fills: [{ id: 'f1', type: 'solid', enabled: true, color: '#ff0000" onclick="hack()', opacity: 1 }],
      strokes: [],
      effects: [],
    };
    menu.childIds.push('evil" onload="alert(1)');

    const svg = exportNodeToSvg(menu, proj);
    expect(svg).not.toContain('onload="alert');
    expect(svg).not.toContain('onmouseover=');
    expect(svg).not.toContain('onclick=');
    expect(svg).not.toContain('<script>');
  });

  it('reads both legacy v1/v2 JSON .ppaint files and v3 binary-packed ZIP .ppaint containers', () => {
    const v2Proj = createStarterProject();
    const legacyJsonString = JSON.stringify(v2Proj, null, 2);

    const fromLegacy = decodeProjectBuffer(Buffer.from(legacyJsonString, 'utf-8'));
    expect(fromLegacy.version).toBe('3.0.0');
    expect(Object.keys(fromLegacy.nodes).length).toBe(Object.keys(v2Proj.nodes).length);

    const zipped = encodeProjectBuffer(fromLegacy);
    expect(zipped[0]).toBe(0x50); // 'P'
    expect(zipped[1]).toBe(0x4b); // 'K'
    expect(zipped.byteLength).toBeLessThan(Buffer.byteLength(legacyJsonString));

    const roundTripped = decodeProjectBuffer(zipped);
    expect(roundTripped.name).toBe(v2Proj.name);
    const storyTl = roundTripped.pages.find((p) => p.id === 'page-story-anim')?.timeline;
    expect(storyTl?.celLayers[0].frames[5].length).toBeGreaterThan(0);
    expect(storyTl?.celLayers[0].frames[5][0].points.length).toBeGreaterThan(1);
  });
});
