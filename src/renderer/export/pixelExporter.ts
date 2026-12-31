import { PixelDirection, PixelSkeletonJoints, PixelSpriteData } from '@shared/types/scene';
import { decodePixelGridRle, pixelGridToRgba } from '../engine/pixelEngine';
import { encodeRgbaToFastPngBytes } from './fastPngEncoder';
import { FINAL_MOTIONS, UNITY_ANIMATOR, UNITY_DIRECTIONS } from './unityCharacterImporter';

export interface PixelFrameSockets {
  hand: { x: number; y: number; angleDeg: number; behindBody: boolean };
  offHand: { x: number; y: number };
  head: { x: number; y: number };
}

export interface PixelSpriteSheetExportOptions {
  layout?: 'by-direction' | 'by-animation';
  scale?: number; // integer 1..8 (default 1 = true 1:1 pixel art)
  padding?: number; // px between cells (default 0)
  animations?: string[]; // subset of clips, default all
  directions?: PixelDirection[]; // subset of directions, default all
  pixelsPerUnit?: number; // Unity PPU (default: requested grid width, ignoring canvas padding)
}

export interface PixelSheetFrameMeta {
  name: string;
  animation: string;
  direction: PixelDirection;
  frameIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  durationMs: number;
  sockets: PixelFrameSockets;
}

