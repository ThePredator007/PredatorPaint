"""Import, painted materials and lights shared by the character and the dungeon renderer."""
import math
import os
import sys

import bpy

import detail
import looks
import materials
import sprite_items


def fail(message):
    print("SPRITE_ERROR " + message)
    sys.exit(3)


def import_file(path):
    before = set(bpy.data.objects)
    actions = set(bpy.data.actions)
    ext = os.path.splitext(path)[1].lower()
    if ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".blend":
        # Data only: scripts stored in the file are never run.
        with bpy.data.libraries.load(path) as (src, dst):
            dst.objects = src.objects
            dst.actions = src.actions
        for o in dst.objects:
            if o and o.type in {"MESH", "ARMATURE", "EMPTY"}:
                bpy.context.scene.collection.objects.link(o)
    else:
        fail(f"Unsupported file type {ext}. Use .fbx, .glb, .gltf or .blend")
    objs = [o for o in bpy.data.objects if o not in before and o.name in bpy.context.scene.objects]
    # The glTF importer adds a ball that only shows bones on screen; it is not part of the model.
    signs = {pb.custom_shape for o in objs if o.type == "ARMATURE" for pb in o.pose.bones if pb.custom_shape}
    for o in signs & set(objs):
        objs.remove(o)
        bpy.data.objects.remove(o)
    find_textures(path)
    return objs, [a for a in bpy.data.actions if a not in actions]


def find_textures(model_path):
    """Downloads often keep textures in a sibling folder, so look for missing ones by file name."""
    missing = {}
    for img in bpy.data.images:
        if img.source == "FILE" and not img.packed_file and img.filepath and not os.path.isfile(bpy.path.abspath(img.filepath)):
            missing.setdefault(os.path.basename(img.filepath.replace("\\", "/")).lower(), []).append(img)
    folder = os.path.dirname(os.path.abspath(model_path))
    for _ in range(3):
        if not missing or os.path.dirname(folder) == folder:
            return
        seen = 0
        for root, dirs, files in os.walk(folder):
            if root.count(os.sep) - folder.count(os.sep) >= 3:
                dirs.clear()
            for f in files:
                for img in missing.pop(f.lower(), []):
                    img.filepath = os.path.join(root, f)
                    img.reload()
            seen += len(files)
            if seen > 5000 or not missing:
                break
        folder = os.path.dirname(folder)


def base_color_source(mat):
    """(output socket or None, flat color) that feeds the material's base color."""
    if mat and mat.node_tree:
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            sock = bsdf.inputs["Base Color"]
            return (sock.links[0].from_socket if sock.links else None), tuple(sock.default_value), bsdf
    return None, tuple(mat.diffuse_color) if mat else (0.6, 0.6, 0.6, 1), None


def hard(look):
    return look == "cel" or looks.LOOKS.get(look, {}).get("hard", False)


