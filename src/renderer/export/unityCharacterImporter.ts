import type { PaintedVfxRecipe, PredatorProject, SceneNode, SpriteAnimationClip } from '@shared/types/scene';
import { vfxGlow } from '../engine/paintedVfx';
import { unityEffectClass } from './unityVfxRuntime';
import { UNITY_3D_MEMBERS } from './unityVfx3d';

/** What the Unity importer needs, in lists because JsonUtility knows no dictionaries. Lengths are Unity units, times are seconds. */
export interface UnityCharacter {
  name: string;
  pixelsPerUnit: number;
  pivotX: number;
  pivotY: number;
  /** Above 0 when the exported picture is itself an effect that shines */
  glow: number;
  /** An effect of its own, not a character with effects on it */
  effect: boolean;
  /** Seconds until an effect of its own is over; 0 = loop */
  endAfter: number;
  feels: Array<{ name: string; shake: number; stop: number; light: number; r: number; g: number; b: number }>;
  layers: Array<{ name: string; folder: string; pixelsPerUnit: number; pivotX: number; pivotY: number; x: number; y: number; order: number; glow: number }>;
  clips: UnityClip[];
}

export interface UnityClip {
  name: string;
  motion: string;
  /** S, SE, E ... or empty */
  direction: string;
  dirX: number;
  dirY: number;
  fps: number;
  loop: boolean;
  /** One-shot that stays on its last picture instead of going back to idle */
  stay: boolean;
  length: number;
  /** Units per second at which the feet or wheels do not slide; 0 = stands */
  moveSpeed: number;
  tracks: Array<{ layer: string; keys: Array<{ time: number; sprite: string }> }>;
  /** Squash, stretch and offset of hand-made clips */
  shape: Array<{ time: number; x: number; y: number; scaleX: number; scaleY: number }>;
  events: Array<{ time: number; name: string; value: string }>;
}

const DIAGONAL = 0.7071;
export const UNITY_DIRECTIONS: Record<string, [number, number]> = {
  S: [0, -1], SE: [DIAGONAL, -DIAGONAL], E: [1, 0], NE: [DIAGONAL, DIAGONAL], N: [0, 1], NW: [-DIAGONAL, DIAGONAL], W: [-1, 0], SW: [-DIAGONAL, -DIAGONAL],
};
/** The character does not stand up by itself after these. */
export const FINAL_MOTIONS = ['death', 'explode', 'shutdown', 'landing', 'takeoff'];
const round = (v: number) => Math.round(v * 1e5) / 1e5;
export const safeFile = (name: string) => name.replace(/[^a-zA-Z0-9_-]/g, '_');

/** "attack_SE" is the motion attack seen from the south-east. */
export function splitClipName(name: string): { motion: string; direction: string } {
  const m = /^(.+)_(S|SE|E|NE|N|NW|W|SW)$/.exec(name);
  return m ? { motion: m[1], direction: m[2] } : { motion: name, direction: '' };
}

/** Effects that are drawn on a character and play with its clips. */
export function attachedEffects(node: SceneNode, project: PredatorProject): SceneNode[] {
  return (node.childIds ?? []).map((id) => project.nodes[id]).filter((n) => n?.spriteClips?.paintedVfx && n.spriteClips.followsParent && n.visible !== false);
}

const NO_LIGHT = ['smoke', 'pool', 'crack', 'mist'];
export function feelOf(name: string, recipe?: PaintedVfxRecipe): UnityCharacter['feels'] {
  if (!recipe?.feel) return [];
  const { shake = 0, stop = 0, light = 0 } = recipe.feel;
  const colors = (recipe.layers.find((l) => !l.hidden && !NO_LIGHT.includes(l.type)) ?? recipe.layers[0])?.colors ?? ['#ffffff'];
  const c = parseInt((colors[1] ?? colors[0]).slice(1), 16);
  return [{ name, shake, stop, light, r: round((c >> 16) / 255), g: round(((c >> 8) & 255) / 255), b: round((c & 255) / 255) }];
}

const ticks = (f: SpriteAnimationClip['frames'][number]) => Math.max(1, f.durationFrames || 1);
const total = (c: SpriteAnimationClip) => c.frames.reduce((n, f) => n + ticks(f), 0) / (c.fps || 24);

