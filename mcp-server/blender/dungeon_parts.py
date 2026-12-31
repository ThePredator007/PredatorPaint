"""Geometry of dungeon tiles and props. Units: character heights, see render_dungeon.py."""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

from sprite_items import linear

N, NE, E, SE, S, SW, W, NW = (1 << i for i in range(8))


def shade(color, f):
    """Hex color made lighter or darker."""
    return "#" + "".join(f"{max(0, min(255, round(int(color[i:i + 2], 16) * f))):02x}" for i in (1, 3, 5))


def mixed(a, b, t):
    return "#" + "".join(f"{round(int(a[i:i + 2], 16) * (1 - t) + int(b[i:i + 2], 16) * t):02x}" for i in (1, 3, 5))


class Mesh:
    """Collects bodies with a color each. glow: 0 lit, 0.5 own color, 1 liquid."""

    def __init__(self, seed=0, moss=0.0):
        self.verts, self.faces, self.colors, self.glows = [], [], [], []
        self.seed, self.moss = seed, moss
        self.cuts = []  # (point, normal): geometry on the normal's side is removed
        self.dark = None  # (z low, z high, factor at low): darker towards the ground
        self.origin = Vector((0, 0, 0))

    def add(self, verts, faces, color, glow=0.0):
        base = len(self.verts)
        self.verts += [Vector(v) for v in verts]
        self.faces += [[base + i for i in f] for f in faces]
        self.colors += [color] * len(faces)
        self.glows += [glow] * len(faces)

    def stone(self, x0, x1, y0, y1, z0, z1, color, bevel=0.02, rough=0.0, rng=None, m=None, glow=0.0):
        """Box with chamfered edges and slightly uneven corners."""
        rng = rng or random.Random(0)
        c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
        half = Vector(((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2))
        bevel = min(bevel, *(h * 0.9 for h in half))
        verts, index = [], {}
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    wobble = Vector([rng.uniform(-rough, rough) for _ in range(3)])
                    corner = Vector((sx * half.x, sy * half.y, sz * half.z)) + wobble
                    for axis in range(3):
                        v = corner.copy()
                        for a, sgn in enumerate((sx, sy, sz)):
                            if a != axis:
                                v[a] -= sgn * bevel
                        index[(sx, sy, sz, axis)] = len(verts)
                        v = c + v
                        verts.append(m @ v if m else v)
        faces = []
        for axis in range(3):
            u, w = [a for a in range(3) if a != axis]
            for sgn in (-1, 1):
                ring = []
                for su, sw in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    k = [0, 0, 0]
                    k[axis], k[u], k[w] = sgn, su, sw
                    ring.append(index[(*k, axis)])
                faces.append(ring)
            for su in (-1, 1):  # chamfer along this axis
                for sw in (-1, 1):
                    a, b = [0, 0, 0], [0, 0, 0]
                    a[axis], b[axis] = -1, 1
                    a[u] = b[u] = su
                    a[w] = b[w] = sw
                    faces.append([index[(*a, u)], index[(*b, u)], index[(*b, w)], index[(*a, w)]])
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    faces.append([index[(sx, sy, sz, a)] for a in range(3)])
        self.add(verts, faces, color, glow)

    def loft(self, levels, color, sides=14, m=None, turn=0.0, glow=0.0, at=(0, 0)):
        """Rings (z, radius) or (z, rx, ry) joined into a closed body."""
        verts, faces = [], []
        for lv in levels:
            z, rx, ry = lv if len(lv) == 3 else (lv[0], lv[1], lv[1])
            for s in range(sides):
                a = 2 * math.pi * s / sides + turn
                v = Vector((at[0] + rx * math.cos(a), at[1] + ry * math.sin(a), z))
                verts.append(m @ v if m else v)
        for k in range(len(levels) - 1):
            for s in range(sides):
                t = (s + 1) % sides
                faces.append([k * sides + s, k * sides + t, (k + 1) * sides + t, (k + 1) * sides + s])
        faces.append(list(range(sides))[::-1])
        faces.append([(len(levels) - 1) * sides + s for s in range(sides)])
        self.add(verts, faces, color, glow)

    def slab(self, x0, x1, y0, y1, z, color, glow=0.0):
        self.add([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [[0, 1, 2, 3]], color, glow)

    def tile(self, depth, up, height):
        """Cut to one tile: the borders in x and y, and the picture's top edge."""
        self.cuts = [((0, 0, 0), (-1, 0, 0)), ((1, 0, 0), (1, 0, 0)), ((0, 0, 0), -up), (up * height, up)]
        self.origin = Vector((0.5, 0, 0))
        return self

    def build(self, material, stage):
        mesh = bpy.data.meshes.new("part")
        bm = bmesh.new()
        tint = bm.loops.layers.float_color.new("tint")
        loc = bm.verts.layers.float_vector.new("loc")
        info = bm.verts.layers.float_vector.new("info")
        verts = []
        for v in self.verts:
            nv = bm.verts.new(v)
            nv[loc] = (v.x, v.y / stage.depth, v.z)
            verts.append(nv)
        cache = {}
        for f, c, g in zip(self.faces, self.colors, self.glows):
            try:
                face = bm.faces.new([verts[i] for i in f])
            except ValueError:
                continue
            rgb = cache.setdefault(c, linear(c))
            for lp in face.loops:
                k = 1.0
                if self.dark and g == 0:
                    lo, hi, amount = self.dark
                    t = max(0.0, min(1.0, (lp.vert.co.z - lo) / (hi - lo)))
                    k = amount + (1 - amount) * t
                lp[tint] = (rgb[0] * k, rgb[1] * k, rgb[2] * k, 1)
                lp.vert[info] = (g, self.moss, self.seed)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        cuts = self.cuts
        if cuts:
            up = stage.up
            cuts = [(p, n) for p, n in cuts]
            for p, n in cuts:
                bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], dist=1e-6, plane_co=p, plane_no=n, clear_outer=True)
        bm.to_mesh(mesh)
        bm.free()
        mesh.transform(Matrix.Translation(-self.origin))
        mesh.materials.append(material)
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=math.radians(32))
        return bpy.data.objects.new("part", mesh)