def add_shine(nt, lit, src, flat, look, bumpy=None):
    """Metal, gloss, soft edge light and glow, steered by the point data that materials.py writes."""
    nodes, links = nt.nodes, nt.links

    def math_node(op, a, b=None, clamp=False):
        n = nodes.new("ShaderNodeMath")
        n.operation, n.use_clamp = op, clamp
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            elif v is not None:
                links.new(v, n.inputs[i])
        return n.outputs[0]

    def vec(op, a, b=None, scale=None):
        n = nodes.new("ShaderNodeVectorMath")
        n.operation = op
        for i, v in enumerate((a, b)):
            if isinstance(v, tuple):
                n.inputs[i].default_value = v
            elif v is not None:
                links.new(v, n.inputs[i])
        if scale is not None:
            links.new(scale, n.inputs["Scale"])
        return n.outputs["Value" if op == "DOT_PRODUCT" else "Vector"]

    def data(name):
        a, s = nodes.new("ShaderNodeVertexColor"), nodes.new("ShaderNodeSeparateColor")
        a.layer_name = name
        links.new(a.outputs["Color"], s.inputs[0])
        return s.outputs[0], s.outputs[1], s.outputs[2]

    metal, gloss, tight = data("surf")
    sheen, glow, _ = data("surf2")
    if src:
        base = src
    else:
        rgb = nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = (*flat[:3], 1)
        base = rgb.outputs[0]
    geo = nodes.new("ShaderNodeNewGeometry")
    nor, eye = bumpy or geo.outputs["Normal"], geo.outputs["Incoming"]
    mirror = vec("REFLECT", vec("MULTIPLY", eye, (-1, -1, -1)), nor)
    # Metal mirrors a made-up surrounding: dark ground, a hard horizon, bright sky.
    up = nodes.new("ShaderNodeSeparateXYZ")
    links.new(mirror, up.inputs[0])
    sky = nodes.new("ShaderNodeValToRGB")
    cr = sky.color_ramp
    stops = [(0.0, 0.3), (0.36, 0.58), (0.5, 0.26), (0.6, 0.62), (0.8, 1.05), (1.0, 0.8)]
    cr.interpolation = "CONSTANT" if hard(look) else "LINEAR"
    while len(cr.elements) < len(stops):
        cr.elements.new(0.5)
    for el, (pos, v) in zip(cr.elements, stops):
        el.position, el.color = pos, (v, v, v * 1.04, 1)
    links.new(math_node("ADD", math_node("MULTIPLY", up.outputs[2], 0.5), 0.5), sky.inputs[0])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    pick = lambda socks, kind: next(s for s in socks if s.type == kind and s.enabled)
    links.new(metal, pick(mix.inputs, "VALUE"))
    a, b = [s for s in mix.inputs if s.type == "RGBA" and s.enabled]
    a.default_value = (1, 1, 1, 1)
    links.new(vec("MULTIPLY", sky.outputs[0], (1.5, 1.5, 1.5)), b)
    out = vec("MULTIPLY", lit.outputs[0], pick(mix.outputs, "RGBA"))
    # Highlight of the key light
    spec = math_node("MAXIMUM", vec("DOT_PRODUCT", mirror, KEY_FROM), 0.0)
    spec = math_node("POWER", spec, math_node("ADD", math_node("MULTIPLY", tight, 34.0), 5.0))
    if hard(look):
        spec = math_node("GREATER_THAN", spec, 0.4)
    spec = math_node("MULTIPLY", math_node("MULTIPLY", spec, gloss), 0.75)
    white = vec("ADD", vec("SCALE", (0.55, 0.53, 0.48), None, spec), vec("SCALE", base, None, spec))
    out = vec("ADD", out, white)
    # Velvet and fur catch the light along their outline
    edge = math_node("POWER", math_node("SUBTRACT", 1.0, vec("DOT_PRODUCT", nor, eye), True), 2.2)
    out = vec("ADD", out, vec("SCALE", base, None, math_node("MULTIPLY", math_node("MULTIPLY", edge, sheen), 1.5)))
    out = vec("SCALE", out, None, math_node("SUBTRACT", 1.0, math_node("MULTIPLY", glow, 0.85)))  # glowing things have no shadow side
    out = vec("ADD", out, vec("SCALE", base, None, math_node("MULTIPLY", glow, 0.8)))
    return next(n for n in nodes if n.outputs and out in list(n.outputs))


KEY = (48, 0, -38)
KEY_FROM = (  # direction towards the key light
    math.sin(math.radians(KEY[0])) * math.sin(math.radians(KEY[2])), -math.sin(math.radians(KEY[0])) * math.cos(math.radians(KEY[2])), math.cos(math.radians(KEY[0])),
)


