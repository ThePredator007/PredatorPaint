import { DungeonKitData } from '../../shared/types/scene';
import { RoomLayout } from '../engine/dungeonKit';

/** Everything the Unity importer needs. y counts upwards from the bottom row, like Unity tilemaps. */
export function dungeonManifest(kit: DungeonKitData, rooms: Array<{ name: string; layout: RoomLayout; seed: number }>, pad: number) {
  const depth = kit.tileHeight / kit.gridSize;
  return {
    name: kit.name,
    gridSize: kit.gridSize,
    tileWidth: kit.tileWidth,
    tileHeight: kit.tileHeight,
    pad,
    blobMasks: kit.blobMasks,
    floorVariants: kit.floorVariants,
    sheets: kit.sheets
      .filter((s) => s.name !== 'props')
      .map((s) => ({ name: s.name, normal: !!s.normalAssetId, columns: s.columns!, count: s.count!, cellWidth: s.cellWidth!, cellHeight: s.cellHeight! })),
    flame: kit.flame ? { width: kit.flame.width, height: kit.flame.height, pivotX: kit.flame.pivotX, pivotY: 1 - kit.flame.pivotY, frames: kit.flame.frames.length, fps: kit.flame.fps } : { frames: 0 },
    props: kit.props.map((p) => {
      // Doors are sorted by their front, everything else by its ground point.
      const foot = p.foot - (p.door ? kit.tileHeight / 2 : 0);
      const down = p.door ? depth / 2 : 0;
      const squash = Math.sin((kit.elevation * Math.PI) / 180);
      const boxes = [...(p.footprint ? [[-p.footprint[0] / 2, -p.footprint[1] / 2, ...p.footprint]] : []), ...(p.boxes ?? [])];
      const area = ([x, y, w, d]: number[]) => ({ x: x + w / 2, y: (y + d / 2) * squash + down, w, h: d * squash });
      return {
        name: p.name,
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        pivotY: foot / p.height,
        layer: p.mount === 'wall' ? 'wall' : p.flat ? 'flat' : 'object',
        boxes: boxes.map(area),
        triggers: p.trigger ? [area([-p.trigger[0] / 2, -p.trigger[1] / 2, ...p.trigger])] : [],
        flame: p.flame ? [{ x: p.flame[0], y: p.flame[1] * squash + p.flame[2] * Math.cos((kit.elevation * Math.PI) / 180) + down, scale: p.flameScale ?? 1 }] : [],
      };
    }),
    rooms: rooms.map(({ name, layout, seed }) => {
      const up = (y: number) => layout.rows - 1 - y;
      const doors = new Set(kit.props.filter((p) => p.door).map((p) => p.name));
      return {
        name,
        seed,
        columns: layout.columns,
        rows: layout.rows,
        cells: [
          ...layout.floors.map((c) => ({ x: c.x, y: up(c.y), kind: 'floor' })),
          ...layout.pits.map((c) => ({ x: c.x, y: up(c.y), kind: 'pit' })),
          ...layout.walls.map((c) => ({ x: c.x, y: up(c.y), kind: c.kind as string })),
          ...layout.props.filter((p) => doors.has(p.name)).map((p) => ({ x: p.cx, y: up(p.cy), kind: 'door' })),
        ],
        props: layout.props.map((p) => ({ name: p.name, x: p.x, y: (layout.rows - (doors.has(p.name) ? p.cy + 1 : p.y)) * depth })),
        markers: layout.markers.map((m) => ({ name: m.name, x: m.x, y: (layout.rows - m.y) * depth })),
      };
    }),
  };
}

export const safeName = (name: string) => name.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'Dungeon';

