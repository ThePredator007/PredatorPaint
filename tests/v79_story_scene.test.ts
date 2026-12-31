import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { checkStoryScene, expandRows, PROPS, storySceneShape, TIMES, WEATHERS } from '../mcp-server/src/sceneDesign';
import { cameraMoveAt, depthOf, layOutShots, type StoryLayer, type StoryShotPlan } from '../src/renderer/engine/storyScene';

const py = (name: string) => readFileSync(`mcp-server/blender/${name}.py`, 'utf8').replace(/\r\n/g, '\n');
const keys = (file: string, name: string) => [...new RegExp(`\\n${name} = \\{([\\s\\S]*?)\\n?\\}\\n`).exec(py(file))![1].matchAll(/(?:^|\n|, ?|\{)\s*"([\w-]+)": ?(?=[a-z_[{])/g)].map((m) => m[1]);
const scene = (more: object) => z.object(storySceneShape).parse({ shots: [{ name: 'a', camera: { from: [0, -5, 1], at: [0, 0, 1] } }], ...more });
const layer = (l: Partial<StoryLayer>): StoryLayer => ({ layer: 'middle', file: 'm.png', blend: 'normal', near: 1, ...l });
const plan = (p: Partial<StoryShotPlan>): StoryShotPlan => ({ name: 'a', seconds: 2, layers: [layer({ layer: 'sky' }), layer({})], ...p });
const size = { width: 1920, height: 1080, renderWidth: 960, renderHeight: 540, fps: 30, start: 0 };

describe('v7.9 story scenes', () => {
  it('offers exactly what the Blender side draws', () => {
    expect(keys('scene_kit', 'KIT').sort()).toEqual([...PROPS].sort());
    expect(keys('scene_paint', 'WEATHER').sort()).toEqual([...WEATHERS].sort());
    const moods = [.../\nMOODS = \{([\s\S]*?)\n\}/.exec(py('scene_moods'))![1].matchAll(/\n {4}"(\w+)": \{"sky"/g)].map((m) => m[1]);
    expect(moods).toEqual([...TIMES]);
  });

  it('explains mistakes before anything is drawn', () => {
    const wrong = (more: object) => () => checkStoryScene(scene(more));
    expect(wrong({})).not.toThrow();
    expect(wrong({ things: [{ name: 'x', prop: 'well' }, { name: 'x', prop: 'barn' }] })).toThrow('used twice');
    expect(wrong({ things: [{ name: 'x' }] })).toThrow('exactly one of prop, model and parts');
    expect(wrong({ people: [{ name: 'p' }] })).toThrow('exactly one of characterNodeId');
    expect(wrong({ lights: [{ name: 'l', on: 'car', at: [0, 0, 1] }] })).toThrow('there is no "car"');
    expect(wrong({ shots: [{ name: 'a', camera: { from: [0, 0, 1] } }] })).toThrow('either on, or from and at');
    expect(wrong({ things: [{ name: 'hat', prop: 'straw-hat' }], shots: [{ name: 'a', camera: { on: 'hat' }, act: { hat: { motion: 'talk' } } }] })).toThrow('only people can act');
    expect(wrong({ place: { inside: {}, ground: {} } })).toThrow('not both');
  });

  it('writes rows out and hides all of a row by its name', () => {
    const s = expandRows(scene({ things: [{ name: 'fence', prop: 'fence', at: [1, 2], copies: { count: 3, step: [2, 0] } }], shots: [{ name: 'a', camera: { on: 'fence' }, hide: ['fence'] }] }));
    expect(s.things.map((t) => [t.name, t.at![0]])).toEqual([['fence', 1], ['fence-2', 3], ['fence-3', 5]]);
    expect(s.shots[0].hide).toEqual(['fence', 'fence-2', 'fence-3']);
  });

  it('shows every shot only in its own time', () => {
    const [a, b] = layOutShots([plan({}), plan({ name: 'b', seconds: 1 })], size);
    expect([a.start, a.end, b.start, b.end]).toEqual([0, 60, 60, 90]);
    expect(a.group.map((g) => [g.frame, g.opacity])).toEqual([[0, 1], [59, 1], [60, 0]]);
    expect(b.group.map((g) => [g.frame, g.opacity])).toEqual([[59, 0], [60, 1]]);
    expect(a.shot).toMatchObject({ startFrame: 0, endFrame: 59 });
  });

  it('keeps the shot before visible while the next one fades in, and goes through black when asked', () => {
    const [a, b] = layOutShots([plan({}), plan({ name: 'b', transition: 'fade' })], size);
    expect(a.group.at(-1)).toMatchObject({ frame: 78, opacity: 0 });
    expect(a.layers[0].keyframes.at(-1)!.frame).toBe(78);
    expect(b.group.slice(0, 2).map((g) => [g.frame, g.opacity])).toEqual([[60, 0], [78, 1]]);
    const [c] = layOutShots([plan({}), plan({ name: 'b', transition: 'black' })], size);
    expect(c.group.slice(-2).map((g) => [g.frame, g.opacity])).toEqual([[42, 1], [60, 0]]);
  });

  it('never shows the edge of a layer, whatever the camera does', () => {
    for (const type of ['still', 'push-in', 'pull-out', 'left', 'right', 'up', 'down']) {
      const [shot] = layOutShots([plan({ cameraMove: { type, amount: 0.2 }, layers: [layer({ layer: 'sky' }), layer({ near: 1.7 }), layer({ near: 0.7 })] })], size);
      for (const l of shot.layers) for (const f of l.keyframes) {
        const half = { x: (1920 * f.scale!) / 2, y: (1080 * f.scale!) / 2 };
        expect(f.x! + 960 - half.x).toBeLessThanOrEqual(0.02);
        expect(f.x! + 960 + half.x).toBeGreaterThanOrEqual(1919.98);
        expect(f.y! + 540 - half.y).toBeLessThanOrEqual(0.02);
        expect(f.y! + 540 + half.y).toBeGreaterThanOrEqual(1079.98);
      }
    }
    expect(depthOf(layer({ layer: 'sky' }))).toBeLessThan(depthOf(layer({ near: 1.7 })));
    expect(cameraMoveAt('push-in', 1, 1920, 1080).zoom).toBeCloseTo(1.06);
  });

  it('moves a thing along its way and lets it shrink with distance', () => {
    const path = [{ t: 0, x: 0.25, y: 0.5, scale: 1 }, { t: 1, x: 0.75, y: 0.5, scale: 0.5 }];
    const [shot] = layOutShots([plan({ cameraMove: 'still', layers: [layer({ path })] })], size);
    const [first, last] = [shot.layers[0].keyframes[0], shot.layers[0].keyframes.at(-1)!];
    expect(first).toMatchObject({ x: 0, y: 0, scale: 1 });
    // Its middle was 480 px left of the middle of the picture and ends 480 px right of it, half as large.
    expect(last).toMatchObject({ x: 480 + 480 * 0.5, scale: 0.5 });
  });

  it('dresses and changes model files, but nothing else', () => {
    const person = (p: object) => () => checkStoryScene(scene({ people: [{ name: 'p', ...p }] }));
    const hat = { model: 'C:/hat.fbx', size: 0.5, colors: ['#dfb75c'] };
    expect(person({ model: 'C:/a.fbx', without: ['Arms*'], colors: { 'Eye*': ['#000000', '#ffffff'], Lid: '#e8a372' }, wear: [hat], shapes: { Smile: 1 }, bones: { Jaw: [-20, 0, 0] } })).not.toThrow();
    expect(person({ design: {}, shapes: { Smile: 1 } })).toThrow('shapes works on a model file only');
    expect(person({ model: 'C:/a.fbx', wear: [{ bone: 'Head' }] })).toThrow('either model or parts');
    expect(person({ model: 'C:/a.fbx', wear: [{ ...hat, parts: [{ shape: 'ball', at: [0, 0, 0], size: [1, 1, 1] }] }] })).toThrow('either model or parts');
    expect(() => checkStoryScene(scene({ things: [{ name: 'x', prop: 'well', colors: ['#ffffff'] }] }))).toThrow('colors works on a model');
  });

  it('writes on props and parts, but not on models', () => {
    const label = [{ text: 'Welcome', size: 30, at: [0, 7, 0], path: [[-100, 0], [0, -16], [100, 0]] }];
    expect(() => checkStoryScene(scene({ things: [{ name: 'gate', prop: 'farm-gate', label }] }))).not.toThrow();
    expect(() => checkStoryScene(scene({ things: [{ name: 'gate', model: 'C:/gate.fbx', label }] }))).toThrow(/label works on prop and parts/);
    expect(() => scene({ things: [{ name: 'gate', prop: 'farm-gate', label: [{ text: 'a', size: 5, path: [[0, 0]] }] }] })).toThrow();
  });

  it('lets sirens take turns and never leaves out the place of a layer', () => {
    const red = layer({ layer: 'light-red', blend: 'plus-lighter', blink: 'siren' });
    const [shot] = layOutShots([plan({ layers: [red, { ...red, layer: 'light-blue' }] })], size);
    const [r, b] = shot.layers.map((l) => l.keyframes);
    const at = (kfs: typeof r, f: number) => kfs.find((k) => k.frame === f)?.opacity;
    expect(Math.max(...r.map((k) => k.opacity!))).toBe(1);
    expect(at(r, 4)).toBe(1);
    expect(b.find((k) => k.frame <= 6 && k.opacity === 1)).toBeUndefined();
    for (const k of [...r, ...b]) expect([k.x, k.y, k.scale, k.opacity].every((v) => v !== undefined)).toBe(true);
  });

  it('keeps the light of something that drives away in place and lets it fade', () => {
    const [shot] = layOutShots([plan({ cameraMove: 'still', layers: [layer({ layer: 'light-red', light: 'red', blink: 'siren', fade: 0.2 }), layer({ layer: 'halo-red', light: 'red', blink: 'siren', path: [{ t: 0, x: 0.5, y: 0.5, scale: 1 }, { t: 1, x: 0.4, y: 0.5, scale: 0.4 }] })] })], size);
    const [lit, halo] = shot.layers.map((l) => l.keyframes);
    expect(new Set(lit.map((k) => k.x)).size).toBe(1);
    const peaks = lit.filter((k) => halo.find((h) => h.frame === k.frame)?.opacity === 1).map((k) => k.opacity!);
    expect(peaks.length).toBeGreaterThan(1);
    expect(peaks.at(-1)!).toBeLessThan(peaks[0]);
  });

  it('puts people who act where they were drawn, and starts them with the shot', () => {
    const act = layer({ layer: 'alone-mia', sheet: { columns: 4, count: 8, box: [100, 50, 200, 400], fps: 10, loop: true } });
    const [, shot] = layOutShots([plan({}), plan({ name: 'b', cameraMove: 'still', layers: [act] })], size);
    expect(shot.layers[0].box).toEqual({ x: 200, y: 100, width: 400, height: 800 });
    expect(shot.layers[0].keyframes[0]).toMatchObject({ frame: 60, x: 200, y: 100, scale: 1, activeClip: 'act' });
  });

  it('lets rain fall without a gap in time', () => {
    const drift = { by: [100, 540] as [number, number], seconds: 0.4, size: [1060, 1080] as [number, number] };
    const [shot] = layOutShots([plan({ layers: [layer({ layer: 'rain-1', drift })] })], size);
    const l = shot.layers[0];
    expect(l.box).toEqual({ x: -200, y: -1080, width: 2120, height: 2160 });
    expect(l.keyframes.slice(0, 3).map((k) => k.frame)).toEqual([0, 11, 12]);
    expect(l.keyframes[1].y! - l.keyframes[0].y!).toBeCloseTo((1080 * 11) / 12, 1);
    expect(l.keyframes.at(-1)!.frame).toBeGreaterThanOrEqual(59);
  });
});