# --- Tiles -----------------------------------------------------------------------------------

GAP = 0.012  # half a mortar joint


def paving(m, rects, theme, rng, depth, z=0.0, spread=0.12, bevel=0.022):
    for x0, x1, y0, y1 in rects:
        c = shade(theme["floor"], 1 + rng.uniform(-spread, spread))
        top = z + rng.uniform(-0.008, 0.008)
        m.stone(x0 + GAP, x1 - GAP, (y0 * depth) + GAP, (y1 * depth) - GAP, z - 0.2, top, c, bevel, 0.007, rng)


FLOORS = [
    [(0, .5, 0, .5), (.5, 1, 0, .5), (0, .5, .5, 1), (.5, 1, .5, 1)],
    [(0, .62, 0, .5), (.62, 1, 0, .5), (0, .36, .5, 1), (.36, 1, .5, 1)],
    [(0, 1, 0, 1)],
    [(0, .4, 0, 1), (.4, 1, 0, .55), (.4, 1, .55, 1)],
    [(0, 1, 0, .4), (0, .55, .4, 1), (.55, 1, .4, 1)],
]


def floor_tile(k, theme, depth, seed):
    """0-4 plain slabs, 5 cracked, 6 cobbles, 7 drain grate."""
    rng = random.Random(seed * 101 + k)
    m = Mesh(seed + k * 13.7, theme["mossAmount"])
    m.slab(-0.1, 1.1, -0.1, 1.2, -0.035, theme["mortar"])
    if k < 5:
        paving(m, FLOORS[k], theme, rng, depth)
    elif k == 5:
        # Slabs with a jagged crack that branches
        paving(m, FLOORS[1], theme, rng, depth, spread=0.06)
        dark = shade(theme["mortar"], 0.8)
        lines = [([(.1, .16), (.24, .3), (.3, .44), (.47, .55), (.58, .72), (.75, .78), (.88, .92)], .014), ([(.47, .55), (.62, .48), (.7, .33), (.86, .24)], .01), ([(.3, .44), (.17, .56), (.13, .7)], .008)]
        for line, thick in lines:
            pts = [Vector((x, y * depth, 0.013)) for x, y in line]
            for i in range(len(pts) - 1):
                a, b = pts[i], pts[i + 1]
                side = Vector((-(b - a).y, (b - a).x, 0)).normalized()
                wa, wb = (thick * (1 - .75 * j / (len(pts) - 1)) for j in (i, i + 1))
                m.add([a - side * wa, b - side * wb, b + side * wb, a + side * wa], [[0, 1, 2, 3]], dark, 0.5)
    elif k == 6:
        m.moss = theme["mossAmount"] * 1.08
        rows = 4
        for r in range(rows):
            cuts = [0] + sorted(rng.uniform(i / 4 - .05, i / 4 + .05) for i in range(1, 4)) + [1]
            for a, b in zip(cuts, cuts[1:]):
                paving(m, [(a, b, r / rows, (r + 1) / rows)], theme, rng, depth, spread=0.2, bevel=0.04)
    else:
        f = 0.24
        paving(m, [(0, 1, 0, f), (0, 1, 1 - f, 1), (0, f, f, 1 - f), (1 - f, 1, f, 1 - f)], theme, rng, depth)
        m.slab(f, 1 - f, f * depth, (1 - f) * depth, -0.03, shade(theme["mortar"], 0.35))
        for i in range(5):
            x = f + 0.05 + i * (1 - 2 * f - 0.1) / 4
            m.stone(x - .02, x + .02, f * depth, (1 - f) * depth, -.05, -0.005, theme["metal"], 0.01)
        m.stone(f, 1 - f, .5 * depth - .02, .5 * depth + .02, -.05, 0.0, theme["metal"], 0.01)
    return m.tile(depth, Vector(UP), depth * UP[1])


UP = [0, 0, 0]  # camera up, set by the renderer through set_view


def bricks(m, theme, z0, z1, y, seed, height=0.17, color=None, plinth=True):
    """Front of a wall. Stones crossing the tile border look the same in every tile."""
    color = color or theme["wall"]
    rows = max(1, round((z1 - z0) / height))
    h = (z1 - z0) / rows
    for r in range(rows):
        lo, hi = z0 + r * h, z0 + (r + 1) * h
        big = plinth and r == 0
        spans = [(0, .5), (.5, 1)] if big else ([(-.22, .24), (.24, .78), (.78, 1.24)] if r % 2 else [(-.36, .1), (.1, .56), (.56, .64 + .0), (.64, 1.1)])
        if not big and r % 2 == 0:
            spans = [(-.4, .1), (.1, .6), (.6, 1.1)]
        for i, (a, b) in enumerate(spans):
            key = i % (len(spans) - 1) if not big else i  # first and last are the same stone
            rng = random.Random(f"{seed}/{r}/{key}")
            c = shade(color, (0.86 if big else 1) * (1 + rng.uniform(-0.13, 0.13)))
            out = 0.0 if big else 0.022 + rng.uniform(0, 0.014)
            m.stone(a + GAP, b - GAP, y + out, y + 0.3, lo + GAP, hi - GAP, c, 0.024, 0.006, rng)
    m.add([(-.1, y + .05, z0), (1.1, y + .05, z0), (1.1, y + .05, z1), (-.1, y + .05, z1)], [[0, 1, 2, 3]], theme["mortar"])


