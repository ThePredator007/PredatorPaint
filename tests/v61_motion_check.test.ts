import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findingLines, mergeManifests, type Finding } from '../mcp-server/src/render3d';

const py = (file: string) => readFileSync(`mcp-server/blender/${file}`, 'utf8').replace(/\r\n/g, '\n');
const finding = (clip: string, level: 'fix' | 'hint' = 'fix'): Finding => ({ clip, kind: 'slide', level, frames: [3, 4], px: 6, text: 'frame 3-4 (at 0.25-0.38): left foot slides', fix: 'Lift the foot.' });

describe('v6.1 motion check', () => {
  it('writes one line per finding and says when some are left out', () => {
    expect(findingLines([finding('slash'), finding('walk', 'hint')])).toEqual([
      'slash: FIX frame 3-4 (at 0.25-0.38): left foot slides. Lift the foot.',
      'walk: look frame 3-4 (at 0.25-0.38): left foot slides. Lift the foot.',
    ]);
    const many = findingLines(Array.from({ length: 5 }, () => finding('run')), 3);
    expect(many).toHaveLength(4);
    expect(many[3]).toContain('2 more');
  });

  it('keeps the findings of every Blender process', () => {
    const part = (name: string, findings?: Finding[]) => ({ findings, items: [], body: { clips: [{ name }] } });
    const all = mergeManifests([part('b', [finding('b')]), part('a', [finding('a')]), part('c')], ['a', 'b', 'c']);
    expect(all.findings.map((f: Finding) => f.clip)).toEqual(['b', 'a']);
    expect(all.body.clips.map((c: any) => c.name)).toEqual(['a', 'b', 'c']);
  });

  it('knows how every way of holding a weapon reaches, except empty hands', () => {
    const holds = /\nHOLDS = \{([\s\S]*?)\n\}/.exec(py('motions.py'))![1];
    const reach = /\nREACH = \{(.*)\}/.exec(py('motions.py'))![1];
    const names = [...holds.matchAll(/^ {4}"([\w-]+)":/gm)].map((m) => m[1]).filter((n) => n !== 'none');
    expect([...reach.matchAll(/"([\w-]+)": \(/g)].map((m) => m[1]).sort()).toEqual(names.sort());
  });

  it('only advises pose fields that exist', () => {
    const pose = /\nPOSE = \{([\s\S]*?)\n\}/.exec(py('motions.py'))![1];
    const fields = new Set([...pose.matchAll(/"(\w+)":/g)].map((m) => m[1]));
    for (const [, field] of py('motion_check.py').matchAll(/\{side\}(Hand|Elbow|Weapon|Foot)\b/g)) expect(fields.has(`right${field}`), field).toBe(true);
    for (const field of ['grounded', 'twoHands', 'body', 'chest', 'spin']) expect(fields.has(field), field).toBe(true);
  });
});