export interface PixelSpriteSheetExportBundle {
  sheetWidth: number;
  sheetHeight: number;
  cellWidth: number;
  cellHeight: number;
  scale: number;
  frameCount: number;
  pngDataUrl: string;
  pngBytes: Uint8Array;
  asepriteJson: string;
  unityImporterCs: string;
  frames: PixelSheetFrameMeta[];
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/**
 * Generates a 100% crisp nearest-neighbor PNG sprite sheet, Aseprite-compatible JSON metadata,
 * and a Unity 6 Editor importer (`PredatorPixelImporter.cs`) that automatically sets:
 *   - FilterMode.Point
 *   - TextureCompression.Uncompressed
 *   - SpriteImportMode.Multiple (exact grid rects)
 *   - PixelsPerUnit
 *   - Auto-generated `.anim` AnimationClips for every Animation + Direction!
 */
export function buildPixelSpriteSheetBundle(
  spriteName: string,
  pixelSprite: PixelSpriteData,
  opts?: PixelSpriteSheetExportOptions
): PixelSpriteSheetExportBundle {
  const safeBase = (spriteName || 'PixelCharacter').replace(/[^a-zA-Z0-9_-]/g, '_');
  const scale = Math.max(1, Math.min(8, Math.round(opts?.scale ?? 1)));
  const padding = Math.max(0, Math.min(16, Math.round(opts?.padding ?? 0)));
  const gw = pixelSprite.gridWidth;
  const gh = pixelSprite.gridHeight;
  const cellW = gw * scale;
  const cellH = gh * scale;

  const clipNames =
    opts?.animations && opts.animations.length > 0
      ? opts.animations.filter((n) => !!pixelSprite.animations[n])
      : Object.keys(pixelSprite.animations);

  const dirs =
    opts?.directions && opts.directions.length > 0
      ? opts.directions
      : pixelSprite.directions.length > 0
        ? pixelSprite.directions
        : (['S'] as PixelDirection[]);

  interface RowPlan {
    animation: string;
    direction: PixelDirection;
    fps: number;
    loop: boolean;
    rles: Array<{ rleBase64: string; durationMs: number; skeleton?: PixelSkeletonJoints }>;
  }

  const computeSockets = (
    sk: PixelSkeletonJoints | undefined,
    dir: PixelDirection
  ): PixelFrameSockets => {
    const behindBody = dir === 'N' || dir === 'NE' || dir === 'NW';
    if (sk) {
      const hx = (sk.grip ?? sk.rightHand)[0] * scale;
      const hy = (sk.grip ?? sk.rightHand)[1] * scale;
      const off = sk.offGrip ?? sk.leftHand;
      let angleDeg = 0;
      if (sk.weaponAngleDeg !== undefined) {
        // Normalized to -180..180
        angleDeg = Number((((((sk.weaponAngleDeg + 180) % 360) + 360) % 360) - 180).toFixed(1));
      } else if (sk.weaponTip) {
        angleDeg = Number(
          ((Math.atan2(sk.weaponTip[1] - sk.rightHand[1], sk.weaponTip[0] - sk.rightHand[0]) * 180) / Math.PI).toFixed(1)
        );
      }
      return {
        hand: { x: Number(hx.toFixed(1)), y: Number(hy.toFixed(1)), angleDeg, behindBody },
        offHand: { x: Number((off[0] * scale).toFixed(1)), y: Number((off[1] * scale).toFixed(1)) },
        head: { x: Number((sk.head[0] * scale).toFixed(1)), y: Number((sk.head[1] * scale).toFixed(1)) },
      };
    }
    return {
      hand: { x: Math.round(cellW * 0.65), y: Math.round(cellH * 0.58), angleDeg: -35, behindBody },
      offHand: { x: Math.round(cellW * 0.35), y: Math.round(cellH * 0.58) },
      head: { x: Math.round(cellW * 0.5), y: Math.round(cellH * 0.25) },
    };
  };

  const rows: RowPlan[] = [];
  for (const animName of clipNames) {
    const clip = pixelSprite.animations[animName];
    if (!clip) continue;
    for (const dir of dirs) {
      const fArr = clip.framesByDirection[dir];
      if (!fArr || fArr.length === 0) continue;
      rows.push({
        animation: animName,
        direction: dir,
        fps: Math.max(1, clip.fps || 8),
        loop: clip.loop,
        rles: fArr.map((f) => ({
          rleBase64: f.rleBase64,
          durationMs: f.durationMs ?? Math.round(1000 / Math.max(1, clip.fps || 8)),
          skeleton: f.skeleton,
        })),
      });
    }
  }

  const maxCols = Math.max(1, ...rows.map((r) => r.rles.length));
  const rowCount = Math.max(1, rows.length);
  const sheetW = maxCols * cellW + Math.max(0, maxCols - 1) * padding;
  const sheetH = rowCount * cellH + Math.max(0, rowCount - 1) * padding;
  const sheetRgba = new Uint8ClampedArray(sheetW * sheetH * 4);

  const framesMeta: PixelSheetFrameMeta[] = [];
  const aseFrames: Record<string, any> = {};
  const aseTags: Array<{ name: string; from: number; to: number; direction: string }> = [];

  let globalIdx = 0;
  rows.forEach((row, rIdx) => {
    const startIdx = globalIdx;
    row.rles.forEach((item, cIdx) => {
      const destX = cIdx * (cellW + padding);
      const destY = rIdx * (cellH + padding);
      const grid = decodePixelGridRle(item.rleBase64, gw, gh);
      const cellRgba = pixelGridToRgba(grid, gw, gh, pixelSprite.palette);

      // Nearest-neighbor integer blit
      for (let py = 0; py < gh; py++) {
        for (let px = 0; px < gw; px++) {
          const sp = (py * gw + px) * 4;
          const a = cellRgba[sp + 3];
          if (a === 0) continue;
          const rVal = cellRgba[sp];
          const gVal = cellRgba[sp + 1];
          const bVal = cellRgba[sp + 2];
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const dx = destX + px * scale + sx;
              const dy = destY + py * scale + sy;
              const dp = (dy * sheetW + dx) * 4;
              sheetRgba[dp] = rVal;
              sheetRgba[dp + 1] = gVal;
              sheetRgba[dp + 2] = bVal;
              sheetRgba[dp + 3] = a;
            }
          }
        }
      }

      const frameKey = `${safeBase}_${row.animation}_${row.direction}_${cIdx}`;
      const sockets = computeSockets(item.skeleton, row.direction);
      framesMeta.push({
        name: frameKey,
        animation: row.animation,
        direction: row.direction,
        frameIndex: cIdx,
        x: destX,
        y: destY,
        w: cellW,
        h: cellH,
        durationMs: item.durationMs,
        sockets,
      });

      aseFrames[frameKey] = {
        frame: { x: destX, y: destY, w: cellW, h: cellH },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: cellW, h: cellH },
        sourceSize: { w: cellW, h: cellH },
        duration: item.durationMs,
        sockets,
      };
      globalIdx++;
    });