def wall_tile(mask, theme, depth, height, seed, low):
    """Block with a dark top, framed by trim stones along open sides, and a brick front."""
    m = Mesh(seed * 3.1 + 5, theme["mossAmount"] * 0.75)
    n, e, s, w = (not mask & b for b in (N, E, S, W))
    band = 0.15 if low else 0.17
    lift = 0.10  # height of the trim course
    top = height
    m.slab(-0.05, 1.05, -.05, depth * 1.05, top - 0.03, theme["top"])
    if s:
        m.slab(-.1, 1.1, -.05, .2, 0.001, shade(theme["mortar"], .5), .5)
        bricks(m, theme, 0.0, top - lift, 0.012, seed, 0.15 if low else 0.17)
    trim = theme["trim"]

    def edge(a, b, along_x, at0, at1, key, ends):
        """Trim stones from a to b, in equal steps; joints always lie on the tile border."""
        count = 2
        for i in range(count):
            u, v = a + (b - a) * i / count, a + (b - a) * (i + 1) / count
            rng = random.Random(f"{seed}/trim/{key}/{i}")
            c = shade(trim, 1 + rng.uniform(-0.09, 0.09))
            box = (u + GAP, v - GAP, at0, at1) if along_x else (at0, at1, u + GAP, v - GAP)
            m.stone(*box, top - lift, top + rng.uniform(-.006, .004), c, 0.026, 0.005, rng)

    x0 = band if w else 0
    x1 = 1 - band if e else 1
    y0, y1 = (band if s else 0), (depth - band if n else depth)
    front = 0.0
    if s:
        edge(x0, x1, True, front, band, "s", None)
    if n:
        edge(x0, x1, True, depth - band, depth, "n", None)
    if w:
        edge(y0, y1, False, 0, band, "w", None)
    if e:
        edge(y0, y1, False, 1 - band, 1, "e", None)

    def corner(right, back, key):
        rng = random.Random(f"{seed}/corner/{key}")
        cx0, cx1 = (1 - band, 1) if right else (0, band)
        cy0, cy1 = (depth - band, depth) if back else (0, band)
        m.stone(cx0, cx1, cy0, cy1, top - lift, top + 0.012, shade(trim, 1.06), 0.03, 0.004, rng)

    if s and w:
        corner(False, False, "sw")
    if s and e:
        corner(True, False, "se")
    if n and w:
        corner(False, True, "nw")
    if n and e:
        corner(True, True, "ne")
    # Inner corners: both sides are wall, the diagonal is open
    for bit, a, b, right, back in ((SW, s, w, False, False), (SE, s, e, True, False), (NW, n, w, False, True), (NE, n, e, True, True)):
        if not a and not b and not mask & bit:
            corner(right, back, f"in{bit}")
    m.dark = (0.0, min(0.6, height * 0.75), 0.5)
    up = Vector(UP)
    return m.tile(depth, up, depth * up.y + height * up.z)


def pit_tile(mask, theme, depth, seed):
    """Hole with lava, water or darkness at the bottom."""
    m = Mesh(seed * 1.7 + 9, 0)
    n, e, s, w = (not mask & b for b in (N, E, S, W))
    deep = 0.5
    lip = 0.085
    m.slab(-0.1, 1.1, -.1, depth * 2.2, -deep, theme["mortar"], 1.0)
    if n:
        bricks(m, theme, -deep, -0.02, depth - lip + .012, seed + 5, 0.16, shade(theme["wall"], 0.8), plinth=False)
        m.add([(-.1, depth - lip + .02, -deep), (1.1, depth - lip + .02, -deep), (1.1, depth, -deep), (-.1, depth, -deep)], [[0, 1, 2, 3]], theme["mortar"])
    c = theme["trim"]

    def edge(x0, x1, y0, y1, key, along_x):
        for i in range(2):
            rng = random.Random(f"{seed}/lip/{key}/{i}")
            col = shade(c, 0.94 + rng.uniform(-.08, .08))
            if along_x:
                a, b = x0 + (x1 - x0) * i / 2, x0 + (x1 - x0) * (i + 1) / 2
                m.stone(a + GAP, b - GAP, y0, y1, -.12, .012, col, 0.018, .003, rng)
            else:
                a, b = y0 + (y1 - y0) * i / 2, y0 + (y1 - y0) * (i + 1) / 2
                m.stone(x0, x1, a + GAP, b - GAP, -.12, .012, col, 0.018, .003, rng)

    ya, yb = (lip if s else 0), (depth - lip if n else depth)
    if s:
        edge(0, 1, 0, lip, "s", True)
    if n:
        edge(0, 1, depth - lip, depth, "n", True)
    if w:
        edge(0, lip, ya, yb, "w", False)
    if e:
        edge(1 - lip, 1, ya, yb, "e", False)
    for bit, a, b, right, back in ((SW, s, w, False, False), (SE, s, e, True, False), (NW, n, w, False, True), (NE, n, e, True, True)):
        if not a and not b and not mask & bit:
            x = 1 - lip if right else 0
            y = depth - lip if back else 0
            m.stone(x, x + lip, y, y + lip, -.12, .014, c, 0.018, .003)
    m.dark = (-deep, -0.05, 0.25)
    up = Vector(UP)
    return m.tile(depth, up, depth * up.y)


def set_view(up):
    UP[:] = list(up)


# --- Props -----------------------------------------------------------------------------------

X_AXIS = Matrix.Rotation(math.pi / 2, 4, "Y")


