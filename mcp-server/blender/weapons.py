"""Weapons, shields and hand-held things, built from a kind and a few design choices.

The grip is at the origin, the item points up +Z, the cutting edge looks to +X, flat sides to Y.
Units are the character's height.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import materials
import parts as shapes
from sprite_items import TIERS, linear

BLADES = ("straight", "broad", "leaf", "curved", "katana", "cleaver", "flame", "serrated", "rapier", "broken")
AXES = ("single", "double", "bearded", "crescent")
MACES = ("flanged", "spiked", "ball")
HEADS = ("orb", "crystal", "crescent", "ring", "claw", "skull", "gnarled")
SHIELDS = ("round", "kite", "heater", "tower", "spiked")
GUARDS = ("cross", "curved", "disc", "basket", "wings", "none")
EMBLEMS = ("none", "boss", "cross", "stripe", "quarters", "chevron", "star")
KINDS = {  # kind: styles
    "sword": BLADES, "greatsword": BLADES, "dagger": BLADES, "katana": BLADES, "rapier": BLADES, "scimitar": BLADES, "cleaver": BLADES,
    "axe": AXES, "greataxe": AXES, "halberd": AXES, "pickaxe": (), "mace": MACES, "hammer": (), "warhammer": (), "club": ("spiked", "plain"),
    "spear": (), "trident": (), "scythe": (), "staff": HEADS, "wand": HEADS, "torch": (), "bow": ("recurve", "long", "bone"), "crossbow": (),
    "shield": SHIELDS, "book": (), "orb": (), "lantern": (),
    "pistol": (), "revolver": (), "smg": (), "rifle": (), "shotgun": (), "sniper": (), "blaster": (), "launcher": (),
}
CM = 1 / 180  # own items are measured in centimeters next to a person of 180 cm


def _box(at, size, color="color", **more):
    return {"shape": "box", "at": at, "size": size, "color": color, **more}


def _rod(at, wide, long, color="color", **more):
    """Cylinder that lies along the barrel."""
    return {"shape": "cylinder", "at": at, "size": [wide, wide, long], "rotate": [90, 0, 0], "color": color, **more}


def _grip(at=(0, -1, -3), size=(4.6, 7, 17), lean=-14):
    return _box(list(at), list(size), "handle", rotate=[lean, 0, 0], bevel=0.35)


def _guard(back=4, low=-1):
    return {"shape": "tube", "points": [[0, back, 6], [0, back + 1, low], [0, back + 7, low], [0, back + 9, 6]], "radius": 0.9, "color": "accent"}


# Guns: the hand is at 0, forward is where the barrel points. Drawn large, or they would vanish in the fist.
GUNS = {
    "pistol": [
        _grip(), _box([0, 9, 10.5], [5.4, 33, 7.5]), _box([0, 7, 6], [4.4, 24, 4], "accent"), _guard(),
        _box([0, 23, 14.8], [1.2, 2.4, 1.8], "accent"), _box([0, -5, 14.8], [2.6, 2, 1.8], "accent"), _rod([0, 26.5, 10.8], 3.2, 2, "accent"),
        _box([0, -3, 10.5], [5.9, 0.9, 5.5], "accent", copies={"count": 3, "step": [0, 2, 0]}),
    ],
    "revolver": [
        _grip((0, -3, -3), (4.8, 7.5, 17), -24), _box([0, 3, 8.5], [4.4, 17, 10]), _rod([0, 6, 9], 9.4, 10, "color", sides=12), _rod([0, 25, 11.5], 4.2, 30), _rod([0, 23, 7.8], 2.4, 24, "accent"), _guard(),
        _box([0, 38, 14.4], [1.2, 3, 2.4], "accent"), _box([0, -6.5, 14], [2, 4, 5], "accent", rotate=[-30, 0, 0]),
    ],
    "smg": [
        _grip(), _box([0, 8, 11], [6.4, 38, 9.5]), _rod([0, 32, 11.5], 4, 14, "accent"), _box([0, 16, -4], [3.8, 6, 24], "accent", rotate=[8, 0, 0]), _guard(3, 0),
        _box([0, -18, 13], [2, 20, 2], "accent"), _box([0, -28, 9], [4, 3, 12], "accent"), _box([0, 12, 17], [2.4, 20, 2.6], "accent"), _box([0, 27, 5], [4.6, 9, 4], "handle"),
    ],
    "rifle": [
        _grip(), _box([0, 9, 10.5], [6.4, 36, 10]), _box([0, 39, 10.5], [6.4, 26, 8], "handle"), _rod([0, 62, 11.5], 3, 26, "accent"), _rod([0, 74, 11.5], 4.6, 7, "accent"),
        {"shape": "tube", "points": [[0, 15, 6], [0, 17, -5], [0, 21, -14]], "radius": [3, 3, 2.8], "color": "accent"}, _guard(3, 0),
        {"shape": "plate", "plane": "side", "points": [[-8, 14], [-36, 13], [-38, -3], [-33, -4], [-22, 6], [-8, 7]], "thickness": 5, "color": "handle"},
        _box([0, 10, 17], [2.6, 32, 2], "accent"), _box([0, 8, 20.5], [4.4, 10, 6], "accent"), _rod([0, 13.2, 21], 3.2, 0.8, "gem", material="glow"), _box([0, 66, 14.5], [1.2, 2, 5], "accent"),
    ],
    "shotgun": [
        _grip((0, -3, -1), (5, 8, 16), -34), _box([0, 7, 9.5], [6.4, 27, 10]), _rod([0, 45, 12], 4.2, 54), _rod([0, 40, 7.4], 4, 44, "accent"), _rod([0, 36, 7.4], 7, 19, "handle", copies={"count": 1}),
        _guard(2, 0), {"shape": "plate", "plane": "side", "points": [[-5, 13], [-34, 9], [-36, -7], [-31, -8], [-12, 3], [-5, 5]], "thickness": 5.4, "color": "handle"}, {"shape": "ball", "at": [0, 71, 15], "size": [1.6, 1.6, 1.6], "color": "gem"},
    ],
    "sniper": [
        _grip(), _box([0, 8, 10], [6, 34, 8.5]), _box([0, 34, 9], [6, 28, 6.5], "handle"), _rod([0, 69, 11.5], 3.2, 58, "accent"), _box([0, 96, 11.5], [6, 7, 4.4], "accent"),
        _rod([0, 9, 21], 5, 26, "accent"), _rod([0, 23, 21], 7.4, 7, "accent"), _rod([0, 26.6, 21], 6, 0.8, "gem", material="glass"), _box([0, 2, 16], [2.4, 3, 7], "accent", copies={"count": 2, "step": [0, 13, 0]}),
        {"shape": "plate", "plane": "side", "points": [[-8, 13], [-28, 14], [-40, 13], [-41, -4], [-35, -5], [-24, 4], [-8, 6]], "thickness": 5, "color": "handle"}, _box([0, 14, 2.5], [4, 9, 7], "accent"), _guard(3, 0),
        {"shape": "tube", "points": [[1.5, 46, 6], [7, 52, -6]], "radius": 1, "color": "accent", "mirror": True},
    ],
    "blaster": [
        _grip(), {"shape": "pill", "at": [0, 8, 11.5], "size": [8.5, 10, 36], "rotate": [90, 0, 0], "color": "color"}, _rod([0, 31, 11.5], 5, 14, "accent"), _guard(),
        {"shape": "ring", "at": [0, 27, 11.5], "size": [10, 10, 2.4], "thickness": 2, "rotate": [90, 0, 0], "color": "gem", "material": "glow", "copies": {"count": 3, "step": [0, 4, 0]}},
        _rod([0, 38.5, 11.5], 6.4, 3), _rod([0, 40.2, 11.5], 4, 0.6, "gem", material="glow"), _box([0, 5, 17.5], [2.4, 14, 4], "accent"), _box([4.3, 5, 11.5], [0.8, 14, 2.4], "gem", material="glow", mirror=True),
    ],
    "launcher": [
        _grip(), _rod([0, 12, 14], 13, 92, "color"), _rod([0, 58, 14], 16, 7, "accent"), _rod([0, -36, 14], 16, 9, "accent", taper=0.75), _rod([0, 61.8, 14], 11, 0.8, "#15161a", material="cloth"),
        _box([0, 26, 0], [4.4, 6, 15], "handle", bevel=0.3), _guard(3, 1), _box([-8, 16, 20], [3, 13, 7], "accent"), _rod([-8, 23, 20], 3, 0.8, "gem", material="glow"), _rod([0, 34, 14], 13.8, 4, "accent"),
    ],
}
#              length width grip  guard  blade       guard style
SWORDS = {
    "sword": (0.47, 0.04, 0.09, 0.085, "straight", "cross"), "greatsword": (0.74, 0.062, 0.2, 0.125, "straight", "cross"),
    "dagger": (0.24, 0.03, 0.08, 0.05, "leaf", "cross"), "katana": (0.56, 0.027, 0.15, 0.038, "katana", "disc"),
    "rapier": (0.58, 0.03, 0.08, 0.06, "rapier", "basket"), "scimitar": (0.46, 0.042, 0.085, 0.06, "curved", "curved"),
    "cleaver": (0.4, 0.068, 0.1, 0.05, "cleaver", "none"),
}
BLADE_FROM = {"axe": 0.62, "greataxe": 0.7, "halberd": 0.68, "pickaxe": 0.7, "mace": 0.65, "hammer": 0.65, "warhammer": 0.72, "club": 0.45,
              "spear": 0.72, "trident": 0.72, "scythe": 0.75, "staff": 0.68, "wand": 0.7, "torch": 0.6, "dagger": 0.3}  # where a trail starts


def shade(c, f):
    return "#" + "".join(f"{max(0, min(255, round(int(c[i:i + 2], 16) * f))):02x}" for i in (1, 3, 5))


def turn(deg, axis):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def move(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


ACROSS = turn(90, "Y")  # turns +Z bodies along X
OUT = turn(-90, "X")  # turns +Z into the outer face of a shield (+Y)


class Forge:
    """Collects parts, each with a color and a material, and melts them into one mesh with point colors."""

    def __init__(self, kind, tier, design):
        d = self.d = design or {}
        metal, accent, handle, gem = TIERS[tier]
        self.kind = kind
        if tier in ("iron", "steel") and (kind in GUNS or kind == "own"):  # no golden trim on machines
            metal, accent = ("#8a929c", "#3a4048") if kind == "own" else ("#5d6673", "#2f343c")
            handle = "#6b4326" if kind in ("revolver", "shotgun", "sniper") else "#2a2c33" if kind in GUNS else handle
            gem = "#4fe3ff" if kind == "blaster" else "#ff4a3a" if kind in GUNS else gem
        self.metal, self.accent = d.get("color", metal), d.get("accent", accent)
        self.handle, self.gem = d.get("handle", handle), d.get("gem", gem)
        self.lit = 0.45 if tier in ("fire", "ice", "poison", "arcane", "shadow") else 0
        self.wear = d.get("wear", 0)
        self.of = {"blade": d.get("material", "steel"), "trim": d.get("accentMaterial", "steel"), "grip": d.get("handleMaterial", "leather"), "gem": "crystal", "wood": d.get("handleMaterial", "wood"), "glow": "glow"}
        self.verts, self.faces, self.tint, self.surf, self.surf2, self.co, self.uv = [], [], [], [], [], [], []

    def add(self, verts, faces, color, role, smooth=True):
        if role == "gem" and self.d.get("glow"):
            color, role = self.d["glow"], "glow"
        bm = bmesh.new()
        vs = [bm.verts.new(v) for v in verts]
        for f in faces:
            if len({tuple(round(c, 6) for c in vs[i].co) for i in f}) > 2:
                try:
                    bm.faces.new([vs[i] for i in f])
                except ValueError:
                    pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        material = self.of[role]
        if self.wear or material in (*materials.DETAILED, "leather"):
            for _ in range(3):
                long = [e for e in bm.edges if e.calc_length() > 0.022]
                if not long:
                    break
                bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        bm.normal_update()
        bm.verts.index_update()
        co, nor = np.array([v.co for v in bm.verts], np.float32), np.array([v.normal for v in bm.verts], np.float32)
        cloth = materials.Cloth({"type": "item", "material": material, "wear": 0 if role in ("gem", "glow") else self.wear}, color, None)
        rgb = np.tile(np.array(linear(color)[:3], np.float32), (len(co), 1))
        # Mud belongs to feet, so the item is painted as if it were high above the ground.
        rgb, surf, surf2 = materials.finish("item", color, cloth, rgb, co + np.array([0, 0, 10], np.float32), nor, np.ones(len(co)), [], [], linear)
        if role == "gem":
            surf2[:, 1] = np.maximum(surf2[:, 1], self.lit)
        elif role == "blade":
            surf2[:, 1] = np.maximum(surf2[:, 1], self.lit * 0.3)
            surf[:, 1] *= 0.6  # flat blades would turn white all at once
        base = len(self.verts)
        self.verts += [tuple(v) for v in co.tolist()]
        self.faces += [([base + v.index for v in f.verts], smooth) for f in bm.faces]
        self.tint.append(rgb)
        self.surf.append(surf)
        self.surf2.append(surf2)
        self.co.append(co)
        self.uv.append(np.stack(materials.across(co, nor, []), 1))
        bm.free()

    # Shapes --------------------------------------------------------------------------------------

    def loft(self, levels, color, role, sides=12, m=Matrix(), smooth=True):
        """Rings (z, half width x, half width y[, center x]) joined into a closed body."""
        verts, faces = [], []
        for level in levels:
            z, rx, ry, cx = (*level, 0)[:4]
            for s in range(sides):
                a = 2 * math.pi * (s + (0.5 if sides == 4 else 0)) / sides
                k = 1.4142 if sides == 4 else 1
                verts.append(m @ Vector((cx + rx * k * math.cos(a), ry * k * math.sin(a), z)))
        n = len(levels)
        for k in range(n - 1):
            for s in range(sides):
                t = (s + 1) % sides
                faces.append([k * sides + s, k * sides + t, (k + 1) * sides + t, (k + 1) * sides + s])
        faces += [list(range(sides))[::-1], [(n - 1) * sides + s for s in range(sides)]]
        self.add(verts, faces, color, role, smooth)

    def tube(self, pts, radii, color, role, sides=8, flat=1.0):
        """Round bar along points."""
        pts = [Vector(p) for p in pts]
        verts, faces = [], []
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            side = d.cross(Vector((0, 1, 0)))
            side = side.normalized() if side.length > 0.05 else Vector((1, 0, 0))
            up = side.cross(d).normalized()
            r = radii[i] if hasattr(radii, "__len__") else radii
            verts += [p + side * r * math.cos(2 * math.pi * s / sides) + up * r * flat * math.sin(2 * math.pi * s / sides) for s in range(sides)]
        for k in range(len(pts) - 1):
            for s in range(sides):
                t = (s + 1) % sides
                faces.append([k * sides + s, k * sides + t, (k + 1) * sides + t, (k + 1) * sides + s])
        faces += [list(range(sides))[::-1], [(len(pts) - 1) * sides + s for s in range(sides)]]
        self.add(verts, faces, color, role)

    def ball(self, c, r, color, role, sides=14, squash=(1, 1, 1)):
        ring = [(-r * math.cos(math.pi * i / 8) * squash[2], max(1e-4, r * math.sin(math.pi * i / 8)) * squash[0], max(1e-4, r * math.sin(math.pi * i / 8)) * squash[1]) for i in range(9)]
        self.loft(ring, color, role, sides, move(*c))

    def gemstone(self, c, r, tall=1.6, color=None, m=Matrix()):
        self.loft([(-r * tall, 0.001, 0.001), (-r * tall * 0.25, r, r), (r * tall * 0.35, r * 0.9, r * 0.9), (r * tall, 0.001, 0.001)], color or self.gem, "gem", 6, move(*c) @ m, smooth=False)

    def plate(self, outline, half, color, role, edge=0.2, bevel=0.0, m=Matrix(), edge_color=None):
        """Flat shape in XZ, thick in the middle and thin at the rim; bevel paints a sharpened rim in a lighter color."""
        n = len(outline)
        cx, cz = sum(p[0] for p in outline) / n, sum(p[1] for p in outline) / n
        inner = [(cx + (x - cx) * (1 - bevel), cz + (z - cz) * (1 - bevel)) for x, z in outline] if bevel else outline
        he = half if bevel else half * edge
        for s in (1, -1):
            verts = [m @ Vector((x, s * he, z)) for x, z in inner] + [m @ Vector((cx, s * half, cz))]
            self.add(verts, [[i, (i + 1) % n, n] for i in range(n)], color, role, smooth=False)
            if bevel:
                verts = [m @ Vector((x, s * he, z)) for x, z in inner] + [m @ Vector((x, s * half * edge, z)) for x, z in outline]
                self.add(verts, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], edge_color or shade(color, 1.35), role, smooth=False)
        e = half * edge
        verts = [m @ Vector((x, e, z)) for x, z in outline] + [m @ Vector((x, -e, z)) for x, z in outline]
        self.add(verts, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], edge_color or shade(color, 1.35 if bevel else 0.85), role, smooth=False)

    # Parts ---------------------------------------------------------------------------------------

    def edge(self):
        return (self.d["glow"], "glow") if self.d.get("glow") else (shade(self.metal, 1.2), "blade")

    def blade(self, z, length, width, style):
        """Sharpened rim in a lighter color, darker groove in the middle, optional runes."""
        n = 34 if style in ("flame", "serrated") else 22
        rows = []  # z, center, half width to -x, half width to +x
        one = style in ("curved", "katana", "cleaver")  # only one sharp side
        if style == "broken":
            length *= 0.55
        for i in range(n + 1):
            s = i / n
            tip = lambda start, power=1.0: 1 if s < start else max(0.0, 1 - ((s - start) / (1 - start))) ** power
            c, a, b = 0.0, 1.0, 1.0
            if style in ("straight", "serrated"):
                a = b = (1 - 0.18 * s) * tip(0.82)
            elif style == "broad":
                a = b = 1.35 * (1 - 0.1 * s) * tip(0.86, 0.8)
            elif style == "leaf":
                a = b = (0.72 + 0.5 * math.sin(min(1, s * 1.15) * math.pi) ** 1.5) * tip(0.62, 0.8)
            elif style == "rapier":
                a = b = 0.42 * (1 - 0.45 * s) * tip(0.9)
            elif style == "flame":
                c = 0.5 * math.sin(s * math.pi * 6) * (1 - s) ** 0.3
                a = b = (0.9 - 0.2 * s) * tip(0.84)
            elif style == "curved":
                c = 0.5 * math.sin(s * math.pi * 0.5) - 2.6 * s ** 2.2
                a, b = (0.75 + 0.55 * s) * tip(0.72, 0.9), (0.75 + 0.55 * s) * tip(0.8, 0.7)
            elif style == "katana":
                c = -2.0 * s ** 2
                w, q = 1 - 0.15 * s, max(0, (s - 0.88) / 0.12)
                a = b = w * (1 - q)
                c -= w * q  # the back runs on, the edge curves up to it
            elif style == "cleaver":
                a, b = 0.55, 1.1 + 0.5 * s - (0.5 * ((s - 0.85) / 0.15) if s > 0.85 else 0)
            elif style == "broken":
                a = b = 1.0
            rows.append([z + length * s, c * width, a * width, b * width])
        if style == "serrated":
            for i in range(2, n - 4):
                rows[i][3] *= 1.3 if i % 3 == 0 else 0.92
                rows[i][2] *= 1.3 if i % 3 == 1 else 0.92
        if style == "broken":  # jagged end
            rows[-1][0] += length * 0.0
        thick = max(0.007, min(0.013, width * 0.26))
        rim_color, rim_role = self.edge()
        cut_a, cut_b = (1.0 if one else 0.58), 0.55
        jag = lambda u: length * 0.2 * abs(math.sin(u * 5.3 + 0.6)) if style == "broken" else 0
        def strip(u0, u1, y0, y1, color, role):
            """u from -1 (back) to 1 (edge); y = half thickness there."""
            for side in (1, -1):
                verts, faces = [], []
                for k, (zz, c, a, b) in enumerate(rows):
                    fade = min(1.0, (a + b) / width) if style != "rapier" else 1
                    for u, y in ((u0, y0), (u1, y1)):
                        verts.append((c + (u * b if u > 0 else u * a), side * y * thick * max(0.12, fade), zz + (jag(u) if k == len(rows) - 1 else 0)))
                for k in range(len(rows) - 1):
                    faces.append([2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2])
                self.add(verts, faces, color, role, smooth=False)
        body = self.metal
        if one:
            strip(-1, 0.15, 0.85, 1, body, "blade")
            strip(0.15, cut_b, 1, 0.8, shade(body, 0.9), "blade")
        else:
            strip(-cut_a, -0.16, 0.85, 1, body, "blade")
            strip(-0.16, 0.16, 0.8, 0.8, shade(body, 0.68), "blade")
            strip(0.16, cut_b, 1, 0.85, body, "blade")
            strip(-1, -cut_a, 0, 0.85, rim_color, rim_role)
        strip(cut_b, 1, 0.8, 0, rim_color, rim_role)
        if one:  # flat back
            verts = [(c - a, s * 0.85 * thick, zz) for zz, c, a, b in rows for s in (1, -1)]
            self.add(verts, [[2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2] for k in range(len(rows) - 1)], shade(body, 0.7), "blade", smooth=False)
        if style == "cleaver":
            zz, c, a, b = rows[-1]
            self.add([(c - a, thick * 0.85, zz), (c - a, -thick * 0.85, zz), (c + b, -thick * 0.1, zz), (c + b, thick * 0.1, zz)], [[0, 1, 2, 3]], shade(body, 1.2), "blade", smooth=False)
        if self.d.get("runes"):
            marks = 5 if length > 0.35 else 3
            for i in range(marks):
                s = 0.12 + 0.56 * i / max(1, marks - 1)
                zz, c, a, b = rows[int(s * n)]
                h, w = length * 0.034, max(0.007, width * 0.24)
                shape = [[(0, h), (w, 0), (0, -h), (-w, 0)], [(-w, h), (w * 0.2, h), (w, -h), (-w * 0.2, -h)], [(-w, h), (w, h), (0, -h)]][i % 3]
                self.add([(c + x, y * thick * 1.12, zz + v) for y in (1, -1) for x, v in shape], [list(range(len(shape))), list(range(len(shape), 2 * len(shape)))], self.d["runes"], "glow", smooth=False)

    def wrap(self, z0, z1, r, role="grip"):
        """Handle with a wound cord."""
        n = max(3, round((z1 - z0) / 0.017))
        levels = []
        for i in range(n):
            a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
            levels += [(a, r * 0.86, r * 0.86), ((a + b) / 2, r * 1.08, r * 1.08)]
        self.loft([*levels, (z1, r * 0.86, r * 0.86)], self.handle, role)

    def pole(self, z0, z1, r):
        self.loft([(z0, r * 0.9, r * 0.9), (z0 + (z1 - z0) * 0.4, r, r), (z1, r * 0.92, r * 0.92)], self.handle, "wood")

    def band(self, z, r, h=0.012):
        self.loft([(z - h, r, r), (z - h * 0.6, r * 1.2, r * 1.2), (z + h * 0.6, r * 1.2, r * 1.2), (z + h, r, r)], self.accent, "trim")

    def guard(self, z, w, style):
        A, T = self.accent, "trim"
        if style == "cross":
            self.loft([(-w, 0.015, 0.014), (-w * 0.86, 0.01, 0.01), (0, 0.017, 0.016), (w * 0.86, 0.01, 0.01), (w, 0.015, 0.014)], A, T, m=move(z=z) @ ACROSS)
        elif style == "curved":
            self.tube([(-w, 0, z - w * 0.35), (-w * 0.6, 0, z - w * 0.05), (0, 0, z), (w * 0.6, 0, z + w * 0.05), (w, 0, z + w * 0.4)], [0.012, 0.011, 0.016, 0.011, 0.012], A, T)
        elif style == "disc":
            self.loft([(z - 0.006, w * 0.94, w * 0.8), (z - 0.003, w, w * 0.86), (z + 0.003, w, w * 0.86), (z + 0.006, w * 0.94, w * 0.8)], A, T, 18)
        elif style == "basket":
            self.loft([(z - 0.012, 0.012, 0.012), (z - 0.004, w * 0.8, w * 0.7), (z + 0.004, w * 0.62, w * 0.55), (z + 0.014, 0.014, 0.014)], A, T, 16)
            self.tube([(w * 0.7, 0, z), (w * 0.95, 0, z - 0.04), (w * 0.8, 0, z - 0.085), (0.008, 0, z - 0.105)], [0.006, 0.007, 0.007, 0.006], A, T)
            self.loft([(-w * 1.3, 0.008, 0.008), (0, 0.009, 0.009), (w * 1.3, 0.008, 0.008)], A, T, 8, move(z=z) @ ACROSS)
        elif style == "wings":
            for s in (-1, 1):
                for i in range(3):
                    a = Vector((s * w * 0.15, 0, z + 0.002 * i))
                    self.tube([a, a + Vector((s * w * (0.55 - 0.08 * i), 0, w * (0.1 + 0.2 * i))), a + Vector((s * w * (1.0 - 0.2 * i), 0, w * (0.35 + 0.33 * i)))], [0.013, 0.012, 0.002], A, T, flat=0.7)
            self.ball((0, 0, z), 0.018, A, T)

    def sword(self):
        length, width, grip, guard, style, hilt = SWORDS[self.kind]
        length, width = length * self.d.get("length", 1), width * self.d.get("width", 1)
        style, hilt = self.d.get("style", style), self.d.get("guard", hilt)
        low, high = -grip * 0.55, grip * 0.55
        r = 0.012 if self.kind != "cleaver" else 0.014
        self.wrap(low, high, r)
        self.ball((0, 0, low - 0.012), 0.018 if self.kind != "dagger" else 0.014, self.accent, "trim")
        self.guard(high + 0.004, guard * max(1, self.d.get("width", 1) * 0.8), hilt)
        if hilt != "none" and self.gem != "none" and hilt != "disc":
            for s in (1, -1):
                self.ball((0, s * 0.015, high + 0.004), 0.011, self.gem, "gem", 8, (1, 0.6, 1))
        self.blade(high + 0.006, length, width, style)

    def axe_head(self, z, k, style):
        """Blade(s) at height z; k scales them."""
        w = self.d.get("width", 1) * k
        if style in ("single", "double"):
            shape = [(0.0, -0.04), (0.06, -0.05), (0.11, -0.1), (0.135, -0.13), (0.158, -0.07), (0.165, 0.0), (0.158, 0.07), (0.135, 0.13), (0.11, 0.1), (0.06, 0.05), (0.0, 0.04)]
        elif style == "bearded":
            shape = [(0.0, -0.035), (0.06, -0.05), (0.08, -0.15), (0.13, -0.19), (0.155, -0.08), (0.16, 0.02), (0.14, 0.085), (0.07, 0.045), (0.0, 0.04)]
        else:
            shape = [(0.0, -0.03), (0.07, -0.04), (0.075, -0.15), (0.03, -0.2), (0.12, -0.17), (0.17, -0.09), (0.185, 0.0), (0.17, 0.09), (0.12, 0.17), (0.03, 0.2), (0.075, 0.15), (0.07, 0.04), (0.0, 0.03)]
        sides = (1, -1) if style in ("double", "crescent") and self.kind != "halberd" else (1,)
        rim, role = self.edge()
        half = 0.014 * k ** 0.5
        for s in sides:
            sharp = [p for p in shape if p[0] > 0.105]
            inner = {p: (p[0] - 0.028, p[1] * 0.84) for p in sharp}
            pts = [(s * x * w, z + v * w) for x, v in (inner.get(p, p) for p in shape)]
            if style in ("crescent", "bearded"):  # hollow outline: flat sides
                n = len(pts)
                self.add([(x, y * half * 0.75, v) for y in (1, -1) for x, v in pts], [list(range(n)), list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], self.metal, "blade", smooth=False)
            else:
                self.plate(pts, half, self.metal, "blade", 0.75)
            for y in (1, -1):  # sharpened rim
                verts = []
                for p in sharp:
                    verts += [(s * p[0] * w, 0, z + p[1] * w), (s * inner[p][0] * w, y * half * 0.75, z + inner[p][1] * w)]
                self.add(verts, [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(len(sharp) - 1)], rim, role, smooth=False)
            for p in (sharp[0], sharp[-1]):
                q = inner[p]
                self.add([(s * p[0] * w, 0, z + p[1] * w), (s * q[0] * w, half * 0.75, z + q[1] * w), (s * q[0] * w, -half * 0.75, z + q[1] * w)], [[0, 1, 2]], rim, role, smooth=False)
        if len(sides) == 1:
            self.loft([(0.0, 0.016 * k, 0.016 * k), (-0.05 * k, 0.013 * k, 0.013 * k), (-0.1 * k, 0.001, 0.001)], self.metal, "blade", 6, move(z=z) @ ACROSS)
        self.loft([(z - 0.05 * k, 0.019 * k, 0.02 * k), (z + 0.05 * k, 0.019 * k, 0.02 * k)], self.accent, "trim")
        if self.d.get("runes"):
            for s in sides:
                for y in (1, -1):
                    self.add([(s * (0.075 + dx) * w, y * 0.0165 * k ** 0.5, z + dz * w) for dx, dz in ((0, 0.035), (0.016, 0), (0, -0.035), (-0.016, 0))], [[0, 1, 2, 3]], self.d["runes"], "glow", smooth=False)

    def hafted(self):
        kind, d = self.kind, self.d
        big = kind in ("greataxe", "warhammer")
        k = 1.35 if big else 1
        low, high = (-0.13, 0.55) if big else (-0.12, 0.36)
        high *= d.get("length", 1)
        r = 0.0145 if big else 0.0125
        if kind == "club":
            w = d.get("width", 1)
            self.loft([(-0.1, 0.016, 0.016), (-0.09, 0.02, 0.02), (-0.075, 0.013, 0.013), (0.05, 0.015, 0.015), (high * 0.6, 0.032 * w, 0.03 * w), (high, 0.046 * w, 0.044 * w), (high + 0.05, 0.036 * w, 0.034 * w), (high + 0.065, 0.012, 0.012)], d.get("color", self.handle), "wood")
            self.wrap(-0.06, 0.05, 0.0165)
            if d.get("style") != "plain":
                for i in range(9):
                    a, z = i * 2.4, high * (0.62 + 0.045 * i)
                    self.loft([(0.02 * w, 0.009, 0.009), (0.062 * w, 0.001, 0.001)], self.metal if d.get("material") else "#8b8f96", "trim", 6, move(z=z) @ turn(math.degrees(a), "Z") @ ACROSS)
            return
        self.pole(low, high + 0.03 * k, r)
        self.wrap(-0.06, 0.06, r * 1.15)
        self.band(low, r, 0.014)
        w = d.get("width", 1) * k
        top = high
        if kind in ("axe", "greataxe"):
            self.axe_head(top - 0.03, k, d.get("style", "double" if big else "single"))
            self.loft([(top + 0.02 * k, r, r), (top + 0.07 * k, 0.001, 0.001)], self.metal, "blade", 6)
        elif kind == "pickaxe":
            rim, role = self.edge()
            pts = [(x, 0, top + 0.02 - 1.9 * x * x) for x in np.linspace(-0.17, 0.17, 11) * w]
            self.tube(pts, [0.002, 0.009, 0.013, 0.016, 0.018, 0.02, 0.018, 0.016, 0.013, 0.009, 0.002], self.metal, "blade", 6)
            self.band(top + 0.01, r * 1.4, 0.03)
        elif kind == "mace":
            style = d.get("style", "flanged")
            if style == "ball":
                self.ball((0, 0, top + 0.035), 0.055 * w, self.metal, "blade")
            else:
                self.ball((0, 0, top + 0.03), (0.034 if style == "flanged" else 0.047) * w, self.metal, "blade")
            if style == "flanged":
                for i in range(6):
                    m = move(z=top + 0.03) @ turn(60 * i, "Z")
                    self.plate([(0.01, -0.055 * w), (0.045 * w, -0.04 * w), (0.07 * w, 0.0), (0.045 * w, 0.04 * w), (0.01, 0.055 * w)], 0.008, self.metal, "blade", 0.5, 0.25, m)
            elif style == "spiked":
                for a, b in [(60 * i, 0) for i in range(6)] + [(60 * i + 30, s * 48) for i in range(6) for s in (1, -1)] + [(0, -90)]:
                    self.loft([(0.035 * w, 0.014 * w, 0.014 * w), (0.085 * w, 0.001, 0.001)], shade(self.metal, 1.2), "blade", 6, move(z=top + 0.03) @ turn(a, "Z") @ turn(90 + b, "Y"), smooth=False)
            self.band(top - 0.03, r * 1.2)
        else:  # hammers
            h, a = (0.055 * w, 0.1 * w) if big else (0.036 * w, 0.065 * w)
            levels = [(-a, h, h), (-a * 0.8, h, h), (-a * 0.72, h * 0.8, h * 0.8), (a * 0.72, h * 0.8, h * 0.8), (a * 0.8, h, h), (a, h, h)]
            self.loft(levels, self.metal, "blade", 4 if big else 8, move(z=top) @ ACROSS, smooth=False)
            for s in (-1, 1):
                self.loft([(s * a * 1.0, h * 0.86, h * 0.86), (s * a * 1.06, h * 0.8, h * 0.8)], shade(self.metal, 1.3), "blade", 4 if big else 8, move(z=top) @ ACROSS, smooth=False)
            self.loft([(top - h * 1.02, h * 0.42, h * 1.02), (top + h * 1.02, h * 0.42, h * 1.02)], self.accent, "trim", 4, smooth=False)
            if d.get("runes"):
                for s in (1, -1):
                    for x in (-0.5, 0.5):
                        self.add([(x * a + dx * h, s * h * 0.85, top + dz * h) for dx, dz in ((0, 0.5), (0.3, 0), (0, -0.5), (-0.3, 0))], [[0, 1, 2, 3]], d["runes"], "glow", smooth=False)

    def polearm(self):
        kind, d, w = self.kind, self.d, self.d.get("width", 1)
        two = kind in ("halberd", "scythe")
        low, high = (-0.13, 0.66) if two else (-0.42, 0.44)
        high *= d.get("length", 1)
        self.pole(low, high, 0.0125)
        self.wrap(-0.05, 0.05, 0.0145)
        self.loft([(low - 0.03, 0.001, 0.001), (low, 0.015, 0.015), (low + 0.03, 0.013, 0.013)], self.accent, "trim")
        self.band(high - 0.02, 0.0135, 0.018)
        if kind in ("spear", "halberd"):
            self.blade(high - 0.005, (0.17 if kind == "spear" else 0.14), 0.03 * w, d.get("blade", "leaf"))
        if kind == "halberd":
            self.axe_head(high - 0.05, 0.85, d.get("style", "single"))
        if kind == "spear" and d.get("tassel", True):
            for i in range(7):
                a = 2 * math.pi * i / 7
                self.tube([(math.cos(a) * 0.012, math.sin(a) * 0.012, high - 0.035), (math.cos(a) * 0.024, math.sin(a) * 0.024, high - 0.06), (math.cos(a) * 0.02, math.sin(a) * 0.02, high - 0.1)], [0.007, 0.008, 0.002], self.gem if self.gem != "none" else self.accent, "grip", 5)
        if kind == "trident":
            rim, role = self.edge()
            self.tube([(-0.07 * w, 0, high + 0.05), (-0.06 * w, 0, high + 0.01), (0, 0, high), (0.06 * w, 0, high + 0.01), (0.07 * w, 0, high + 0.05)], 0.011, self.metal, "blade")
            for x, top in ((-0.07, 0.17), (0, 0.22), (0.07, 0.17)):
                self.loft([(high, 0.01, 0.01), (high + top - 0.06, 0.009, 0.009)], self.metal, "blade", 8, move(x * w))
                self.loft([(high + top - 0.075, 0.02, 0.008), (high + top - 0.06, 0.018, 0.009), (high + top, 0.001, 0.001)], rim, role, 4, move(x * w), smooth=False)
        if kind == "scythe":
            rim, role = self.edge()
            top, n = high - 0.02, 14
            out = lambda s: (0.36 * w * s - 0.02, top + 0.02 + 0.06 * math.sin(s * math.pi * 0.7) - 0.17 * s ** 2)
            inn = lambda s: (0.36 * w * s - 0.02, top - 0.035 + 0.045 * math.sin(s * math.pi * 0.7) - 0.115 * s ** 2.4)
            for a, b, ya, yb, col, r in ((0.0, 0.62, 1, 0.8, self.metal, "blade"), (0.62, 1.0, 0.8, 0.05, rim, role)):
                for side in (1, -1):
                    verts = []
                    for i in range(n + 1):
                        s = i / n
                        o, q = Vector(out(s)), Vector(inn(s))
                        for u, y in ((a, ya), (b, yb)):
                            p = o.lerp(q, u)
                            verts.append((p.x, side * y * 0.0085 * (1 - 0.8 * s), p.y))
                    self.add(verts, [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(n)], col, r, smooth=False)
            verts = [(out(i / n)[0], s * 0.0085 * (1 - 0.8 * i / n), out(i / n)[1]) for i in range(n + 1) for s in (1, -1)]
            self.add(verts, [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(n)], shade(self.metal, 0.7), "blade", smooth=False)
            self.tube([(0.004, 0, 0.13), (0.05, 0, 0.14), (0.07, 0, 0.13)], 0.009, self.handle, "wood")

    def head(self, z, k, style):
        """Magic end of a staff or wand."""
        A = self.accent
        gem = self.gem if self.gem != "none" else None
        if style == "orb":
            self.loft([(z - 0.03 * k, 0.013 * k, 0.013 * k), (z, 0.032 * k, 0.032 * k), (z + 0.014 * k, 0.036 * k, 0.036 * k)], A, "trim")
            self.ball((0, 0, z + 0.065 * k), 0.055 * k, gem or A, "gem", 18)
            for i in range(3):
                a = 2 * math.pi * i / 3
                c, s = math.cos(a), math.sin(a)
                self.tube([(c * 0.03 * k, s * 0.03 * k, z), (c * 0.064 * k, s * 0.064 * k, z + 0.055 * k), (c * 0.045 * k, s * 0.045 * k, z + 0.125 * k)], [0.01 * k, 0.009 * k, 0.002], A, "trim", 6)
        elif style == "crystal":
            self.band(z, 0.018 * k, 0.018 * k)
            self.gemstone((0, 0, z + 0.085 * k), 0.034 * k, 2.4)
            for s in (-1, 1):
                self.gemstone((s * 0.03 * k, 0, z + 0.045 * k), 0.017 * k, 2.2, m=turn(s * 24, "Y"))
        elif style == "crescent":
            pts = [(math.sin(t) * 0.075 * k, 0, z + 0.075 * k - math.cos(t) * 0.075 * k) for t in np.linspace(-2.35, 2.35, 15)]
            self.tube(pts, [0.002 + 0.014 * k * math.sin(math.pi * i / 14) for i in range(15)], A, "trim", 8, 0.7)
            if gem:
                self.ball((0, 0, z + 0.085 * k), 0.028 * k, gem, "gem")
        elif style == "ring":
            pts = [(math.sin(t) * 0.07 * k, 0, z + 0.07 * k - math.cos(t) * 0.07 * k) for t in np.linspace(0, 2 * math.pi, 25)]
            self.tube(pts, 0.011 * k, A, "trim")
            if gem:
                self.gemstone((0, 0, z + 0.07 * k), 0.026 * k, 1.5)
            for s in (-1, 1):
                small = [(s * 0.075 * k + math.sin(t) * 0.02 * k, 0, z + 0.035 * k - math.cos(t) * 0.02 * k) for t in np.linspace(0, 2 * math.pi, 13)]
                self.tube(small, 0.005 * k, A, "trim", 6)
        elif style == "claw":
            for i in range(4):
                a = math.pi / 4 + math.pi / 2 * i
                c, s = math.cos(a), math.sin(a)
                self.tube([(0, 0, z - 0.02 * k), (c * 0.05 * k, s * 0.05 * k, z + 0.015 * k), (c * 0.06 * k, s * 0.06 * k, z + 0.07 * k), (c * 0.022 * k, s * 0.022 * k, z + 0.13 * k)], [0.014 * k, 0.013 * k, 0.01 * k, 0.001], A, "trim", 6)
            self.ball((0, 0, z + 0.06 * k), 0.038 * k, gem or A, "gem")
        elif style == "skull":
            bone = self.d.get("color", "#e4dac0")
            self.of["bone"] = "bone"
            self.ball((0, 0, z + 0.06 * k), 0.05 * k, bone, "bone", 16, (0.92, 1, 0.95))
            self.loft([(z + 0.002, 0.024 * k, 0.03 * k), (z + 0.035 * k, 0.034 * k, 0.038 * k)], bone, "bone", 8)
            for s in (-1, 1):  # looks along +X, the way the weapon strikes
                self.ball((0.036 * k, s * 0.019 * k, z + 0.058 * k), 0.014 * k, self.d.get("glow") or gem or "#201a24", "glow" if self.d.get("glow") or gem else "bone", 8)
                self.tube([(0, s * 0.04 * k, z + 0.085 * k), (-0.01 * k, s * 0.075 * k, z + 0.1 * k), (0, s * 0.085 * k, z + 0.145 * k)], [0.013 * k, 0.01 * k, 0.001], shade(bone, 0.75), "bone", 6)
        else:  # gnarled: bare wood that curls around a stone
            pts = [(0, 0, z - 0.02)] + [(math.sin(t) * 0.055 * k * (1.1 - t / 8), 0, z + 0.06 * k - math.cos(t) * 0.055 * k * (1.1 - t / 8)) for t in np.linspace(0.2, 5.4, 16)]
            self.tube(pts, [0.016 * k * (1 - 0.05 * i) for i in range(17)], self.handle, "wood")
            if gem:
                self.ball((0, 0, z + 0.06 * k), 0.022 * k, gem, "gem")

    def staff(self):
        d = self.d
        if self.kind == "torch":
            m = turn(-50, "Y")  # upright although the fist points forward
            keep = len(self.verts)
            self.loft([(-0.09, 0.01, 0.01), (0.1, 0.0135, 0.0135), (0.2, 0.018, 0.018)], self.handle, "wood")
            self.loft([(0.17, 0.02, 0.02), (0.185, 0.03, 0.03), (0.225, 0.034, 0.034), (0.23, 0.028, 0.028)], self.accent, "trim")
            flame = d.get("glow", "#ff9a2a")
            self.loft([(0.225, 0.025, 0.025), (0.255, 0.043, 0.043), (0.29, 0.036, 0.036, 0.004), (0.335, 0.017, 0.017, -0.006), (0.375, 0.001, 0.001, 0.004)], flame, "glow")
            self.loft([(0.228, 0.02, 0.046), (0.255, 0.03, 0.048), (0.28, 0.018, 0.04), (0.3, 0.001, 0.001)], "#ffe27a" if flame == "#ff9a2a" else shade(flame, 1.5), "glow")
            self.verts[keep:] = [tuple(m @ Vector(v)) for v in self.verts[keep:]]
            return
        style = d.get("style", "orb" if self.kind == "staff" else "crystal")
        if self.kind == "wand":
            top = 0.21 * d.get("length", 1)
            self.loft([(-0.07, 0.013, 0.013), (-0.055, 0.017, 0.017), (-0.045, 0.011, 0.011), (0.03, 0.012, 0.012), (top, 0.0075, 0.0075)], self.handle, "wood")
            self.band(0.035, 0.012)
            self.head(top, 0.5 * d.get("width", 1), style)
            return
        top = 0.44 * d.get("length", 1)
        if style == "gnarled":
            pts = [(0.012 * math.sin(i * 1.7), 0.008 * math.cos(i * 2.3), -0.44 + (top + 0.44) * i / 14) for i in range(15)]
            self.tube(pts, [0.012 + 0.003 * math.sin(i * 2.9) + 0.004 * i / 14 for i in range(15)], self.handle, "wood")
        else:
            self.pole(-0.42, top, 0.0145)
            self.loft([(-0.45, 0.004, 0.004), (-0.42, 0.017, 0.017), (-0.38, 0.013, 0.013)], self.accent, "trim")
            self.band(top - 0.12, 0.0145)
            self.wrap(-0.05, 0.05, 0.0165)
        self.head(top, d.get("width", 1), style)

    def bow(self):
        d = self.d
        style, tall = d.get("style", "recurve"), 0.36 * d.get("length", 1) * (1.22 if d.get("style") == "long" else 1)
        f = lambda t: -0.17 * t * t + (0.13 * max(0, abs(t) - 0.72) / 0.28 if style != "long" else 0)
        ts = [i / 12 - 1 for i in range(25)]
        k = d.get("width", 1)
        main = d.get("color", self.metal if self.metal not in ("#93a6ba", "#6f7780") else "#7a4a26")
        role = "blade" if d.get("material") else "wood"
        self.tube([(f(t), 0, tall * t) for t in ts], [(0.006 + 0.012 * (1 - abs(t) ** 1.5)) * k for t in ts], main, role, 8, 1.25)
        self.wrap(-0.055, 0.055, 0.0185 * k)
        for s in (-1, 1):
            self.tube([(f(t), 0, tall * t) for t in (s * 0.94, s * 0.99, s * 1.03)], [0.0105, 0.0105, 0.006], self.accent, "trim")
            self.tube([(f(t), 0, tall * t) for t in (s * 0.2, s * 0.24, s * 0.28)], 0.0205 * k, self.accent, "trim")
            if style == "bone":
                for i in range(3):
                    t = s * (0.42 + 0.17 * i)
                    self.tube([(f(t), 0, tall * t), (f(t) + 0.05, 0, tall * t + s * 0.02)], [0.009, 0.001], self.accent, "trim", 6)
        if d.get("runes"):
            for s in (-0.55, -0.4, 0.4, 0.55):
                self.tube([(f(s) + 0.012 * k, 0, tall * (s - 0.02)), (f(s) + 0.012 * k, 0, tall * (s + 0.02))], 0.008, d["runes"], "glow", 6)
        x = f(1)
        self.tube([(x, 0, -tall * 0.99), (x, 0, tall * 0.99)], 0.003, d.get("glow", "#d8d2c0"), "glow" if d.get("glow") else "grip", 5)

    def crossbow(self):
        w = self.d.get("width", 1)
        self.loft([(-0.13, 0.03, 0.016, -0.02), (-0.09, 0.024, 0.015, -0.012), (-0.02, 0.014, 0.014), (0.26, 0.015, 0.016)], self.handle, "wood", 8)
        self.loft([(0.0, 0.004, 0.006, -0.018), (0.27, 0.004, 0.006, -0.018)], self.accent, "trim", 6)
        self.tube([(0.012, 0, 0.0), (0.035, 0, 0.012), (0.03, 0, 0.035)], 0.005, self.accent, "trim", 6)
        span = 0.19 * w
        arm = [(-0.008, span * t, 0.245 - 0.09 * t * t) for t in np.linspace(-1, 1, 13)]
        self.tube(arm, [0.006 + 0.009 * (1 - abs(t)) for t in np.linspace(-1, 1, 13)], self.metal, "blade", 8)
        for s in (-1, 1):
            self.tube([(-0.012, s * span, 0.155), (-0.016, 0, 0.06)], 0.003, "#d8d2c0", "grip", 5)
        self.loft([(0.06, 0.004, 0.004, -0.026), (0.27, 0.004, 0.004, -0.026)], "#8a6a42", "wood", 6)
        self.loft([(0.265, 0.011, 0.011, -0.026), (0.31, 0.001, 0.001, -0.026)], shade(self.metal, 1.2), "blade", 4, smooth=False)
        self.loft([(0.235, 0.019, 0.02), (0.262, 0.019, 0.02)], self.accent, "trim", 8)

    def shield(self):
        d = self.d
        style, k = d.get("style", "round"), 0.19 * d.get("width", 1)
        tall = d.get("length", 1)
        face, rim = self.metal, self.accent
        n = 40
        if style in ("round", "spiked"):
            rim_pts = [(k * math.cos(2 * math.pi * i / n), k * 1.08 * tall * math.sin(2 * math.pi * i / n)) for i in range(n)]
        elif style == "tower":
            a, b, c = k * 0.92, k * 1.6 * tall, 0.03
            rim_pts = [(-a + c, b), (a - c, b), (a, b - c), (a, -b + c), (a - c, -b), (-a + c, -b), (-a, -b + c), (-a, b - c)][::-1]
        else:
            low, top = (-1.75, 0.95) if style == "kite" else (-1.25, 0.95)
            half = lambda v: k * (1.0 if v > 0.1 else math.cos(min(1, (0.1 - v) / (0.1 - low)) ** (1.25 if style == "kite" else 1.7) * math.pi / 2))
            ups = np.linspace(low, top - 0.12, 15)
            right = [(half(v), v * k * tall) for v in ups]
            crown = [(k * x, (top + (0.12 * (1 - x * x) if style == "kite" else 0.07 * (1 - abs(x)))) * k * tall) for x in np.linspace(0.96, -0.96, 9)]
            rim_pts = [(max(x, 0.002), z) for x, z in right] + crown + [(-max(x, 0.002), z) for x, z in right[::-1]]
        dense = []  # short edges, so that the curved face and the drawing on it fit together
        for a, b in zip(rim_pts, rim_pts[1:] + rim_pts[:1]):
            m = max(1, math.ceil(math.dist(a, b) / 0.03))
            dense += [(a[0] + (b[0] - a[0]) * i / m, a[1] + (b[1] - a[1]) * i / m) for i in range(m)]
        rim_pts = dense
        rows = 9
        bulge = 0.045 if style != "tower" else 0.03
        high = max(abs(z) for _, z in rim_pts)
        depth = lambda x, z: bulge * (1 - ((x / k) ** 2 + (z / high) ** 2) / 2) if style != "tower" else bulge * (1 - (x / k) ** 2)

        def cap(scale, color, role):
            """The curved face."""
            N = len(rim_pts)
            verts, faces = [(0, depth(0, 0), 0)], [[0, 1 + i, 1 + (i + 1) % N] for i in range(N)]
            for r in range(1, rows + 1):
                q = r / rows * scale
                verts += [(x * q, depth(x * q, z * q), z * q) for x, z in rim_pts]
            faces += [[1 + (r - 1) * N + i, 1 + r * N + i, 1 + r * N + (i + 1) % N, 1 + (r - 1) * N + (i + 1) % N] for r in range(1, rows) for i in range(N)]
            self.add(verts, faces, color, role)

        def clip(poly, shape):
            """The part of poly inside a convex shape (counterclockwise)."""
            for i, a in enumerate(shape):
                b = shape[(i + 1) % len(shape)]
                side = lambda p: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
                out = []
                for j, p in enumerate(poly):
                    q = poly[(j + 1) % len(poly)]
                    u, v = side(p), side(q)
                    if u >= 0:
                        out.append(p)
                    if u * v < 0:
                        out.append((p[0] + (q[0] - p[0]) * u / (u - v), p[1] + (q[1] - p[1]) * u / (u - v)))
                poly = out
                if len(poly) < 3:
                    return []
            return poly

        def sign(shapes, color, role):
            """Flat drawing laid on the curved face; shapes are convex, in half widths and half heights."""
            around = lambda pts: pts if sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(pts, pts[1:] + pts[:1])) > 0 else pts[::-1]
            field = around([(x * 0.9, z * 0.9) for x, z in rim_pts])
            verts, faces, nx, nz = [], [], math.ceil(2 * k / 0.02), math.ceil(2 * high / 0.02)
            for shape in shapes:
                shape = around([(x * k, z * high) for x, z in shape])
                for i in range(nx):
                    for j in range(nz):
                        x0, x1 = (2 * i / nx - 1) * k, (2 * (i + 1) / nx - 1) * k
                        z0, z1 = (2 * j / nz - 1) * high, (2 * (j + 1) / nz - 1) * high
                        poly = clip(clip([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], shape), field)
                        if poly:
                            faces.append(list(range(len(verts), len(verts) + len(poly))))
                            verts += [(x, depth(x, z) + 0.006, z) for x, z in poly]
            self.add(verts, faces, color, role)

        cap(0.99, face, "blade")
        N = len(rim_pts)
        ring = [(x * q, y + depth(x, z), z * q) for q, y in ((1.0, -0.012), (1.04, 0.0), (1.02, 0.014), (0.9, 0.018), (0.88, 0.004)) for x, z in rim_pts]
        self.add(ring, [[r * N + i, r * N + (i + 1) % N, (r + 1) * N + (i + 1) % N, (r + 1) * N + i] for r in range(4) for i in range(N)], rim, "trim")
        self.add([(x, -0.012 + depth(x, z), z) for x, z in rim_pts] + [(0, -0.004, 0)], [[i, (i + 1) % N, N] for i in range(N)], self.handle, "wood")
        emblem = d.get("emblem", "boss")
        ink = d.get("runes") or d.get("glow") or (self.gem if self.gem != "none" else rim)
        role = "glow" if d.get("runes") or d.get("glow") else "trim" if ink == rim else "blade"
        star = [(math.sin(math.pi * i / 5) * r, math.cos(math.pi * i / 5) * r * k / high) for i, r in ((i, 0.66 if i % 2 == 0 else 0.27) for i in range(10))]
        shapes = {
            "cross": [[(-0.16, -1), (0.16, -1), (0.16, 1), (-0.16, 1)], [(-1, 0.02), (-0.16, 0.02), (-0.16, 0.3), (-1, 0.3)], [(0.16, 0.02), (1, 0.02), (1, 0.3), (0.16, 0.3)]],
            "stripe": [[(-1, -1), (-0.55, -1), (1, 0.55), (1, 1), (0.55, 1), (-1, -0.55)]],
            "quarters": [[(0, 0), (1, 0), (1, 1), (0, 1)], [(-1, -1), (0, -1), (0, 0), (-1, 0)]],
            "chevron": [[(-1, -0.5), (0, 0.2), (0, 0.55), (-1, -0.15)], [(0, 0.2), (1, -0.5), (1, -0.15), (0, 0.55)]],
            "star": [[(0, 0), star[i - 1], star[i], star[(i + 1) % 10]] for i in range(0, 10, 2)],
        }
        if emblem in shapes:
            sign(shapes[emblem], ink, role)
        if emblem == "boss" or style == "spiked":
            self.loft([(0.0, k * 0.34, k * 0.34), (0.012, k * 0.34, k * 0.34), (0.014, k * 0.27, k * 0.27), (0.035, k * 0.2, k * 0.2), (0.045, 0.001, 0.001)], rim, "trim", 20, move(y=bulge) @ OUT)
            if emblem == "boss" and style != "spiked":
                self.ball((0, bulge + 0.035, 0), k * 0.13, ink if self.gem != "none" else rim, "gem" if self.gem != "none" else "trim")
        if style == "spiked":
            self.loft([(0.03, 0.02, 0.02), (0.11, 0.001, 0.001)], face, "blade", 8, move(y=bulge) @ OUT)
            for i in range(8):
                a = 2 * math.pi * i / 8
                self.loft([(k * 0.98, 0.014, 0.012), (k * 1.25, 0.001, 0.001)], rim, "trim", 6, turn(math.degrees(a), "Y") @ Matrix.Diagonal((1, 1, 1.05, 1)))
        else:
            for i in range(12):
                x, z = rim_pts[i * N // 12]
                self.ball((x * 0.96, 0.017 + depth(x, z), z * 0.96), 0.0075, shade(rim, 1.25), "trim", 6)

    def small(self):
        d, k = self.d, self.d.get("width", 1)
        if self.kind == "book":
            cover = d.get("color", self.metal if self.metal not in ("#93a6ba", "#6f7780") else "#6a2a3a")
            self.of["cover"] = d.get("material", "leather")
            w, h = 0.13 * k, 0.18 * k
            m = move(x=0.045, z=0.01)
            box = lambda x0, x1, y0, y1, z0, z1: ([m @ Vector((x, y, z)) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)], [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]])
            for s in (-1, 1):
                self.add(*box(-w * 0.5, w * 0.5, min(s * 0.018, s * 0.025), max(s * 0.018, s * 0.025), -h / 2, h / 2), cover, "cover", smooth=False)
                for x in (-0.42, 0.42):
                    for z in (-0.43, 0.43):
                        self.add(*box(w * x - 0.011, w * x + 0.011, min(s * 0.017, s * 0.028), max(s * 0.017, s * 0.028), h * z - 0.012, h * z + 0.012), self.accent, "trim", smooth=False)
                if self.gem != "none":
                    self.ball((0.045, s * 0.027, 0.01), 0.022 * k, d.get("glow") or self.gem, "glow" if d.get("glow") else "gem", 12, (1, 0.45, 1.25))
            self.add(*box(-w * 0.5, w * 0.46, -0.0185, 0.0185, -h * 0.47, h * 0.47), "#e8dcb8", "cover", smooth=False)
            self.loft([(-h / 2, 0.009, 0.025), (h / 2, 0.009, 0.025)], shade(cover, 0.8), "cover", 10, m @ move(-w * 0.5))
        elif self.kind == "orb":
            self.ball((0.045, 0, 0.0), 0.062 * k, self.gem if self.gem != "none" else self.metal, "gem", 20)
            pts = [(0.045 + math.cos(t) * 0.066 * k, math.sin(t) * 0.02 * k, math.sin(t) * 0.063 * k) for t in np.linspace(0, 2 * math.pi, 25)]
            self.tube(pts, 0.006, self.accent, "trim", 6)
        else:  # lantern, hanging from the fist
            m = turn(90, "Y")
            keep = len(self.verts)
            self.tube([(math.sin(t) * 0.024 * k, 0, 0.024 - math.cos(t) * 0.024) for t in np.linspace(0, 2 * math.pi, 17)], 0.004, self.accent, "trim", 6)
            self.loft([(0.04, 0.006, 0.006), (0.05, 0.022 * k, 0.022 * k), (0.068, 0.044 * k, 0.044 * k), (0.074, 0.044 * k, 0.044 * k)], self.accent, "trim", 6, smooth=False)
            self.loft([(0.074, 0.034 * k, 0.034 * k), (0.148, 0.034 * k, 0.034 * k)], d.get("glow", "#ffc850"), "glow", 6, smooth=False)
            for i in range(6):
                a = 2 * math.pi * i / 6
                x, y = math.cos(a) * 0.038 * k, math.sin(a) * 0.038 * k
                self.tube([(x, y, 0.07), (x, y, 0.15)], 0.005, self.accent, "trim", 5)
            self.loft([(0.146, 0.046 * k, 0.046 * k), (0.158, 0.046 * k, 0.046 * k), (0.166, 0.03 * k, 0.03 * k)], self.accent, "trim", 6, smooth=False)
            self.verts[keep:] = [tuple(m @ Vector(v)) for v in self.verts[keep:]]

    def assemble(self, list_):
        """Own item, or a gun, out of simple shapes."""
        # The cutting edge and the barrel look to +X, the tip and the top of a gun to +Z.
        area = shapes.Area((0, 0, 0), (0, -1, 0), (1, 0, 0), (0, 0, 1), (CM * self.d.get("width", 1), CM * self.d.get("length", 1), CM * (self.d.get("width", 1) if self.kind in GUNS else self.d.get("length", 1))))
        for i, p in enumerate(list_):
            c = p.get("color", "color")
            if c == "gem" and self.gem == "none":
                continue
            color = {"color": self.metal, "accent": self.accent, "handle": self.handle, "gem": self.gem}.get(c, c)
            made = p.get("material") or {"color": self.of["blade"], "accent": self.of["trim"], "handle": self.of["grip"], "gem": "crystal"}.get(c, self.of["blade"])
            if made == "glow" and self.d.get("glow"):
                color = self.d["glow"]
            self.of["own"] = made
            try:
                for body in shapes.build(p, area):
                    self.add(*body, color, "own", smooth=True)
            except (ValueError, IndexError, ZeroDivisionError) as exc:
                raise ValueError(f"part {i + 1} ({p['shape']}): {exc}")

    def build(self, own=None):
        kind = self.kind
        if own or kind in GUNS:
            self.assemble(own or GUNS[kind])
        elif kind in SWORDS:
            self.sword()
        elif kind in ("axe", "greataxe", "pickaxe", "mace", "hammer", "warhammer", "club"):
            self.hafted()
        elif kind in ("spear", "trident", "halberd", "scythe"):
            self.polearm()
        elif kind in ("staff", "wand", "torch"):
            self.staff()
        else:
            {"bow": self.bow, "crossbow": self.crossbow, "shield": self.shield}.get(kind, self.small)()
        me = bpy.data.meshes.new("item_" + kind)
        me.from_pydata(self.verts, [], [f for f, _ in self.faces])
        me.polygons.foreach_set("use_smooth", [s for _, s in self.faces])
        corner = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", corner)
        for key, parts in (("tint", self.tint), ("surf", self.surf), ("surf2", self.surf2)):  # on corners: colors stay crisp where parts meet
            data = np.concatenate(parts)[corner]
            me.color_attributes.new(key, "FLOAT_COLOR", "CORNER").data.foreach_set("color", np.concatenate([data, np.ones((len(data), 1), np.float32)], 1).astype(np.float32).ravel())
        if materials.fine:
            materials.detail.lay(me, np.concatenate(self.co), *np.concatenate(self.uv).T, materials.detail.flat_metal(np.concatenate(self.surf2)[:, 2]))
        bm = bmesh.new()  # strips that touch become one body, or the outline would not go around it
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        if hasattr(me, "set_sharp_from_angle"):
            me.set_sharp_from_angle(angle=math.radians(50))
        mat = bpy.data.materials.new("item_" + kind)
        mat["surf"] = 1
        mat.use_nodes = True
        nt = mat.node_tree
        col = nt.nodes.new("ShaderNodeVertexColor")
        col.layer_name = "tint"
        nt.links.new(col.outputs["Color"], next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED").inputs["Base Color"])
        me.materials.append(mat)
        obj = bpy.data.objects.new("item_" + kind, me)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def make(kind, tier="steel", design=None, own=None):
    """own: parts of an item that is not in the list, see parts.py."""
    if own:
        return Forge("own", tier, design).build(own)
    if kind not in KINDS:
        raise ValueError(f"Unknown item kind {kind}. Use one of: {', '.join(KINDS)}")
    style = (design or {}).get("style")
    if style and style not in KINDS[kind]:
        raise ValueError(f"{kind} has no style {style}. Styles: {', '.join(KINDS[kind])}")
    return Forge(kind, tier, design).build()


def streak(tier, design):
    """Color of the trail behind the weapon."""
    d = design or {}
    gem = d.get("gem")
    return d.get("glow") or d.get("runes") or (gem if gem and gem != "none" else TIERS[tier][3])


def is_gun(spec):
    """Held by a pistol grip: the barrel looks forward and the top up."""
    return spec.get("kind") in GUNS or (bool(spec.get("parts") or spec.get("path")) and spec.get("hold") in ("pistol", "dual", "rifle"))