/**
 * `node` is the character as exported (worn items drawn in), `source` the same character in the project,
 * where its effects have their places.
 */
export function buildUnityCharacter(node: SceneNode, source: SceneNode, project: PredatorProject): {
  character: UnityCharacter;
  pictures: Array<{ filename: string; assetId: string }>;
} {
  const set = node.spriteClips!;
  const ppu = set.pixelsPerUnit ?? 100;
  const render = source.spriteClips?.render3d;
  /** Unity units in one unit of the project page */
  const unit = (render ? render.gridWidth / source.width : 1) / ppu;
  const pictures: Array<{ filename: string; assetId: string }> = [];
  const taken = new Set(['Body']);
  const effects = attachedEffects(source, project).map((fx) => {
    const base = safeFile(fx.name.replace(`${source.name} - `, '')) || 'effect';
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
    taken.add(name);
    return { fx, name };
  });
  const files = new Map<string, string>(); // equal pictures are written once
  const spriteOf = (layer: string, assetId: string, clip: string, i: number) => {
    const key = `${layer}/${assetId}`;
    const known = files.get(key);
    if (known) return known;
    const file = `effects/${layer}/${safeFile(clip)}_${String(i).padStart(2, '0')}.png`;
    pictures.push({ filename: file, assetId });
    files.set(key, file);
    return file;
  };

  const clips = Object.entries(set.clips).filter(([, c]) => c.frames.length).map(([name, clip]): UnityClip => {
    const fps = clip.fps || 24;
    const loop = clip.loop !== false;
    const { motion, direction } = splitClipName(name);
    const own = total(clip);
    const playing = effects.flatMap((e) => (e.fx.spriteClips!.clips[name]?.frames.length ? [{ ...e, clip: e.fx.spriteClips!.clips[name] }] : []));
    // A one-shot waits for smoke that outlives it; a loop must keep its length.
    const length = loop ? own : Math.max(own, ...playing.filter((e) => e.clip.loop === false).map((e) => total(e.clip)));
    const body: UnityClip['tracks'][number] = { layer: 'Body', keys: [] };
    const shape: UnityClip['shape'] = [];
    const events: UnityClip['events'] = [];
    let at = 0;
    clip.frames.forEach((f, i) => {
      const time = round(at / fps);
      body.keys.push({ time, sprite: `sprites/${safeFile(name)}_${String(i).padStart(2, '0')}.png` });
      shape.push({ time, x: round((f.offsetX ?? 0) / ppu), y: round(-(f.offsetY ?? 0) / ppu), scaleX: f.scaleX ?? 1, scaleY: f.scaleY ?? 1 });
      for (const e of f.events ?? []) events.push({ time, name: e.type, value: motion });
      at += ticks(f);
    });
    const strike = (name: string, recipe: PaintedVfxRecipe | undefined) => {
      if (!recipe?.feel) return;
      const time = (recipe.delay ?? 0) + (recipe.feel.at * recipe.frames) / recipe.fps;
      if (time < length) events.push({ time: round(Math.min(time, Math.max(0, length - 1 / 60))), name: 'feel', value: name });
    };
    strike(motion, set.paintedVfx);
    for (const e of playing) strike(e.name, e.fx.spriteClips!.paintedVfx);
    const plain = shape.every((s) => !s.x && !s.y && s.scaleX === 1 && s.scaleY === 1);
    const tracks = [body];
    for (const e of playing) {
      const keys: UnityClip['tracks'][number]['keys'] = [];
      const rate = e.clip.fps || 24;
      let t = 0;
      const last = e.clip.frames.length;
      for (let i = 0; t / rate < length - 1e-6 && (i < last || e.clip.loop !== false); i++) {
        const f = e.clip.frames[i % last];
        keys.push({ time: round(t / rate), sprite: spriteOf(e.name, f.assetId, name, i % last) });
        t += ticks(f);
      }
      if (e.clip.loop === false && t / rate < length - 1e-6) keys.push({ time: round(t / rate), sprite: '' });
      tracks.push({ layer: e.name, keys });
    }
    const [dirX, dirY] = UNITY_DIRECTIONS[direction] ?? [0, 0];
    const kind = (render?.job?.clips as Array<{ name: string; motion?: string }> | undefined)?.find((c) => c.name === motion)?.motion ?? motion;
    return {
      name, motion, direction, dirX, dirY, fps, loop, stay: !loop && FINAL_MOTIONS.includes(kind), length: round(length),
      moveSpeed: round((render?.timing?.[motion]?.moveSpeed ?? 0) / ppu),
      tracks, shape: plain ? [] : shape, events,
    };
  });

  const footX = (source.pivotX ?? 0.5) * source.width;
  const footY = (source.pivotY ?? 0.5) * source.height;
  return {
    character: {
      name: node.name || node.id,
      pixelsPerUnit: ppu,
      pivotX: round(node.pivotX ?? 0.5),
      pivotY: round(1 - (node.pivotY ?? 0.5)),
      glow: node.spriteClips?.paintedVfx?.layers ? vfxGlow(node.spriteClips.paintedVfx) : 0,
      effect: Boolean(set.paintedVfx),
      endAfter: set.paintedVfx ? Math.max(0, ...clips.filter((c) => !c.loop).map((c) => c.length)) : 0,
      feels: [...new Set(set.paintedVfx ? clips.map((c) => c.motion) : [])].flatMap((m) => feelOf(m, set.paintedVfx)).concat(effects.flatMap((e) => feelOf(e.name, e.fx.spriteClips!.paintedVfx))),
      layers: effects.map(({ fx, name }) => {
        const px = fx.pivotX ?? 0.5, py = fx.pivotY ?? 0.5;
        const wide = fx.spriteClips!.paintedVfx!.width ?? fx.width;
        return {
          name, folder: `effects/${name}`, pixelsPerUnit: round(wide / (fx.width * unit)), pivotX: round(px), pivotY: round(1 - py),
          x: round((fx.x + px * fx.width - footX) * unit), y: round(-(fx.y + py * fx.height - footY) * unit),
          order: fx.spriteClips!.behindParent ? -1 : 1,
          glow: fx.spriteClips!.paintedVfx!.layers ? vfxGlow(fx.spriteClips!.paintedVfx!) : 0,
        };
      }),
      clips,
    },
    pictures,
  };
}

