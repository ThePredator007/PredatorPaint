"""Surface texture worked out for every pixel: folds, weave, grain, cracks, scratches and dents.

The mesh only carries where a point was at rest ("rest"), its place on the cloth ("weave": around,
up, inwards) and what it is made of ("kind", one number per face). So the texture is as fine as the
picture allows, sticks to the body when it moves, and the light sees every bump. Anything finer than
the pixels can show fades out instead of turning into noise.
"""
import bpy
import numpy as np

import materials

KINDS = ("none", "skin", "hair", "hide", "coat", "scaly", "blade", *materials.MATERIALS)


def split(obj):
    """Gives every material and pattern of a mesh its own small shader.

    One shader for all would be compiled anew for each new mix of clothes, which takes up to a minute.
    The small ones are the same for every character, so Blender finds them in its cache.
    """
    me = obj.data
    if me.get("split"):
        return
    me["split"] = 1
    n = len(me.polygons)

    def read(name):
        a, out = me.attributes.get(name), np.zeros(n, np.float32)
        if a:
            a.data.foreach_get("value", out)
        return np.rint(out).astype(int)

    slot = np.empty(n, np.int32)
    me.polygons.foreach_get("material_index", slot)
    slots, new = list(me.materials), slot.copy()
    for i, mat in enumerate(slots):
        if not mat or not mat.get("surf"):
            continue
        look = read("kind") * 100 + read("print")
        for j, key in enumerate(np.unique(look[slot == i])):
            name = f"{mat.name}#{key}"  # parts without a kind (eyes, mouth) too: the shared material must stay unpainted
            own = bpy.data.materials.get(name)
            if not own:
                own = mat.copy()
                own.name, own["kind"], own["print"] = name, int(key) // 100, int(key) % 100
            if j == 0:
                me.materials[i] = own
                continue
            me.materials.append(own)
            new[(slot == i) & (look == key)] = len(me.materials) - 1
    me.polygons.foreach_set("material_index", new)
    me.update()


def lay_print(me, second, p):
    """Writes the second color of a patterned part. The shader decides pixel by pixel where it shows."""
    n = len(second)
    me.color_attributes.new("dye", "FLOAT_COLOR", "POINT").data.foreach_set("color", np.concatenate([second, np.ones((n, 1))], 1).astype(np.float32).ravel())
    number = 1 + materials.PATTERNS.index(p["type"])
    for key, v in (("print", number), ("print_size", p.get("size", 1))):
        me.attributes.new(key, "FLOAT", "FACE").data.foreach_set("value", np.full(len(me.polygons), v, np.float32))


def kind_of(name, color, cloth):
    if cloth:
        return cloth.coat if cloth.type == "hide" and not cloth.chosen else cloth.of(name, color)
    if name.startswith(("Hair", "Scalp", "Beard", "Braid", "Mustache", "Brow", "Mane", "Tuft")) and name not in ("HairTie", "BraidTie"):
        return "hair"
    if name in ("Horn", "Teeth", "Bones", "Claw", "Spike", "Antler"):
        return "bone"
    return "skin"


def corners(me):
    """(first corner of each face, number of corners of each face, point of each corner)"""
    first, count, corner = np.empty(len(me.polygons), np.int32), np.empty(len(me.polygons), np.int32), np.empty(len(me.loops), np.int32)
    me.polygons.foreach_get("loop_start", first)
    me.polygons.foreach_get("loop_total", count)
    me.loops.foreach_get("vertex_index", corner)
    return first, count, corner


def lay_cloth(me, co, nor, arms, kinds):
    """lay() for clothes and bodies: the way the cloth runs is chosen face by face."""
    first, count, corner = corners(me)
    face = np.repeat(np.arange(len(first)), count)
    mean = lambda p: np.stack([np.bincount(face, p[corner, i], len(first)) / count for i in range(3)], 1)[face]
    here = co[corner]
    u, v = materials.across(here, mean(nor), arms, mean(co))
    if arms:  # over the shoulders the cloth goes on from front to back
        v = v - np.abs(here[:, 1])
    lay(me, co, u, v, kinds)


def lay(me, co, u, v, kinds):
    """Writes where every point is on the material (u, v for points or corners), and the material of every face."""
    first, _, corner = corners(me)
    if len(u) != len(corner):
        u, v = u[corner], v[corner]
    for key, data, domain in (("rest", co, "POINT"), ("weave", np.stack([u, v, co[corner, 1]], 1), "CORNER")):
        me.color_attributes.new(key, "FLOAT_COLOR", domain).data.foreach_set("color", np.concatenate([data, np.ones((len(data), 1))], 1).astype(np.float32).ravel())
    number = np.asarray(kinds)[corner[first]]
    me.attributes.new("kind", "FLOAT", "FACE").data.foreach_set("value", number.astype(np.float32))


