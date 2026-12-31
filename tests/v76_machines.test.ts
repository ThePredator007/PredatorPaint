import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type FamilyRecipe, MACHINE_COLORS, makeFamily } from '../mcp-server/src/family';
import {
  checkMachine, JOINT_HANDS, JOINT_STYLES, JOINT_TYPES, MACHINE_MOTIONS, MACHINE_PALETTE, MACHINE_POSE_FIELDS, MACHINES, machineClipSchema, type MachineDesign, machineSchema, mergeMachine, resolveMachineClips,
} from '../mcp-server/src/machineDesign';

const py = (name: string) => readFileSync(`mcp-server/blender/${name}.py`, 'utf8').replace(/\r\n/g, '\n');
const words = (text: string) => [...text.matchAll(/"([\w-]+)"/g)].map((m) => m[1]);
const tuple = (file: string, name: string) => words(new RegExp(`\\n${name} = \\(([\\s\\S]*?)\\)\\n`).exec(py(file))![1]);
const box = { shape: 'box' as const, at: [0, 0, 40], size: [60, 90, 40] };
const own = (more: object) => () => checkMachine(machineSchema.parse({ machine: 'own', parts: [box], ...more }));

describe('v7.6 vehicles and robots', () => {
  it('offers exactly what the Blender side builds and moves', () => {
    const kit = /\nMACHINES = \{([\s\S]*?)\n\}/.exec(py('machine_kit'))![1];
    expect(['own', ...[...kit.matchAll(/"([\w-]+)": \w+/g)].map((m) => m[1])]).toEqual([...MACHINES]);
    expect(['move', 'attack', ...tuple('machine_motions', 'NAMES')]).toEqual([...MACHINE_MOTIONS]);
    const joints = /\nJOINTS = \{([\s\S]*?)\n\}/.exec(py('machine_builder'))![1];
    expect([...joints.matchAll(/"([\w-]+)": \(/g)].map((m) => m[1]).sort()).toEqual([...JOINT_TYPES].sort());
    expect(tuple('machine_builder', 'WHEELS')).toEqual([...JOINT_STYLES.wheel]);
    expect(tuple('machine_builder', 'LEGS')).toEqual([...JOINT_STYLES.leg]);
    expect(tuple('machine_builder', 'GUNS')).toEqual([...JOINT_STYLES.gun]);
    expect(tuple('machine_builder', 'HANDS')).toEqual([...JOINT_HANDS]);
    expect(tuple('machine_builder', 'PALETTE')).toEqual([...MACHINE_PALETTE]);
    const pose = /\nPOSE = \{([\s\S]*?)\n\}/.exec(py('machine_motions'))![1];
    expect([...pose.matchAll(/^ {4}"(\w+)":/gm)].map((m) => m[1]).sort()).toEqual(MACHINE_POSE_FIELDS.filter((f) => !['turn', 'move', 'arms'].includes(f)).sort());
  });

  it('starts families from the colors of the kit', () => {
    const kit = py('machine_kit');
    for (const m of MACHINES) if (m !== 'own') {
      const at = kit.indexOf(`\ndef ${m.replace('-', '_')}():`);
      expect(kit.slice(at, kit.indexOf('\ndef ', at + 5))).toContain(`color="${MACHINE_COLORS[m][0]}", accent="${MACHINE_COLORS[m][1]}"`);
    }
  });

  it('says what is wrong with a joint or part', () => {
    expect(own({})).not.toThrow();
    expect(own({ parts: undefined })).toThrow(/needs parts/);
    expect(own({ joints: [{ name: 'a', type: 'wheel', at: [0, 0, 0], blades: 3 }] })).toThrow(/blades is only for rotor/);
    expect(own({ joints: [{ name: 'a', type: 'gun', at: [0, 0, 50], style: 'road' }] })).toThrow(/gatling/);
    expect(own({ joints: [{ name: 'a', at: [0, 0, 50] }] })).toThrow(/needs a type/);
    expect(own({ joints: [{ name: 'a', type: 'joint' }] })).toThrow(/needs at/);
    expect(own({ joints: [{ name: 'a', type: 'leg', at: [20, 0, 0] }] })).toThrow(/hip/);
    expect(own({ joints: [{ name: 'a', type: 'wheel', at: [0, 0, 0], on: 'b' }] })).toThrow(/rotor/);
    expect(own({ joints: [{ name: 'a', type: 'joint', at: [0, 0, 1] }, { name: 'a', type: 'joint', at: [0, 0, 1] }] })).toThrow(/twice/);
    expect(own({ parts: [{ shape: 'cover' }] })).toThrow(/worn/);
    expect(own({ parts: [{ shape: 'box' }] })).toThrow(/size/);
    expect(own({ parts: [{ ...box, on: 'arm/fore', side: 'left', color: 'glass' }] })).not.toThrow();
    expect(own({ parts: [{ ...box, color: 'gem' }] })).toThrow();
    expect(own({ joints: [{ name: 'body', type: 'joint', at: [0, 0, 1] }] })).toThrow(/another name/);
  });

  it('changes joints by name and leaves the rest', () => {
    const jeep: MachineDesign = { machine: 'jeep', color: '#556b2f', joints: [{ name: 'gun', type: 'gun', at: [0, -40, 130] }] };
    const next = mergeMachine(jeep, { joints: [{ name: 'gun', style: 'gatling' }, { name: 'front-wheel', radius: 40 }], wear: 0.5, pattern: 'camo' });
    expect(next).toEqual({ ...jeep, wear: 0.5, pattern: 'camo', joints: [{ name: 'gun', type: 'gun', at: [0, -40, 130], style: 'gatling' }, { name: 'front-wheel', radius: 40 }] });
    expect(mergeMachine(next, { pattern: null })).not.toHaveProperty('pattern');
    expect(jeep.joints).toHaveLength(1);
  });

  it('reads clips by name, by key poses and with a turret that looks elsewhere', () => {
    expect(resolveMachineClips(['move', { name: 'shoot', hold: 'rifle' }])).toEqual([{ name: 'move', motion: 'move' }, { name: 'shoot', motion: 'shoot' }]);
    const dig = { name: 'dig', keys: [{ at: 0, turn: { boom: [0, 0, 0] } }, { at: 0.5, turn: { boom: [40, 0, 0] }, move: { bucket: [0, 5, 0] }, arms: { arm: [90, 0, 0, 1] }, drive: [1, -1] }] };
    expect(machineClipSchema.safeParse(dig).success).toBe(true);
    expect(machineClipSchema.safeParse({ name: 'patrol', motion: 'drive', adjust: { turn: { turret: [0, 90, 0] } } }).success).toBe(true);
    expect(machineClipSchema.safeParse({ name: 'dig', keys: [{ at: 0, turn: { boom: [0, 0] } }] }).success).toBe(false);
    expect(() => resolveMachineClips(['bite'])).toThrow(/no motion bite/);
    expect(() => resolveMachineClips([{ name: 'x', keys: [{ at: 0, jaw: 4 }] }])).toThrow(/no pose field jaw/);
    expect(() => resolveMachineClips([{ name: 'x', path: 'a.fbx' }])).toThrow(/animation files/);
  });

  it('makes families of machines', () => {
    const recipe = (more: Partial<FamilyRecipe> = {}): FamilyRecipe => ({ base: { machine: 'car' }, items: [], roles: [{ name: 'Car', count: 6 }], options: [], amount: 0.6, keep: [], seed: 2, ...more });
    const cars = makeFamily(recipe()).map((m) => m.design as MachineDesign);
    expect(new Set(cars.map((c) => c.color)).size).toBe(6);
    for (const c of cars) expect(machineSchema.safeParse(c).success).toBe(true);
    const [plain, taxi] = makeFamily(recipe({ roles: [{ name: 'Car', count: 1 }, { name: 'Taxi', count: 1, machine: { color: '#f0c020', parts: [box] } }] })).map((m) => m.design as MachineDesign);
    expect(taxi.color).toBe('#f0c020');
    expect(taxi.parts).toHaveLength(1);
    expect(plain.parts).toBeUndefined();
    expect(() => makeFamily(recipe({ options: [[{ design: { height: 1 } }, {}]] }))).toThrow(/made of machines: use machine instead of design/);
  });
});