def move(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


def barrel(m, t, rng, d, wall):
    wood, dark = t["wood"], t["metal"]
    h, r = 0.42, 0.155
    prof = [(0, .84), (.06, .9), (.18, .98), (.21, 1), (.24, .98), (.36, .9), (h, .84)]
    count = 14
    for i in range(count):  # separate staves
        a0, a1 = 2 * math.pi * i / count, 2 * math.pi * (i + 1) / count
        c = shade(wood, 1 + rng.uniform(-.14, .14))
        verts, faces = [], []
        for z, k in prof:
            for a in (a0 + .025, a1 - .025):
                verts.append((r * k * math.cos(a), r * k * math.sin(a), z))
            for a in (a1, a0):
                verts.append((r * k * .9 * math.cos(a), r * k * .9 * math.sin(a), z))
        for j in range(len(prof) - 1):
            for s in range(4):
                q = (s + 1) % 4
                faces.append([j * 4 + s, j * 4 + q, j * 4 + 4 + q, j * 4 + 4 + s])
        faces.append([len(verts) - 4 + s for s in range(4)])
        m.add(verts, faces, c)
    m.loft([(h - .03, r * .8), (h - .028, r * .8)], shade(wood, .7), 14)
    for z, k in ((.09, .945), (.3, .955)):
        m.loft([(z, r * k), (z + .003, r * k + .012), (z + .035, r * (k + .015) + .012), (z + .038, r * k)], dark, 18)
    return {"footprint": [.3, .24]}


def crate(m, t, rng, d, wall):
    s, h, b = .2, .36, .05
    m.stone(-s + .015, s - .015, -s + .015, s - .015, .01, h - .02, shade(t["wood"], .45), .01)
    for i in range(3):  # front boards lie flat, lid boards run to the back
        z = b + i * (h - 2 * b) / 3
        m.stone(-s + b, s - b, -s + .012, -s + .05, z + .004, z + (h - 2 * b) / 3 - .004, shade(t["wood"], .8 + rng.uniform(-.08, .08)), .006, .002, rng)
    for i in range(4):
        x = -s + b + i * (2 * s - 2 * b) / 4
        m.stone(x + .004, x + (2 * s - 2 * b) / 4 - .004, -s + b, s - b, h - .04, h - .012, shade(t["wood"], 1.08 + rng.uniform(-.1, .1)), .006, .002, rng)
    dark, lit = shade(t["wood"], .72), shade(t["wood"], 1.3)
    for x in (-s, s - b):
        m.stone(x, x + b, -s, -s + b, 0, h - .03, dark, .008, .002, rng)
        m.stone(x, x + b, -s, s, h - .035, h, lit, .01, .002, rng)
    for z in (0, h - b - .035):
        m.stone(-s + b, s - b, -s, -s + .04, z, z + b, dark, .008, .002, rng)
    for y in (-s, s - b):
        m.stone(-s + b, s - b, y, y + b, h - .035, h, lit, .01, .002, rng)
    m.stone(-.17, .17, -.02, .02, -.01, .01, dark, .006, m=move(0, -s + .008, h / 2 - .015) @ Matrix.Rotation(math.radians(-32), 4, "Y"))
    return {"footprint": [.4, .4]}


def chest_box(m, t, rng):
    w, dp, h = .25, .15, .2
    for i in range(3):
        z = i * h / 3
        m.stone(-w, w, -dp, dp, z + .004, z + h / 3 - .004, shade(t["wood"], 1 + rng.uniform(-.1, .1)), .01, .002, rng)
    for x in (-w - .01, -.035, w - .05):
        width = .07 if x == -.035 else .06
        m.stone(x, x + width, -dp - .014, dp + .014, -.0, h + .004, t["accent"], .01)
    return w, dp, h


def lid(m, t, rng, w, dp, h, mat):
    n = 5
    for i in range(n):
        a0, a1 = math.pi * i / n, math.pi * (i + 1) / n
        ring = [(-math.cos(a) * dp * k, h + math.sin(a) * .13 * k) for k, a in ((1, a0 + .03), (1, a1 - .03), (.75, a1), (.75, a0))]
        verts = [mat @ Vector((x, y, z)) for x in (-w, w) for y, z in ring]
        m.add(verts, [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]], shade(t["wood"], 1.05 + rng.uniform(-.1, .1)))
    for x in (-w - .01, -.035, w - .05):
        width = .07 if x == -.035 else .06
        verts, faces = [], []
        for i in range(9):
            a = math.pi * i / 8
            for k in (1.08, .8):
                for xx in (x, x + width):
                    verts.append(mat @ Vector((xx, -math.cos(a) * dp * k, h + math.sin(a) * .13 * k + (.006 if k > 1 else 0))))
        for i in range(8):
            q = i * 4
            faces += [[q, q + 1, q + 5, q + 4], [q + 2, q + 6, q + 7, q + 3], [q, q + 4, q + 6, q + 2], [q + 1, q + 3, q + 7, q + 5]]
        faces += [[0, 2, 3, 1], [32, 33, 35, 34]]
        m.add(verts, faces, t["accent"])


def chest(m, t, rng, d, wall):
    w, dp, h = chest_box(m, t, rng)
    lid(m, t, rng, w, dp, h, Matrix())
    m.stone(-.04, .04, -dp - .035, -dp, h - .07, h + .035, shade(t["accent"], 1.12), .012)
    m.stone(-.01, .01, -dp - .04, -dp - .02, h - .045, h - .005, "#241a22", .004)
    return {"footprint": [.52, .32]}