/** One state for each motion, turned by DirX and DirY. Needs a class Clip with name, motion, dirX, dirY, loop and stay. */
export const UNITY_ANIMATOR = `    static AnimatorController MakeAnimator(string path, Clip[] clips, Dictionary<string, AnimationClip> made)
    {
        var animator = AssetDatabase.LoadAssetAtPath<AnimatorController>(path);
        if (animator == null) animator = AnimatorController.CreateAnimatorControllerAtPath(path);
        foreach (string p in new[] { "DirX", "DirY" })
            if (animator.parameters.All(x => x.name != p))
                animator.AddParameter(new AnimatorControllerParameter { name = p, type = AnimatorControllerParameterType.Float, defaultFloat = p == "DirY" ? -1 : 0 });
        var machine = animator.layers[0].stateMachine;
        foreach (var motion in clips.GroupBy(k => k.motion))
        {
            var state = machine.states.Select(s => s.state).FirstOrDefault(s => s.name == motion.Key);
            bool fresh = state == null;
            if (fresh) state = machine.AddState(motion.Key);
            var views = motion.ToArray();
            if (views.Length == 1) { if (fresh || state.motion is AnimationClip || state.motion == null) state.motion = made[views[0].name]; }
            else if (fresh || state.motion is BlendTree || state.motion == null)
            {
                var tree = state.motion as BlendTree;
                if (tree == null)
                {
                    tree = new BlendTree { name = motion.Key, hideFlags = HideFlags.HideInHierarchy };
                    AssetDatabase.AddObjectToAsset(tree, animator);
                    state.motion = tree;
                }
                tree.blendType = BlendTreeType.SimpleDirectional2D;
                tree.blendParameter = "DirX";
                tree.blendParameterY = "DirY";
                tree.children = views.Select(v => new ChildMotion { motion = made[v.name], position = new Vector2(v.dirX, v.dirY), timeScale = 1 }).ToArray();
                EditorUtility.SetDirty(tree);
            }
        }
        var states = machine.states.Select(s => s.state).ToArray();
        var idle = states.FirstOrDefault(s => s.name == "idle") ?? states.First(s => s.name == clips[0].motion);
        if (machine.defaultState == null || clips.All(k => k.motion != machine.defaultState.name)) machine.defaultState = idle;
        foreach (var k in clips.GroupBy(k => k.motion).Select(g => g.First()).Where(k => !k.loop && !k.stay && k.motion != idle.name))
        {
            var state = states.First(s => s.name == k.motion);
            if (state.transitions.Length > 0) continue;
            var back = state.AddTransition(idle);
            back.hasExitTime = true;
            back.exitTime = 1;
            back.duration = 0;
        }
        EditorUtility.SetDirty(animator);
        return animator;
    }`;