def flat_metal(kinds):
    return np.where(kinds == KINDS.index("steel"), KINDS.index("blade"), kinds)


class X:
    """A value in the shader that can be calculated with like a number."""
    nt = None

    def __init__(self, s):
        self.s = s

    @classmethod
    def math(cls, op, *args, clamp=False):
        n = cls.nt.nodes.new("ShaderNodeMath")
        n.operation, n.use_clamp = op, clamp
        for i, a in enumerate(args):
            if isinstance(a, X):
                cls.nt.links.new(a.s, n.inputs[i])
            else:
                n.inputs[i].default_value = a
        return X(n.outputs[0])

    def __add__(self, o): return X.math("ADD", self, o)
    def __sub__(self, o): return X.math("SUBTRACT", self, o)
    def __rsub__(self, o): return X.math("SUBTRACT", o, self)
    def __mul__(self, o): return X.math("MULTIPLY", self, o)
    def __truediv__(self, o): return X.math("DIVIDE", self, o)
    __radd__, __rmul__ = __add__, __mul__

    def abs(self): return X.math("ABSOLUTE", self)
    def fract(self): return X.math("FRACT", self)
    def floor(self): return X.math("FLOOR", self)
    def sin(self): return X.math("SINE", self)

    def step(self, low, high):
        """0 below low, 1 above high, soft between; turned around when low > high."""
        n = X.nt.nodes.new("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHSTEP"
        X.nt.links.new(self.s, n.inputs[0])
        lo, hi, a, b = (low, high, 0, 1) if low < high else (high, low, 1, 0)
        for i, v in enumerate((lo, hi, a, b), 1):
            n.inputs[i].default_value = v
        return X(n.outputs[0])


def coordinates(nt):
    X.nt = nt
    out = []
    for name in ("rest", "weave"):
        a, s = nt.nodes.new("ShaderNodeVertexColor"), nt.nodes.new("ShaderNodeSeparateColor")
        a.layer_name = name
        nt.links.new(a.outputs["Color"], s.inputs[0])
        out.append([X(o) for o in list(s.outputs)[:3]])
    return out


def number(nt, name):
    a = nt.nodes.new("ShaderNodeAttribute")
    a.attribute_name = name
    return X(a.outputs["Fac"])


def printed(nt, base, px, which):
    """The base color with the pattern of the cloth on it, with clean edges."""
    if not which:
        return base
    (x, y, z), (u, v, _) = coordinates(nt)
    size = X.math("MAXIMUM", number(nt, "print_size"), 0.1)
    s = size * 0.066
    soft = min(0.2, 0.7 * px / 0.066)  # edges as wide as a pixel
    wave = lambda a: (a.fract() - 0.5).abs()
    band = lambda a, share=0.5: wave(a / s).step(share / 2 + soft, share / 2 - soft)
    kind = materials.PATTERNS[which - 1]
    if kind == "stripes":
        p = band(v)
    elif kind == "vertical-stripes":
        p = band(u)
    elif kind == "checks":
        p = (band(u / 1.4) - band(v / 1.4)).abs()
    elif kind == "plaid":
        p = 0.5 * band(u / 1.3, 0.45) + 0.5 * band(v / 1.3, 0.45)
    elif kind == "diamonds":
        p = (wave(u / s / 1.3) + wave(v / s / 1.8)).step(0.42 + soft, 0.42 - soft)
    elif kind == "dots":
        row = (v / s).floor()
        a, b = wave(u / s + (row / 2).fract()), wave(v / s)
        p = X.math("SQRT", a * a + b * b).step(0.3 + soft, 0.3 - soft)
    elif kind == "zigzag":
        p = band(v + s * 0.8 * wave(u / s / 1.2), 0.45)
    else:  # camo
        c, n = nt.nodes.new("ShaderNodeCombineXYZ"), nt.nodes.new("ShaderNodeTexNoise")
        for k, a in enumerate((x, y, z)):
            nt.links.new((a / s / 1.3).s, c.inputs[k])
        nt.links.new(c.outputs[0], n.inputs["Vector"])
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = 1, 0.5
        p = X(n.outputs[0]).step(0.52 - soft / 4, 0.52 + soft / 4)
    dye, mix = nt.nodes.new("ShaderNodeVertexColor"), nt.nodes.new("ShaderNodeMix")
    dye.layer_name = "dye"
    mix.data_type = "RGBA"
    nt.links.new(p.s, next(i for i in mix.inputs if i.type == "VALUE" and i.enabled))
    a, b = [i for i in mix.inputs if i.type == "RGBA" and i.enabled]
    nt.links.new(base, a)
    nt.links.new(dye.outputs["Color"], b)
    return next(o for o in mix.outputs if o.type == "RGBA" and o.enabled)


def build(nt, px, kind):
    """(brightness, warmth, height in body heights) of the texture; px = size of a pixel in body heights."""
    nodes, links = nt.nodes, nt.links
    (x, y, z), (u, v, _) = coordinates(nt)

    def place(p):
        n = nodes.new("ShaderNodeCombineXYZ")
        for i, a in enumerate(p):
            links.new(a.s, n.inputs[i])
        return n.outputs[0]

    def noise(p, size, detail=1.0, bent=0.0):
        n = nodes.new("ShaderNodeTexNoise")
        links.new(place(p), n.inputs["Vector"])
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value, n.inputs["Distortion"].default_value = 1 / size, detail, bent
        return X(n.outputs[0]).step(0.22, 0.78)

    def cells(p, size, edge=True):
        """(distance to the border in cells, a random number for each cell)"""
        out = []
        for feature in ("DISTANCE_TO_EDGE", "F1") if edge else ("F1",):
            n = nodes.new("ShaderNodeTexVoronoi")
            n.feature = feature
            links.new(place(p), n.inputs["Vector"])
            n.inputs["Scale"].default_value = 1 / size
            if feature == "F1":
                s = nodes.new("ShaderNodeSeparateColor")
                links.new(n.outputs["Color"], s.inputs[0])
                out.append(X(s.outputs[0]))
            else:
                out.append(X(n.outputs["Distance"]))
        return out

    show = lambda size: float(np.clip((size / px - 2) / 2, 0, 1))  # how much of a detail this wide can be seen
    P, W = (x, y, z), (u, v, y)
    broad, strokes = noise(P, 0.11), noise((x * 1.6, y * 1.6, z * 0.8), 0.036, 2)

    def cloth():
        fold = noise((u * 3.6, v, y * 2), 0.17, 1, 0.6)
        thread = ((u * (6.283 / 0.011)).sin() + (v * (6.283 / 0.011)).sin()) * show(0.011)
        return 0.88 + 0.24 * fold + 0.035 * thread, 0.013 * fold

    def linen():
        fold = noise((u * 3, v, y * 2), 0.17, 1, 0.6)
        across, along = noise((u * 0.35, v * 3, y), 0.036), noise((u * 3, v * 0.35, y), 0.036)
        thread = (u * (6.283 / 0.018)).sin() * (v * (6.283 / 0.018)).sin() * show(0.018)
        return 0.7 + 0.15 * fold + 0.25 * across + 0.25 * along + 0.1 * thread, 0.009 * fold + 0.0018 * (across + along) + 0.0008 * thread

    def wool():
        s = 0.03
        side = ((u / s).fract() - 0.5).abs()
        stitch = ((v / (s * 0.8) + side * 1.3).fract() - 0.5).abs()
        bump = stitch.step(0.5, 0.12) * side.step(0.02, 0.16) * side.step(0.52, 0.4)
        return 0.68 + 0.46 * bump, 0.0045 * bump

    def silk():
        fold = noise((u * 4.5, v * 0.6, y * 2), 0.17, 0, 1.2)
        return 0.84 + 0.34 * fold, 0.016 * fold

    def velvet():
        crush, fold = noise((u * 1.4, v, y), 0.05, 1, 1.5), noise((u * 3.6, v, y * 2), 0.17, 1, 0.6)
        return 0.5 + 0.28 * crush + 0.18 * fold, 0.012 * fold

    def leather():
        edge, tone = cells((x + 0.02 * broad, y, z + 0.02 * strokes), 0.026)
        crease = edge.step(0.14, 0.0)
        worn = noise(P, 0.05, 2)
        scratch = (noise((x * 4 + z * 2, y * 4, z * 0.7), 0.05) - 0.5).abs().step(0.022, 0.0) * noise(P, 0.07).step(0.55, 0.75) * show(0.012)
        return 0.8 + 0.34 * worn + 0.08 * tone - 0.13 * crease + 0.35 * scratch, 0.0011 * crease * -1 + 0.004 * worn

    def fur():
        tuft = noise((u * 3, y * 1.2, v * 0.75), 0.04, 2, 0.8)
        return 0.56 + 0.86 * tuft, 0.011 * tuft

    def coat():  # short hair of an animal
        tuft = noise((u * 3.2, y * 1.2, v * 0.8), 0.03, 2, 0.8)
        return 0.79 + 0.4 * tuft, 0.004 * tuft

    def scaly():
        light, high = scales()
        return 0.62 + 0.42 * light, 0.5 * high

    def hair():
        lock = noise((x * 2.6, y * 2.6, z * 0.55), 0.042, 2, 0.5)
        return 0.78 + 0.42 * lock, 0.004 * lock

    def steel():
        dent, cloud = noise(P, 0.09, 0), noise(P, 0.09, 3)
        scratch = (noise((x * 3 + z, y * 3, z * 0.6 - x), 0.06) - 0.5).abs().step(0.016, 0.0) * noise(P, 0.06).step(0.5, 0.7)
        return 0.84 + 0.3 * cloud + 0.35 * show(0.012) * scratch, 0.003 * dent

    def blade():  # flat metal shows every dent, so it is only brushed along its length
        brushed, cloud = noise((x * 5, y * 5, z * 0.35), 0.05, 2), noise((x, y, z * 0.5), 0.07, 1)
        scratch = (noise((x * 3 + z, y * 3, z * 0.8 - x), 0.05) - 0.5).abs().step(0.014, 0.0) * noise(P, 0.05).step(0.55, 0.75)
        return 0.84 + 0.2 * brushed + 0.12 * cloud - 0.28 * show(0.008) * scratch, 0.0002 * brushed

    def chain():
        s = 0.0265
        row = (v / (s * 0.8))
        a = (u / s + (row.floor() / 2).fract()).fract() - 0.5
        b = row.fract() - 0.5
        r = X.math("SQRT", a * a + b * b)
        ring = (r - 0.34).abs().step(0.2, 0.06)
        return 0.42 + 0.85 * ring, 0.004 * ring

    def scales():
        s = 0.044
        w = v / s
        row = w.floor()
        a = (u / s + (row / 2).fract()).fract() - 0.5
        deep = w - row - 1.76 * a * a
        plate = deep.step(0.0, 0.16)
        rib = a.abs().step(0.09, 0.0) * show(0.01)
        return 0.38 + plate * (0.88 - 0.42 * X.math("MAXIMUM", deep, 0.0)) + 0.1 * rib, 0.006 * plate * (1.2 - deep)

    def wood():
        ring = noise((u * 5, v * 0.5, y * 2), 0.05, 2, 0.7)
        line = (noise((u * 2.4, v * 0.28, y), 0.045) * 4).fract().step(0.24, 0.0)
        gap = ((u / 0.078 + 0.5).fract() - 0.5).abs().step(0.06, 0.02)
        return 0.7 + 0.55 * ring - 0.22 * line - 0.42 * gap, 0.003 * ring - 0.005 * gap

    def bone():
        grime, line = noise(P, 0.04, 2), (noise((u * 3, v * 0.5, y), 0.05) - 0.5).abs().step(0.03, 0.0)
        return 0.84 + 0.28 * grime - 0.25 * line, 0.003 * grime - 0.002 * line

    def stone():
        edge, tone = cells(P, 0.085)
        crack, chip = edge.step(0.055, 0.012), noise(P, 0.03, 3)
        return 0.72 + 0.26 * tone + 0.3 * chip - 0.42 * crack, 0.006 * chip - 0.006 * crack

    def crystal():
        edge, tone = cells(P, 0.055)
        return 0.66 + 0.75 * tone + 0.5 * edge.step(0.06, 0.0), 0.004 * tone

    def glow():
        return 0.88 + 0.24 * noise(P, 0.05, 1, 1.0), 0.0 * x

    def plastic():
        return 0.96 + 0.08 * noise(P, 0.07), 0.0 * x

    def glass():
        return 0.86 + 0.28 * noise((x, y, z * 0.6), 0.16), 0.0 * x

    def skin():
        return 0.95 + 0.1 * noise(P, 0.05), 0.0 * x

    def hide():
        edge, _ = cells(P, 0.024)
        return 0.8 + 0.28 * noise((x, y, z * 0.7), 0.045, 2) + 0.12 * show(0.024) * edge.step(0.0, 0.3), 0.003 * noise(P, 0.045, 2)

    light, high = locals()[kind]()
    # The same loose brush strokes over everything tie the picture together.
    return light * (1 + 0.16 * (broad - 0.5) + 0.12 * (strokes - 0.5)), broad - 0.5, high


def apply(nt, base, kind, which, px, scale, amount):
    """Puts the texture on a color. Returns (color, normal)."""
    base = printed(nt, base, px, which)
    if not kind:
        return base, None
    light, warm, high = build(nt, px, KINDS[kind])
    nodes, links = nt.nodes, nt.links
    tone = nodes.new("ShaderNodeCombineXYZ")
    light = 1 + (light - 1) * amount
    for i, k in enumerate((0.07, 0.0, -0.1)):  # light patches lean warm, dark ones cool
        links.new((light * (1 + warm * (k * amount))).s, tone.inputs[i])
    mul = nodes.new("ShaderNodeVectorMath")
    mul.operation = "MULTIPLY"
    links.new(base, mul.inputs[0])
    links.new(tone.outputs[0], mul.inputs[1])
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = min(1, 0.8 * amount)
    bump.inputs["Distance"].default_value = scale
    links.new(high.s, bump.inputs["Height"])
    return mul.outputs[0], bump.outputs[0]