def chest_open(m, t, rng, d, wall):
    w, dp, h = chest_box(m, t, rng)
    back = move(0, dp, h) @ Matrix.Rotation(math.radians(-105), 4, "X") @ move(0, -dp, -h)
    lid(m, t, rng, w, dp, h, back)
    m.slab(-w + .03, w - .03, -dp + .03, dp - .03, h + .006, "#2a1a1c")
    for i in range(46):
        x, y = rng.uniform(-w + .06, w - .06), rng.uniform(-dp + .05, dp - .05)
        z = h + .015 + .05 * (1 - (x / w) ** 2) * (1 - (y / dp) ** 2) * rng.random() ** .3
        tilt = Matrix.Rotation(rng.uniform(-.7, .7), 4, "X") @ Matrix.Rotation(rng.uniform(-.7, .7), 4, "Y")
        m.loft([(-.004, .024), (.004, .024)], shade("#f2b632", rng.uniform(.85, 1.1)), 9, move(x, y, z) @ tilt)
    m.loft([(0, .002), (.03, .03), (.045, .02)], "#e0445c", 6, move(.09, -.03, h + .05))
    return {"footprint": [.52, .32]}


def urn(m, t, rng, d, wall):
    c = t["clay"]
    m.loft([(0, .07), (.02, .08), (.1, .135), (.2, .15), (.27, .12), (.31, .068), (.34, .062), (.365, .085), (.385, .088), (.386, .06), (.33, .045)], c, 18)
    m.loft([(.185, .151), (.19, .156), (.215, .154), (.22, .147)], t["accent"], 18)
    for sx in (-1, 1):
        for i in range(5):
            a = math.pi * i / 4
            m.stone(-.013, .013, -.013, .013, -.028, .028, shade(c, .9), .006, m=move(sx * (.1 + .055 * math.sin(a)), 0, .27 + .05 * math.cos(a)) @ Matrix.Rotation(sx * (a - math.pi / 2) * .9, 4, "Y"))
    return {"footprint": [.28, .22]}


def column(m, t, rng, z0, z1, r):
    drums = max(1, round((z1 - z0) / .26))
    for i in range(drums):
        a, b = z0 + (z1 - z0) * i / drums, z0 + (z1 - z0) * (i + 1) / drums
        m.loft([(a + .004, r - .012), (a + .018, r), (b - .018, r), (b - .004, r - .012)], shade(t["wall"], 1.1 + rng.uniform(-.09, .09)), 12, turn=.26)


def pillar_base(m, t, rng):
    m.stone(-.22, .22, -.22, .22, 0, .09, t["trim"], .02, .003, rng)
    m.loft([(.09, .2), (.12, .21), (.15, .2), (.17, .17)], shade(t["trim"], .92), 12, turn=.26)


def pillar(m, t, rng, d, wall):
    h = wall + .1
    pillar_base(m, t, rng)
    column(m, t, rng, .17, h - .17, .15)
    m.loft([(h - .17, .16), (h - .13, .2), (h - .1, .2)], shade(t["trim"], .92), 12, turn=.26)
    m.stone(-.22, .22, -.22, .22, h - .1, h, t["trim"], .02, .003, rng)
    m.dark = (0, .5, .6)
    return {"footprint": [.44, .44]}