export const UNITY_GLOW_SHADER_FILE = 'Shaders/PredatorPaintGlow.shader';

/**
 * Sprite shader for effects: bright and see-through pixels add light to what is behind them, dark ones (smoke, ink)
 * cover it. One texture and one draw call do both. Works in the Built-in and Universal pipelines.
 */
export function unityGlowShader(label: string): string {
  return `// Auto-generated by PredatorPaint. Values above 1 are picked up by Bloom when the camera uses HDR.
Shader "PredatorPaint/Glow (${label})"
{
    Properties
    {
        [PerRendererData] _MainTex ("Sprite Texture", 2D) = "white" {}
        _Color ("Tint", Color) = (1,1,1,1)
        _Glow ("Added light", Range(0, 1)) = 1
        _Boost ("Brightness of hot parts", Range(1, 6)) = 1.8
        [HideInInspector] _RendererColor ("RendererColor", Color) = (1,1,1,1)
        [HideInInspector] _Flip ("Flip", Vector) = (1,1,1,1)
        [PerRendererData] _AlphaTex ("External Alpha", 2D) = "white" {}
        [PerRendererData] _EnableExternalAlpha ("Enable External Alpha", Float) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "IgnoreProjector"="True" "RenderType"="Transparent" "PreviewType"="Plane" "CanUseSpriteAtlas"="True" }
        Cull Off
        Lighting Off
        ZWrite Off
        Blend One OneMinusSrcAlpha
        Pass
        {
        CGPROGRAM
            #pragma vertex SpriteVert
            #pragma fragment GlowFrag
            #pragma target 2.0
            #pragma multi_compile_instancing
            #pragma multi_compile_local _ PIXELSNAP_ON
            #pragma multi_compile _ ETC1_EXTERNAL_ALPHA
            #include "UnitySprites.cginc"
            float _Glow;
            float _Boost;
            float4 GlowFrag(v2f IN) : SV_Target
            {
                float4 c = SampleSpriteTexture(IN.texcoord) * IN.color;
                float peak = max(c.r, max(c.g, c.b));
                float hot = smoothstep(0.6, 1.0, dot(c.rgb, float3(0.3, 0.59, 0.11))) * _Glow; // orange keeps its color, yellow and white shine
                float air = (1 - c.a) * smoothstep(0.2, 0.6, peak) * _Glow;
                return float4(c.rgb * c.a * (1 + hot * (_Boost - 1)), c.a * (1 - max(hot * 0.3, air)));
            }
        ENDCG
        }
    }
}
`;
}