    aseTags.push({
      name: `${row.animation}_${row.direction}`,
      from: startIdx,
      to: Math.max(startIdx, globalIdx - 1),
      direction: 'forward',
    });
  });

  const pngBytes = encodeRgbaToFastPngBytes(sheetRgba, sheetW, sheetH);
  const pngDataUrl = `data:image/png;base64,${uint8ToBase64(pngBytes)}`;

  const asepriteJson = JSON.stringify(
    {
      frames: aseFrames,
      meta: {
        app: 'PredatorPaint v4.0 Pixel Studio',
        version: '4.0.0',
        image: `${safeBase}_sheet.png`,
        format: 'RGBA8888',
        size: { w: sheetW, h: sheetH },
        scale: String(scale),
        perspective: pixelSprite.perspective,
        directions: dirs,
        palette: pixelSprite.palette,
        frameTags: aseTags,
      },
    },
    null,
    2
  );

  const ppu = Math.max(8, Math.round(opts?.pixelsPerUnit ?? (gw - (pixelSprite.canvasPad?.x ?? 0) * 2) * scale));
  const unityImporterCs = generateUnityPixelImporterCs(
    safeBase,
    sheetH,
    ppu,
    framesMeta,
    rows,
    (pixelSprite.canvasPad?.bottom ?? 0) / gh,
    pixelSprite.render3d
  );

  return {
    sheetWidth: sheetW,
    sheetHeight: sheetH,
    cellWidth: cellW,
    cellHeight: cellH,
    scale,
    frameCount: framesMeta.length,
    pngDataUrl,
    pngBytes,
    asepriteJson,
    unityImporterCs,
    frames: framesMeta,
  };
}

