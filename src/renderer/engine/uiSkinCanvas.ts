import type { UiSkin } from '@shared/types/scene';
import { drawSkin, skinKey } from './uiKit';

interface Drawn { canvas: HTMLCanvasElement; pad: number }
const cache = new Map<string, Drawn>();
const last = new Map<string, Drawn>();
const MAX_PIXELS = 40_000_000;
let pixels = 0;

/** Parts are drawn at twice the size at least: small lines stay clean. */
const at = (scale: number) => Math.min(4, Math.max(2, Math.ceil(scale)));
const kind = (s: UiSkin) => [s.style, s.part, s.look, s.second, s.accent, s.color, s.icon].join('|');

export function findSkin(skin: UiSkin, w: number, h: number, scale: number): Drawn | undefined {
  const key = skinKey(skin, w, h, at(scale));
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
}
/** The same part at another size, until the right one is ready */
export const lastSkin = (skin: UiSkin) => last.get(kind(skin));

export function skinCanvas(skin: UiSkin, w: number, h: number, scale: number): Drawn {
  const found = findSkin(skin, w, h, scale);
  if (found) return found;
  const p = drawSkin(skin, w, h, at(scale));
  const canvas = document.createElement('canvas');
  canvas.width = p.width;
  canvas.height = p.height;
  canvas.getContext('2d')!.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0);
  const made = { canvas, pad: p.pad };
  cache.set(skinKey(skin, w, h, at(scale)), made);
  last.set(kind(skin), made);
  pixels += p.width * p.height;
  for (const [key, old] of cache) {
    if (pixels <= MAX_PIXELS || old === made) break;
    cache.delete(key);
    pixels -= old.canvas.width * old.canvas.height;
  }
  return made;
}
