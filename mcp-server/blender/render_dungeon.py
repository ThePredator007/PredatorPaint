"""Renders a dungeon kit (autotiles and props) with the camera and light of the characters.

Run by the MCP server:  blender -b --factory-startup -P render_dungeon.py -- job.json
Writes color, normal and shadow atlases and manifest.json into job["outDir"].

World units are character heights. A tile is 1 wide and `depth` deep, so that it covers a whole
number of pixels under the tilted camera. +X is right, +Y is away from the viewer.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from dungeon_parts import floor_tile, make_prop, pit_tile, set_view, wall_tile  # noqa: E402
from sprite_items import linear  # noqa: E402
from sprite_scene import add_lights, fail, import_file, stylize  # noqa: E402

SS = 3  # rendered larger, then averaged down for exact tile borders
N, NE, E, SE, S, SW, W, NW = (1 << i for i in range(8))


def blob_masks():
    """The 47 neighbor combinations that look different: a corner matters only between two sides."""
    out = set()
    for m in range(256):
        for corner, a, b in ((NE, N, E), (SE, S, E), (SW, S, W), (NW, N, W)):
            if not (m & a and m & b):
                m &= ~corner
        out.add(m)
    return sorted(out)


def stone_material(theme):
    """Vertex color, broken up by brush-like noise that repeats every tile."""
    mat = bpy.data.materials.new("stone")
    mat.use_nodes = True
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")

    def math_node(op, a, b=None, c=None):
        n = nodes.new("ShaderNodeMath")
        n.operation = op
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                links.new(v, n.inputs[i])
        return n.outputs[0]

    def attribute(name):
        n = nodes.new("ShaderNodeAttribute")
        n.attribute_name = name
        return n

    def mix(kind, fac, a, b):
        n = nodes.new("ShaderNodeMix")
        n.data_type = "RGBA"
        n.blend_type = kind
        ins = [s for s in n.inputs if s.enabled]
        for sock, v in zip(ins, (fac, a, b)):
            if isinstance(v, (int, float, tuple)):
                sock.default_value = v
            else:
                links.new(v, sock)
        return next(o for o in n.outputs if o.enabled)

    col = attribute("tint").outputs["Color"]
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(attribute("loc").outputs["Vector"], sep.inputs[0])
    x, y, z = sep.outputs
    info = nodes.new("ShaderNodeSeparateXYZ")
    links.new(attribute("info").outputs["Vector"], info.inputs[0])
    glow, moss_amount, seed = info.outputs
    ax = math_node("MULTIPLY", x, 2 * math.pi)
    ay = math_node("MULTIPLY", y, 2 * math.pi)

    def noise(k, kz, detail, offset):
        vec = nodes.new("ShaderNodeCombineXYZ")
        for i, v in enumerate((math_node("COSINE", ax), math_node("SINE", ax), math_node("COSINE", ay))):
            links.new(math_node("MULTIPLY", v, k), vec.inputs[i])
        w = math_node("ADD", math_node("MULTIPLY", math_node("SINE", ay), k), math_node("MULTIPLY", z, kz))
        n = nodes.new("ShaderNodeTexNoise")
        n.noise_dimensions = "4D"
        n.inputs["Scale"].default_value = 1
        n.inputs["Detail"].default_value = detail
        links.new(vec.outputs[0], n.inputs["Vector"])
        links.new(math_node("ADD", w, offset), n.inputs["W"])
        return next(o for o in n.outputs if o.type == "VALUE")

    # Broad brush strokes, then small chips.
    broad = math_node("MULTIPLY_ADD", math_node("SUBTRACT", noise(1.5, 6, 2, 0), 0.5), 1.1, 1.0)
    chips = math_node("MULTIPLY", math_node("GREATER_THAN", noise(5, 22, 1, 40), 0.66), -0.13)
    value = math_node("ADD", broad, chips)
    shade = nodes.new("ShaderNodeCombineColor")
    for i in range(3):
        links.new(value, shade.inputs[i])
    painted = mix("MULTIPLY", 1.0, col, shade.outputs[0])
    # Moss differs between variants, so it fades out before the tile border.
    fade_x = math_node("MULTIPLY", math_node("SINE", math_node("MULTIPLY", x, math.pi)), 1.0)
    fade_y = math_node("SINE", math_node("MULTIPLY", y, math.pi))
    fade = math_node("POWER", math_node("ABSOLUTE", math_node("MULTIPLY", fade_x, fade_y)), 0.35)
    growth = math_node("MULTIPLY", noise(2.2, 9, 3, seed), fade)
    is_moss = math_node("GREATER_THAN", math_node("MULTIPLY", growth, moss_amount), 0.47)
    painted = mix("MIX", is_moss, painted, linear(theme["moss"]))
    links.new(painted, bsdf.inputs["Base Color"])
    stylize(mat, "soft", theme["brightness"])

    # Lava, water and flames keep their own color: toon bands instead of light.
    out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
    lit = out.inputs["Surface"].links[0].from_socket
    ramp = nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.interpolation = "CONSTANT"
    dark, mid, light, top = theme["liquid"]
    while len(cr.elements) < 4:
        cr.elements.new(0.5)
    for el, pos, c in zip(cr.elements, (0, 0.46, 0.55, 0.64), (dark, mid, light, top)):
        el.position, el.color = pos, linear(c)
    links.new(noise(1.15, 0, 1, 7), ramp.inputs[0])
    emit = nodes.new("ShaderNodeEmission")
    links.new(ramp.outputs[0], emit.inputs[0])
    both = nodes.new("ShaderNodeMixShader")
    links.new(math_node("GREATER_THAN", glow, 0.75), both.inputs[0])
    links.new(lit, both.inputs[1])
    links.new(emit.outputs[0], both.inputs[2])
    plain = nodes.new("ShaderNodeEmission")
    links.new(col, plain.inputs[0])
    final = nodes.new("ShaderNodeMixShader")
    is_plain = math_node("MULTIPLY", math_node("GREATER_THAN", glow, 0.25), math_node("LESS_THAN", glow, 0.75))
    links.new(is_plain, final.inputs[0])
    links.new(both.outputs[0], final.inputs[1])
    links.new(plain.outputs[0], final.inputs[2])
    links.new(final.outputs[0], out.inputs["Surface"])
    return mat


def data_material(up, view):
    """Screen-space normal in red and green, distance from the viewer in blue."""
    mat = bpy.data.materials.new("data")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    rgb = nt.nodes.new("ShaderNodeCombineColor")

    def dot(source, axis, sock):
        n = nt.nodes.new("ShaderNodeVectorMath")
        n.operation = "DOT_PRODUCT"
        nt.links.new(geo.outputs[source], n.inputs[0])
        n.inputs[1].default_value = axis
        nt.links.new(n.outputs["Value"], sock)

    dot("Normal", (1, 0, 0), rgb.inputs[0])
    dot("Normal", up, rgb.inputs[1])
    dot("Position", view, rgb.inputs[2])
    # Emission clips negative colors, so shift everything into the positive range.
    add = nt.nodes.new("ShaderNodeVectorMath")
    add.operation = "ADD"
    add.inputs[1].default_value = (2, 2, 50)
    nt.links.new(rgb.outputs[0], add.inputs[0])
    emit = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(add.outputs[0], emit.inputs[0])
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(emit.outputs[0], out.inputs["Surface"])
    return mat


class Stage:
    def __init__(self, job):
        self.job = job
        self.px = job["gridSize"]
        self.elev = math.radians(job["elevation"])
        self.sin, self.cos = math.sin(self.elev), math.cos(self.elev)
        self.tile_h = round(self.px * self.sin)
        self.depth = self.tile_h / (self.px * self.sin)
        self.up = Vector((0, self.sin, self.cos))
        self.view = Vector((0, self.cos, -self.sin))
        scene = self.scene = bpy.context.scene
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o)
        cam = bpy.data.cameras.new("cam")
        cam.type = "ORTHO"
        cam.clip_start, cam.clip_end = 0.1, 400
        self.cam = bpy.data.objects.new("cam", cam)
        self.cam.rotation_euler = (math.pi / 2 - self.elev, 0, 0)
        scene.collection.objects.link(self.cam)
        scene.camera = self.cam
        add_lights(scene)
        for name in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
            try:
                scene.render.engine = name
                break
            except TypeError:
                continue
        scene.eevee.taa_render_samples = 1
        scene.render.filter_size = 0
        scene.render.film_transparent = True
        scene.render.resolution_percentage = 100
        scene.view_settings.view_transform = "Raw"
        scene.render.image_settings.file_format = "OPEN_EXR"
        scene.render.image_settings.color_mode = "RGBA"
        scene.render.image_settings.color_depth = "32"
        self.data = data_material(self.up, self.view)

    def shot(self, w, h, override):
        r = self.scene.render
        r.resolution_x, r.resolution_y = w, h
        r.filepath = os.path.join(self.job["outDir"], "shot.exr")
        bpy.context.view_layer.material_override = override
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(r.filepath, check_existing=False)
        img.colorspace_settings.name = "Non-Color"
        buf = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        bpy.data.images.remove(img)
        os.remove(r.filepath)
        return buf.reshape(h, w, 4)[::-1]

    def sheet(self, cells, width):
        """cells: [(object, w, h, foot)] in pixels; foot = rows below the ground origin, which sits at
        the horizontal middle. Returns rects and the full-size color and data pictures."""
        rects, x, y, row = [], 0, 0, 0
        for _, w, h, _ in cells:
            if x + w > width:
                x, y, row = 0, y + row, 0
            rects.append((x, y, w, h))
            x, row = x + w, max(row, h)
        height = y + row
        for (obj, _, _, foot), (rx, ry, rw, rh) in zip(cells, rects):
            obj.location = Vector(((rx + rw / 2) / self.px, 0, 0)) + self.up * ((height - ry - rh + foot) / self.px)
        self.cam.data.ortho_scale = max(width, height) / self.px
        middle = Vector((width / 2 / self.px, 0, 0)) + self.up * (height / 2 / self.px)
        self.cam.location = middle - self.view * 200
        w, h = width * SS, height * SS
        color = self.shot(w, h, None).copy()
        data = self.shot(w, h, self.data).copy()
        data[..., :3] -= np.array([2, 2, 50], dtype=np.float32) * (data[..., 3:] > 0.5)
        return rects, width, height, color, data


def grow(mask, r):
    out = mask.copy()
    for _ in range(r):
        p = np.pad(out, 1)
        out = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return out


def shrink_picture(a, k=SS):
    h, w = a.shape[0] // k, a.shape[1] // k
    return a.reshape(h, k, w, k, -1).mean((1, 3))


def finish(color, data, joined, ink, width):
    """Ink and averaging for one cell. joined = sides (l, r, t, b) that continue in the next tile."""
    solid = color[..., 3] > 0.5
    pad = 3 * SS
    l, r, t, b = joined
    wide = solid
    depth = np.where(solid, data[..., 2], 1e3)
    for axis, sides in ((0, (t, b)), (1, (l, r))):
        for at, on in enumerate(sides):
            size = [(0, 0), (0, 0)]
            size[axis] = (pad, 0) if at == 0 else (0, pad)
            wide = np.pad(wide, size, "edge") if on else np.pad(wide, size)
            depth = np.pad(depth, size, "edge") if on else np.pad(depth, size, constant_values=1e3)
    line = np.zeros_like(solid)
    if width > 0:
        steps = max(1, round(width * SS))
        rim = grow(~wide, steps) & wide
        near = depth
        for _ in range(max(1, steps // 2)):
            p = np.pad(near, 1, "edge")
            near = np.minimum.reduce([p[1:-1, 1:-1], p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
        rim |= wide & (depth - near > 0.055)
        line = rim[pad:-pad, pad:-pad]
    rgb = color[..., :3].copy()
    rgb[line] = ink
    a = solid[..., None].astype(np.float32)
    cover = shrink_picture(a)
    rgb = shrink_picture(np.clip(rgb, 0, 1) * a) / np.maximum(cover, 1e-6)
    srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.maximum(rgb, 1e-9), 1 / 2.4) - 0.055)
    nxy = data[..., :2] * a
    nz = np.sqrt(np.clip(1 - (nxy ** 2).sum(-1, keepdims=True), 0, 1)) * a
    n = shrink_picture(np.concatenate([nxy, nz], -1))
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    flat = np.array([0, 0, 1], dtype=np.float32)
    n = np.where(cover > 0, n, flat)
    return np.concatenate([srgb, cover], -1), np.concatenate([n * 0.5 + 0.5, cover], -1)


def save_png(path, a):
    h, w = a.shape[:2]
    img = bpy.data.images.new("out", w, h, alpha=True, float_buffer=False)
    img.alpha_mode = "STRAIGHT"
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.clip(a[::-1], 0, 1).astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def shadow_tiles(px, tile_h, masks):
    """Soft darkness on the floor next to walls. masks = neighbors that are open floor."""
    ys, xs = np.mgrid[0:tile_h, 0:px]
    x = (xs + 0.5) / px
    y = 1 - (ys + 0.5) / tile_h
    # offset of the neighbor, darkness, reach
    around = {N: (0, 1, 0.62, 0.5), W: (-1, 0, 0.5, 0.42), E: (1, 0, 0.3, 0.2), S: (0, -1, 0.25, 0.15)}
    corners = {NW: (-1, 1, 0.55, 0.45), NE: (1, 1, 0.4, 0.3), SW: (-1, -1, 0.3, 0.25), SE: (1, -1, 0.2, 0.15)}
    needs = {NW: N | W, NE: N | E, SW: S | W, SE: S | E}
    out = []
    for m in masks:
        light = np.ones((tile_h, px), dtype=np.float32)
        for bit, (ox, oy, dark, reach) in {**around, **corners}.items():
            if m & bit or (bit in needs and m & needs[bit] != needs[bit]):
                continue
            dx = np.maximum(0, np.maximum(ox - x, x - ox - 1))
            dy = np.maximum(0, np.maximum(oy - y, y - oy - 1))
            f = np.clip(1 - np.hypot(dx, dy) / reach, 0, 1)
            light *= 1 - dark * f * f * (3 - 2 * f)
        img = np.zeros((tile_h, px, 4), dtype=np.float32)
        img[..., :3] = (0.05, 0.03, 0.10)
        img[..., 3] = 1 - light
        out.append(img)
    return out


def main():
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as f:
        job = json.load(f)
    theme = job["theme"]
    st = Stage(job)
    px, tile_h = st.px, st.tile_h
    set_view(st.up)
    stone = stone_material(theme)
    line = float(job.get("outline", 0)) * px / 192
    ink = np.array(linear(theme["ink"])[:3], dtype=np.float32)
    masks = blob_masks()
    manifest = {"gridSize": px, "elevation": job["elevation"], "tileWidth": px, "tileHeight": tile_h, "blobMasks": masks, "sheets": [], "props": []}

    def build(mesh):
        """Cuts the geometry exactly at the tile border, then makes it an object."""
        obj = mesh.build(stone, st)
        st.scene.collection.objects.link(obj)
        return obj

    def tile_sheet(name, meshes, height_px, joined, columns=8):
        cells = [(build(m), px, height_px, 0) for m in meshes]
        rects, w, h, color, data = st.sheet(cells, px * min(columns, len(cells)))
        out = np.zeros((h, w, 4), dtype=np.float32)
        normal = np.zeros((h, w, 4), dtype=np.float32)
        for (rx, ry, rw, rh), j in zip(rects, joined):
            cut = np.s_[ry * SS:(ry + rh) * SS, rx * SS:(rx + rw) * SS]
            out[ry:ry + rh, rx:rx + rw], normal[ry:ry + rh, rx:rx + rw] = finish(color[cut], data[cut], j, ink, line)
        save_png(os.path.join(job["outDir"], f"{name}.png"), out)
        save_png(os.path.join(job["outDir"], f"{name}_n.png"), normal)
        manifest["sheets"].append({"name": name, "file": f"{name}.png", "normal": f"{name}_n.png", "columns": min(columns, len(cells)), "cellWidth": px, "cellHeight": height_px, "count": len(cells)})
        for c in cells:
            bpy.data.objects.remove(c[0])

    all_joined = (True, True, True, True)
    seed = int(job.get("seed", 1))
    floors = [floor_tile(k, theme, st.depth, seed) for k in range(job["floorVariants"])]
    tile_sheet("floor", floors, tile_h, [all_joined] * len(floors))
    for name, height in (("wall", job["wallHeight"]), ("low", job["lowHeight"])):
        rise = round(height * st.cos * px)
        real = rise / (st.cos * px)
        tiles = [wall_tile(m, theme, st.depth, real, seed, name == "low") for m in masks]
        # The front reaches down to the ground, which is joined to the floor and keeps its line.
        tile_sheet(name, tiles, tile_h + rise, [(bool(m & W), bool(m & E), bool(m & N), bool(m & S)) for m in masks])
        manifest[f"{name}Rise"] = rise
    tile_sheet("pit", [pit_tile(m, theme, st.depth, seed) for m in masks], tile_h, [all_joined] * len(masks))

    shadows = shadow_tiles(px, tile_h, masks)
    rows = [np.concatenate(shadows[i:i + 8] + [np.zeros_like(shadows[0])] * max(0, i + 8 - len(shadows)), 1) for i in range(0, len(shadows), 8)]
    save_png(os.path.join(job["outDir"], "shadow.png"), np.concatenate(rows, 0))
    manifest["sheets"].append({"name": "shadow", "file": "shadow.png", "columns": 8, "cellWidth": px, "cellHeight": tile_h, "count": len(masks)})

    # Props
    cells, infos = [], []
    for p in job["props"]:
        if p.get("path"):
            obj, info = import_prop(p, job)
            objs = obj
        else:
            mesh, info = make_prop(p["name"], theme, st.depth, job["wallHeight"], seed)
            objs = build(mesh)
        bpy.context.view_layer.update()
        pts = points(objs)
        sx = pts[:, 0] * px
        sy = (pts[:, 1] * st.sin + pts[:, 2] * st.cos) * px
        half = math.ceil(max(abs(sx.min()), abs(sx.max()))) + 4
        foot = math.ceil(-min(0, sy.min())) + 4
        if info.get("door"):
            half = px // 2  # joins the walls beside it
        cells.append((objs, half * 2, math.ceil(sy.max()) + 4 + foot, foot))
        infos.append({"name": p["name"], **info})
    if cells:
        width = max(px * 8, max(c[1] for c in cells))
        rects, w, h, color, data = st.sheet(cells, width)
        out = np.zeros((h, w, 4), dtype=np.float32)
        normal = np.zeros((h, w, 4), dtype=np.float32)
        for (rx, ry, rw, rh), info, c in zip(rects, infos, cells):
            cut = np.s_[ry * SS:(ry + rh) * SS, rx * SS:(rx + rw) * SS]
            out[ry:ry + rh, rx:rx + rw], normal[ry:ry + rh, rx:rx + rw] = finish(color[cut], data[cut], (bool(info.get("door")),) * 2 + (False,) * 2, ink, line)
            manifest["props"].append({**info, "x": rx, "y": ry, "width": rw, "height": rh, "foot": c[3]})
        save_png(os.path.join(job["outDir"], "props.png"), out)
        save_png(os.path.join(job["outDir"], "props_n.png"), normal)
        manifest["sheets"].append({"name": "props", "file": "props.png", "normal": "props_n.png"})

    with open(os.path.join(job["outDir"], "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f)
    print("SPRITE_DONE")


def points(root):
    out = []
    for o in [root, *root.children_recursive]:
        if o.type == "MESH":
            v = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
            o.data.vertices.foreach_get("co", v)
            m = np.array(o.matrix_world)
            out.append(v.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
    return np.concatenate(out)


def import_prop(p, job):
    """A model file as prop: standing on the ground, scaled to the wanted height."""
    if not os.path.isfile(p["path"]):
        fail(f"File not found: {p['path']}")
    objs, _ = import_file(p["path"])
    meshes = [o for o in objs if o.type == "MESH"]
    if not meshes:
        fail(f"{p['path']} contains no mesh.")
    root = bpy.data.objects.new(p["name"], None)
    bpy.context.scene.collection.objects.link(root)
    bpy.context.view_layer.update()
    for o in objs:
        if o.parent not in objs:
            m = o.matrix_world.copy()
            o.parent = root
            o.matrix_parent_inverse = Matrix()
            o.matrix_world = m
    root.rotation_euler = (0, 0, math.radians(p.get("yaw", 0)))
    bpy.context.view_layer.update()
    pts = points(root)
    scale = p.get("height", 0.5) / max(1e-6, float(np.ptp(pts[:, 2])))
    root.scale = (scale,) * 3
    bpy.context.view_layer.update()
    pts = points(root)
    shift = Vector(((pts[:, 0].min() + pts[:, 0].max()) / -2, (pts[:, 1].min() + pts[:, 1].max()) / -2, -pts[:, 2].min()))
    holder = bpy.data.objects.new(p["name"] + "_stand", None)
    bpy.context.scene.collection.objects.link(holder)
    root.parent = holder
    root.location = shift
    for o in meshes:
        if not o.data.materials:
            o.data.materials.append(bpy.data.materials.new("plain"))
        for slot in o.material_slots:
            if slot.material is None:
                slot.material = bpy.data.materials.new("plain")
            slot.material.use_nodes = True
            stylize(slot.material, "soft", 2.2)
    size = np.ptp(pts, axis=0)
    solid = p.get("solid", True)
    return holder, {"mount": "floor", "footprint": [round(float(size[0]), 3), round(float(size[1]), 3)] if solid else None}


try:
    main()
except SystemExit:
    raise
except Exception as exc:  # reported to the MCP caller
    import traceback

    traceback.print_exc()
    fail(f"{type(exc).__name__}: {exc}")
