import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function findBlender(): string {
  const fromEnv = process.env.BLENDER_PATH;
  if (fromEnv) {
    if (existsSync(fromEnv)) return fromEnv;
    throw new Error(`BLENDER_PATH points to a missing file: ${fromEnv}`);
  }
  if (process.platform === 'win32') {
    const base = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Blender Foundation');
    const version = (dir: string) => Number(/(\d+)\.(\d+)/.exec(dir)?.slice(1).map((n) => n.padStart(3, '0')).join('') ?? 0);
    const found = (existsSync(base) ? readdirSync(base) : [])
      .sort((a, b) => version(b) - version(a))
      .map((dir) => path.join(base, dir, 'blender.exe'))
      .find((exe) => existsSync(exe));
    if (found) return found;
    throw new Error('Blender was not found. Install Blender 4.2 or newer, or set BLENDER_PATH to blender.exe.');
  }
  const mac = '/Applications/Blender.app/Contents/MacOS/Blender';
  return existsSync(mac) ? mac : 'blender';
}

const MAX_WORKERS = 3;

let running = 0;
const waiting: Array<() => void> = [];

/** At most MAX_WORKERS Blenders at a time, whatever is asked for at once; the rest waits in line. */
async function runBlender(blender: string, scriptPath: string, jobPath: string): Promise<void> {
  if (running >= MAX_WORKERS) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    await startBlender(blender, scriptPath, jobPath);
  } finally {
    const next = waiting.shift();
    if (next) next(); // hands its place on
    else running--;
  }
}

/**
 * Lets several renders wait until all of them are drawn, then go on one after the other.
 * When one fails, none goes on, so nothing is left half done.
 */
export function together(count: number, begin: () => Promise<unknown>) {
  let ready = 0;
  let open!: () => void;
  let stop!: (reason: unknown) => void;
  const all = new Promise<void>((resolve, reject) => {
    open = resolve;
    stop = reject;
  });
  all.catch(() => undefined);
  const start = all.then(begin);
  start.catch(() => undefined);
  const turns = Array.from({ length: count }, () => {
    let done!: (result: Promise<unknown>) => void;
    const finished = new Promise<unknown>((resolve) => (done = resolve));
    finished.catch(() => undefined);
    return { finished, done };
  });
  return {
    fail: (reason: unknown) => stop(reason),
    /** Runs work when everybody is ready and all before this one are through. */
    inTurn<T>(index: number, work: () => Promise<T>): Promise<T> {
      if (++ready === count) open();
      const mine = Promise.all([start, index ? turns[index - 1].finished : undefined]).then(work);
      turns[index].done(mine);
      mine.catch(() => undefined);
      return mine;
    },
  };
}

function startBlender(blender: string, scriptPath: string, jobPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(blender, ['-b', '--factory-startup', '--disable-autoexec', '-P', scriptPath, '--', jobPath], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    const keep = (chunk: Buffer) => {
      log = (log + chunk.toString()).slice(-20000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('3D render took longer than 10 minutes and was stopped. Use fewer frames, clips or directions.'));
    }, 600_000);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Could not start Blender (${blender}): ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && log.includes('SPRITE_DONE')) return resolve();
      const reason = /SPRITE_ERROR (.*)/.exec(log)?.[1]?.trim();
      reject(new Error(`3D render failed: ${reason ?? `Blender exit code ${code}. ${log.slice(-600)}`}`));
    });
  });
}

export type Finding = { clip: string; kind: string; level: 'fix' | 'hint'; frames: number[]; px: number; text: string; fix: string };

/** What motion_check.py found, as lines an artist can act on. */
export function findingLines(findings: Finding[], limit = 30): string[] {
  const lines = findings.map((f) => `${f.clip}: ${f.level === 'fix' ? 'FIX' : 'look'} ${f.text}. ${f.fix}`);
  return lines.length > limit ? [...lines.slice(0, limit), `... and ${lines.length - limit} more; check fewer clips at a time.`] : lines;
}

type ClipSpec = { name: string; frames?: number; chain?: string[]; from?: string };
/** Written motions choose 6 to 11 frames themselves, chains about 7 per link. */
export const frameCount = (c: ClipSpec) => c.frames ?? (c.chain ? Math.min(24, c.chain.length * 7) : c.from ? 4 : 9);

/** Shares clips between a few Blender processes so that each gets a similar number of frames. */
export function splitClips(clips: ClipSpec[], framesPerClipFactor: number): string[][] {
  const total = clips.reduce((n, c) => n + frameCount(c), 0) * framesPerClipFactor;
  const count = Math.max(1, Math.min(MAX_WORKERS, clips.length, Math.ceil(total / 60)));
  const groups = Array.from({ length: count }, () => ({ names: [] as string[], load: 0 }));
  for (const clip of [...clips].sort((a, b) => frameCount(b) - frameCount(a))) {
    const target = groups.reduce((a, b) => (b.load < a.load ? b : a));
    target.names.push(clip.name);
    target.load += frameCount(clip);
  }
  return groups.map((g) => g.names);
}

/** Every process measures the same canvas, so layers only need their clips joined back in order. */
export function mergeManifests(parts: any[], order: string[]): any {
  const join = (layers: any[]) =>
    layers[0] && {
      ...layers[0],
      clips: layers.flatMap((l) => l.clips).sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)),
    };
  return {
    ...parts[0],
    findings: parts.flatMap((p) => p.findings ?? []),
    body: join(parts.map((p) => p.body)),
    items: parts[0].items.map((_: unknown, i: number) => join(parts.map((p) => p.items[i]))),
  };
}

/** Renders the job in separate background Blenders; the user's open Blender is not touched. */
export async function renderSprites<T>(
  scriptPath: string,
  job: Record<string, any>,
  use: (dir: string, manifest: any) => Promise<T>
): Promise<T> {
  const blender = findBlender();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'predatorpaint-3d-'));
  try {
    const clips = job.clips as ClipSpec[];
    const layers = (job.itemsOnly ? 0 : 1) + (job.items?.length ?? 0);
    const outDirs = await Promise.all(
      splitClips(clips, job.directions.length * layers).map(async (renderClips, i) => {
        const outDir = path.join(dir, String(i));
        await mkdir(outDir);
        await writeFile(path.join(outDir, 'job.json'), JSON.stringify({ ...job, renderClips, outDir }), 'utf8');
        return outDir;
      })
    );
    // Wait for all of them, so no process still writes when the folder is removed.
    const done = await Promise.allSettled(outDirs.map((d) => runBlender(blender, scriptPath, path.join(d, 'job.json'))));
    const failed = done.find((r) => r.status === 'rejected');
    if (failed) throw (failed as PromiseRejectedResult).reason;
    const parts = await Promise.all(
      outDirs.map(async (d, i) => {
        const part = JSON.parse(await readFile(path.join(d, 'manifest.json'), 'utf8'));
        for (const layer of [part.body, ...part.items]) for (const clip of layer?.clips ?? []) clip.file = `${i}/${clip.file}`;
        return part;
      })
    );
    return await use(dir.replace(/\\/g, '/'), mergeManifests(parts, clips.map((c) => c.name)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Runs one script in one background Blender: dungeon kits, quick previews and model exports. */
export async function runJob<T>(scriptPath: string, job: Record<string, any>, use: (dir: string, manifest: any) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'predatorpaint-3d-'));
  try {
    await writeFile(path.join(dir, 'job.json'), JSON.stringify({ ...job, outDir: dir }), 'utf8');
    await runBlender(findBlender(), scriptPath, path.join(dir, 'job.json'));
    return await use(dir.replace(/\\/g, '/'), JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
