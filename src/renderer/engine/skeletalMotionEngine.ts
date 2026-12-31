import { NodeKeyframe } from '@shared/types/scene';

export type SkeletalClipType =
  | 'idle'
  | 'walk'
  | 'run'
  | 'melee_combo'
  | 'cast'
  | 'dash'
  | 'hurt'
  | 'death';

export type SkeletalStyle = 'heavy' | 'agile' | 'heroic';

export interface BiomechanicalBoneMap {
  root?: string;
  pelvis: string;
  torso: string;
  head: string;
  thighR: string;
  shinR: string;
  thighL: string;
  shinL: string;
  upperArmR: string;
  forearmR: string;
  upperArmL: string;
  forearmL: string;
  cape1?: string;
  cape2?: string;
  cape3?: string;
}

export interface GeneratedSkeletalClip {
  clipName: SkeletalClipType;
  fps: number;
  totalFrames: number;
  loop: boolean;
  tracks: Record<string, NodeKeyframe[]>;
}

/**
 * Resolves standard `humanoid-2.5d` bone IDs from a prefix (e.g. "hero" -> "hero_pelvis", etc.).
 */
export function resolveBoneMapFromPrefix(prefix: string): BiomechanicalBoneMap {
  return {
    root: `${prefix}_root`,
    pelvis: `${prefix}_pelvis`,
    torso: `${prefix}_torso`,
    head: `${prefix}_head`,
    thighR: `${prefix}_thigh_r`,
    shinR: `${prefix}_shin_r`,
    thighL: `${prefix}_thigh_l`,
    shinL: `${prefix}_shin_l`,
    upperArmR: `${prefix}_upper_arm_r`,
    forearmR: `${prefix}_forearm_r`,
    upperArmL: `${prefix}_upper_arm_l`,
    forearmL: `${prefix}_forearm_l`,
    cape1: `${prefix}_cape_1`,
    cape2: `${prefix}_cape_2`,
    cape3: `${prefix}_cape_3`,
  };
}

function r2(v: number): number {
  return Number(v.toFixed(2));
}

/**
 * Generates biomechanically grounded 14-bone skeletal animation tracks (24..60 FPS ready!)
 * with true 180-degree out-of-phase alternating leg strides, knee flexion, double-frequency
 * pelvis bounce, torso counter-rotation, arm counter-swing, and weighted combat arcs.
 */
