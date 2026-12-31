import { PredatorProject, SceneNode } from '@shared/types/scene';
import {
  BiomechanicalBoneMap,
  generateBiomechanicalClip,
  GeneratedSkeletalClip,
  SkeletalClipType,
  SkeletalStyle,
} from '../engine/skeletalMotionEngine';

export interface SerializedSkeletalNode {
  id: string;
  parentId: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  pivotX: number;
  pivotY: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  imageUrl?: string;
  zOrder: number;
  childIds: string[];
}

/**
 * Compiles a 14-bone hierarchical 2.5D character rig + multiple biomechanical animation clips
 * (`idle`, `run`, `melee_combo`, `dash`) into a true **60 FPS HTML5 Canvas Skeletal Runtime**
 * featuring **0.12s smooth Cross-Fade Pose Blending** between states, dynamic weapon slash arc,
 * hit-stop, screen shake, and playable WASD + Space + Shift dungeon combat!
 */
export function buildSkeletalPlayableHtml(opts: {
  rootNode: SceneNode;
  project: PredatorProject;
  bones: BiomechanicalBoneMap;
  style?: SkeletalStyle;
  heroName?: string;
  title?: string;
  customClips?: Partial<Record<SkeletalClipType, GeneratedSkeletalClip>>;
}): { html: string; nodeCount: number; clipNames: string[] } {
  const { rootNode, project, bones } = opts;
  const style = opts.style ?? 'heroic';
  const heroLabel = (opts.heroName ?? rootNode.name ?? 'HERO').toUpperCase();
  const title = opts.title ?? `${rootNode.name || 'Hero'} — PredatorPaint v5.0 60 FPS Skeletal Arena`;

  // Collect hierarchy nodes with embedded image dataUrls
  const nodesMap: Record<string, SerializedSkeletalNode> = {};
  let zCounter = 0;
  const walk = (nid: string, parentId: string | null) => {
    const n = project.nodes[nid];
    if (!n || !n.visible) return;
    const imgUrl =
      n.type === 'image'
        ? (n.assetId && project.assets?.[n.assetId]?.dataUrl) || n.imageUrl
        : undefined;
    nodesMap[nid] = {
      id: n.id,
      parentId,
      x: n.x,
      y: n.y,
      width: n.width,
      height: n.height,
      pivotX: n.pivotX ?? 0.5,
      pivotY: n.pivotY ?? 0.5,
      rotation: n.rotation ?? 0,
      scaleX: n.scaleX ?? 1,
      scaleY: n.scaleY ?? 1,
      imageUrl: imgUrl,
      zOrder: zCounter++,
      childIds: n.childIds.filter((cid) => Boolean(project.nodes[cid]?.visible)),
    };
    for (const cid of n.childIds) walk(cid, nid);
  };
  walk(rootNode.id, null);

  const pelvisNode = project.nodes[bones.pelvis];
  const basePelvisX = pelvisNode?.x ?? 0;
  const basePelvisY = pelvisNode?.y ?? 0;

  // Generate smooth 30fps biomechanical clips (runtime interpolates at true 60fps with cross-fade blending!)
  const clipTypes: SkeletalClipType[] = ['idle', 'run', 'melee_combo', 'dash'];
  const clips: Record<string, GeneratedSkeletalClip> = {};
  for (const ct of clipTypes) {
    clips[ct] =
      opts.customClips?.[ct] ??
      generateBiomechanicalClip({
        clip: ct,
        bones,
        style,
        fps: 30,
        basePelvisX,
        basePelvisY,
      });
  }

  const rigPayload = JSON.stringify({
    rootId: rootNode.id,
    rootW: rootNode.width,
    rootH: rootNode.height,
    nodes: nodesMap,
    clips,
  });

  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/</g, '&lt;')}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
    body {
      background: #06070d; color: #f8fafc; font-family: 'Segoe UI', system-ui, sans-serif;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      min-height: 100vh; overflow: hidden;
    }
    .wrap {
      position: relative; border: 2px solid #334155; border-radius: 14px; overflow: hidden;
      box-shadow: 0 24px 80px rgba(0,0,0,0.75), 0 0 40px rgba(56,189,248,0.18);
    }
    canvas { display: block; background: #0b0e18; cursor: crosshair; }
    .hud-top {
      position: absolute; top: 14px; left: 16px; right: 16px;
      display: flex; justify-content: space-between; align-items: flex-start; pointer-events: none;
    }
    .hero-card {
      background: rgba(11, 15, 28, 0.88); border: 1px solid rgba(56, 189, 248, 0.5);
      border-radius: 10px; padding: 10px 14px; min-width: 280px;
    }
    .hero-name { font-weight: 800; font-size: 13px; letter-spacing: 0.08em; color: #38bdf8; margin-bottom: 6px; }
    .bar-bg { height: 10px; background: #1e293b; border-radius: 6px; overflow: hidden; margin-bottom: 5px; }
    .hp-fill { height: 100%; width: 100%; background: linear-gradient(90deg, #dc2626, #f97316); }
    .state-lbl { font-size: 11px; color: #fde047; font-weight: 700; }
    .combo-box {
      background: rgba(11, 15, 28, 0.88); border: 1px solid rgba(245, 158, 11, 0.45);
      border-radius: 10px; padding: 8px 14px; text-align: right;
    }
    .combo-num { font-size: 24px; font-weight: 900; color: #fbbf24; line-height: 1; }
    .combo-lbl { font-size: 11px; color: #94a3b8; letter-spacing: 0.08em; }
    .controls {
      position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%);
      background: rgba(9, 12, 22, 0.88); border: 1px solid rgba(148, 163, 184, 0.28);
      border-radius: 999px; padding: 6px 18px; font-size: 12px; color: #cbd5e1; pointer-events: none; white-space: nowrap;
    }
    kbd { background: #1e293b; border: 1px solid #475569; border-radius: 4px; padding: 1px 6px; color: #38bdf8; font-weight: 700; margin: 0 2px; }
  </style>
</head>
<body>
  <div class="wrap">
    <canvas id="game" width="1024" height="620"></canvas>
    <div class="hud-top">
      <div class="hero-card">
        <div class="hero-name">${heroLabel.replace(/</g, '&lt;')} • v5.0 60 FPS SKELETAL ENGINE</div>
        <div class="bar-bg"><div class="hp-fill"></div></div>
        <div class="state-lbl" id="stateLbl">STATE: idle • 60 FPS Cross-Fade Blending</div>
      </div>
      <div class="combo-box">
        <div class="combo-num" id="comboVal">0</div>
        <div class="combo-lbl">COMBO • KILLS: <span id="killVal">0</span></div>
      </div>
    </div>
    <div class="controls">
      <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 60 FPS Biyomekanik Koş &nbsp;•&nbsp;
      <kbd>SPACE</kbd> / <kbd>Sol Tık</kbd> Kılıç Kombosu &nbsp;•&nbsp;
      <kbd>SHIFT</kbd> Dash
    </div>
  </div>
  <script>
    const RIG = ${rigPayload};
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    const images = {};
    for (const n of Object.values(RIG.nodes)) {
      if (n.imageUrl) {
        const img = new Image();
        img.src = n.imageUrl;
        images[n.id] = img;
      }
    }

    function sampleTrack(kfs, frameFloat) {
      if (!kfs || kfs.length === 0) return null;
      if (frameFloat <= kfs[0].frame) return kfs[0];
      const last = kfs[kfs.length - 1];
      if (frameFloat >= last.frame) return last;
      for (let i = 0; i < kfs.length - 1; i++) {
        const a = kfs[i], b = kfs[i + 1];
        if (frameFloat >= a.frame && frameFloat <= b.frame) {
          const t = (frameFloat - a.frame) / Math.max(0.0001, b.frame - a.frame);
          const lerp = (va, vb) => (va !== undefined && vb !== undefined ? va + (vb - va) * t : (va ?? vb));
          return {
            x: lerp(a.x, b.x), y: lerp(a.y, b.y),
            rotation: lerp(a.rotation, b.rotation),
            scaleX: lerp(a.scaleX, b.scaleX), scaleY: lerp(a.scaleY, b.scaleY),
          };
        }
      }
      return last;
    }

    function sampleClipPose(clipName, timeSec) {
      const clip = RIG.clips[clipName] || RIG.clips.idle;
      const durSec = clip.totalFrames / clip.fps;
      const t = clip.loop ? (timeSec % durSec) : Math.min(durSec - 0.001, timeSec);
      const f = t * clip.fps;
      const pose = {};
      for (const [nid, kfs] of Object.entries(clip.tracks)) {
        pose[nid] = sampleTrack(kfs, f);
      }
      return { pose, progress: t / Math.max(0.001, durSec), finished: !clip.loop && timeSec >= durSec };
    }

    function blendPoses(poseA, poseB, alpha) {
      const out = {};
      const ids = new Set([...Object.keys(poseA || {}), ...Object.keys(poseB || {})]);
      for (const id of ids) {
        const a = poseA && poseA[id];
        const b = poseB && poseB[id];
        if (!a) { out[id] = b; continue; }
        if (!b) { out[id] = a; continue; }
        const l = (va, vb) => (va !== undefined && vb !== undefined ? va + (vb - va) * alpha : (vb ?? va));
        out[id] = { x: l(a.x, b.x), y: l(a.y, b.y), rotation: l(a.rotation, b.rotation), scaleX: l(a.scaleX, b.scaleX), scaleY: l(a.scaleY, b.scaleY) };
      }
      return out;
    }

    const keys = {};
    const hero = {
      x: W * 0.42, y: H * 0.56, speed: 300, facing: 1,
      state: 'idle', prevState: 'idle', stateTime: 0, prevStateTime: 0,
      blend: 1, blendDur: 0.12, attackHitDone: false,
      dashCooldown: 0, combo: 0, comboTimer: 0, kills: 0,
    };

    function setState(next) {
      if (hero.state === next) return;
      hero.prevState = hero.state;
      hero.prevStateTime = hero.stateTime;
      hero.state = next;
      hero.stateTime = 0;
      hero.blend = 0;
      if (next === 'melee_combo') hero.attackHitDone = false;
    }

    let hitStop = 0, shake = 0, slashAlpha = 0;
    const particles = [], rings = [], dmgTexts = [], enemies = [];

    function spawnEnemy() {
      const side = Math.random() < 0.5 ? 1 : -1;
      enemies.push({
        x: side > 0 ? W - 95 - Math.random() * 140 : 95 + Math.random() * 140,
        y: 215 + Math.random() * (H - 295),
        vx: 0, vy: 0, hp: 100, maxHp: 100, flash: 0, wobble: Math.random() * 6.28,
      });
    }
    for (let i = 0; i < 4; i++) spawnEnemy();

    function addParticles(x, y, count, c1, c2, speed = 230) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = (0.35 + Math.random() * 0.85) * speed;
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 45, life: 0.25 + Math.random() * 0.35, maxLife: 0.6, size: 3 + Math.random() * 5, color: Math.random() < 0.5 ? c1 : c2 });
      }
    }

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      keys[k] = true;
      if (k === ' ' || k === 'j') { e.preventDefault(); if (hero.state !== 'melee_combo') setState('melee_combo'); }
      if (k === 'shift' && hero.dashCooldown <= 0 && hero.state !== 'melee_combo') {
        hero.dashCooldown = 0.65; setState('dash');
        addParticles(hero.x, hero.y, 14, '#38bdf8', '#94a3b8', 150);
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
    canvas.addEventListener('mousedown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = (e.clientX - rect.left) * (W / rect.width);
      hero.facing = mx >= hero.x ? 1 : -1;
      if (hero.state !== 'melee_combo') setState('melee_combo');
    });

    let last = performance.now();
    let currentPose = {};

    function update(dt) {
      if (hitStop > 0) { hitStop -= dt; shake = Math.max(0, shake - dt * 26); return; }
      shake = Math.max(0, shake - dt * 36);
      slashAlpha = Math.max(0, slashAlpha - dt * 4.5);
      hero.dashCooldown = Math.max(0, hero.dashCooldown - dt);
      if (hero.comboTimer > 0) { hero.comboTimer -= dt; if (hero.comboTimer <= 0) { hero.combo = 0; document.getElementById('comboVal').textContent = '0'; } }

      let ix = 0, iy = 0;
      if (keys['a'] || keys['arrowleft']) ix -= 1;
      if (keys['d'] || keys['arrowright']) ix += 1;
      if (keys['w'] || keys['arrowup']) iy -= 1;
      if (keys['s'] || keys['arrowdown']) iy += 1;
      const len = Math.hypot(ix, iy);
      if (len > 0) { ix /= len; iy /= len; }

      hero.stateTime += dt;
      hero.prevStateTime += dt;
      hero.blend = Math.min(1, hero.blend + dt / hero.blendDur);

      const curSample = sampleClipPose(hero.state, hero.stateTime);
      const prevSample = hero.blend < 1 ? sampleClipPose(hero.prevState, hero.prevStateTime) : null;
      currentPose = prevSample ? blendPoses(prevSample.pose, curSample.pose, hero.blend) : curSample.pose;

      if (hero.state === 'melee_combo') {
        if (curSample.progress >= 0.34 && curSample.progress <= 0.5) hero.x += hero.facing * 220 * dt;
        if (curSample.progress >= 0.42 && !hero.attackHitDone) {
          hero.attackHitDone = true;
          slashAlpha = 1;
          const strikeX = hero.x + hero.facing * 82;
          shake = 10;
          rings.push({ x: strikeX, y: hero.y + 4, r: 24, maxR: 130, alpha: 0.96 });
          addParticles(strikeX, hero.y - 24, 30, '#fef08a', '#f97316', 310);
          let hitAny = false;
          for (const en of enemies) {
            if (Math.hypot(en.x - strikeX, (en.y - hero.y) * 1.35) < 135) {
              hitAny = true;
              const crit = Math.random() < 0.38;
              const dmg = crit ? 48 + Math.floor(Math.random() * 14) : 28 + Math.floor(Math.random() * 10);
              en.hp -= dmg; en.flash = 0.16; en.vx = hero.facing * 340; en.vy = (en.y - hero.y) * 2.2;
              hero.combo++; hero.comboTimer = 3.2;
              document.getElementById('comboVal').textContent = String(hero.combo);
              dmgTexts.push({ x: en.x, y: en.y - 54, vy: -80, text: crit ? '-' + dmg + ' CRIT!' : '-' + dmg, color: crit ? '#fde047' : '#fb923c', life: 0.85 });
              addParticles(en.x, en.y - 24, 16, '#ef4444', '#fde047', 230);
            }
          }
          if (hitAny) hitStop = 0.048;
        }
        if (curSample.progress >= 0.96) setState(len > 0 ? 'run' : 'idle');
      } else if (hero.state === 'dash') {
        hero.x += hero.facing * hero.speed * 2.3 * dt;
        if (curSample.progress >= 0.92) setState(len > 0 ? 'run' : 'idle');
      } else {
        hero.x += ix * hero.speed * dt;
        hero.y += iy * hero.speed * 0.72 * dt;
        if (ix !== 0) hero.facing = ix > 0 ? 1 : -1;
        setState(len > 0 ? 'run' : 'idle');
      }

      hero.x = Math.max(85, Math.min(W - 85, hero.x));
      hero.y = Math.max(195, Math.min(H - 60, hero.y));
      document.getElementById('stateLbl').textContent = 'STATE: ' + hero.state + ' • blend=' + hero.blend.toFixed(2) + ' • 60 FPS';

      for (let i = enemies.length - 1; i >= 0; i--) {
        const en = enemies[i];
        en.wobble += dt * 4.2; en.flash = Math.max(0, en.flash - dt);
        en.x += en.vx * dt; en.y += en.vy * dt;
        en.vx *= Math.pow(0.04, dt); en.vy *= Math.pow(0.04, dt);
        const dx = hero.x - en.x, dy = hero.y - en.y, dist = Math.hypot(dx, dy);
        if (dist > 78 && en.flash <= 0) { en.x += (dx / dist) * 56 * dt; en.y += (dy / dist) * 40 * dt; }
        en.x = Math.max(70, Math.min(W - 70, en.x)); en.y = Math.max(195, Math.min(H - 60, en.y));
        if (en.hp <= 0) {
          addParticles(en.x, en.y - 20, 26, '#a855f7', '#fde047', 260);
          enemies.splice(i, 1); hero.kills++;
          document.getElementById('killVal').textContent = String(hero.kills);
          setTimeout(spawnEnemy, 900);
        }
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; p.life -= dt;
        if (p.life <= 0) particles.splice(i, 1);
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]; r.r += (r.maxR - r.r) * Math.min(1, dt * 11); r.alpha -= dt * 2.6;
        if (r.alpha <= 0) rings.splice(i, 1);
      }
      for (let i = dmgTexts.length - 1; i >= 0; i--) {
        const d = dmgTexts[i]; d.y += d.vy * dt; d.vy *= 0.94; d.life -= dt;
        if (d.life <= 0) dmgTexts.splice(i, 1);
      }
    }

    function drawRigNode(nid) {
      const n = RIG.nodes[nid];
      if (!n) return;
      const ov = currentPose[nid];
      const x = ov && ov.x !== undefined ? ov.x : n.x;
      const y = ov && ov.y !== undefined ? ov.y : n.y;
      const rot = ov && ov.rotation !== undefined ? ov.rotation : n.rotation;
      const sx = ov && ov.scaleX !== undefined ? ov.scaleX : n.scaleX;
      const sy = ov && ov.scaleY !== undefined ? ov.scaleY : n.scaleY;

      const px = n.width * n.pivotX;
      const py = n.height * n.pivotY;
      ctx.save();
      ctx.translate(x + px, y + py);
      if (rot) ctx.rotate((rot * Math.PI) / 180);
      if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
      ctx.translate(-px, -py);

      const img = images[nid];
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, 0, 0, n.width, n.height);
      }
      for (const cid of n.childIds) drawRigNode(cid);
      ctx.restore();
    }

    function drawHero() {
      ctx.fillStyle = 'rgba(0,0,0,0.58)';
      ctx.beginPath(); ctx.ellipse(hero.x, hero.y + 4, 56, 18, 0, 0, Math.PI * 2); ctx.fill();

      const scale = 215 / Math.max(100, RIG.rootH);
      ctx.save();
      ctx.translate(hero.x, hero.y + 8);
      ctx.scale(hero.facing * scale, scale);
      ctx.translate(-RIG.rootW * 0.5, -RIG.rootH);
      drawRigNode(RIG.rootId);
      ctx.restore();

      if (slashAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = slashAlpha;
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(hero.x, hero.y - 80);
        ctx.scale(hero.facing, 1);
        const g = ctx.createLinearGradient(0, -80, 120, 70);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#fde047'); g.addColorStop(0.75, '#f97316'); g.addColorStop(1, 'rgba(220,38,38,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(10, -85);
        ctx.quadraticCurveTo(145, -45, 115, 78);
        ctx.quadraticCurveTo(95, -20, 10, -85);
        ctx.fill();
        ctx.restore();
      }
    }

    function drawEnemy(en) {
      const bob = Math.sin(en.wobble) * 3;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath(); ctx.ellipse(en.x, en.y + 4, 28, 11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(en.x, en.y - 26 + bob);
      const grad = ctx.createRadialGradient(-8, -10, 4, 0, 0, 32);
      if (en.flash > 0) { grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#fde047'); }
      else { grad.addColorStop(0, '#a855f7'); grad.addColorStop(0.55, '#581c87'); grad.addColorStop(1, '#1e1b4b'); }
      ctx.fillStyle = grad; ctx.strokeStyle = en.flash > 0 ? '#ffffff' : '#c084fc'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(0, 0, 26, 30, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath(); ctx.ellipse(-8, -4, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(8, -4, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(15,23,42,0.85)'; ctx.fillRect(-26, -44, 52, 7);
      ctx.fillStyle = '#ef4444'; ctx.fillRect(-25, -43, 50 * Math.max(0, en.hp / en.maxHp), 5);
      ctx.restore();
    }

    function render() {
      ctx.save();
      if (shake > 0.2) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      const bg = ctx.createRadialGradient(W * 0.5, H * 0.42, 40, W * 0.5, H * 0.5, W * 0.65);
      bg.addColorStop(0, '#1f253a'); bg.addColorStop(0.58, '#111524'); bg.addColorStop(1, '#070910');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)'; ctx.lineWidth = 3; ctx.setLineDash([16, 10]);
      ctx.beginPath(); ctx.ellipse(W * 0.5, H * 0.6, 330, 125, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);

      for (const r of rings) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(253,224,71,' + Math.max(0, r.alpha) + ')'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.36, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
      const drawables = [{ y: hero.y, draw: drawHero }, ...enemies.map((e) => ({ y: e.y, draw: () => drawEnemy(e) }))].sort((a, b) => a.y - b.y);
      for (const d of drawables) d.draw();

      for (const p of particles) {
        ctx.save(); ctx.globalAlpha = Math.max(0, p.life / p.maxLife); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      for (const d of dmgTexts) {
        ctx.save(); ctx.globalAlpha = Math.min(1, d.life * 2); ctx.font = '900 18px "Segoe UI", sans-serif';
        ctx.textAlign = 'center'; ctx.strokeStyle = '#020617'; ctx.lineWidth = 4;
        ctx.strokeText(d.text, d.x, d.y); ctx.fillStyle = d.color; ctx.fillText(d.text, d.x, d.y); ctx.restore();
      }
      ctx.restore();
    }

    function loop(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      update(dt); render(); requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  </script>
</body>
</html>`;

  return { html, nodeCount: Object.keys(nodesMap).length, clipNames: Object.keys(clips) };
}