function generateUnityPixelImporterCs(
  safeBase: string,
  sheetHeight: number,
  ppu: number,
  frames: PixelSheetFrameMeta[],
  rows: Array<{ animation: string; direction: PixelDirection; fps: number; loop: boolean; rles: Array<{ durationMs: number }> }>,
  pivotY: number,
  render3d?: PixelSpriteData['render3d']
): string {
  // Padding below the character must not lift it off the ground, so the pivot stays at the inner grid's bottom.
  const pivot =
    pivotY > 0
      ? `alignment = (int)SpriteAlignment.Custom, pivot = new Vector2(0.5f, ${pivotY.toFixed(5)}f)`
      : 'alignment = (int)SpriteAlignment.BottomCenter, pivot = new Vector2(0.5f, 0f)';
  const spriteRectLines = frames
    .map((f) => {
      // Unity SpriteRect uses bottom-left origin!
      const unityY = sheetHeight - f.y - f.h;
      return `            new SpriteMetaData { name = "${f.name}", rect = new Rect(${f.x}, ${unityY}, ${f.w}, ${f.h}), ${pivot} },`;
    })
    .join('\n');

  // Only clips with uneven timing (freezes on hits) list the length of every frame.
  const lengths = (frames: Array<{ durationMs: number }>) =>
    new Set(frames.map((f) => f.durationMs)).size > 1 ? `, new[] { ${frames.map((f) => `${f.durationMs / 1000}f`).join(', ')} }` : '';

  const table = rows
    .map((r) => {
      const [x, y] = UNITY_DIRECTIONS[r.direction] ?? [0, 0];
      const timing = render3d?.timing?.[r.animation];
      const kind = (render3d?.job?.clips as Array<{ name: string; motion?: string }> | undefined)?.find((c) => c.name === r.animation)?.motion ?? r.animation;
      const hits = timing?.hitFrames ?? (timing?.hitFrame != null ? [timing.hitFrame] : []);
      return `            new Clip { name = "${r.animation}_${r.direction}", motion = "${r.animation}", dirX = ${x}f, dirY = ${y}f, loop = ${r.loop}, stay = ${!r.loop && FINAL_MOTIONS.includes(kind)}, hits = new int[] { ${hits.join(', ')} } },`;
    })
    .join('\n');

  const clipBlocks = rows
    .map((r) => {
      const matching = frames.filter((f) => f.animation === r.animation && f.direction === r.direction);
      const namesArr = matching.map((m) => `"${m.name}"`).join(', ');
      return `        made["${r.animation}_${r.direction}"] = CreatePixelClip(dirPath, "${safeBase}_${r.animation}_${r.direction}", spriteMap, new[] { ${namesArr} }, ${r.fps}f, ${r.loop ? 'true' : 'false'}${lengths(r.rles)});`;
    })
    .join('\n');

  return `// Auto-generated by PredatorPaint v4.0 Pixel Studio
// Copy the whole folder into Assets and click: PredatorPaint > Import Pixel Sprite > ${safeBase}
// Makes clips, an animator and a prefab: animator.SetFloat("DirX", 1); animator.SetFloat("DirY", 0); animator.Play("walk");
// Hit frames call OnHit(string motion) on scripts of the prefab. Importing again keeps what you added.
#if UNITY_EDITOR
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;

public static class PredatorPixelImporter_${safeBase.replace(/-/g, '_')}
{
    class Clip { public string name, motion; public float dirX, dirY; public bool loop, stay; public int[] hits; }

    [MenuItem("PredatorPaint/Import Pixel Sprite/${safeBase}")]
    public static void ImportPixelSprite()
    {
        string[] guids = AssetDatabase.FindAssets("${safeBase}_sheet t:Texture2D");
        if (guids.Length == 0)
        {
            Debug.LogError("[PredatorPaint] Could not find ${safeBase}_sheet.png in Assets.");
            return;
        }
        string texPath = AssetDatabase.GUIDToAssetPath(guids[0]);
        string dirPath = Path.GetDirectoryName(texPath).Replace("\\\\", "/");
        var importer = AssetImporter.GetAtPath(texPath) as TextureImporter;
        if (importer == null) return;

        importer.textureType = TextureImporterType.Sprite;
        importer.spriteImportMode = SpriteImportMode.Multiple;
        importer.filterMode = FilterMode.Point;
        importer.textureCompression = TextureImporterCompression.Uncompressed;
        importer.mipmapEnabled = false;
        importer.spritePixelsPerUnit = ${ppu};
        importer.alphaIsTransparency = true;
        importer.spritesheet = new SpriteMetaData[]
        {
${spriteRectLines}
        };
        importer.SaveAndReimport();

        var spriteMap = new Dictionary<string, Sprite>();
        foreach (var obj in AssetDatabase.LoadAllAssetsAtPath(texPath))
        {
            if (obj is Sprite sp) spriteMap[sp.name] = sp;
        }

        var clips = new[]
        {
${table}
        };
        var made = new Dictionary<string, AnimationClip>();
${clipBlocks}
        foreach (var k in clips)
        {
            var times = AnimationUtility.GetObjectReferenceCurve(made[k.name], SpriteOf).Select(f => f.time).ToArray();
            AnimationUtility.SetAnimationEvents(made[k.name], k.hits.Where(h => h < times.Length).Select(h => new AnimationEvent
                { time = times[h], functionName = "OnHit", stringParameter = k.motion, messageOptions = SendMessageOptions.DontRequireReceiver }).ToArray());
        }
        var animator = MakeAnimator(dirPath + "/${safeBase}.controller", clips, made);
        string prefab = dirPath + "/${safeBase}.prefab";
        if (!File.Exists(prefab))
        {
            var go = new GameObject("${safeBase}");
            go.AddComponent<SpriteRenderer>().sprite = AnimationUtility.GetObjectReferenceCurve(made[clips[0].name], SpriteOf)[0].value as Sprite;
            go.AddComponent<Animator>().runtimeAnimatorController = animator;
            PrefabUtility.SaveAsPrefabAsset(go, prefab);
            Object.DestroyImmediate(go);
        }
        AssetDatabase.SaveAssets();
        AssetDatabase.Refresh();
        Debug.Log("[PredatorPaint] Imported pixel sprite sheet & AnimationClips for ${safeBase} (FilterMode.Point, PPU=${ppu}).");
    }

    static readonly EditorCurveBinding SpriteOf = EditorCurveBinding.PPtrCurve("", typeof(SpriteRenderer), "m_Sprite");

${UNITY_ANIMATOR}

    private static AnimationClip CreatePixelClip(string folder, string clipName, Dictionary<string, Sprite> map, string[] frameNames, float fps, bool loop, float[] lengths = null)
    {
        var clip = new AnimationClip { frameRate = lengths == null ? fps : 60f };
        var settings = AnimationUtility.GetAnimationClipSettings(clip);
        settings.loopTime = loop;
        AnimationUtility.SetAnimationClipSettings(clip, settings);

        var keyframes = new List<ObjectReferenceKeyframe>();
        float time = 0f;
        Sprite last = null;
        for (int i = 0; i < frameNames.Length; i++)
        {
            if (map.TryGetValue(frameNames[i], out var sp))
            {
                keyframes.Add(new ObjectReferenceKeyframe { time = lengths == null ? i / fps : time, value = sp });
                last = sp;
            }
            if (lengths != null) time += lengths[i];
        }
        // The last frame would otherwise only show for one tick of the finer frame rate.
        if (lengths != null && last != null) keyframes.Add(new ObjectReferenceKeyframe { time = time - 1f / 60f, value = last });
        AnimationUtility.SetObjectReferenceCurve(clip, SpriteOf, keyframes.ToArray());
        string path = Path.Combine(folder, clipName + ".anim").Replace("\\\\", "/");
        var old = AssetDatabase.LoadAssetAtPath<AnimationClip>(path);
        clip.name = clipName;
        if (old == null) { AssetDatabase.CreateAsset(clip, path); return clip; }
        EditorUtility.CopySerialized(clip, old); // same asset, so links to it stay
        EditorUtility.SetDirty(old);
        return old;
    }
}
#endif
`;
}