def stylize(mat, look, brightness, tint=None, texture=None):
    """Repaints a material: original colors, with light reduced to soft or hard bands.

    texture = (pixel size in body heights, size of the object, strength) for the parts detail.py knows.
    look: "cel", "soft" or one of looks.LOOKS.
    """
    if mat.get("sprite_done"):
        return
    mat["sprite_done"] = 1
    src, flat, bsdf = base_color_source(mat)
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    alpha = None
    if bsdf and bsdf.inputs["Alpha"].links:
        alpha = bsdf.inputs["Alpha"].links[0].from_socket
    diff = nodes.new("ShaderNodeBsdfDiffuse")
    diff.inputs["Color"].default_value = (1, 1, 1, 1)
    bumpy = None
    style = looks.LOOKS.get(look)
    if texture and materials.fine and src and mat.get("surf"):
        src, bumpy = detail.apply(nt, src, mat.get("kind", 0), mat.get("print", 0), *texture)
        if bumpy:
            links.new(bumpy, diff.inputs["Normal"])
    if style:
        src = looks.colored(nt, src, flat, look)
    if look == "clay" and texture:
        bumpy = looks.kneaded(nt, *texture[:2])
        links.new(bumpy, diff.inputs["Normal"])
    to_rgb = nodes.new("ShaderNodeShaderToRGB")
    links.new(diff.outputs[0], to_rgb.inputs[0])
    ramp = nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    # Shadows lean blue and lights lean warm, which reads as painted instead of grey.
    stops = [(0.0, (0.22, 0.22, 0.36, 1)), (0.26, (0.46, 0.46, 0.56, 1)), (0.55, (0.76, 0.74, 0.70, 1)), (0.86, (1.0, 0.95, 0.85, 1))]
    if look != "rendered" and style:
        stops = [(p, (*c, 1)) for p, c in style["bands"]]
    cr.interpolation = "CONSTANT" if hard(look) else "EASE"
    while len(cr.elements) > len(stops):
        cr.elements.remove(cr.elements[-1])
    while len(cr.elements) < len(stops):
        cr.elements.new(0.5)
    for el, (pos, col) in zip(cr.elements, stops):
        el.position, el.color = pos, col
    links.new(to_rgb.outputs[0], ramp.inputs[0])
    mul = nodes.new("ShaderNodeVectorMath")
    mul.operation = "MULTIPLY"
    if src:
        links.new(src, mul.inputs[0])
    else:
        mul.inputs[0].default_value = flat[:3]
    links.new(ramp.outputs[0], mul.inputs[1])
    if look == "comic" and texture:
        mul = looks.halftone(nt, to_rgb.outputs[0], mul.outputs[0], 4.8 * texture[0] * texture[1])
    if mat.get("surf") and look not in looks.MATT:
        mul = add_shine(nt, mul, src, flat, look, bumpy)
    if style and style.get("rim"):
        mul = looks.rim_light(nt, mul.outputs[0], bumpy, style["rim"])
    if tint:
        dye = nodes.new("ShaderNodeVectorMath")
        dye.operation = "MULTIPLY"
        dye.inputs[1].default_value = sprite_items.linear(tint)[:3]
        links.new(mul.outputs[0], dye.inputs[0])
        mul = dye
    emit = nodes.new("ShaderNodeEmission")
    links.new(mul.outputs[0], emit.inputs[0])
    emit.inputs[1].default_value = brightness
    final = emit
    if look == "rendered":
        if tint:
            dye.inputs[0].default_value = flat[:3]
            if src:
                links.new(src, dye.inputs[0])
            src = dye.outputs[0]
        final = looks.physical(nt, src, flat, bumpy, mat.get("surf"), brightness)
    if alpha:
        lit, final = final.outputs[0], nodes.new("ShaderNodeMixShader")
        links.new(alpha, final.inputs[0])
        links.new(nodes.new("ShaderNodeBsdfTransparent").outputs[0], final.inputs[1])
        links.new(lit, final.inputs[2])
    for out in [n for n in nodes if n.type == "OUTPUT_MATERIAL"]:
        links.new(final.outputs[0], out.inputs["Surface"])


def outline_material():
    mat = bpy.data.materials.new("sprite_outline")
    mat["sprite_done"] = 1
    mat.use_nodes = True
    mat.use_backface_culling = True
    nt = mat.node_tree
    nt.nodes.clear()
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs[0].default_value = (0.012, 0.008, 0.02, 1)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(emit.outputs[0], out.inputs["Surface"])
    return mat


def add_lights(scene):
    def light(name, energy, rot, color):
        d = bpy.data.lights.new(name, "SUN")
        d.energy, d.color = energy, color
        d.use_shadow = False  # cast shadows turn into noise at sprite size
        o = bpy.data.objects.new(name, d)
        o.rotation_euler = [math.radians(r) for r in rot]
        scene.collection.objects.link(o)

    light("key", 3.2, KEY, (1, 1, 1))
    light("fill", 0.5, (60, 0, 60), (1, 1, 1))
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (1, 1, 1, 1)
    bg.inputs[1].default_value = 0.18
