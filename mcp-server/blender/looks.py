"""Drawing styles: how a finished model turns into a picture. The model, its motions and its size stay the same.

"soft", "cel" and "original" are in sprite_scene.py. Each entry here:
bands: colors of the light from dark to bright (position, color), hard: sharp steps between them,
detail: True draws patterns and textures for every pixel, texture: strength of the surface texture.
"""
import bmesh
import bpy
import numpy as np

LOOKS = {
    "lowpoly": {"detail": False, "texture": 0, "hard": False, "color": (1.06, 1.05),
                "bands": [(0.0, (0.2, 0.22, 0.42)), (0.3, (0.44, 0.44, 0.62)), (0.65, (0.8, 0.77, 0.74)), (1.0, (1.12, 1.03, 0.86))]},
    "anime": {"detail": True, "texture": 0, "hard": True, "color": (1.06, 1.1), "rim": 0.5,
              "bands": [(0.0, (0.42, 0.34, 0.62)), (0.3, (0.62, 0.52, 0.76)), (0.62, (1.0, 0.98, 0.95))]},
    "comic": {"detail": True, "texture": 0, "hard": True, "color": (1.08, 1.08),
              "bands": [(0.0, (0.03, 0.02, 0.06)), (0.34, (0.66, 0.62, 0.7)), (0.7, (1.08, 1.02, 0.88))]},
    "clay": {"detail": True, "texture": 0, "hard": False, "color": (0.82, 1.15),
             "bands": [(0.0, (0.24, 0.17, 0.24)), (0.35, (0.5, 0.42, 0.44)), (0.75, (0.86, 0.8, 0.76)), (1.0, (1.04, 0.98, 0.92))]},
    "flat": {"detail": True, "texture": 0, "hard": True, "color": (1.04, 1.05),
             "bands": [(0.0, (0.72, 0.68, 0.8)), (0.36, (1.0, 1.0, 1.0))]},
    "rendered": {"detail": True, "texture": 1, "color": (0.98, 1.05)},
}
MATT = ("clay", "flat")  # no shine at all


def detailed(look):
    return look == "soft" or LOOKS.get(look, {}).get("detail", False)