def pillar_broken(m, t, rng, d, wall):
    pillar_base(m, t, rng)
    column(m, t, rng, .17, .42, .15)
    n = 12
    ring = [Vector((.148 * math.cos(2 * math.pi * i / n + .26), .148 * math.sin(2 * math.pi * i / n + .26), .42)) for i in range(n)]
    top = [v + Vector((0, 0, .06 + .1 * abs(math.sin(i * 1.7 + 1)))) for i, v in enumerate(ring)]
    m.add(ring + top + [Vector((0, 0, .47))], [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [[n + i, n + (i + 1) % n, 2 * n] for i in range(n)], shade(t["wall"], 1.12))
    for x, y, s in ((.3, -.1, .07), (-.27, -.16, .05), (.2, -.25, .045), (-.33, .05, .04)):
        m.stone(-s, s, -s, s, -s * .7, s * .7, shade(t["wall"], rng.uniform(.95, 1.15)), s * .35, s * .2, rng, move(x, y, s * .6) @ Matrix.Rotation(rng.uniform(0, 3), 4, "Z") @ Matrix.Rotation(rng.uniform(-.4, .4), 4, "X"))
    return {"footprint": [.44, .44]}


def coals(m, z, r, rng):
    for i in range(16):
        a, k = rng.uniform(0, 6.28), r * math.sqrt(rng.random())
        s = rng.uniform(.02, .034)
        m.stone(-s, s, -s, s, -s, s, rng.choice(["#ffb52e", "#f2661c", "#3a2226", "#c23a18"]), s * .4, s * .2, rng, move(k * math.cos(a), k * math.sin(a), z) @ Matrix.Rotation(rng.uniform(0, 3), 4, "Z"), .5)


def brazier(m, t, rng, d, wall):
    c = t["metal"]
    for i in range(3):
        a = 2 * math.pi * i / 3 + math.pi / 6
        m.stone(-.017, .017, -.017, .017, 0, .37, c, .006, m=move(.17 * math.cos(a), .17 * math.sin(a), 0) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(math.radians(-19), 4, "Y"))
    m.loft([(.13, .1), (.135, .118), (.155, .118), (.16, .1)], t["accent"], 14)
    m.loft([(.25, .05), (.28, .12), (.35, .18), (.4, .2), (.42, .195), (.421, .165), (.38, .14)], c, 18)
    m.loft([(.385, .199), (.39, .207), (.415, .206), (.42, .197), (.418, .19), (.38, .17)], t["accent"], 18)
    m.loft([(.37, .16), (.4, .165)], "#2a1a1c", 14)
    coals(m, .415, .135, rng)
    return {"footprint": [.34, .28], "flame": [0, 0, .42], "flameScale": .75}


def torch(m, t, rng, d, wall):
    c, z, y = t["metal"], .5, -.012
    m.stone(-.06, .06, y - .02, y + .02, z - .1, z + .14, c, .012)
    m.stone(-.02, .02, y - .15, y, z + .02, z + .055, c, .006)
    tilt = move(0, y - .13, z - .1) @ Matrix.Rotation(math.radians(10), 4, "X")
    m.loft([(0, .016), (.04, .026), (.24, .034)], t["wood"], 10, tilt)
    m.loft([(.12, .04), (.127, .048), (.155, .05), (.162, .042)], t["accent"], 12, tilt)
    m.loft([(.22, .034), (.25, .066), (.3, .074), (.33, .06), (.332, .04)], c, 12, tilt)
    m.loft([(.3, .05), (.35, .034)], "#ffb52e", 10, tilt, glow=.5)
    top = tilt @ Vector((0, 0, .32))
    return {"mount": "wall", "footprint": None, "flame": [round(v, 3) for v in top], "flameScale": .55}


def banner(m, t, rng, d, wall):
    c, y = t["cloth"], -.03
    top, w = min(.84, wall - .12), .17
    m.loft([(-w - .05, .012), (w + .05, .012)], t["wood"], 8, move(0, y, top) @ X_AXIS)
    for sx in (-1, 1):
        m.loft([(-.02, .008), (0, .022), (.02, .008)], t["accent"], 8, move(sx * (w + .055), y, top) @ X_AXIS)
    cols, rows, h = 12, 8, .5
    def grid(x0, x1, zt, zb, color, front, point):
        verts, faces = [], []
        for r in range(rows + 1):
            for k in range(cols + 1):
                x = x0 + (x1 - x0) * k / cols
                q = r / rows
                drop = zb - (point * (1 - abs(2 * k / cols - 1)) if r == rows else 0) if r == rows else zt + (zb - zt) * q
                verts.append((x, y - front - .014 * math.sin(x * 38) * (.3 + q), drop))
        for r in range(rows):
            for k in range(cols):
                i = r * (cols + 1) + k
                faces.append([i, i + 1, i + cols + 2, i + cols + 1])
        m.add(verts, faces, color)
    grid(-w, w, top, top - h, t["accent"], .012, .09)
    grid(-w + .022, w - .022, top, top - h + .02, c, .016, .085)
    s = t["accent"]
    zc = top - .24
    m.add([(0, y - .045, zc + .1), (.065, y - .045, zc), (0, y - .045, zc - .1), (-.065, y - .045, zc)], [[0, 1, 2, 3]], s)
    m.add([(0, y - .049, zc + .05), (.032, y - .049, zc), (0, y - .049, zc - .05), (-.032, y - .049, zc)], [[0, 1, 2, 3]], shade(c, .7))
    return {"mount": "wall", "footprint": None}


def door_frame(m, t, rng, d, wall):
    y0, y1 = -d / 2 + .012, d / 2
    lift = .1
    spring = min(.62, wall - .4)
    for sx in (-1, 1):
        rows = 4
        for i in range(rows):
            z = i * spring / rows
            a, b = sorted((sx * .488, sx * (.35 if i % 2 else .31)))
            m.stone(a, b, y0, y0 + .2, z + .005, z + spring / rows - .005, shade(t["trim"], 1 + rng.uniform(-.1, .1)), .02, .003, rng)
        a, b = sorted((sx * .5, sx * .35))
        m.stone(a, b, y0 + .06, y1 - .01, 0, wall - .06, shade(t["wall"], .7), .001)
    n = 7
    for i in range(n):  # arch
        a0, a1 = math.pi * i / n, math.pi * (i + 1) / n
        pts = [(-math.cos(a) * r, spring + math.sin(a) * r * k) for a, r, k in ((a0 + .02, .32, .55), (a1 - .02, .32, .55), (a1 - .015, .488, .54), (a0 + .015, .488, .54))]
        out = .012 if i == n // 2 else 0
        verts = [(x, y0 - out, z) for x, z in pts] + [(x, y0 + .2, z) for x, z in pts]
        m.add(verts, [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]], shade(t["accent"], .85) if out else shade(t["trim"], 1 + rng.uniform(-.1, .1)))
    # Wall above the arch, cut from vertical strips
    for i in range(16):
        x0, x1 = -.5 + i / 16, -.5 + (i + 1) / 16
        x = min(abs(x0), abs(x1))
        z = spring + .26 * math.sqrt(max(0, 1 - (max(abs(x0), abs(x1)) / .49) ** 2)) - .02
        m.add([(x0, y0 + .03, z), (x1, y0 + .03, z), (x1, y0 + .03, wall - .05), (x0, y0 + .03, wall - .05)], [[0, 1, 2, 3]], shade(t["wall"], .85))
    # The same top as the walls beside it
    m.slab(-.5, .5, -d / 2, y1, wall - .03, t["top"])
    for yy, key in ((-d / 2, "s"), (d / 2 - .17, "n")):
        for i in range(2):
            m.stone(-.5 + i * .5 + GAP, i * .5 - GAP, yy, yy + .17, wall - lift, wall, shade(t["trim"], 1 + rng.uniform(-.09, .09)), .026, .005, rng)
    return y0, y1, spring


