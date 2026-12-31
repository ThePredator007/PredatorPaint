import { PredatorProject, SceneNode, SpringBoneChain } from '@shared/types/scene';
import { bakeEvaluatedKeyframes } from '../engine/sceneDrawList';
import { renderNodeToRasterDataUrl } from './rasterExporter';

export interface RigExportFile {
  filename: string;
  content?: string;
  base64DataUrl?: string;
}

/**
 * Exports a rigged 2.5D character hierarchy as a Spine-compatible `character_rig.json`,
 * clean transparent part PNGs (`images/<id>.png`), and a 1-click Unity 6 C# importer
 * (`Editor/PredatorRigImporter_<name>.cs`).
 */
export async function exportRigBundle(
  rootNode: SceneNode,
  project: PredatorProject,
  opts: {
    clipName?: string;
    scale?: number;
    sampleEvery?: number;
    includeUnityImporter?: boolean;
  } = {}
): Promise<{ files: RigExportFile[]; boneCount: number; slotCount: number; meshCount: number }> {
  const activePage = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const tl = activePage?.timeline;
  const scale = opts.scale ?? 1;
  const clipName = opts.clipName ?? 'clip_01';

  // Collect all descendants in hierarchy order
  const descendants: SceneNode[] = [];
  const walk = (nid: string) => {
    const n = project.nodes[nid];
    if (!n) return;
    descendants.push(n);
    for (const cid of n.childIds) walk(cid);
  };
  walk(rootNode.id);

  const files: RigExportFile[] = [];
  const spineBones: any[] = [];
  const spineSlots: any[] = [];
  const defaultSkin: Record<string, Record<string, any>> = {};
  let meshCount = 0;

  // Bake IK, Rig Constraints, and Spring Bone chains for accurate runtime playback
  const bakedTracks = tl
    ? bakeEvaluatedKeyframes(project, {
        nodeIds: descendants.map((d) => d.id),
        sampleEvery: opts.sampleEvery ?? 1,
      })
    : {};

  for (const n of descendants) {
    const isRoot = n.id === rootNode.id;
    spineBones.push({
      name: n.id,
      ...(isRoot ? {} : { parent: n.parentId ?? rootNode.id }),
      length: n.boneLength ?? (n.type === 'bone' ? n.width : 0),
      x: Number(n.x.toFixed(2)),
      y: Number((-n.y).toFixed(2)), // Spine Y-up convention
      rotation: Number((-n.rotation).toFixed(2)),
      scaleX: n.scaleX ?? 1,
      scaleY: n.scaleY ?? 1,
      pivotX: n.pivotX ?? 0.5,
      pivotY: n.pivotY ?? 0.5,
      nodeType: n.type,
    });

    // Export visual slots (images & renderable leaf parts)
    if (n.type === 'image' || n.type === 'slot' || (n.type !== 'bone' && n.type !== 'group' && n.type !== 'frame')) {
      const safeId = n.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const spriteName = safeId;
      const imgFile = `images/${spriteName}.png`;

      let dataUrl = (n.assetId && project.assets?.[n.assetId]?.dataUrl) || n.imageUrl;
      if (!dataUrl && typeof document !== 'undefined') {
        const isolated: SceneNode = { ...n, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, childIds: [], mesh: undefined };
        dataUrl = await renderNodeToRasterDataUrl(isolated, project, 'png', scale, undefined, {
          animationFrame: 0,
          bakeCamera: false,
          includeSubtitles: false,
        });
      }
      if (dataUrl) {
        files.push({ filename: imgFile, base64DataUrl: dataUrl });
      }

      const slotName = `slot_${safeId}`;
      spineSlots.push({
        name: slotName,
        bone: n.id,
        attachment: spriteName,
        blend: n.blendMode === 'plus-lighter' ? 'additive' : n.blendMode === 'multiply' ? 'multiply' : n.blendMode === 'screen' ? 'screen' : 'normal',
      });

      if (n.mesh?.enabled && n.mesh.vertices.length > 0) {
        meshCount++;
        const uvs: number[] = [];
        const vertices: number[] = [];
        for (const v of n.mesh.vertices) {
          uvs.push(Number(v.u.toFixed(4)), Number(v.v.toFixed(4)));
          vertices.push(Number((v.u * n.width).toFixed(2)), Number((-v.v * n.height).toFixed(2)));
        }
        defaultSkin[slotName] = {
          [spriteName]: {
            type: 'mesh',
            uvs,
            triangles: n.mesh.triangles,
            vertices,
            weights: n.mesh.vertices.map((v) => v.weights),
            width: n.width,
            height: n.height,
          },
        };
      } else {
        defaultSkin[slotName] = {
          [spriteName]: {
            type: 'region',
            x: Number((n.width * (0.5 - (n.pivotX ?? 0.5))).toFixed(2)),
            y: Number((-n.height * (0.5 - (n.pivotY ?? 0.5))).toFixed(2)),
            width: n.width,
            height: n.height,
          },
        };
      }
    }
  }

  // Convert keyframe tracks to Spine animation timeline format (seconds)
  const fps = tl?.fps ?? 24;
  const boneAnims: Record<string, any> = {};
  for (const n of descendants) {
    const track = bakedTracks[n.id]?.length ? bakedTracks[n.id] : tl?.nodeKeyframes[n.id];
    if (!track || track.length === 0) continue;
    const rotate: any[] = [];
    const translate: any[] = [];
    const scaleTrack: any[] = [];
    for (const kf of track) {
      const time = Number((kf.frame / fps).toFixed(4));
      if (kf.rotation !== undefined) {
        rotate.push({ time, angle: Number((-kf.rotation).toFixed(2)) });
      }
      if (kf.x !== undefined || kf.y !== undefined) {
        translate.push({
          time,
          x: Number(((kf.x ?? n.x) - n.x).toFixed(2)),
          y: Number((-((kf.y ?? n.y) - n.y)).toFixed(2)),
        });
      }
      if (kf.scaleX !== undefined || kf.scaleY !== undefined) {
        scaleTrack.push({
          time,
          x: Number((kf.scaleX ?? 1).toFixed(3)),
          y: Number((kf.scaleY ?? 1).toFixed(3)),
        });
      }
    }
    boneAnims[n.id] = {
      ...(rotate.length ? { rotate } : {}),
      ...(translate.length ? { translate } : {}),
      ...(scaleTrack.length ? { scale: scaleTrack } : {}),
    };
  }

  const rigJson = {
    skeleton: {
      hash: `predatorpaint-v4.5-${rootNode.id}`,
      spine: '4.1.00-compatible',
      generator: 'PredatorPaint v4.5 2.5D Rig Exporter',
      width: rootNode.width,
      height: rootNode.height,
      fps,
      images: './images/',
    },
    bones: spineBones,
    slots: spineSlots,
    skins: [
      {
        name: 'default',
        attachments: defaultSkin,
      },
    ],
    ik: (tl?.ikConstraints ?? []).map((ik) => ({
      name: ik.id,
      bones: [ik.rootNodeId, ik.midNodeId],
      target: ik.targetNodeId,
      bendPositive: (ik.bendDirection ?? 1) > 0,
      mix: ik.mix ?? 1,
    })),
    springs: (tl?.springChains ?? []).map((s: SpringBoneChain) => ({
      id: s.id,
      bones: s.boneIds,
      stiffness: s.stiffness,
      damping: s.damping,
      gravity: s.gravity,
    })),
    animations: {
      [clipName]: {
        bones: boneAnims,
      },
    },
  };

  files.push({
    filename: 'character_rig.json',
    content: JSON.stringify(rigJson, null, 2),
  });

  if (opts.includeUnityImporter !== false) {
    const safeName = (rootNode.name || rootNode.id).replace(/[^a-zA-Z0-9_]/g, '_') || 'PredatorRig';
    files.push({
      filename: `Editor/PredatorRigImporter_${safeName}.cs`,
      content: buildUnityRigImporterCSharp(safeName),
    });
    const tracks = Object.fromEntries(descendants.map((d) => [d.id, bakedTracks[d.id]?.length ? bakedTracks[d.id] : tl?.nodeKeyframes[d.id] ?? []]));
    files.push({
      filename: 'unity_rig.json',
      content: JSON.stringify(buildUnityRig(descendants, new Set(files.map((f) => f.filename)), tracks, clipName, fps, (tl?.totalFrames ?? 0) / fps, tl?.loop !== false)),
    });
  }

  return {
    files,
    boneCount: spineBones.length,
    slotCount: spineSlots.length,
    meshCount,
  };
}