export const UNITY_RUNTIME: Record<string, string> = {
  'Runtime/PaintedAutoTile.cs': `// Made by PredatorPaint
using UnityEngine;
using UnityEngine.Tilemaps;

/// Picks its picture from the eight neighbors, so floors, walls and pits can be painted freely.
public class PaintedAutoTile : TileBase
{
    public enum Kind { Floor, Wall, LowWall, Pit, Shadow, Door }

    public Kind kind;
    public Sprite[] sprites;
    public int[] masks;
    public int seed;

    static readonly int[] Weights = { 6, 6, 3, 6, 6, 2, 1, 1 };
    static readonly Vector3Int[] Around =
    {
        new Vector3Int(0, 1, 0), new Vector3Int(1, 1, 0), new Vector3Int(1, 0, 0), new Vector3Int(1, -1, 0),
        new Vector3Int(0, -1, 0), new Vector3Int(-1, -1, 0), new Vector3Int(-1, 0, 0), new Vector3Int(-1, 1, 0),
    };

    public override void RefreshTile(Vector3Int position, ITilemap tilemap)
    {
        for (int y = -1; y <= 1; y++)
            for (int x = -1; x <= 1; x++)
                tilemap.RefreshTile(position + new Vector3Int(x, y, 0));
    }

    bool Joins(TileBase other)
    {
        var tile = other as PaintedAutoTile;
        if (tile == null) return false;
        switch (kind)
        {
            case Kind.Wall: return tile.kind == Kind.Wall || tile.kind == Kind.Door;
            case Kind.LowWall: return tile.kind == Kind.Wall || tile.kind == Kind.LowWall || tile.kind == Kind.Door;
            default: return tile.kind == kind;
        }
    }

    static int Reduce(int m)
    {
        if ((m & 5) != 5) m &= ~2;
        if ((m & 20) != 20) m &= ~8;
        if ((m & 80) != 80) m &= ~32;
        if ((m & 65) != 65) m &= ~128;
        return m;
    }

    int Variant(Vector3Int p)
    {
        unchecked
        {
            int h = ((p.x + 1) * 73856093) ^ ((p.y + 1) * 19349663) ^ ((seed + 1) * 83492791);
            h = (h ^ (int)((uint)h >> 15)) * (int)2246822519u;
            uint u = (uint)(h ^ (int)((uint)h >> 13));
            int count = Mathf.Min(sprites.Length, Weights.Length), sum = 0;
            for (int i = 0; i < count; i++) sum += Weights[i];
            int left = (int)(u % (uint)sum);
            for (int i = 0; i < count; i++)
            {
                left -= Weights[i];
                if (left < 0) return i;
            }
            return 0;
        }
    }

    public override void GetTileData(Vector3Int position, ITilemap tilemap, ref TileData data)
    {
        data.color = Color.white;
        data.transform = Matrix4x4.identity;
        data.flags = TileFlags.LockTransform;
        data.colliderType = kind == Kind.Wall || kind == Kind.LowWall || kind == Kind.Pit ? Tile.ColliderType.Grid : Tile.ColliderType.None;
        data.sprite = null;
        if (sprites == null || sprites.Length == 0) return;
        if (kind == Kind.Floor)
        {
            data.sprite = sprites[Variant(position)];
            return;
        }
        int mask = 0;
        for (int i = 0; i < 8; i++)
            if (Joins(tilemap.GetTile(position + Around[i]))) mask |= 1 << i;
        data.sprite = sprites[Mathf.Max(0, System.Array.IndexOf(masks, Reduce(mask)))];
    }
}
`,
  'Runtime/PaintedDepthCamera.cs': `// Made by PredatorPaint
using UnityEngine;

/// Put this on the camera: what stands lower on the screen is drawn in front.
/// Characters need Sorting Order 0, Sprite Sort Point = Pivot and the pivot at the feet.
[ExecuteAlways, RequireComponent(typeof(Camera))]
public class PaintedDepthCamera : MonoBehaviour
{
    void OnEnable()
    {
        var cam = GetComponent<Camera>();
        cam.transparencySortMode = TransparencySortMode.CustomAxis;
        cam.transparencySortAxis = Vector3.up;
    }
}
`,
  'Runtime/PaintedFlipbook.cs': `// Made by PredatorPaint
using UnityEngine;

/// Plays a few pictures in a loop, used for torch and brazier flames.
[RequireComponent(typeof(SpriteRenderer))]
public class PaintedFlipbook : MonoBehaviour
{
    public Sprite[] frames;
    public float fps = 14;
    SpriteRenderer view;
    float offset;

    void Awake()
    {
        view = GetComponent<SpriteRenderer>();
        offset = Random.value * 10;
    }

    void Update()
    {
        if (frames != null && frames.Length > 0) view.sprite = frames[(int)((Time.time + offset) * fps) % frames.Length];
    }
}
`,
};