def _apply(obj, mod):
    with bpy.context.temp_override(active_object=obj, object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
        bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        bpy.ops.object.modifier_apply(modifier=mod.name)


def part_colors(bm):
    """Cuts the surface where one color meets another, so that trims and stripes keep straight borders."""
    layer = bm.verts.layers.float_color.get("tint")
    if not layer:
        return
    color = {f: np.median([v[layer][:3] for v in f.verts], axis=0) for f in bm.faces}
    cut = [e for e in bm.edges if len(e.link_faces) == 2 and np.abs(color[e.link_faces[0]] - color[e.link_faces[1]]).max() > 0.09]
    if 0 < len(cut) < len(bm.edges) * 0.3:  # more than that is a texture, not a border
        bmesh.ops.split_edges(bm, edges=cut)


def lining(obj, bm):
    """The same plate in one color, just below: closes the cracks that open along the trims."""
    tint = bm.verts.layers.float_color.get("tint")
    if not tint:
        return None
    under = obj.copy()
    under.data = obj.data.copy()
    bpy.context.scene.collection.objects.link(under)
    b = bm.copy()
    b.verts.ensure_lookup_table()
    layer = b.verts.layers.float_color["tint"]
    color = np.median([v[layer][:] for v in b.verts], axis=0)
    for v in b.verts:
        v[layer] = color
    b.to_mesh(under.data)
    b.free()
    return under


def facet(obj, size=1.0, edge=0.075):
    """Rebuilds a part from few flat triangles with one color each. size: of the model in the units of the mesh."""
    if obj.get("facet") or not obj.data.polygons:
        return
    obj["facet"] = 1
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    me = obj.data
    if not obj.get("thin"):
        # The melted surface has a point every few millimeters; doubled points would keep it from closing up.
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5 * size)
        area, now = sum(f.calc_area() for f in bm.faces) / size ** 2, sum(len(f.verts) - 2 for f in bm.faces)
        surf = bm.verts.layers.float_color.get("surf")
        plate = [v for v in bm.verts if v[surf][0] > 0.5] if surf else []
        armor = len(plate) > len(bm.verts) / 2
        under = None
        if armor:  # flat sides cut corners, so what lies under a thin plate would stick out of it
            bm.normal_update()
            for v in plate:
                v.co += v.normal * 0.007 * size
            under = lining(obj, bm)
            for v in plate:
                v.co += v.normal * 0.006 * size
        part_colors(bm)
        bm.to_mesh(me)
        bm.free()
        # Small parts get smaller triangles, or a hand would turn into a pebble.
        fine = edge * min(1.0, max(0.42, (area / 0.35) ** 0.35)) * (0.75 if armor else 1)
        want = max(28, area / (0.43 * fine * fine))
        if want < now:
            mod = obj.modifiers.new("facet", "DECIMATE")
            mod.ratio = want / now
            _apply(obj, mod)
            if under:
                mod = under.modifiers.new("facet", "DECIMATE")
                mod.ratio = want / now
                _apply(under, mod)
                with bpy.context.temp_override(active_object=obj, object=obj, selected_objects=[obj, under], selected_editable_objects=[obj, under]):
                    bpy.ops.object.join()
                under = None
            me = obj.data
        if under:
            bpy.data.objects.remove(under)
        me.shade_flat()
    if not me.color_attributes or not me.polygons:
        return
    old = me.color_attributes.get("tint") or me.color_attributes[0]
    if old.domain != "POINT":
        return
    n = len(me.vertices)
    point = np.empty(n * 4, np.float32)
    old.data.foreach_get("color", point)
    corner, count = np.empty(len(me.loops), np.int32), np.empty(len(me.polygons), np.int32)
    me.loops.foreach_get("vertex_index", corner)
    me.polygons.foreach_get("loop_total", count)
    c = point.reshape(-1, 4)[corner]
    face = np.repeat(np.arange(len(count)), count)
    mean = np.stack([np.bincount(face, c[:, i], len(count)) / count for i in range(4)], 1)
    # The corner closest to the mean, not the mean itself: borders between two colors stay clean.
    off = ((c - mean[face]) ** 2).sum(1)
    order = np.lexsort((off, face))
    first = np.concatenate([[0], np.cumsum(count)[:-1]])
    flat = c if obj.get("thin") else c[order[first]][face]  # the face is painted, not cut
    name, kind = old.name, old.data_type
    me.color_attributes.remove(old)
    me.color_attributes.new(name, kind, "CORNER").data.foreach_set("color", flat.astype(np.float32).ravel())


