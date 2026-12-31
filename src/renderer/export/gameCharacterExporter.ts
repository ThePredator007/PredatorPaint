import { PredatorProject, SceneNode, SpriteAnimationClip } from '@shared/types/scene';
import { buildUnityCharacter, unityCharacterImporter, UNITY_GLOW_SHADER_FILE, unityGlowShader } from './unityCharacterImporter';
import { unityEffectClass, unityEffectScript, unitySkillClass, unitySkillImporter, unitySkillScript } from './unityVfxRuntime';
import { vfxUnit } from '../engine/paintedVfx';
import { buildVfx3d, ParticleChoice } from '../engine/vfx3d';
import { feelOf, safeFile } from './unityCharacterImporter';
import { UNITY_GLOW_3D_SHADER_FILE, unityFacingClass, unityFacingScript, unityGlow3dShader } from './unityVfx3d';

export interface GameExportFile {
  filename: string;
  content?: string;
  base64DataUrl?: string;
}

/**
 * Generates a self-contained, zero-dependency 60 FPS playable 2.5D Dungeon Arena HTML file
 * directly driven by a SceneNode's `spriteClips` (variable per-frame durations, squash/stretch,
 * motion ghost trails, and `footstep`/`hit` animation events!).
 */
export function buildPlayablePreviewHtml(
  node: SceneNode,
  project: PredatorProject,
  opts: { title?: string; heroName?: string } = {}
): { html: string; clipNames: string[]; totalFrames: number } {
  const clipSet = node.spriteClips;
  if (!clipSet || Object.keys(clipSet.clips).length === 0) {
    throw new Error(`Node "${node.id}" has no spriteClips to export as playable preview.`);
  }

  const serializedClips: Record<string, any> = {};
  let totalFrames = 0;

  for (const [clipName, clip] of Object.entries(clipSet.clips)) {
    const resolvedFrames = clip.frames.map((fr) => {
      const dataUrl = project.assets?.[fr.assetId]?.dataUrl || fr.assetId;
      totalFrames++;
      return {
        src: dataUrl,
        durationFrames: Math.max(1, fr.durationFrames || 1),
        offsetX: fr.offsetX ?? 0,
        offsetY: fr.offsetY ?? 0,
        scaleX: fr.scaleX ?? 1,
        scaleY: fr.scaleY ?? 1,
        events: fr.events ?? [],
      };
    });
    serializedClips[clipName] = {
      name: clip.name || clipName,
      fps: clip.fps || 24,
      loop: clip.loop !== false,
      ghostTrail: clip.ghostTrail ?? clipSet.ghostTrail ?? null,
      frames: resolvedFrames,
    };
  }

  // Characters drawn from 3D have true proportions and a foot point; older clips are shown in a square.
  const ppu = clipSet.pixelsPerUnit;
  const zoom = ppu ? (ppu >= 180 && ppu <= 300 ? 1 : 224 / ppu) : 1;
  const art = ppu
    ? { w: node.width * zoom, h: node.height * zoom, px: (node.pivotX ?? 0.5) * node.width * zoom, py: (node.pivotY ?? 0.5) * node.height * zoom }
    : { w: 235, h: 235, px: 117.5, py: 229 };

  const title = opts.title ?? `${node.name || 'Hero'} — PredatorPaint v4.6 Playable 2.5D Arena`;
  const heroLabel = (opts.heroName ?? node.name ?? 'HERO').toUpperCase();
  const clipsJson = JSON.stringify(serializedClips);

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
      box-shadow: 0 24px 80px rgba(0,0,0,0.75), 0 0 40px rgba(249,115,22,0.18);
    }
    canvas { display: block; background: #0b0e18; cursor: crosshair; }
    .hud-top {
      position: absolute; top: 14px; left: 16px; right: 16px;
      display: flex; justify-content: space-between; align-items: flex-start; pointer-events: none;
    }
    .hero-card {
      background: rgba(11, 15, 28, 0.88); border: 1px solid rgba(245, 158, 11, 0.55);
      border-radius: 10px; padding: 10px 14px; min-width: 260px;
    }
    .hero-name { font-weight: 800; font-size: 13px; letter-spacing: 0.08em; color: #fbbf24; margin-bottom: 6px; }
    .bar-bg { height: 10px; background: #1e293b; border-radius: 6px; overflow: hidden; margin-bottom: 5px; }
    .hp-fill { height: 100%; width: 100%; background: linear-gradient(90deg, #dc2626, #f97316); }
    .rage-fill { height: 100%; width: 35%; background: linear-gradient(90deg, #f59e0b, #fef08a); transition: width 0.12s; }
    .clip-pill { font-size: 11px; color: #38bdf8; margin-top: 4px; font-weight: 700; }
    .combo-box {
      background: rgba(11, 15, 28, 0.88); border: 1px solid rgba(56, 189, 248, 0.45);
      border-radius: 10px; padding: 8px 14px; text-align: right;
    }
    .combo-num { font-size: 24px; font-weight: 900; color: #38bdf8; line-height: 1; }
    .combo-lbl { font-size: 11px; color: #94a3b8; letter-spacing: 0.08em; }
    .controls {
      position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%);
      background: rgba(9, 12, 22, 0.86); border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 999px; padding: 6px 18px; font-size: 12px; color: #cbd5e1; pointer-events: none; white-space: nowrap;
    }
    kbd { background: #1e293b; border: 1px solid #475569; border-radius: 4px; padding: 1px 6px; color: #fde047; font-weight: 700; margin: 0 2px; }
  </style>
</head>
<body>
  <div class="wrap">
    <canvas id="game" width="1024" height="620"></canvas>
    <div class="hud-top">
      <div class="hero-card">
        <div class="hero-name">${heroLabel.replace(/</g, '&lt;')} • v4.6 GAME-FEEL ENGINE</div>
        <div class="bar-bg"><div class="hp-fill"></div></div>
        <div class="bar-bg" style="height:6px;margin:0"><div class="rage-fill" id="rageBar"></div></div>
        <div class="clip-pill" id="clipBadge">CLIP: idle (foot-locked • ghost trail)</div>
      </div>
      <div class="combo-box">
        <div class="combo-num" id="comboVal">0</div>
        <div class="combo-lbl">COMBO • KILLS: <span id="killVal">0</span></div>
      </div>
    </div>
    <div class="controls">
      <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Koş &nbsp;•&nbsp;
      <kbd>SPACE</kbd> / <kbd>Sol Tık</kbd> Saldırı (Hit-Stop + Ghost Trail) &nbsp;•&nbsp;
      <kbd>SHIFT</kbd> Dash
    </div>
  </div>
  <script>
    const CLIPS = ${clipsJson};
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const ART = ${JSON.stringify(art)};

    // Preload all clip frame images
    for (const clip of Object.values(CLIPS)) {
      for (const fr of clip.frames) {
        const img = new Image();
        img.src = fr.src;
        fr.img = img;
      }
    }

    const keys = {};
    const clipNames = Object.keys(CLIPS);
    // Clips named run_S, run_SE, ... turn with the character; others are mirrored left and right.
    const DIRS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
    const turns = clipNames.some((n) => /_(S|SE|E|NE|N|NW|W|SW)$/.test(n));
    const nearest = (base) => {
      const at = DIRS.indexOf(hero.dir);
      for (const d of [0, 1, -1, 2, -2, 3, -3, 4]) { const n = base + '_' + DIRS[(at + d + 8) % 8]; if (CLIPS[n]) return n; }
    };
    const pick = (bases, other) => {
      for (const b of bases) { const n = turns ? nearest(b) : (CLIPS[b] && b); if (n) return n; }
      return other;
    };
    const runClip = () => pick(['run', 'walk'], clipNames[0]);
    const atkClip = () => pick(['attack', 'combo', 'slash', 'heavy', 'thrust', 'shoot', 'cast', 'bite'], clipNames[1] || clipNames[0]);
    const idleClip = () => pick(['idle', 'combat-idle'], atkClip());
    const face = (dx, dy) => {
      if (dx) hero.facing = dx > 0 ? 1 : -1;
      if (!turns) { hero.ax = hero.facing; hero.ay = 0; return; }
      const len = Math.hypot(dx, dy) || 1;
      hero.ax = dx / len; hero.ay = dy / len;
      hero.dir = DIRS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8];
    };

    const hero = {
      x: W * 0.42, y: H * 0.56, speed: 295, facing: 1,
      state: 'idle', clipName: '', frameIdx: 0, frameTimer: 0, dir: turns ? 'SE' : 'E', ax: 1, ay: 0,
      firedEventFrame: -1, dashTimer: 0, dashCooldown: 0,
      combo: 0, comboTimer: 0, kills: 0, rage: 35,
      trail: [],
    };

    hero.clipName = idleClip();

    let hitStop = 0, shake = 0, timeSec = 0;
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
        particles.push({
          x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 45,
          life: 0.25 + Math.random() * 0.35, maxLife: 0.6,
          size: 3 + Math.random() * 5, color: Math.random() < 0.5 ? c1 : c2,
        });
      }
    }

    function pushTrail(img, x, y, facing, sx, sy, tint, alpha) {
      if (!img || !img.complete) return;
      hero.trail.push({ img, x, y, facing, sx, sy, tint, alpha, life: 0.16, maxLife: 0.16 });
      if (hero.trail.length > 6) hero.trail.shift();
    }

    function triggerClipEvent(ev) {
      if (ev.type === 'footstep') {
        addParticles(hero.x - hero.facing * 16, hero.y + 5, 5, '#94a3b8', '#475569', 80);
      } else if (ev.type === 'hit') {
        const strikeX = hero.x + hero.ax * 82, strikeY = hero.y + hero.ay * 62;
        shake = 10;
        rings.push({ x: strikeX, y: strikeY + 4, r: 24, maxR: 130, alpha: 0.96 });
        addParticles(strikeX, strikeY - 14, 30, '#fef08a', '#f97316', 310);
        let hitAny = false;
        for (const en of enemies) {
          if (Math.hypot(en.x - strikeX, (en.y - strikeY) * 1.35) < 130) {
            hitAny = true;
            const crit = Math.random() < 0.38;
            const dmg = crit ? 48 + Math.floor(Math.random() * 14) : 28 + Math.floor(Math.random() * 10);
            en.hp -= dmg; en.flash = 0.16; en.vx = hero.ax * 340; en.vy = (en.y - hero.y) * 2.2;
            hero.combo++; hero.comboTimer = 3.2; hero.rage = Math.min(100, hero.rage + 15);
            document.getElementById('comboVal').textContent = String(hero.combo);
            document.getElementById('rageBar').style.width = hero.rage + '%';
            dmgTexts.push({ x: en.x, y: en.y - 54, vy: -80, text: crit ? '-' + dmg + ' CRIT!' : '-' + dmg, color: crit ? '#fde047' : '#fb923c', life: 0.85 });
            addParticles(en.x, en.y - 24, 16, '#ef4444', '#fde047', 230);
          }
        }
        if (hitAny) hitStop = 0.05;
      }
    }

    function startAttack() {
      if (hero.state === 'attack') return;
      hero.state = 'attack';
      hero.clipName = atkClip();
      hero.frameIdx = 0;
      hero.frameTimer = 0;
      hero.firedEventFrame = -1;
    }

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      keys[k] = true;
      if (k === ' ' || k === 'j') { e.preventDefault(); startAttack(); }
      if (k === 'shift' && hero.dashCooldown <= 0 && hero.state !== 'attack') {
        hero.dashTimer = 0.14; hero.dashCooldown = 0.65;
        addParticles(hero.x, hero.y, 14, '#38bdf8', '#94a3b8', 150);
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
    canvas.addEventListener('mousedown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = (e.clientX - rect.left) * (W / rect.width);
      const my = (e.clientY - rect.top) * (H / rect.height);
      if (hero.state !== 'attack') face(mx - hero.x || 1, my - hero.y + 60);
      startAttack();
    });

    let last = performance.now();
    function update(dt) {
      timeSec += dt;
      if (hitStop > 0) { hitStop -= dt; shake = Math.max(0, shake - dt * 26); return; }
      shake = Math.max(0, shake - dt * 36);
      hero.dashCooldown = Math.max(0, hero.dashCooldown - dt);
      if (hero.comboTimer > 0) {
        hero.comboTimer -= dt;
        if (hero.comboTimer <= 0) { hero.combo = 0; document.getElementById('comboVal').textContent = '0'; }
      }

      let ix = 0, iy = 0;
      if (keys['a'] || keys['arrowleft']) ix -= 1;
      if (keys['d'] || keys['arrowright']) ix += 1;
      if (keys['w'] || keys['arrowup']) iy -= 1;
      if (keys['s'] || keys['arrowdown']) iy += 1;
      const len = Math.hypot(ix, iy);
      if (len > 0) { ix /= len; iy /= len; }

      const clip = CLIPS[hero.clipName] || CLIPS[clipNames[0]];
      const curFr = clip.frames[hero.frameIdx] || clip.frames[0];

      // Fire frame animation events once per frame entry
      if (hero.firedEventFrame !== hero.frameIdx) {
        hero.firedEventFrame = hero.frameIdx;
        if (curFr.events) for (const ev of curFr.events) triggerClipEvent(ev);
        if (clip.ghostTrail && clip.ghostTrail.enabled && (hero.state === 'attack' || hero.dashTimer > 0)) {
          pushTrail(curFr.img, hero.x, hero.y, hero.facing, curFr.scaleX, curFr.scaleY, clip.ghostTrail.tintColor || '#f97316', clip.ghostTrail.opacity || 0.42);
        }
      }

      const frameDurSec = (curFr.durationFrames || 1) / Math.max(1, clip.fps || 24);

      if (hero.state === 'attack') {
        if (hero.frameIdx === 2 || hero.frameIdx === 3) { hero.x += hero.ax * 240 * dt; hero.y += hero.ay * 170 * dt; }
        hero.frameTimer += dt;
        if (hero.frameTimer >= frameDurSec) {
          hero.frameTimer = 0;
          hero.frameIdx++;
          if (hero.frameIdx >= clip.frames.length) {
            hero.state = len > 0 ? 'run' : 'idle';
            hero.clipName = len > 0 ? runClip() : idleClip();
            hero.frameIdx = 0;
            hero.firedEventFrame = -1;
          }
        }
      } else {
        const dashMult = hero.dashTimer > 0 ? 2.7 : 1;
        if (hero.dashTimer > 0) {
          hero.dashTimer -= dt;
          pushTrail(curFr.img, hero.x, hero.y, hero.facing, 1.08, 0.94, '#38bdf8', 0.36);
        }
        hero.x += ix * hero.speed * dashMult * dt;
        hero.y += iy * hero.speed * 0.72 * dashMult * dt;
        if (len > 0 && (turns || ix !== 0)) face(ix, iy);

        if (len > 0) {
          if (hero.state !== 'run') {
            hero.state = 'run'; hero.frameIdx = 0; hero.frameTimer = 0; hero.firedEventFrame = -1;
          }
          hero.clipName = runClip();
          hero.frameTimer += dt;
          if (hero.frameTimer >= frameDurSec) {
            hero.frameTimer = 0;
            hero.frameIdx = (hero.frameIdx + 1) % CLIPS[hero.clipName].frames.length;
          }
        } else {
          if (hero.state !== 'idle') { hero.state = 'idle'; hero.frameIdx = 0; hero.frameTimer = 0; }
          hero.clipName = idleClip();
          hero.firedEventFrame = hero.frameIdx;
          if (turns) {
            hero.frameTimer += dt;
            if (hero.frameTimer >= frameDurSec) { hero.frameTimer = 0; hero.frameIdx = (hero.frameIdx + 1) % CLIPS[hero.clipName].frames.length; hero.firedEventFrame = hero.frameIdx; }
          } else hero.frameIdx = 0;
        }
      }

      hero.x = Math.max(85, Math.min(W - 85, hero.x));
      hero.y = Math.max(195, Math.min(H - 60, hero.y));
      document.getElementById('clipBadge').textContent = 'CLIP: ' + hero.clipName + ' • F#' + hero.frameIdx + ' (foot-locked • ghost trail)';

      for (let i = hero.trail.length - 1; i >= 0; i--) {
        hero.trail[i].life -= dt;
        if (hero.trail[i].life <= 0) hero.trail.splice(i, 1);
      }

      for (let i = enemies.length - 1; i >= 0; i--) {
        const en = enemies[i];
        en.wobble += dt * 4.2; en.flash = Math.max(0, en.flash - dt);
        en.x += en.vx * dt; en.y += en.vy * dt;
        en.vx *= Math.pow(0.04, dt); en.vy *= Math.pow(0.04, dt);
        const dx = hero.x - en.x, dy = hero.y - en.y, dist = Math.hypot(dx, dy);
        if (dist > 78 && en.flash <= 0) { en.x += (dx / dist) * 58 * dt; en.y += (dy / dist) * 42 * dt; }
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

    const tintCanvas = document.createElement('canvas');
    tintCanvas.width = Math.ceil(ART.w); tintCanvas.height = Math.ceil(ART.h);
    const tctx = tintCanvas.getContext('2d');

    function drawHero() {
      ctx.fillStyle = 'rgba(0,0,0,0.58)';
      ctx.beginPath(); ctx.ellipse(hero.x, hero.y + 4, 54, 18, 0, 0, Math.PI * 2); ctx.fill();

      // Ghost afterimage trail
      for (const g of hero.trail) {
        tctx.clearRect(0, 0, ART.w, ART.h);
        tctx.globalCompositeOperation = 'source-over';
        tctx.drawImage(g.img, 0, 0, ART.w, ART.h);
        tctx.globalCompositeOperation = 'source-in';
        tctx.fillStyle = g.tint;
        tctx.fillRect(0, 0, ART.w, ART.h);
        ctx.save();
        ctx.globalAlpha = g.alpha * (g.life / g.maxLife);
        ctx.globalCompositeOperation = 'screen';
        ctx.translate(g.x, g.y + 12);
        ctx.scale((turns ? 1 : g.facing) * g.sx, g.sy);
        ctx.drawImage(tintCanvas, -ART.px, -ART.py, ART.w, ART.h);
        ctx.restore();
      }

      const clip = CLIPS[hero.clipName] || CLIPS[clipNames[0]];
      const fr = clip.frames[hero.frameIdx] || clip.frames[0];
      if (!fr || !fr.img || !fr.img.complete) return;
      const breath = hero.state === 'idle' && !turns ? Math.sin(timeSec * 3.8) * 0.02 : 0;
      ctx.save();
      ctx.translate(hero.x + (fr.offsetX || 0), hero.y + 12 + (fr.offsetY || 0));
      ctx.scale((turns ? 1 : hero.facing) * (fr.scaleX || 1) * (1 - breath * 0.5), (fr.scaleY || 1) * (1 + breath));
      ctx.drawImage(fr.img, -ART.px, -ART.py, ART.w, ART.h);
      ctx.restore();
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
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)'; ctx.lineWidth = 3; ctx.setLineDash([16, 10]);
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

  return { html, clipNames: Object.keys(serializedClips), totalFrames };
}

/**
 * Exports a multi-clip game character bundle: per-clip frame PNGs, `character_clips.json`
 * (with variable frame timings, squash/stretch, ghostTrail, and AnimationEvents),
 * plus a Unity 6 importer that makes a prefab with animator, clips, events and attached effects.
 */
export function buildGameCharacterBundle(
  node: SceneNode,
  project: PredatorProject,
  /** source: the character in the project, when node is a copy with its items drawn in */
  opts: { includeUnityImporter?: boolean; includePlayableHtml?: boolean; source?: SceneNode } = {}
): { files: GameExportFile[]; clipCount: number; frameCount: number; effects: string[] } {
  const clipSet = node.spriteClips;
  if (!clipSet || Object.keys(clipSet.clips).length === 0) {
    throw new Error(`Node "${node.id}" has no spriteClips to export.`);
  }

  const files: GameExportFile[] = [];
  const manifestClips: Record<string, any> = {};
  let frameCount = 0;
  let effects: string[] = [];

  for (const [clipName, clip] of Object.entries(clipSet.clips) as Array<[string, SpriteAnimationClip]>) {
    const safeClip = clipName.replace(/[^a-zA-Z0-9_-]/g, '_');
    const frameEntries: any[] = [];
    for (let i = 0; i < clip.frames.length; i++) {
      const fr = clip.frames[i];
      const fname = `sprites/${safeClip}_${String(i).padStart(2, '0')}.png`;
      const dataUrl = project.assets?.[fr.assetId]?.dataUrl || fr.assetId;
      if (dataUrl.startsWith('data:')) {
        files.push({ filename: fname, base64DataUrl: dataUrl });
      }
      frameEntries.push({
        file: fname,
        durationFrames: Math.max(1, fr.durationFrames || 1),
        offsetX: fr.offsetX ?? 0,
        offsetY: fr.offsetY ?? 0,
        scaleX: fr.scaleX ?? 1,
        scaleY: fr.scaleY ?? 1,
        events: fr.events ?? [],
      });
      frameCount++;
    }
    manifestClips[clipName] = {
      fps: clip.fps || 24,
      loop: clip.loop !== false,
      ghostTrail: clip.ghostTrail ?? clipSet.ghostTrail ?? null,
      frames: frameEntries,
    };
  }

  files.push({
    filename: 'character_clips.json',
    content: JSON.stringify(
      {
        generator: 'PredatorPaint v4.6 Game-Feel Character Exporter',
        nodeId: node.id,
        name: node.name,
        width: node.width,
        height: node.height,
        activeClip: clipSet.activeClip,
        clips: manifestClips,
      },
      null,
      2
    ),
  });

  if (opts.includePlayableHtml !== false) {
    const preview = buildPlayablePreviewHtml(node, project);
    files.push({ filename: 'playable_preview.html', content: preview.html });
  }

  if (opts.includeUnityImporter !== false) {
    const safeName = (node.name || node.id).replace(/[^a-zA-Z0-9_]/g, '_') || 'PredatorHero';
    const className = `PredatorGameCharacterImporter_${safeName}`;
    const { character, pictures } = buildUnityCharacter(node, opts.source ?? node, project);
    for (const p of pictures) {
      const url = project.assets?.[p.assetId]?.dataUrl;
      if (url?.startsWith('data:')) files.push({ filename: p.filename, base64DataUrl: url });
    }
    files.push({ filename: 'unity_character.json', content: JSON.stringify(character) });
    files.push({ filename: `Editor/${className}.cs`, content: unityCharacterImporter(className, safeName, character.effect || character.feels.length > 0) });
    if (character.effect || character.feels.length) files.push({ filename: `Runtime/${unityEffectClass(safeName)}.cs`, content: unityEffectScript(safeName) });
    if (character.glow || character.layers.some((l) => l.glow)) files.push({ filename: UNITY_GLOW_SHADER_FILE, content: unityGlowShader(safeName) });
    effects = character.layers.map((l) => l.name);
  }

  return {
    files,
    clipCount: Object.keys(manifestClips).length,
    frameCount,
    effects,
  };
}

const labelOf = (node: SceneNode) => (node.name || node.id).replace(/[^a-zA-Z0-9_]/g, '_');

export interface Vfx3dOptions {
  /** Height of a character in the 3D game, in units (meters) */
  height?: number;
  particles?: ParticleChoice;
  toPng: (picture: { width: number; height: number; data: Uint8ClampedArray }) => string;
}

/** A painted effect for 3D games: drawn again from the sides a 3D scene needs, one Unity prefab. */
export function buildVfx3dBundle(node: SceneNode, opts: Vfx3dOptions) {
  const recipe = node.spriteClips?.paintedVfx;
  if (!recipe?.layers) throw new Error(`"${node.name || node.id}" is no painted effect. space "3d" is for effects from create_painted_vfx and create_vfx_skill.`);
  const size = opts.height ?? 1.8;
  const { cards, particles, warnings } = buildVfx3d(recipe, opts.particles);
  if (!cards.length && !particles.length) throw new Error('The effect is empty: no layer draws anything.');
  const label = labelOf(node);
  const files: GameExportFile[] = [];
  const m = (v: number) => Math.round(v * size * 1e4) / 1e4;
  const length = Math.round((recipe.frames / recipe.fps) * 1e5) / 1e5;
  let pictures = 0;
  const layers = cards.map((c) => {
    const folder = `effects/${safeFile(c.name)}`;
    c.frames.forEach((data, i) => {
      if (!data) return;
      files.push({ filename: `${folder}/${String(i).padStart(2, '0')}.png`, base64DataUrl: opts.toPng({ width: c.width, height: c.height, data }) });
      pictures++;
    });
    return {
      name: safeFile(c.name), folder, mode: c.mode, lean: c.lean, tilt: c.tilt, x: m(c.x), y: m(c.y), z: m(c.z), order: c.order, glow: c.glow,
      pixelsPerUnit: Math.round((c.unit / size) * 1e3) / 1e3, pivotX: c.pivot.x / c.width, pivotY: 1 - c.pivot.y / c.height,
    };
  });
  const tracks = cards.map((c, k) => ({ layer: layers[k].name, keys: c.frames.map((f, i) => ({ time: Math.round((i / recipe.fps) * 1e5) / 1e5, sprite: f ? `${layers[k].folder}/${String(i).padStart(2, '0')}.png` : '' })) }));
  const feels = feelOf('effect', recipe);
  const data = {
    name: node.name || node.id, pixelsPerUnit: 100, pivotX: 0.5, pivotY: 0.5, glow: 0, effect: true, endAfter: recipe.loop ? 0 : length, feels, layers,
    clips: [{
      name: 'effect', motion: 'effect', direction: '', dirX: 0, dirY: 0, fps: recipe.fps, loop: recipe.loop, stay: true, length, moveSpeed: 0, tracks, shape: [],
      events: recipe.feel ? [{ time: Math.min(recipe.feel.at * length, Math.max(0, length - 1 / 60)), name: 'feel', value: 'effect' }] : [],
    }],
    particles: particles.map((p) => {
      const name = safeFile(p.name);
      const picture = `particles/${name}.png`;
      files.push({ filename: picture, base64DataUrl: opts.toPng(p.picture) });
      const c = parseInt(p.color.slice(1), 16);
      return {
        name, picture, shape: p.shape, growth: p.growth, order: p.order, count: p.count, loop: p.loop, rim: p.rim, stretch: p.stretch, glow: p.glow,
        delay: p.delay, duration: p.duration, life: p.life, opacity: p.opacity,
        sizeMin: m(p.sizeMin), sizeMax: m(p.sizeMax), radius: m(p.radius), outward: m(p.out), upMin: m(p.upMin), upMax: m(p.upMax), ahead: m(p.ahead), gravity: m(p.gravity), trail: m(p.trail),
        x: m(p.x), y: m(p.y), z: m(p.z), r: (c >> 16) / 255, g: ((c >> 8) & 255) / 255, b: (c & 255) / 255,
      };
    }),
  };
  const className = `PredatorGameCharacterImporter_${label}`;
  files.push(
    { filename: 'unity_character.json', content: JSON.stringify(data) },
    { filename: `Editor/${className}.cs`, content: unityCharacterImporter(className, label, true, true) },
    { filename: `Runtime/${unityEffectClass(label)}.cs`, content: unityEffectScript(label) },
    { filename: `Runtime/${unityFacingClass(label)}.cs`, content: unityFacingScript(label) },
    { filename: UNITY_GLOW_3D_SHADER_FILE, content: unityGlow3dShader(label) },
  );
  return { files, clipCount: 1, frameCount: pictures, parts: [...cards.map((c) => `${c.name}: ${c.mode} card (${c.layers.join(', ')})`), ...particles.map((p) => `${p.name}: particles`)], warnings };
}

/** The effects of a skill made by create_vfx_skill, in the order they play. */
export function skillStages(group: SceneNode | undefined, project: PredatorProject): SceneNode[] {
  return (group?.childIds ?? []).map((id) => project.nodes[id]).filter((n) => n?.spriteClips?.paintedVfx?.skill);
}

/** Every effect in a folder of its own, and one Unity prefab that plays them one after the other. */
export function buildVfxSkillBundle(group: SceneNode, project: PredatorProject, opts: { includeUnityImporter?: boolean; threeD?: Vfx3dOptions } = {}) {
  const stages = skillStages(group, project);
  if (!stages.length) throw new Error(`"${group.name}" is not a skill made by create_vfx_skill.`);
  const files: GameExportFile[] = [];
  let frameCount = 0;
  let clipCount = 0;
  const found = new Map<string, SceneNode>();
  for (const node of stages) {
    const { stage } = node.spriteClips!.paintedVfx!.skill!;
    if (found.has(stage)) throw new Error(`The skill has two effects for "${stage}": "${found.get(stage)!.name}" and "${node.name}". Remove one of them.`);
    found.set(stage, node);
    const bundle = opts.threeD ? buildVfx3dBundle(node, opts.threeD) : buildGameCharacterBundle(node, project, { includeUnityImporter: opts.includeUnityImporter, includePlayableHtml: false });
    files.push(...bundle.files.map((f) => ({ ...f, filename: `${stage}/${f.filename}` })));
    frameCount += bundle.frameCount;
    clipCount += bundle.clipCount;
  }
  const labels = stages.map(labelOf);
  if (new Set(labels).size < labels.length) throw new Error('The effects of a skill need different names (letters and digits).');
  const recipe = (stage: string) => found.get(stage)?.spriteClips?.paintedVfx;
  const next = (stage: string) => recipe(stage)?.skill?.next ?? 0;
  const fly = recipe('travel');
  const data = {
    name: group.name || group.id,
    kind: stages[0].spriteClips!.paintedVfx!.skill!.kind,
    castNext: next('cast'),
    travelNext: next('travel'),
    impactNext: next('impact'),
    // Speeds are in character heights; pictures are gridSize pixels to a unit.
    speed: fly?.skill?.speed ? Math.round(fly.skill.speed * (opts.threeD ? (opts.threeD.height ?? 1.8) : vfxUnit(fly.gridSize, fly.elevation) / fly.gridSize) * 100) / 100 : 0,
    stages: stages.map((n) => ({ stage: n.spriteClips!.paintedVfx!.skill!.stage, name: n.name || n.id })),
  };
  files.push({ filename: 'unity_skill.json', content: JSON.stringify(data, null, 2) });
  if (opts.includeUnityImporter !== false) {
    const label = labelOf(group);
    files.push({ filename: `Runtime/${unitySkillClass(label)}.cs`, content: unitySkillScript(label, Boolean(opts.threeD)) });
    files.push({ filename: `Editor/PredatorSkillImporter_${label}.cs`, content: unitySkillImporter(label, stages.map((n) => ({ stage: n.spriteClips!.paintedVfx!.skill!.stage, label: labelOf(n) }))) });
  }
  return { files, clipCount, frameCount, effects: stages.map((n) => n.name) };
}