/** The same rig in lists for Unity: joints sit on their pivots, y points up, 100 px are one unit. */
export function buildUnityRig(nodes: SceneNode[], pictures: Set<string>, tracks: Record<string, Array<Record<string, any>>>, clipName: string, fps: number, length: number, loop: boolean) {
  const at = (n: SceneNode, x = n.x, y = n.y): [number, number] => {
    const p = nodes.find((o) => o.id === n.parentId);
    const [px, py] = p ? [(p.pivotX ?? 0.5) * p.width, (p.pivotY ?? 0.5) * p.height] : [x + (n.pivotX ?? 0.5) * n.width, y + (n.pivotY ?? 0.5) * n.height];
    return [Number(((x + (n.pivotX ?? 0.5) * n.width - px) / 100).toFixed(4)), Number((-(y + (n.pivotY ?? 0.5) * n.height - py) / 100).toFixed(4))];
  };
  return {
    clip: clipName, fps, loop, length,
    joints: nodes.map((n, i) => {
      const [x, y] = at(n);
      const picture = `images/${n.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
      return {
        name: n.id, parent: i ? n.parentId ?? nodes[0].id : '', x, y, rotation: -(n.rotation ?? 0), scaleX: n.scaleX ?? 1, scaleY: n.scaleY ?? 1, alpha: n.opacity ?? 1, hidden: n.visible === false,
        sprite: pictures.has(picture) ? picture : '', width: n.width / 100, pivotX: n.pivotX ?? 0.5, pivotY: 1 - (n.pivotY ?? 0.5), order: i,
        keys: (tracks[n.id] ?? []).map((k) => {
          const [kx, ky] = i ? at(n, k.x ?? n.x, k.y ?? n.y) : [((k.x ?? n.x) - n.x) / 100, -((k.y ?? n.y) - n.y) / 100];
          return { time: Number((k.frame / fps).toFixed(4)), x: kx, y: ky, rotation: -(k.rotation ?? n.rotation ?? 0), scaleX: k.scaleX ?? n.scaleX ?? 1, scaleY: k.scaleY ?? n.scaleY ?? 1, alpha: k.opacity ?? n.opacity ?? 1 };
        }),
      };
    }),
  };
}

function buildUnityRigImporterCSharp(safeName: string): string {
  return `// Auto-generated by PredatorPaint. Copy the whole folder into Assets, then Tools > PredatorPaint > Import 2.5D Rig (${safeName})
// Makes a prefab of joints with their pictures, the animation clip and an animator. Bending meshes become stiff pictures.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using UnityEngine.Rendering;

public static class PredatorRigImporter_${safeName}
{
    [Serializable] class Rig { public string clip; public float fps, length; public bool loop; public Joint[] joints; }
    [Serializable] class Joint { public string name, parent, sprite; public float x, y, rotation, scaleX, scaleY, alpha, width, pivotX, pivotY; public int order; public bool hidden; public Key[] keys; }
    [Serializable] class Key { public float time, x, y, rotation, scaleX, scaleY, alpha; }

    [MenuItem("Tools/PredatorPaint/Import 2.5D Rig (${safeName})")]
    public static void ImportRig()
    {
        string script = AssetDatabase.FindAssets("PredatorRigImporter_${safeName} t:MonoScript").Select(AssetDatabase.GUIDToAssetPath)
            .First(p => Path.GetFileNameWithoutExtension(p) == "PredatorRigImporter_${safeName}");
        string root = Path.GetDirectoryName(Path.GetDirectoryName(script)).Replace("\\\\", "/");
        var rig = JsonUtility.FromJson<Rig>(File.ReadAllText(root + "/unity_rig.json"));
        var go = new GameObject("${safeName}");
        var made = new Dictionary<string, Transform>();
        var paths = new Dictionary<string, string>();
        var clip = new AnimationClip { name = rig.clip, frameRate = rig.fps };
        try
        {
            foreach (var j in rig.joints)
            {
                var t = new GameObject(j.name).transform;
                t.SetParent(made.TryGetValue(j.parent, out var up) ? up : go.transform, false);
                t.localPosition = new Vector3(j.x, j.y, 0);
                t.localEulerAngles = new Vector3(0, 0, j.rotation);
                t.localScale = new Vector3(j.scaleX, j.scaleY, 1);
                t.gameObject.SetActive(!j.hidden);
                made[j.name] = t;
                string path = paths[j.name] = AnimationUtility.CalculateTransformPath(t, go.transform);
                if (j.sprite != "")
                {
                    var r = t.gameObject.AddComponent<SpriteRenderer>();
                    r.sprite = Picture(root + "/" + j.sprite, j);
                    r.sortingOrder = j.order;
                    r.color = new Color(1, 1, 1, j.alpha);
                }
                if (j.keys.Length == 0) continue;
                Curve(clip, path, typeof(Transform), "m_LocalPosition.x", j.keys, k => k.x, j.x);
                Curve(clip, path, typeof(Transform), "m_LocalPosition.y", j.keys, k => k.y, j.y);
                Curve(clip, path, typeof(Transform), "localEulerAnglesRaw.z", j.keys, k => k.rotation, j.rotation);
                Curve(clip, path, typeof(Transform), "m_LocalScale.x", j.keys, k => k.scaleX, j.scaleX);
                Curve(clip, path, typeof(Transform), "m_LocalScale.y", j.keys, k => k.scaleY, j.scaleY);
                if (j.sprite != "") Curve(clip, path, typeof(SpriteRenderer), "m_Color.a", j.keys, k => k.alpha, j.alpha);
            }
            go.AddComponent<SortingGroup>();
            if (!clip.empty)
            {
                var settings = AnimationUtility.GetAnimationClipSettings(clip);
                settings.loopTime = rig.loop;
                AnimationUtility.SetAnimationClipSettings(clip, settings);
                string file = root + "/" + rig.clip + ".anim";
                var old = AssetDatabase.LoadAssetAtPath<AnimationClip>(file);
                if (old == null) AssetDatabase.CreateAsset(clip, file);
                else { EditorUtility.CopySerialized(clip, old); EditorUtility.SetDirty(old); clip = old; }
                string control = root + "/${safeName}.controller";
                var animator = AssetDatabase.LoadAssetAtPath<AnimatorController>(control);
                if (animator == null) animator = AnimatorController.CreateAnimatorControllerAtPathWithClip(control, clip);
                go.AddComponent<Animator>().runtimeAnimatorController = animator;
            }
            PrefabUtility.SaveAsPrefabAsset(go, root + "/${safeName}.prefab");
        }
        finally { UnityEngine.Object.DestroyImmediate(go); }
        AssetDatabase.SaveAssets();
        Debug.Log($"[PredatorPaint] ${safeName}: {rig.joints.Length} joints, prefab {root}/${safeName}.prefab");
    }

    static Sprite Picture(string path, Joint j)
    {
        var imp = (TextureImporter)AssetImporter.GetAtPath(path);
        imp.GetSourceTextureWidthAndHeight(out int w, out int _);
        imp.textureType = TextureImporterType.Sprite;
        var s = new TextureImporterSettings();
        imp.ReadTextureSettings(s);
        s.spriteMode = (int)SpriteImportMode.Single;
        s.spritePixelsPerUnit = w / Mathf.Max(0.01f, j.width);
        s.spriteAlignment = (int)SpriteAlignment.Custom;
        s.spritePivot = new Vector2(j.pivotX, j.pivotY);
        s.alphaIsTransparency = true;
        s.mipmapEnabled = false;
        s.npotScale = TextureImporterNPOTScale.None;
        imp.SetTextureSettings(s);
        imp.SaveAndReimport();
        return AssetDatabase.LoadAssetAtPath<Sprite>(path);
    }

    static void Curve(AnimationClip clip, string path, Type type, string property, Key[] keys, Func<Key, float> value, float rest)
    {
        if (keys.All(k => Mathf.Abs(value(k) - rest) < 0.0001f)) return;
        var curve = new AnimationCurve(keys.Select(k => new Keyframe(k.time, value(k))).ToArray());
        for (int i = 0; i < curve.length; i++)
        {
            AnimationUtility.SetKeyLeftTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
            AnimationUtility.SetKeyRightTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
        }
        AnimationUtility.SetEditorCurve(clip, EditorCurveBinding.FloatCurve(path, type, property), curve);
    }
}
#endif
`;
}