def _math(nt, op, a, b=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation, n.use_clamp = op, clamp
    for i, v in enumerate((a, b)):
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        elif v is not None:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def colored(nt, src, flat, look):
    """The colors of the model as this style likes them: (saturation, brightness)."""
    want = LOOKS.get(look, {}).get("color")
    if not want:
        return src
    n = nt.nodes.new("ShaderNodeHueSaturation")
    n.inputs["Saturation"].default_value, n.inputs["Value"].default_value = want
    if src:
        nt.links.new(src, n.inputs["Color"])
    else:
        n.inputs["Color"].default_value = (*flat[:3], 1)
    return n.outputs[0]


def rim_light(nt, color, normal, strength):
    """A clean bright edge along the upper side, as on anime figures."""
    geo, up, dot = nt.nodes.new("ShaderNodeNewGeometry"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    nor = normal or geo.outputs["Normal"]
    nt.links.new(nor, up.inputs[0])
    nt.links.new(nor, dot.inputs[0])
    nt.links.new(geo.outputs["Incoming"], dot.inputs[1])
    edge = _math(nt, "MULTIPLY", _math(nt, "LESS_THAN", dot.outputs["Value"], 0.42), _math(nt, "GREATER_THAN", up.outputs[2], 0.05))
    out = nt.nodes.new("ShaderNodeVectorMath")
    out.operation = "SCALE"
    nt.links.new(color, out.inputs[0])
    nt.links.new(_math(nt, "ADD", 1.0, _math(nt, "MULTIPLY", edge, strength)), out.inputs["Scale"])
    return out


def halftone(nt, light, color, pitch):
    """Printed dots in the half shade, as in old comics. They belong to the paper, not to the body."""
    at, turn, cut = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeMapping"), nt.nodes.new("ShaderNodeSeparateXYZ")
    turn.inputs["Rotation"].default_value[2] = 0.785
    turn.inputs["Scale"].default_value = (1 / pitch,) * 3
    nt.links.new(at.outputs["Camera"], turn.inputs["Vector"])
    nt.links.new(turn.outputs[0], cut.inputs[0])
    away = [_math(nt, "SUBTRACT", _math(nt, "FRACT", cut.outputs[i]), 0.5) for i in (0, 1)]
    r = _math(nt, "SQRT", _math(nt, "ADD", _math(nt, "MULTIPLY", away[0], away[0]), _math(nt, "MULTIPLY", away[1], away[1])))
    # Bigger dots where it is darker, none in full light or full shadow
    size = _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", 0.86, light, True), 0.95)
    dot = _math(nt, "MULTIPLY", _math(nt, "LESS_THAN", r, size), _math(nt, "GREATER_THAN", light, 0.34))
    out = nt.nodes.new("ShaderNodeVectorMath")
    out.operation = "SCALE"
    nt.links.new(color, out.inputs[0])
    nt.links.new(_math(nt, "SUBTRACT", 1.0, _math(nt, "MULTIPLY", dot, 0.62)), out.inputs["Scale"])
    return out


def kneaded(nt, size, scale):
    """Dents and finger marks of modelling clay."""
    at = nt.nodes.new("ShaderNodeTexCoord")
    high = None
    for wide, deep in ((0.085, 0.016), (0.02, 0.0035)):
        n = nt.nodes.new("ShaderNodeTexNoise")
        nt.links.new(at.outputs["Object"], n.inputs["Vector"])
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = 1 / wide, 1
        h = _math(nt, "MULTIPLY", n.outputs[0], deep)
        high = h if high is None else _math(nt, "ADD", high, h)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = scale
    nt.links.new(high, bump.inputs["Height"])
    return bump.outputs[0]


def physical(nt, src, flat, normal, surf, brightness):
    """Real materials under real light, like the pre-rendered heroes of isometric role-playing games."""
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    if src:
        nt.links.new(src, b.inputs["Base Color"])
    else:
        b.inputs["Base Color"].default_value = (*flat[:3], 1)
    b.inputs["Roughness"].default_value = 0.72
    if normal:
        nt.links.new(normal, b.inputs["Normal"])
    if surf:
        def data(name):
            a, s = nt.nodes.new("ShaderNodeVertexColor"), nt.nodes.new("ShaderNodeSeparateColor")
            a.layer_name = name
            nt.links.new(a.outputs["Color"], s.inputs[0])
            return s.outputs
        a, a2 = data("surf"), data("surf2")
        nt.links.new(_math(nt, "MULTIPLY", a[0], 0.85), b.inputs["Metallic"])
        nt.links.new(_math(nt, "SUBTRACT", 0.8, _math(nt, "MULTIPLY", a[1], 0.45)), b.inputs["Roughness"])
        nt.links.new(_math(nt, "MULTIPLY", a2[1], 2.5), b.inputs["Emission Strength"])
        if src:
            nt.links.new(src, b.inputs["Emission Color"])
    return b


def studio(scene, brightness):
    """Light for "rendered": a warm key with soft shadows, a cool rim from behind, a sky for metal to mirror."""
    for o in [o for o in scene.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(o)
    from math import radians
    for name, energy, rot, color, shadow in (
        ("key", 5.2, (46, 0, -42), (1, 0.93, 0.82), True),
        ("rim", 5.0, (-58, 0, -30), (0.62, 0.76, 1), False),
        ("fill", 2.2, (62, 0, 35), (0.75, 0.82, 1), False),
    ):
        d = bpy.data.lights.new(name, "SUN")
        d.energy, d.color, d.use_shadow, d.angle = energy * brightness, color, shadow, radians(6)
        o = bpy.data.objects.new(name, d)
        o.rotation_euler = [radians(r) for r in rot]
        scene.collection.objects.link(o)
    nt = scene.world.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    at, up, ramp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(at.outputs["Generated"], up.inputs[0])
    nt.links.new(_math(nt, "ADD", _math(nt, "MULTIPLY", up.outputs[2], 0.5), 0.5), ramp.inputs[0])
    cr = ramp.color_ramp
    stops = [(0.0, (0.1, 0.09, 0.09)), (0.46, (0.2, 0.18, 0.18)), (0.54, (0.75, 0.8, 0.95)), (1.0, (0.95, 1.0, 1.1))]
    while len(cr.elements) < len(stops):
        cr.elements.new(0.5)
    for el, (p, c) in zip(cr.elements, stops):
        el.position, el.color = p, (*c, 1)
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 0.42 * brightness
    scene.eevee.taa_render_samples = 24