def door_panel(m, t, rng, mat, spring):
    n = 5
    for i in range(n):
        x0, x1 = -.31 + .62 * i / n, -.31 + .62 * (i + 1) / n
        mid = (x0 + x1) / 2
        top = spring - .01 + .176 * math.sqrt(max(0, 1 - (mid / .33) ** 2))
        m.stone(x0 + .004, x1 - .004, -.03, .03, .01, top, shade(t["wood"], 1 + rng.uniform(-.13, .13)), .012, .002, rng, mat)
    for z in (.12, spring - .12):
        m.stone(-.31, .31, -.042, .042, z, z + .06, t["metal"], .01, m=mat)
        for x in (-.25, -.08, .08, .25):
            m.loft([(0, .016), (.012, .01)], shade(t["metal"], 1.5), 8, mat @ move(x, -.042, z + .03) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    m.loft([(-.008, .03), (.008, .03)], t["accent"], 12, mat @ move(.2, -.05, .34) @ Matrix.Rotation(math.pi / 2, 4, "X"))


def door_closed(m, t, rng, d, wall):
    y0, _, spring = door_frame(m, t, rng, d, wall)
    door_panel(m, t, rng, move(0, y0 + .13, 0), spring)
    m.dark = (0, .6, .62)
    return {"mount": "cell", "door": True, "footprint": [1, round(d, 3)]}


def door_open(m, t, rng, d, wall):
    y0, y1, spring = door_frame(m, t, rng, d, wall)
    m.slab(-.36, .36, y0, y1, .004, shade(t["floor"], .5))
    m.add([(-.33, y1 - .01, 0), (.33, y1 - .01, 0), (.33, y1 - .01, spring + .2), (-.33, y1 - .01, spring + .2)], [[0, 1, 2, 3]], "#0d0a14", .5)
    door_panel(m, t, rng, move(-.3, y0 + .1, 0) @ Matrix.Rotation(math.radians(76), 4, "Z") @ move(.31, 0, 0), spring)
    m.dark = (0, .6, .62)
    # Only the door posts block the way
    return {"mount": "cell", "door": True, "footprint": None, "boxes": [[-.5, -d / 2, .2, d], [.3, -d / 2, .2, d]]}


def stairs_down(m, t, rng, d, wall):
    """Steps lead down to the right, so that every step is visible."""
    n, x0, x1, y0, y1 = 6, -.42, .42, -d / 2 + .08, d / 2 - .1
    for i in range(n):
        a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
        z = -.02 - .085 * i
        m.stone(a, b + .02, y0 - .3, y1, z - .2, z, shade(t["floor"], 1.25 * (1 - i * .16)), .008, .001, rng)
        for r in range(3):
            zz = z + r * .16
            if zz < -.03:
                m.stone(a, b, y1 - .012, y1 + .05, zz + .004, min(-.01, zz + .16) - .004, shade(t["wall"], .85 * (1 - i * .12)), .01, .002, rng)
    c = t["trim"]
    for x in (-.5, .42):
        for i in range(3):
            y = -d / 2 + i * d / 3
            m.stone(x, x + .08, y + .006, y + d / 3 - .006, -.6 if x > 0 else -.1, .06, shade(c, 1 + rng.uniform(-.08, .08)), .014, .002, rng)
    for y in (-d / 2, d / 2 - .09):
        for i in range(2):
            m.stone(-.42 + i * .42 + .005, i * .42 - .005, y, y + .09, -.6 if y < 0 else -.02, .06, shade(c, 1 + rng.uniform(-.08, .08)), .014, .002, rng)
    m.dark = (-.5, .0, .25)
    m.cuts = [((0, -d / 2, 0), tuple(-v for v in UP))]
    return {"mount": "cell", "flat": True, "footprint": None}


def stairs_up(m, t, rng, d, wall):
    n = 5
    for i in range(n):
        y, z = -d / 2 + d * i / n, .5 * (i + 1) / n
        m.stone(-.42, .42, y + .014, d / 2, 0, z - .03, shade(t["wall"], .62), .004)
        s = -.02 + .09 * (i % 2)
        for a, b in ((-.42, s), (s, .42)):
            m.stone(a + .004, b - .004, y, y + d / n + .03, z - .035, z, shade(t["trim"], 1.05 + rng.uniform(-.06, .06)), .01, .002, rng)
        for x in (-.5, .42):
            m.stone(x, x + .08, y, y + d / n, 0, z + .1, shade(t["trim"], .85 + rng.uniform(-.06, .06)), .014, .002, rng)
    m.dark = (0, .3, .7)
    return {"mount": "cell", "footprint": [1, round(d, 3)]}


def rubble(m, t, rng, d, wall):
    for i in range(15):
        a, k = rng.uniform(0, 6.28), .3 * rng.random() ** .7
        s = .1 * (1 - k * 1.7) * rng.uniform(.7, 1.25)
        x, y = k * math.cos(a), k * .75 * math.sin(a)
        m.stone(-s, s, -s * .8, s * .8, -s * .6, s * .6, shade(t["wall"], rng.uniform(.9, 1.2)), s * .3, s * .22, rng,
                move(x, y, s * .45 + max(0, .09 - k * .4)) @ Matrix.Rotation(rng.uniform(0, 3), 4, "Z") @ Matrix.Rotation(rng.uniform(-.5, .5), 4, "X"))
    return {"footprint": [.5, .36]}


def spikes(m, t, rng, d, wall):
    s = .43
    m.stone(-s, s, -s * d, s * d, -.05, .02, shade(t["metal"], .8), .012)
    for i in range(4):
        for j in range(4):
            x, y = (-.3 + .2 * i), (-.3 + .2 * j) * d
            m.loft([(.02, .042), (.022, .042)], "#17131c", 10, move(x, y, 0))
            m.loft([(.0, .026), (.2, .016), (.3, .001)], "#a9b4c2", 6, move(x, y, 0))
    return {"footprint": None, "trigger": [.86, round(.86 * d, 3)]}


def altar(m, t, rng, d, wall):
    m.stone(-.4, .4, -.2, .2, 0, .08, t["trim"], .02, .003, rng)
    m.stone(-.34, .34, -.15, .15, .08, .34, t["wall"], .015, .003, rng)
    for x in (-.24, 0, .24):
        m.stone(x - .05, x + .05, -.165, -.14, .12, .3, shade(t["trim"], .92), .01)
    m.stone(-.42, .42, -.21, .21, .34, .42, shade(t["trim"], 1.08), .02, .003, rng)
    m.stone(-.13, .13, -.216, .2, .42, .426, t["cloth"], .002)
    m.stone(-.13, .13, -.222, -.212, .22, .426, t["cloth"], .003)
    m.stone(-.13, .13, -.224, -.213, .21, .235, t["accent"], .003)
    for x, h in ((-.32, .12), (-.25, .07), (.3, .1)):
        m.loft([(.42, .026), (.425, .022), (.42 + h, .021)], "#eadfc4", 10, at=(x, .06))
        m.loft([(.42 + h, .004), (.435 + h, .011), (.47 + h, .001)], "#ffb52e", 8, at=(x, .06), glow=.5)
    m.dark = (0, .3, .7)
    return {"footprint": [.84, .42]}


def bookshelf(m, t, rng, d, wall):
    w, y0, y1, h = .4, -.1, .1, .86
    c = t["wood"]
    m.stone(-w + .02, w - .02, y1 - .03, y1, .02, h - .02, shade(c, .5), .004)
    for x in (-w, w - .05):
        m.stone(x, x + .05, y0, y1, 0, h, c, .01, .002, rng)
    for z in (.02, .28, .54, h - .05):
        m.stone(-w + .05, w - .05, y0 + .005, y1, z, z + .035, shade(c, .92), .008, .002, rng)
    m.stone(-w - .02, w + .02, y0 - .02, y1 + .01, h - .02, h + .035, shade(c, 1.1), .012)
    books = [t["cloth"], "#3f6b8f", "#6b8f4a", "#8a5a34", "#b89a5a", "#6a4b82"]
    for z in (.055, .315, .575):
        x = -w + .058
        while x < w - .1:
            bw = rng.uniform(.028, .05)
            if rng.random() < .12:
                x += bw
                continue
            bh = rng.uniform(.13, .19)
            col = shade(rng.choice(books), rng.uniform(.6, .85))
            m.stone(x, x + bw - .003, y0 + .03, y1 - .03, z, z + bh, col, .005)
            m.stone(x - .0005, x + bw - .0025, y0 + .027, y0 + .035, z + bh * .7, z + bh * .78, t["accent"], .001)
            x += bw
    m.dark = (0, .5, .7)
    return {"footprint": [.84, .24], "backToWall": True}


def coffin(m, t, rng, d, wall):
    def shape(k, z0, z1, c, b):
        o = [(-.13, -.34), (.13, -.34), (.2, .12), (.11, .36), (-.11, .36), (-.2, .12)]
        n = len(o)
        verts = [(x * k, y * k, z0) for x, y in o] + [(x * k, y * k, z1 - b) for x, y in o] + [(x * (k - b * 4), y * (k - b * 2.2), z1) for x, y in o]
        m.add(verts, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [[n + i, n + (i + 1) % n, 2 * n + (i + 1) % n, 2 * n + i] for i in range(n)] + [[2 * n + i for i in range(n)]], c)
    shape(1.08, 0, .06, t["trim"], .015)
    shape(1, .06, .26, t["wall"], .01)
    shape(1.08, .262, .33, shade(t["trim"], 1.1), .02)
    m.stone(-.02, .02, -.2, .2, .33, .345, t["accent"], .005)
    m.stone(-.085, .085, .05, .09, .33, .345, t["accent"], .005)
    m.dark = (0, .25, .7)
    return {"footprint": [.42, .7]}


def table(m, t, rng, d, wall):
    c = t["wood"]
    for x in (-.32, .26):
        for y in (-.16, .1):
            m.stone(x, x + .06, y, y + .06, 0, .3, shade(c, .8), .008, .002, rng)
    for i in range(4):
        y = -.2 + i * .1
        m.stone(-.38, .38, y + .003, y + .097, .3, .35, shade(c, 1 + rng.uniform(-.12, .12)), .01, .003, rng)
    m.loft([(.35, .04), (.352, .045), (.42, .042), (.43, .046), (.431, .036), (.38, .03)], t["accent"], 12, at=(.2, .04))
    m.stone(-.26, -.06, -.1, .05, .35, .356, "#e3d3a6", .002, m=Matrix.Rotation(.12, 4, "Z"))
    m.loft([(.35, .024), (.355, .02), (.43, .019)], "#eadfc4", 10, at=(-.02, .1))
    m.loft([(.43, .004), (.445, .011), (.48, .001)], "#ffb52e", 8, at=(-.02, .1), glow=.5)
    return {"footprint": [.76, .4]}


PROPS = {
    "barrel": barrel, "crate": crate, "chest": chest, "chest-open": chest_open, "urn": urn,
    "pillar": pillar, "pillar-broken": pillar_broken, "brazier": brazier, "torch": torch, "banner": banner,
    "door-closed": door_closed, "door-open": door_open, "stairs-down": stairs_down, "stairs-up": stairs_up,
    "rubble": rubble, "spikes": spikes, "altar": altar, "bookshelf": bookshelf, "coffin": coffin, "table": table,
}


def make_prop(name, theme, depth, wall, seed):
    if name not in PROPS:
        raise ValueError(f"Unknown prop {name}. Available: {', '.join(PROPS)}")
    m = Mesh(seed, 0)
    m.dark = (0, .3, .72)
    info = PROPS[name](m, theme, random.Random(f"{seed}/{name}"), depth, wall)
    return m, {"mount": "floor", **info}