export function generateBiomechanicalClip(opts: {
  clip: SkeletalClipType;
  bones: BiomechanicalBoneMap;
  style?: SkeletalStyle;
  fps?: number;
  totalFrames?: number;
  basePelvisY?: number;
  basePelvisX?: number;
  sampleStep?: number;
}): GeneratedSkeletalClip {
  const fps = Math.max(12, Math.min(60, Math.round(opts.fps ?? 24)));
  const style = opts.style ?? 'heroic';
  const styleMult = style === 'heavy' ? 0.85 : style === 'agile' ? 1.18 : 1.0;
  const defaultFrames =
    opts.clip === 'run'
      ? Math.round(fps * 0.75)
      : opts.clip === 'walk'
        ? Math.round(fps * 1.0)
        : opts.clip === 'melee_combo'
          ? Math.round(fps * 0.9)
          : opts.clip === 'dash'
            ? Math.round(fps * 0.45)
            : opts.clip === 'hurt'
              ? Math.round(fps * 0.45)
              : opts.clip === 'death'
                ? Math.round(fps * 1.1)
                : Math.round(fps * 1.5);

  const totalFrames = Math.max(8, Math.round(opts.totalFrames ?? defaultFrames));
  const step = Math.max(1, Math.round(opts.sampleStep ?? 1));
  const loop = opts.clip !== 'death' && opts.clip !== 'hurt';
  const b = opts.bones;
  const baseY = opts.basePelvisY ?? 0;
  const baseX = opts.basePelvisX ?? 0;

  const tracks: Record<string, NodeKeyframe[]> = {};
  const push = (id: string | undefined, kf: NodeKeyframe) => {
    if (!id) return;
    if (!tracks[id]) tracks[id] = [];
    tracks[id].push(kf);
  };

  const frames: number[] = [];
  for (let f = 0; f < totalFrames; f += step) frames.push(f);
  if (frames[frames.length - 1] !== totalFrames - 1) frames.push(totalFrames - 1);

  for (const f of frames) {
    const u = loop ? f / totalFrames : f / Math.max(1, totalFrames - 1);
    const theta = u * Math.PI * 2;

    if (opts.clip === 'idle') {
      const breath = Math.sin(theta);
      const breathLag = Math.sin(theta - 0.55);
      push(b.pelvis, { frame: f, x: r2(baseX), y: r2(baseY + breath * 2.5), rotation: r2(breath * 1.2), easing: 'linear' });
      push(b.torso, { frame: f, rotation: r2(breath * 2.2), scaleY: r2(1 - breath * 0.014), easing: 'linear' });
      push(b.head, { frame: f, rotation: r2(-breathLag * 2.5), easing: 'linear' });
      push(b.thighR, { frame: f, rotation: r2(-10 - breath * 1.8), easing: 'linear' });
      push(b.shinR, { frame: f, rotation: r2(14 + breath * 2.4), easing: 'linear' });
      push(b.thighL, { frame: f, rotation: r2(10 + breath * 1.8), easing: 'linear' });
      push(b.shinL, { frame: f, rotation: r2(8 + breath * 1.6), easing: 'linear' });
      push(b.upperArmR, { frame: f, rotation: r2(-14 + breathLag * 4.5), easing: 'linear' });
      push(b.forearmR, { frame: f, rotation: r2(-22 - breathLag * 3.5), easing: 'linear' });
      push(b.upperArmL, { frame: f, rotation: r2(16 - breathLag * 3.8), easing: 'linear' });
      push(b.forearmL, { frame: f, rotation: r2(-18 + breathLag * 2.5), easing: 'linear' });
    } else if (opts.clip === 'run' || opts.clip === 'walk') {
      const isRun = opts.clip === 'run';
      const strideAmp = (isRun ? 44 : 28) * styleMult;
      const bounceAmp = (isRun ? 11 : 5.5) * styleMult;
      const leanDeg = isRun ? 14 : 6;

      // Exact 180-degree (PI) out-of-phase alternating leg cycles!
      const phaseR = theta;
      const phaseL = theta + Math.PI;

      const thighR = Math.sin(phaseR) * strideAmp;
      const thighL = Math.sin(phaseL) * strideAmp;

      // Anatomical knee flexion: bends backward sharply during recovery swing, straightens on heel strike
      const shinR = Math.max(4, (isRun ? 38 : 22) - Math.cos(phaseR - 0.55) * (isRun ? 34 : 18));
      const shinL = Math.max(4, (isRun ? 38 : 22) - Math.cos(phaseL - 0.55) * (isRun ? 34 : 18));

      // Double-frequency vertical bounce (2 steps per cycle)
      const pelvisY = baseY - Math.abs(Math.sin(theta)) * bounceAmp + (isRun ? 4 : 1);
      const pelvisRot = Math.cos(theta) * (isRun ? 5 : 2.5);

      // Torso leans into stride and counter-rotates against hips
      const torsoRot = leanDeg - Math.sin(theta) * (isRun ? 6.5 : 3.5);
      const headRot = -leanDeg * 0.65 + Math.sin(theta * 2 - 0.4) * 2.8;

      // Arms swing strictly opposite to same-side legs
      const armAmp = (isRun ? 38 : 22) * styleMult;
      const upperArmR = -Math.sin(phaseR) * armAmp + (isRun ? 14 : 6);
      const forearmR = -(isRun ? 48 : 24) - Math.max(0, Math.sin(phaseR)) * 18;
      const upperArmL = -Math.sin(phaseL) * armAmp - (isRun ? 6 : 2);
      const forearmL = -(isRun ? 55 : 28) - Math.max(0, Math.sin(phaseL)) * 16;

      push(b.pelvis, { frame: f, x: r2(baseX), y: r2(pelvisY), rotation: r2(pelvisRot), easing: 'linear' });
      push(b.torso, { frame: f, rotation: r2(torsoRot), easing: 'linear' });
      push(b.head, { frame: f, rotation: r2(headRot), easing: 'linear' });
      push(b.thighR, { frame: f, rotation: r2(thighR), easing: 'linear' });
      push(b.shinR, { frame: f, rotation: r2(shinR), easing: 'linear' });
      push(b.thighL, { frame: f, rotation: r2(thighL), easing: 'linear' });
      push(b.shinL, { frame: f, rotation: r2(shinL), easing: 'linear' });
      push(b.upperArmR, { frame: f, rotation: r2(upperArmR), easing: 'linear' });
      push(b.forearmR, { frame: f, rotation: r2(forearmR), easing: 'linear' });
      push(b.upperArmL, { frame: f, rotation: r2(upperArmL), easing: 'linear' });
      push(b.forearmL, { frame: f, rotation: r2(forearmL), easing: 'linear' });
    } else if (opts.clip === 'melee_combo') {
      // 4-phase weighted combat cleave:
      // 0.00..0.32 Anticipation wind-up (step back, torso twist back, weapon overhead)
      // 0.32..0.48 Explosive forward cleave whip
      // 0.48..0.66 Impact hold + crouched weight transfer
      // 0.66..1.00 Recovery back to combat stance
      let pelX = 0;
      let pelY = 0;
      let torso = 0;
      let head = 0;
      let thR = -10;
      let shR = 14;
      let thL = 12;
      let shL = 10;
      let armR = -15;
      let foreR = -20;
      let armL = 15;
      let foreL = -25;

      if (u < 0.32) {
        const t = u / 0.32;
        const s = t * t * (3 - 2 * t);
        pelX = -18 * s;
        pelY = 8 * s;
        torso = -22 * s;
        head = 14 * s;
        thR = -10 - 16 * s;
        shR = 14 + 22 * s;
        thL = 12 + 12 * s;
        shL = 10 + 18 * s;
        armR = -15 - 115 * s;
        foreR = -20 - 38 * s;
        armL = 15 - 35 * s;
        foreL = -25 - 15 * s;
      } else if (u < 0.48) {
        const t = (u - 0.32) / 0.16;
        const s = 1 - Math.pow(1 - t, 3);
        pelX = -18 + 64 * s;
        pelY = 8 + 6 * s;
        torso = -22 + 52 * s;
        head = 14 - 30 * s;
        thR = -26 + 58 * s;
        shR = 36 - 10 * s;
        thL = 24 - 52 * s;
        shL = 28 + 18 * s;
        armR = -130 + 195 * s;
        foreR = -58 + 52 * s;
        armL = -20 + 55 * s;
        foreL = -40 + 15 * s;
      } else if (u < 0.66) {
        const t = (u - 0.48) / 0.18;
        pelX = 46 + 4 * t;
        pelY = 14 + 3 * t;
        torso = 30 + 4 * t;
        head = -16 - 2 * t;
        thR = 32 + 3 * t;
        shR = 26 + 4 * t;
        thL = -28 - 2 * t;
        shL = 46 + 2 * t;
        armR = 65 + 8 * t;
        foreR = -6 + 4 * t;
        armL = 35 + 4 * t;
        foreL = -25;
      } else {
        const t = (u - 0.66) / 0.34;
        const s = t * t * (3 - 2 * t);
        pelX = 50 * (1 - s);
        pelY = 17 * (1 - s);
        torso = 34 * (1 - s);
        head = -18 * (1 - s);
        thR = 35 + (-10 - 35) * s;
        shR = 30 + (14 - 30) * s;
        thL = -30 + (12 + 30) * s;
        shL = 48 + (10 - 48) * s;
        armR = 73 + (-15 - 73) * s;
        foreR = -2 + (-20 + 2) * s;
        armL = 39 + (15 - 39) * s;
        foreL = -25;
      }

      push(b.pelvis, { frame: f, x: r2(baseX + pelX * styleMult), y: r2(baseY + pelY), rotation: r2(torso * 0.25), easing: 'linear' });
      push(b.torso, { frame: f, rotation: r2(torso * styleMult), easing: 'linear' });
      push(b.head, { frame: f, rotation: r2(head), easing: 'linear' });
      push(b.thighR, { frame: f, rotation: r2(thR), easing: 'linear' });
      push(b.shinR, { frame: f, rotation: r2(shR), easing: 'linear' });
      push(b.thighL, { frame: f, rotation: r2(thL), easing: 'linear' });
      push(b.shinL, { frame: f, rotation: r2(shL), easing: 'linear' });
      push(b.upperArmR, { frame: f, rotation: r2(armR), easing: 'linear' });
      push(b.forearmR, { frame: f, rotation: r2(foreR), easing: 'linear' });
      push(b.upperArmL, { frame: f, rotation: r2(armL), easing: 'linear' });
      push(b.forearmL, { frame: f, rotation: r2(foreL), easing: 'linear' });
    } else if (opts.clip === 'cast') {
      const lev = Math.sin(u * Math.PI);
      const pulse = Math.sin(theta * 2) * 4;
      push(b.pelvis, { frame: f, x: r2(baseX), y: r2(baseY - lev * 28), rotation: r2(-lev * 6), easing: 'linear' });
      push(b.torso, { frame: f, rotation: r2(-lev * 12 + pulse * 0.4), easing: 'linear' });
      push(b.head, { frame: f, rotation: r2(lev * 8), easing: 'linear' });
      push(b.thighR, { frame: f, rotation: r2(-8 + lev * 18), easing: 'linear' });
      push(b.shinR, { frame: f, rotation: r2(12 + lev * 26), easing: 'linear' });
      push(b.thighL, { frame: f, rotation: r2(8 + lev * 10), easing: 'linear' });
      push(b.shinL, { frame: f, rotation: r2(10 + lev * 20), easing: 'linear' });
      push(b.upperArmR, { frame: f, rotation: r2(-20 - lev * 88 + pulse), easing: 'linear' });
      push(b.forearmR, { frame: f, rotation: r2(-18 - lev * 22), easing: 'linear' });
      push(b.upperArmL, { frame: f, rotation: r2(10 - lev * 72 - pulse), easing: 'linear' });
      push(b.forearmL, { frame: f, rotation: r2(-25 + lev * 15), easing: 'linear' });
    } else if (opts.clip === 'dash') {
      const s = Math.sin(u * Math.PI);
      push(b.pelvis, { frame: f, x: r2(baseX + s * 65), y: r2(baseY + s * 10), rotation: r2(s * 18), easing: 'linear' });
      push(b.torso, { frame: f, rotation: r2(s * 24), easing: 'linear' });
      push(b.head, { frame: f, rotation: r2(-s * 18), easing: 'linear' });
      push(b.thighR, { frame: f, rotation: r2(s * 42), easing: 'linear' });
      push(b.shinR, { frame: f, rotation: r2(18 + s * 28), easing: 'linear' });
      push(b.thighL, { frame: f, rotation: r2(-s * 48), easing: 'linear' });
      push(b.shinL, { frame: f, rotation: r2(12 + s * 36), easing: 'linear' });
      push(b.upperArmR, { frame: f, rotation: r2(s * 46), easing: 'linear' });
      push(b.forearmR, { frame: f, rotation: r2(-20 - s * 20), easing: 'linear' });
      push(b.upperArmL, { frame: f, rotation: r2(-s * 35), easing: 'linear' });
      push(b.forearmL, { frame: f, rotation: r2(-30), easing: 'linear' });
    } else if (opts.clip === 'hurt') {
      const recoil = Math.sin(u * Math.PI);
      push(b.pelvis, { frame: f, x: r2(baseX - recoil * 24), y: r2(baseY + recoil * 6), rotation: r2(-recoil * 16), easing: 'linear' });
      push(b.torso, { frame: f, rotation: r2(-recoil * 22), easing: 'linear' });
      push(b.head, { frame: f, rotation: r2(-recoil * 24), easing: 'linear' });
      push(b.thighR, { frame: f, rotation: r2(-12 + recoil * 18), easing: 'linear' });
      push(b.shinR, { frame: f, rotation: r2(14 + recoil * 12), easing: 'linear' });
      push(b.thighL, { frame: f, rotation: r2(12 - recoil * 10), easing: 'linear' });
      push(b.shinL, { frame: f, rotation: r2(10 + recoil * 14), easing: 'linear' });
      push(b.upperArmR, { frame: f, rotation: r2(-15 - recoil * 45), easing: 'linear' });
      push(b.forearmR, { frame: f, rotation: r2(-20 - recoil * 20), easing: 'linear' });
      push(b.upperArmL, { frame: f, rotation: r2(15 - recoil * 38), easing: 'linear' });
      push(b.forearmL, { frame: f, rotation: r2(-25), easing: 'linear' });
    } else if (opts.clip === 'death') {
      const s = 1 - Math.pow(1 - u, 3);
      push(b.pelvis, { frame: f, x: r2(baseX - s * 45), y: r2(baseY + s * 98), rotation: r2(-s * 86), easing: 'linear' });
      push(b.torso, { frame: f, rotation: r2(-s * 14), easing: 'linear' });
      push(b.head, { frame: f, rotation: r2(s * 22), easing: 'linear' });
      push(b.thighR, { frame: f, rotation: r2(-10 + s * 28), easing: 'linear' });
      push(b.shinR, { frame: f, rotation: r2(14 + s * 42), easing: 'linear' });
      push(b.thighL, { frame: f, rotation: r2(12 - s * 16), easing: 'linear' });
      push(b.shinL, { frame: f, rotation: r2(10 + s * 32), easing: 'linear' });
      push(b.upperArmR, { frame: f, rotation: r2(-15 + s * 65), easing: 'linear' });
      push(b.forearmR, { frame: f, rotation: r2(-20 + s * 18), easing: 'linear' });
      push(b.upperArmL, { frame: f, rotation: r2(15 + s * 45), easing: 'linear' });
      push(b.forearmL, { frame: f, rotation: r2(-25 + s * 20), easing: 'linear' });
    }
  }

  return {
    clipName: opts.clip,
    fps,
    totalFrames,
    loop,
    tracks,
  };
}