/** One importer per kit; it finds its files next to itself. */
export function unityDungeonImporter(kitName: string): string {
  const id = safeName(kitName);
  return `// Made by PredatorPaint
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.Tilemaps;

public static class PaintedDungeonImporter_${id}
{
    [Serializable] class Sheet { public string name; public bool normal; public int columns, count, cellWidth, cellHeight; }
    [Serializable] class Box { public float x, y, w, h; }
    [Serializable] class Flame { public float x, y, scale; }
    [Serializable] class FlameArt { public int width, height, frames; public float pivotX, pivotY, fps; }
    [Serializable] class Prop { public string name, layer; public int x, y, width, height; public float pivotY; public Box[] boxes, triggers; public Flame[] flame; }
    [Serializable] class Cell { public int x, y; public string kind; }
    [Serializable] class Spot { public string name; public float x, y; }
    [Serializable] class Room { public string name; public int seed, columns, rows; public Cell[] cells; public Spot[] props, markers; }
    [Serializable] class Kit
    {
        public string name; public int gridSize, tileWidth, tileHeight, pad, floorVariants;
        public int[] blobMasks; public Sheet[] sheets; public FlameArt flame; public Prop[] props; public Room[] rooms;
    }

    [MenuItem("Tools/PredatorPaint/Import Dungeon (${id})")]
    public static void Import()
    {
        string script = AssetDatabase.FindAssets("PaintedDungeonImporter_${id} t:MonoScript").Select(AssetDatabase.GUIDToAssetPath).First();
        string root = Path.GetDirectoryName(Path.GetDirectoryName(script)).Replace('\\\\', '/');
        var kit = JsonUtility.FromJson<Kit>(File.ReadAllText(root + "/dungeon.json"));
        foreach (string dir in new[] { "Tiles", "Prefabs" })
            if (!AssetDatabase.IsValidFolder(root + "/" + dir)) AssetDatabase.CreateFolder(root, dir);

        foreach (string png in Directory.GetFiles(root + "/Textures", "*.png")) SetUpTexture(png.Replace('\\\\', '/'));

        var tiles = new Dictionary<string, PaintedAutoTile>();
        foreach (var sheet in kit.sheets) tiles[sheet.name] = MakeTile(root, kit, sheet);
        tiles["door"] = MakeTile(root, kit, new Sheet { name = "door" });
        var flames = MakeFlames(root, kit);
        var prefabs = kit.props.ToDictionary(p => p.name, p => MakeProp(root, kit, p, flames));
        foreach (var room in kit.rooms) MakeRoom(root, kit, room, tiles, prefabs);
        AssetDatabase.SaveAssets();
        Debug.Log("[PredatorPaint] Imported dungeon '" + kit.name + "': " + kit.props.Length + " props, " + kit.rooms.Length + " rooms in " + root + "/Prefabs");
    }

    static void SetUpTexture(string path)
    {
        var importer = (TextureImporter)AssetImporter.GetAtPath(path);
        importer.textureType = path.EndsWith("_n.png") ? TextureImporterType.NormalMap : TextureImporterType.Default;
        importer.alphaIsTransparency = !path.EndsWith("_n.png");
        importer.mipmapEnabled = false;
        importer.npotScale = TextureImporterNPOTScale.None;
        importer.maxTextureSize = 8192;
        importer.wrapMode = TextureWrapMode.Clamp;
        importer.filterMode = FilterMode.Bilinear;
        importer.textureCompression = TextureImporterCompression.CompressedHQ;
        importer.SaveAndReimport();
    }

    static Sprite MakeSprite(string root, Kit kit, string texture, Rect rect, Vector2 pivot, string name)
    {
        var color = AssetDatabase.LoadAssetAtPath<Texture2D>(root + "/Textures/" + texture + ".png");
        var normal = AssetDatabase.LoadAssetAtPath<Texture2D>(root + "/Textures/" + texture + "_n.png");
        var extra = normal == null ? null : new[] { new SecondarySpriteTexture { name = "_NormalMap", texture = normal } };
        var sprite = Sprite.Create(color, rect, pivot, kit.gridSize, 0, SpriteMeshType.FullRect, Vector4.zero, false, extra);
        sprite.name = name;
        return sprite;
    }

    /// Keeps the asset file when importing again, so painted levels stay connected.
    static T Keep<T>(string path) where T : ScriptableObject
    {
        var asset = AssetDatabase.LoadAssetAtPath<T>(path);
        if (asset == null)
        {
            asset = ScriptableObject.CreateInstance<T>();
            AssetDatabase.CreateAsset(asset, path);
        }
        return asset;
    }

    /// Sprites that already exist are updated in place, for the same reason.
    static Sprite[] Store(string path, Sprite[] fresh)
    {
        var old = AssetDatabase.LoadAllAssetsAtPath(path).OfType<Sprite>().GroupBy(s => s.name).ToDictionary(g => g.Key, g => g.First());
        var main = AssetDatabase.LoadMainAssetAtPath(path);
        var result = new Sprite[fresh.Length];
        for (int i = 0; i < fresh.Length; i++)
        {
            if (old.TryGetValue(fresh[i].name, out var kept))
            {
                EditorUtility.CopySerialized(fresh[i], kept);
                UnityEngine.Object.DestroyImmediate(fresh[i]);
                old.Remove(kept.name);
                result[i] = kept;
            }
            else
            {
                AssetDatabase.AddObjectToAsset(fresh[i], main);
                result[i] = fresh[i];
            }
        }
        foreach (var gone in old.Values) UnityEngine.Object.DestroyImmediate(gone, true);
        return result;
    }

    static PaintedAutoTile MakeTile(string root, Kit kit, Sheet sheet)
    {
        string path = root + "/Tiles/" + sheet.name + ".asset";
        var tile = Keep<PaintedAutoTile>(path);
        tile.kind = sheet.name == "floor" ? PaintedAutoTile.Kind.Floor
            : sheet.name == "wall" ? PaintedAutoTile.Kind.Wall
            : sheet.name == "low" ? PaintedAutoTile.Kind.LowWall
            : sheet.name == "pit" ? PaintedAutoTile.Kind.Pit
            : sheet.name == "shadow" ? PaintedAutoTile.Kind.Shadow : PaintedAutoTile.Kind.Door;
        tile.masks = kit.blobMasks;
        if (sheet.count > 0)
        {
            int w = sheet.cellWidth, h = sheet.cellHeight, rows = (sheet.count + sheet.columns - 1) / sheet.columns;
            int total = rows * (h + 2 * kit.pad);
            tile.sprites = Store(path, Enumerable.Range(0, sheet.count).Select(i =>
            {
                float x = i % sheet.columns * (w + 2 * kit.pad) + kit.pad;
                float y = total - (i / sheet.columns + 1) * (h + 2 * kit.pad) + kit.pad;
                return MakeSprite(root, kit, sheet.name, new Rect(x, y, w, h), new Vector2(0.5f, 0), sheet.name + "_" + i);
            }).ToArray());
        }
        EditorUtility.SetDirty(tile);
        return tile;
    }

    static Sprite[] MakeFlames(string root, Kit kit)
    {
        if (kit.flame == null || kit.flame.frames == 0) return null;
        string path = root + "/Tiles/flame.asset";
        Keep<Tile>(path);
        var f = kit.flame;
        return Store(path, Enumerable.Range(0, f.frames).Select(i =>
            MakeSprite(root, kit, "flame", new Rect(i * f.width, 0, f.width, f.height), new Vector2(f.pivotX, f.pivotY), "flame_" + i)).ToArray());
    }

    static GameObject MakeProp(string root, Kit kit, Prop prop, Sprite[] flames)
    {
        string spritePath = root + "/Tiles/prop_" + prop.name + ".asset";
        Keep<Tile>(spritePath);
        var texture = AssetDatabase.LoadAssetAtPath<Texture2D>(root + "/Textures/props.png");
        var rect = new Rect(prop.x, texture.height - prop.y - prop.height, prop.width, prop.height);
        var sprite = Store(spritePath, new[] { MakeSprite(root, kit, "props", rect, new Vector2(0.5f, prop.pivotY), prop.name) })[0];
        var go = new GameObject(prop.name);
        var view = go.AddComponent<SpriteRenderer>();
        view.sprite = sprite;
        view.spriteSortPoint = SpriteSortPoint.Pivot;
        view.sortingOrder = prop.layer == "flat" ? -20 : 0;
        foreach (var b in prop.boxes) AddBox(go, b, false);
        foreach (var b in prop.triggers) AddBox(go, b, true);
        foreach (var f in prop.flame)
        {
            if (flames == null) continue;
            var fire = new GameObject("flame");
            fire.transform.SetParent(go.transform, false);
            // Slightly in front of its holder
            fire.transform.localPosition = new Vector3(f.x, f.y, 0);
            fire.transform.localScale = Vector3.one * f.scale;
            var fireView = fire.AddComponent<SpriteRenderer>();
            fireView.sprite = flames[0];
            fireView.sortingOrder = 1;
            var book = fire.AddComponent<PaintedFlipbook>();
            book.frames = flames;
            book.fps = kit.flame.fps;
        }
        if (prop.flame.Length > 0)
        {
            // Holder and flame are sorted as one object
            go.AddComponent<UnityEngine.Rendering.SortingGroup>();
        }
        var prefab = PrefabUtility.SaveAsPrefabAsset(go, root + "/Prefabs/" + prop.name + ".prefab");
        UnityEngine.Object.DestroyImmediate(go);
        return prefab;
    }

    static void AddBox(GameObject go, Box b, bool trigger)
    {
        var box = go.AddComponent<BoxCollider2D>();
        box.offset = new Vector2(b.x, b.y);
        box.size = new Vector2(b.w, b.h);
        box.isTrigger = trigger;
    }

    static Tilemap Layer(Transform grid, string name, int order, bool solid)
    {
        var go = new GameObject(name);
        go.transform.SetParent(grid, false);
        var map = go.AddComponent<Tilemap>();
        map.tileAnchor = new Vector3(0.5f, 0, 0);
        var view = go.AddComponent<TilemapRenderer>();
        view.sortingOrder = order;
        view.mode = order == 0 ? TilemapRenderer.Mode.Individual : TilemapRenderer.Mode.Chunk;
        if (solid)
        {
            go.AddComponent<Rigidbody2D>().bodyType = RigidbodyType2D.Static;
            go.AddComponent<TilemapCollider2D>().compositeOperation = Collider2D.CompositeOperation.Merge;
            go.AddComponent<CompositeCollider2D>().geometryType = CompositeCollider2D.GeometryType.Polygons;
        }
        return map;
    }

    static void MakeRoom(string root, Kit kit, Room room, Dictionary<string, PaintedAutoTile> tiles, Dictionary<string, GameObject> prefabs)
    {
        // Rooms may use different seeds, so each gets its own floor tile.
        string floorPath = root + "/Tiles/floor_seed" + room.seed + ".asset";
        var floorTile = Keep<PaintedAutoTile>(floorPath);
        floorTile.kind = PaintedAutoTile.Kind.Floor;
        floorTile.sprites = tiles["floor"].sprites;
        floorTile.masks = kit.blobMasks;
        floorTile.seed = room.seed;
        EditorUtility.SetDirty(floorTile);

        var go = new GameObject(room.name);
        go.AddComponent<Grid>().cellSize = new Vector3(1, (float)kit.tileHeight / kit.gridSize, 1);
        var floor = Layer(go.transform, "Floor", -30, false);
        var pit = Layer(go.transform, "Pits", -29, true);
        var shadow = Layer(go.transform, "Shadows", -28, false);
        var walls = Layer(go.transform, "Walls", 0, true);
        foreach (var c in room.cells)
        {
            var at = new Vector3Int(c.x, c.y, 0);
            if (c.kind == "floor") floor.SetTile(at, floorTile);
            else if (c.kind == "pit") pit.SetTile(at, tiles["pit"]);
            else walls.SetTile(at, tiles[c.kind]);
            if (c.kind == "floor" || c.kind == "pit") shadow.SetTile(at, tiles["shadow"]);
        }
        var props = new GameObject("Props").transform;
        props.SetParent(go.transform, false);
        foreach (var p in room.props)
        {
            var copy = (GameObject)PrefabUtility.InstantiatePrefab(prefabs[p.name], props);
            // Wall-mounted props share the wall's line, a hair in front of it.
            float lift = kit.props.First(k => k.name == p.name).layer == "object" ? 0 : -0.002f;
            copy.transform.localPosition = new Vector3(p.x, p.y + lift, 0);
        }
        foreach (var m in room.markers)
        {
            var mark = new GameObject("Marker " + m.name).transform;
            mark.SetParent(go.transform, false);
            mark.localPosition = new Vector3(m.x, m.y, 0);
        }
        PrefabUtility.SaveAsPrefabAsset(go, root + "/Prefabs/Room_" + room.name + ".prefab");
        UnityEngine.Object.DestroyImmediate(go);
    }
}
#endif
`;
}