/** Unity 6 editor script: makes sprites, animation clips, an animator and a prefab out of the bundle. */
export function unityCharacterImporter(className: string, label: string, withEffects = false, threeD = false): string {
  return `// Auto-generated by PredatorPaint. Menu: Tools > PredatorPaint > Import Game Character (${label})
//
// Makes <name>.prefab with an Animator. Use it like this:
//   animator.SetFloat("DirX", 1); animator.SetFloat("DirY", 0);   // looks to the right; (0, -1) = towards the camera
//   animator.Play("walk");                                        // one state for each motion
// Give DirX and DirY one of the drawn directions, not something between two: then events come once.
// Hit frames call OnHit(string motion) on scripts of the prefab, footsteps OnFootstep, strong moments of effects OnFeel(string effect).
// Importing again keeps the prefab, the animator and everything you added to them.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEditor.U2D;
using UnityEngine;
using UnityEngine.Rendering;

public static class ${className}
{
    [Serializable] class Character { public string name; public float pixelsPerUnit, pivotX, pivotY, glow, endAfter; public bool effect; public Feel[] feels; public Layer[] layers; public Clip[] clips;${threeD ? ' public Particles[] particles;' : ''} }
    [Serializable] class Feel { public string name; public float shake, stop, light, r, g, b; }
    [Serializable] class Layer { public string name, folder; public float pixelsPerUnit, pivotX, pivotY, x, y, glow${threeD ? ', z, tilt, lean' : ''}; public int order;${threeD ? ' public string mode;' : ''} }
    [Serializable] class Clip { public string name, motion, direction; public float dirX, dirY, fps, length, moveSpeed; public bool loop, stay; public Track[] tracks; public Shape[] shape; public Event[] events; }
    [Serializable] class Track { public string layer; public Key[] keys; }
    [Serializable] class Key { public float time; public string sprite; }
    [Serializable] class Shape { public float time, x, y, scaleX, scaleY; }
    [Serializable] class Event { public float time; public string name, value; }

    [MenuItem("Tools/PredatorPaint/Import Game Character (${label})")]
    public static void ImportCharacter()
    {
        string script = AssetDatabase.FindAssets("${className} t:MonoScript").Select(AssetDatabase.GUIDToAssetPath)
            .First(p => Path.GetFileNameWithoutExtension(p) == "${className}");
        string root = Path.GetDirectoryName(Path.GetDirectoryName(script)).Replace("\\\\", "/");
        var c = JsonUtility.FromJson<Character>(File.ReadAllText(root + "/unity_character.json"));
        string file = string.Concat(c.name.Split(Path.GetInvalidFileNameChars()));

        AssetDatabase.StartAssetEditing();
        try
        {
            SetUpSprites(root + "/sprites", c.pixelsPerUnit, new Vector2(c.pivotX, c.pivotY));
            foreach (var l in c.layers) SetUpSprites(root + "/" + l.folder, l.pixelsPerUnit, new Vector2(l.pivotX, l.pivotY));
        }
        finally { AssetDatabase.StopAssetEditing(); }
        MakeAtlas(root, file, c.layers.Length > 0);

        if (!AssetDatabase.IsValidFolder(root + "/Animations")) AssetDatabase.CreateFolder(root, "Animations");
        var made = c.clips.ToDictionary(k => k.name, k => MakeClip(root, k, c.layers));
        var animator = MakeAnimator(root + "/" + file + ".controller", c.clips, made);
        MakePrefab(root + "/" + file + ".prefab", c, made, animator, root);
        AssetDatabase.SaveAssets();
        Debug.Log($"[PredatorPaint] {c.name}: {c.clips.Length} clips, {c.layers.Length} effect layers, prefab {root}/{file}.prefab");
        if (EditorSettings.spritePackerMode == SpritePackerMode.Disabled)
            Debug.LogWarning("[PredatorPaint] Sprite atlases are off in this project, so the pictures need much more memory. Turn on Project Settings > Editor > Sprite Packer > Sprite Atlas V2 - Enabled.");
    }

    static void SetUpSprites(string folder, float ppu, Vector2 pivot)
    {
        if (!Directory.Exists(folder)) return;
        foreach (string png in Directory.GetFiles(folder, "*.png"))
        {
            string path = png.Replace("\\\\", "/");
            if (!(AssetImporter.GetAtPath(path) is TextureImporter imp)) continue;
            imp.textureType = TextureImporterType.Sprite;
            var s = new TextureImporterSettings();
            imp.ReadTextureSettings(s);
            s.spriteMode = (int)SpriteImportMode.Single;
            s.spritePixelsPerUnit = ppu;
            s.spriteAlignment = (int)SpriteAlignment.Custom;
            s.spritePivot = pivot;
            s.spriteMeshType = SpriteMeshType.Tight;
            s.spriteGenerateFallbackPhysicsShape = false;
            s.alphaIsTransparency = true;
            s.mipmapEnabled = ${threeD};
            s.npotScale = TextureImporterNPOTScale.None;
            imp.SetTextureSettings(s);
            imp.textureCompression = TextureImporterCompression.CompressedHQ;
            if (EditorUtility.IsDirty(imp)) imp.SaveAndReimport();
        }
    }

    static void MakeAtlas(string root, string file, bool effects)
    {
        string path = root + "/" + file + ".spriteatlasv2";
        if (File.Exists(path)) return;
        var atlas = new SpriteAtlasAsset();
        atlas.Add(new[] { "sprites", "effects" }.Where(f => f == "sprites" || effects).Select(f => AssetDatabase.LoadMainAssetAtPath(root + "/" + f)).Where(o => o != null).ToArray());
        SpriteAtlasAsset.Save(atlas, path);
        AssetDatabase.ImportAsset(path);
        if (!(AssetImporter.GetAtPath(path) is SpriteAtlasImporter imp)) return;
        var packing = imp.packingSettings;
        packing.enableRotation = false;
        packing.enableTightPacking = false;
        imp.packingSettings = packing;${threeD ? `
        var texture = imp.textureSettings;
        texture.generateMipMaps = true; // effects far away do not flicker
        imp.textureSettings = texture;` : ''}
        imp.SaveAndReimport();
    }

    static AnimationClip MakeClip(string root, Clip k, Layer[] layers)
    {
        var clip = new AnimationClip { name = k.name, frameRate = 60 };
        var settings = AnimationUtility.GetAnimationClipSettings(clip);
        settings.loopTime = k.loop;
        AnimationUtility.SetAnimationClipSettings(clip, settings);
        float end = Mathf.Max(0, k.length - 1f / 60); // the last key itself is shown for one tick
${threeD ? '' : `        SetSprites(clip, "Body", k.tracks.First(t => t.layer == "Body").keys, end, root);`}
        foreach (var l in layers)
        {
            var track = k.tracks.FirstOrDefault(t => t.layer == l.name);
            SetSprites(clip, l.name, track != null ? track.keys : new[] { new Key { time = 0, sprite = "" } }, track != null ? end : 0, root);
        }
        if (k.shape.Length > 0)
        {
            Curve(clip, "m_LocalPosition.x", k.shape, s => s.x);
            Curve(clip, "m_LocalPosition.y", k.shape, s => s.y);
            Curve(clip, "m_LocalScale.x", k.shape, s => s.scaleX);
            Curve(clip, "m_LocalScale.y", k.shape, s => s.scaleY);
        }
        AnimationUtility.SetAnimationEvents(clip, k.events.Select(e => new AnimationEvent
        {
            time = e.time, functionName = "On" + string.Concat(e.name.Split('-', '_', ' ').Where(w => w.Length > 0).Select(w => char.ToUpperInvariant(w[0]) + w.Substring(1))),
            stringParameter = e.value, messageOptions = SendMessageOptions.DontRequireReceiver
        }).ToArray());
        string path = root + "/Animations/" + k.name + ".anim";
        var old = AssetDatabase.LoadAssetAtPath<AnimationClip>(path);
        if (old == null) { AssetDatabase.CreateAsset(clip, path); return clip; }
        EditorUtility.CopySerialized(clip, old); // same asset, so links to it stay
        EditorUtility.SetDirty(old);
        return old;
    }

    static void SetSprites(AnimationClip clip, string layer, Key[] keys, float end, string root)
    {
        var list = new List<ObjectReferenceKeyframe>();
        foreach (var k in keys)
        {
            var sprite = k.sprite == "" ? null : AssetDatabase.LoadAssetAtPath<Sprite>(root + "/" + k.sprite);
            if (k.sprite != "" && sprite == null) throw new Exception("Picture missing: " + root + "/" + k.sprite);
            list.Add(new ObjectReferenceKeyframe { time = k.time, value = sprite });
        }
        if (end > list[list.Count - 1].time + 0.001f) list.Add(new ObjectReferenceKeyframe { time = end, value = list[list.Count - 1].value });
        AnimationUtility.SetObjectReferenceCurve(clip, EditorCurveBinding.PPtrCurve(layer, typeof(SpriteRenderer), "m_Sprite"), list.ToArray());
    }

    static void Curve(AnimationClip clip, string property, Shape[] shape, Func<Shape, float> value)
    {
        var curve = new AnimationCurve(shape.Select(s => new Keyframe(s.time, value(s))).ToArray());
        for (int i = 0; i < curve.length; i++)
        {
            AnimationUtility.SetKeyLeftTangentMode(curve, i, AnimationUtility.TangentMode.Constant);
            AnimationUtility.SetKeyRightTangentMode(curve, i, AnimationUtility.TangentMode.Constant);
        }
        AnimationUtility.SetEditorCurve(clip, EditorCurveBinding.FloatCurve("Body", typeof(Transform), property), curve);
    }

${UNITY_ANIMATOR}

    static void MakePrefab(string path, Character c, Dictionary<string, AnimationClip> made, AnimatorController animator, string root)
    {
        bool exists = File.Exists(path);
        var go = exists ? PrefabUtility.LoadPrefabContents(path) : new GameObject(c.name);
        try
        {
            var a = go.GetComponent<Animator>();
            if (a == null) { a = go.AddComponent<Animator>(); a.runtimeAnimatorController = animator; a.applyRootMotion = false; }
            if (go.GetComponent<SortingGroup>() == null) go.AddComponent<SortingGroup>();
${threeD ? '            Make3D(go, c, root);\n' : `            var body = Part(go, "Body");
            var first = c.clips.FirstOrDefault(k => k.motion == "idle" && (k.direction == "S" || k.direction == "")) ?? c.clips[0];
            Shine(body, c.glow, root);
            body.sprite = AssetDatabase.LoadAssetAtPath<Sprite>(root + "/" + first.tracks[0].keys[0].sprite);
            foreach (var l in c.layers)
            {
                var part = Part(go, l.name);
                part.transform.localPosition = new Vector3(l.x, l.y, 0);
                part.sortingOrder = l.order;
                Shine(part, l.glow, root);
            }
`}${withEffects ? `            var fx = go.GetComponent<${unityEffectClass(label)}>();
            if (fx == null) { fx = go.AddComponent<${unityEffectClass(label)}>(); fx.auto = c.effect; fx.endAfter = c.endAfter; }
            else if (fx.endAfter > 0) fx.endAfter = c.endAfter;
            fx.feels = c.feels.Select(f => new ${unityEffectClass(label)}.Feel { name = f.name, shake = f.shake, stop = f.stop, light = f.light, color = new Color(f.r, f.g, f.b) }).ToArray();
            fx.directions = c.clips.Where(k => k.direction != "").Select(k => new Vector2(k.dirX, k.dirY)).Distinct().ToArray();
            if (fx.lamp == null && c.feels.Any(f => f.light > 0) && go.transform.Find("Light") == null)
            {
                var lamp = new GameObject("Light").AddComponent<Light>();
                lamp.transform.SetParent(go.transform, false);
                lamp.transform.localPosition = new Vector3(0, ${threeD ? '0.8f, 0' : '0.5f, -1'});
                lamp.type = LightType.Point;
                lamp.range = 6;
                lamp.enabled = false;
                fx.lamp = lamp;
            }
` : ''}            PrefabUtility.SaveAsPrefabAsset(go, path);
        }
        finally
        {
            if (exists) PrefabUtility.UnloadPrefabContents(go);
            else UnityEngine.Object.DestroyImmediate(go);
        }
    }

${threeD ? UNITY_3D_MEMBERS(label) : ''}
    /// Effects that shine get their own material. A material you chose yourself stays.
    static void Shine(SpriteRenderer part, float glow, string root)
    {
        if (glow <= 0) return;
        var now = part.sharedMaterial;
        if (now != null && !AssetDatabase.GetAssetPath(now).StartsWith("Resources/") && !AssetDatabase.GetAssetPath(now).StartsWith("Packages/")) return;
        string path = root + "/Glow_" + Mathf.RoundToInt(glow * 100) + ".mat";
        var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
        if (mat == null)
        {
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(root + "/${UNITY_GLOW_SHADER_FILE}");
            if (shader == null) { Debug.LogWarning("[PredatorPaint] ${UNITY_GLOW_SHADER_FILE} is missing, so the effects do not shine."); return; }
            mat = new Material(shader);
            mat.SetFloat("_Glow", glow);
            AssetDatabase.CreateAsset(mat, path);
        }
        part.sharedMaterial = mat;
    }

    static SpriteRenderer Part(GameObject go, string name)
    {
        var t = go.transform.Find(name);
        if (t == null)
        {
            t = new GameObject(name).transform;
            t.SetParent(go.transform, false);
        }
        var r = t.GetComponent<SpriteRenderer>();
        return r != null ? r : t.gameObject.AddComponent<SpriteRenderer>();
    }
}
#endif
`;
}
