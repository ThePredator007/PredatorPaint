"""Builds rigged, skinned characters from a description, without any model files.

The character stands 1 unit tall on z = 0 and faces -Y; its right side is -X. Bones carry the
common humanoid names (Hips, Spine, LeftArm...). Colors are vertex colors, so no textures are needed.
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

import face
import materials
import parts as shapes
from sprite_items import linear

SIDES = (("Right", -1), ("Left", 1))
BUILDS = {  # girth, shoulder width, hip width, belly, waist
    "slim": (0.84, 0.9, 0.92, 0.0, 0.95), "average": (1.0, 1.0, 1.0, 0.0, 0.95), "athletic": (1.1, 1.16, 0.96, 0.0, 0.88),
    "heavy": (1.28, 1.1, 1.22, 0.75, 1.0), "brute": (1.42, 1.5, 1.02, 0.0, 0.84),
}
# Body types: factors for the parts of the body, on top of the build. belly, muscle and hunch are amounts.
FIGURE = {"shoulders": 1, "chest": 1, "waist": 1, "hips": 1, "belly": 0, "arms": 1, "legs": 1, "hands": 1, "feet": 1, "neck": 1, "muscle": 0, "hunch": 0}
FIGURES = {
    "v-shape": {"shoulders": 1.32, "chest": 1.2, "waist": 0.78, "hips": 0.84, "arms": 1.12, "legLength": 1.08, "muscle": 0.8},
    "barrel": {"shoulders": 1.12, "chest": 1.5, "waist": 1.6, "hips": 1.15, "belly": 1.2, "arms": 1.15, "legs": 0.85, "neck": 0.4, "legLength": 0.86},
    "pear": {"shoulders": 0.78, "chest": 0.88, "waist": 1.4, "hips": 1.45, "belly": 1.2, "arms": 0.85, "legs": 1.12},
    "block": {"shoulders": 1.28, "chest": 1.36, "waist": 1.6, "hips": 1.32, "arms": 1.42, "legs": 1.3, "hands": 1.3, "feet": 1.35, "neck": 0.25, "legLength": 0.8},
    "lanky": {"shoulders": 0.92, "chest": 0.8, "waist": 0.78, "hips": 0.86, "arms": 0.74, "legs": 0.74, "hands": 1.12, "neck": 1.6, "legLength": 1.16, "armLength": 1.1},
    "gaunt": {"shoulders": 1.08, "chest": 0.74, "waist": 0.64, "hips": 0.8, "arms": 0.62, "legs": 0.62, "hands": 1.25, "neck": 1.3, "hunch": 0.5, "legLength": 1.08, "armLength": 1.15},
    "hourglass": {"shoulders": 0.96, "chest": 1.04, "waist": 0.72, "hips": 1.2, "arms": 0.88, "legs": 1.02, "neck": 1.2, "legLength": 1.1},
    "hulking": {"shoulders": 1.35, "chest": 1.32, "waist": 0.95, "hips": 0.85, "arms": 1.45, "legs": 0.85, "hands": 1.45, "neck": 0.3, "muscle": 1, "hunch": 0.7, "legLength": 0.82, "armLength": 1.18},
}
# Head shapes: width of the skull and jaw as factors; chin, cheeks and brow stand out by an amount.
HEAD_SHAPE = {"width": 1, "jaw": 1, "chin": 0, "cheeks": 0, "brow": 0}
HEAD_SHAPES = {
    "round": {"width": 1.1, "jaw": 1.08, "cheeks": 0.5}, "square": {"width": 1.02, "jaw": 1.2, "chin": 0.6, "brow": 0.35},
    "long": {"width": 0.84, "jaw": 0.95, "chin": 0.55}, "heart": {"width": 1.0, "jaw": 0.72, "chin": 0.25, "cheeks": 0.25},
    "gaunt": {"width": 0.86, "jaw": 0.78, "chin": 0.45, "cheeks": -0.8, "brow": 0.5}, "brutish": {"width": 1.0, "jaw": 1.34, "chin": 0.9, "brow": 0.9},
}
EYE_SHAPES = {"round": (1, 1, 0), "narrow": (1.12, 0.62, 0), "slanted": (1.1, 0.78, 0.34), "droopy": (1.05, 0.82, -0.3), "tall": (0.92, 1.22, 0)}  # width, height, rise of the outer corner
HEADS = {"realistic": 0.165, "stylized": 0.215, "chunky": 0.265, "chibi": 0.36}


def shade(c, f):
    return "#" + "".join(f"{max(0, min(255, round(int(c[i:i + 2], 16) * f))):02x}" for i in (1, 3, 5))


def shaped(value, table, base):
    """Named shape, or values that may start from one."""
    own = {"like": value} if isinstance(value, str) else dict(value or {})
    return {**base, **table.get(own.pop("like", None), {}), **own}


def smooth01(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


# --- Simple closed bodies, later melted together ------------------------------------------------

def capsule(a, b, ra, rb, flat=1.0, axis=None):
    """Tapered limb with round ends. flat < 1 squeezes it along axis."""
    a, b = Vector(a), Vector(b)
    d = b - a
    q = d.to_track_quat("Z", "Y").to_matrix() if d.length > 1e-6 else Matrix.Identity(3)
    rings = [(-ra * math.cos(t), ra * math.sin(t)) for t in (0.02, 0.5, 1.0, math.pi / 2)]
    rings += [(d.length + rb * math.sin(t), rb * math.cos(t)) for t in (0, 0.55, 1.05, 1.55)]
    n = 16
    verts = []
    for z, r in rings:
        for i in range(n):
            t = 2 * math.pi * i / n
            v = q @ Vector((r * math.cos(t), r * math.sin(t), z))
            if axis is not None:
                v -= axis * v.dot(axis) * (1 - flat)
            verts.append(a + v)
    faces = [[k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i] for k in range(len(rings) - 1) for i in range(n)]
    faces += [list(range(n))[::-1], [(len(rings) - 1) * n + i for i in range(n)]]
    return verts, faces


def ball(c, r, m=None, n=20, k=12):
    """Ellipsoid; r is a radius or three radii."""
    r = Vector(r if hasattr(r, "__len__") else (r, r, r))
    c = Vector(c)
    verts = []
    for j in range(k + 1):
        p = math.pi * min(max(j / k, 0.004), 0.996)
        for i in range(n):
            t = 2 * math.pi * i / n
            v = Vector((r.x * math.sin(p) * math.cos(t), r.y * math.sin(p) * math.sin(t), -r.z * math.cos(p)))
            verts.append(c + (m @ v if m else v))
    faces = [[j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i] for j in range(k) for i in range(n)]
    faces += [list(range(n))[::-1], [k * n + i for i in range(n)]]
    return verts, faces


def block(c, half, m=None):
    c = Vector(c)
    verts = []
    for x in (-1, 1):
        for y in (-1, 1):
            for z in (-1, 1):
                v = Vector((x * half[0], y * half[1], z * half[2]))
                verts.append(c + (m @ v if m else v))
    return verts, [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]


def spike(a, b, r, flat=1.0, axis=None):
    return capsule(a, b, r, r * 0.12, flat, axis)


def chain(points, radii):
    return [capsule(p, q, ra, rb) for p, q, ra, rb in zip(points, points[1:], radii, radii[1:])]


def hoop(c, rx, ry, r, m=None, n=28, k=8, stretch=1.0):
    """Ring around the vertical axis; stretch makes the band taller."""
    verts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        for j in range(k):
            p = 2 * math.pi * j / k
            w = r * math.cos(p)
            v = Vector(((rx + w) * math.cos(t), (ry + w) * math.sin(t), r * stretch * math.sin(p)))
            verts.append(Vector(c) + (m @ v if m else v))
    return verts, [[i * k + j, ((i + 1) % n) * k + j, ((i + 1) % n) * k + (j + 1) % k, i * k + (j + 1) % k] for i in range(n) for j in range(k)]


FACE_BONES = tuple(f"Face{a}{n}" for a in ("Brow", "Lid", "LowLid", "Eye", "Mouth") for n, _ in SIDES) + ("FaceMouthUp", "FaceMouthLow", "FaceJaw")


class Character:
    def __init__(self, design):
        self.d = d = {"skin": "#e6dcc0" if design.get("body") == "bones" else "#e0a882", **design}
        self.rng = random.Random(design.get("seed", 1))
        g, sw, hw, belly, ws = BUILDS[d.get("build", "average")]
        gender = d.get("gender", "neutral")
        if gender == "feminine":
            sw, hw, g = sw * 0.88, hw * 1.12, g * 0.92
        self.fig = F = shaped(d.get("figure"), FIGURES, FIGURE)
        self.head = H = shaped(d.get("headShape"), HEAD_SHAPES, HEAD_SHAPE)
        belly = max(belly, F["belly"])
        hr = d.get("headSize") or HEADS[d.get("proportions", "chunky")]
        t = 1 + (hr - 0.165) * 2.4  # big heads need sturdier limbs
        self.g, self.t, self.belly, self.gender, self.hr = g, t, belly, gender, hr
        self.chin = 1 - hr
        self.zn = self.chin - 0.012
        legs = d.get("legLength", F.get("legLength", 1)) * (0.57 - (hr - 0.165) * 0.35)
        crotch = self.chin * legs
        self.zh = crotch + 0.045
        self.zs = self.zn - 0.045 * min(t, 1.2) * F["neck"]
        self.zw = self.zh + (self.zs - self.zh) * 0.4
        self.sx = 0.112 * sw * t * (0.94 + 0.06 * g) * F["shoulders"]
        self.hx = max(0.052 * hw * t * F["hips"], 0.056 * t * g * 0.93 * F["legs"])
        self.rib = Vector((0.098 * sw * t * (0.8 + 0.2 * g) * F["chest"], 0.072 * t * g ** 0.7 * F["chest"], max(0.075, (self.zs - self.zw) * 0.72)))
        self.waist = Vector((0.074 * t * g * ws * (0.88 if gender == "feminine" else 1) * F["waist"], 0.058 * t * g * F["waist"] ** 0.8, 0.07))
        self.pelvis = Vector((0.086 * hw * t * (0.8 + 0.2 * g) * F["hips"], 0.066 * t * g ** 0.8 * F["hips"] ** 0.7, 0.062 * t))
        self.hc = Vector((0, 0.004, 1 - hr * 0.5))
        self.hr3 = Vector((hr * 0.42 * H["width"], hr * 0.44, hr * 0.5))
        lean = Vector((0, -0.075, -0.05)) * F["hunch"]  # head in front of the shoulders
        self.hc += lean
        self.chin += lean.z
        arm = (self.zs - crotch) * 1.0 * d.get("armLength", F.get("armLength", 1)) + 0.035
        dirv = lambda s: Vector((s * math.sin(math.radians(48)), 0, -math.cos(math.radians(48))))
        self.J = {
            "Hips": Vector((0, 0, self.zh)), "Spine": Vector((0, 0, self.zh + (self.zs - self.zh) * 0.22)),
            "Spine1": Vector((0, 0, self.zh + (self.zs - self.zh) * 0.5)), "Neck": Vector((0, 0.006, self.zn - 0.012)) + lean * 0.5,
            "Head": Vector((0, 0.004 + lean.y, self.chin + hr * 0.08)), "HeadTop": Vector((0, 0.004, 1)) + lean,
        }
        for n, s in SIDES:
            a = Vector((s * self.sx, 0, self.zs - 0.012))
            self.J[n + "Shoulder"] = Vector((s * self.sx * 0.25, 0, self.zs))
            self.J[n + "Arm"] = a
            self.J[n + "ForeArm"] = a + dirv(s) * arm * 0.5
            self.J[n + "Hand"] = a + dirv(s) * arm
            self.J[n + "HandEnd"] = a + dirv(s) * (arm + 0.085)
            self.J[n + "UpLeg"] = Vector((s * self.hx, 0, self.zh - 0.01))
            self.J[n + "Leg"] = Vector((s * self.hx * 1.08, -0.004, self.zh * 0.52))
            self.J[n + "Foot"] = Vector((s * self.hx * 1.12, 0.008, 0.045))
            self.J[n + "ToeBase"] = Vector((s * self.hx * 1.2, -0.06 * t, 0.016))
            self.J[n + "ToeEnd"] = Vector((s * self.hx * 1.24, -0.1 * t, 0.016))
        k, ka, kl = t * g, F["arms"], F["legs"]
        self.R = {"arm": (0.036 * k * ka, 0.029 * k * ka, 0.026 * t * g ** 0.6 * ka ** 0.7), "leg": (0.056 * k * kl, 0.041 * k * kl, 0.03 * t * g ** 0.6 * kl ** 0.7)}
        self.pelvis.x = max(self.pelvis.x, self.hx + self.R["leg"][0] + 0.003)  # hips cover the tops of the legs
        self.pelvis.y = max(self.pelvis.y, self.R["leg"][0] + 0.006)
        self.parts, self.chains, self.face = [], {}, None
        self.objects = []

    # Body volumes ------------------------------------------------------------------------------

    def torso(self, f=0.0):
        J, up = self.J, Vector((0, 0, 1))
        out = [
            ball((0, 0, self.zh + 0.004), self.pelvis + Vector((f, f, f))),
            ball((0, 0, self.zw), self.waist + Vector((f, f, 0.02 + f))),
            ball((0, 0.002, self.zs - self.rib.z * 0.72), self.rib + Vector((f, f, f))),
            capsule(J["RightArm"] * 0.8 + up * self.zs * 0.2, J["LeftArm"] * 0.8 + up * self.zs * 0.2, 0.036 * self.t + f, 0.036 * self.t + f),
        ]
        out[-1] = capsule((-self.sx * 0.78, 0, self.zs - 0.014), (self.sx * 0.78, 0, self.zs - 0.014), 0.034 * self.t * self.g ** 0.5 + f, 0.034 * self.t * self.g ** 0.5 + f)
        if self.belly:
            b = self.belly
            out.append(ball((0, -0.03 * b * self.t, self.zw - 0.005), (self.waist.x + 0.012 * b + f, self.waist.y + 0.026 * b + f, 0.085 * self.t * 0.8 + f)))
        if self.gender == "feminine":
            for s in (-1, 1):
                out.append(ball((s * self.rib.x * 0.45, -self.rib.y * 0.66, self.zs - self.rib.z * 0.72), 0.036 * self.t + f))
        elif self.d.get("build") in ("athletic", "brute") or self.fig["muscle"] > 0.3:
            for s in (-1, 1):  # flat chest muscles and wide back
                out.append(ball((s * self.rib.x * 0.4, -self.rib.y * 0.66, self.zs - self.rib.z * 0.42), (self.rib.x * 0.5 + f, 0.022 * self.t + f, 0.036 * self.t + f), Matrix.Rotation(s * -0.3, 3, "Y")))
                out.append(ball((s * self.rib.x * 0.66, 0.006, self.zs - self.rib.z * 0.6), (self.rib.x * 0.5 + f, self.rib.y * 0.8 + f, self.rib.z * 0.75 + f)))
        m, r = self.fig["muscle"], self.R["arm"][0]
        for n, s in SIDES if m else ():  # neck to shoulders, and round shoulders
            out.append(capsule((s * self.sx * 0.12, 0.012, self.zs + 0.03 * self.t * m), (s * self.sx * 0.85, 0.006, self.zs + 0.004), 0.03 * self.t * m + f, 0.026 * self.t * m + f))
            out.append(ball(J[n + "Arm"] + Vector((s * 0.004, 0, -0.004)), r * (1 + 0.34 * m) + f))
        if self.fig["hunch"]:
            h = self.fig["hunch"]
            out.append(ball((0, self.rib.y * 0.42 * h, self.zs - 0.03), (self.rib.x * 0.82 + f, self.rib.y * 0.8 + f, 0.055 * self.t * h + 0.02 + f)))
        return out

    def limb(self, side, kind, f=0.0, a=0.0, b=1.0, flare=0.0):
        """Part of an arm or leg between a and b (0 = shoulder or hip, 0.5 = elbow or knee, 1 = wrist or ankle)."""
        names = ("Arm", "ForeArm", "Hand") if kind == "arm" else ("UpLeg", "Leg", "Foot")
        P = [self.J[side + n] for n in names]
        R = self.R[kind]
        def at(u):
            i, w = (0, u * 2) if u < 0.5 else (1, u * 2 - 1)
            return P[i].lerp(P[i + 1], w), R[i] + (R[i + 1] - R[i]) * w
        stops = sorted({a, b, *[u for u in (0.25, 0.5, 0.68) if a < u < b]})
        more = 0.24 * self.fig["muscle"]
        bulge = {0.25: 1.08 + more, 0.68: (1.12 if kind == "leg" else 1.1) + more}
        pts, rad = [], []
        for u in stops:
            p, r = at(u)
            if kind == "leg" and u == 0.68:
                p = p + Vector((0, 0.008 * self.t, 0))
            pts.append(p)
            rad.append(r * bulge.get(u, 1) + f + flare * max(0, (u - a) / max(1e-6, b - a)) ** 1.5)
        return chain(pts, rad)

    def fist(self, side, f=0.0):
        s = -1 if side == "Right" else 1
        w, e = self.J[side + "Hand"], self.J[side + "HandEnd"]
        d = (e - w).normalized()
        r = 0.036 * self.t * self.g ** 0.4 * self.fig["hands"]
        c = w + d * 0.048
        inner = Vector((-s, 0, 0)) - d * d.dot(Vector((-s, 0, 0)))
        inner.normalize()
        out = [ball(c, r + f), capsule(w, c, r * 0.72 + f, r * 0.8 + f), ball(c + d * r * 0.55 + inner * r * 0.35, r * 0.72 + f)]
        for y in (-0.6, 0, 0.6):  # curled fingers
            out.append(ball(c + d * r * 0.95 + Vector((0, y * r, 0)) + inner * r * 0.2, r * 0.42 + f))
        out.append(capsule(c + Vector((0, -r * 0.8, 0)), c + Vector((0, -r * 0.95, 0)) + d * r * 0.7 + inner * r * 0.6, r * 0.36 + f, r * 0.32 + f))
        return out

    def foot(self, side, f=0.0):
        J, t = self.J, self.t * self.fig["feet"]
        a, b, c = J[side + "Foot"], J[side + "ToeBase"], J[side + "ToeEnd"]
        turn = Matrix.Rotation(math.atan2(c.x - a.x, a.y - c.y), 3, "Z")
        at = lambda y, z: Vector((a.x + (c.x - a.x) * (a.y - y) / (a.y - c.y), y, z * t))
        flat = lambda y, z, x, l, h: ball(at(y, z), (x * t + f, l * t + f, h * t + f), turn)
        toe, heel = b.y * 0.55 + c.y * 0.45, a.y + 0.012 * t
        # Reaches below the floor on purpose: add(floor=True) cuts it flat, which gives a sole to stand on.
        return [
            capsule(a + Vector((0, 0, 0.006)), at(b.y * 0.8, 0.024), 0.031 * t + f, 0.026 * t + f),  # instep
            flat(toe, 0.012, 0.037, 0.043, 0.03),  # broad front with room for the toes
            flat(heel, 0.014, 0.029, 0.031, 0.036),
            flat((toe + heel) / 2, 0.002, 0.029, 0.05, 0.022),
        ]

    # Parts -------------------------------------------------------------------------------------

    cloth = None  # settings of the garment being built

    def made_of(self, color):
        return self.cloth

    def refine(self, obj, size=0.0085):
        """Adds points to simple shapes, so that patterns have something to be painted on."""
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        for _ in range(4):
            long = [e for e in bm.edges if e.calc_length() > size * 1.4]
            if not long:
                break
            bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        bm.to_mesh(obj.data)
        bm.free()

    @staticmethod
    def drop_scraps(bm):
        """Removes pieces of cloth that hang in the air."""
        seen, pieces = set(), []
        for v in bm.verts:
            if v in seen:
                continue
            seen.add(v)
            piece, todo = [v], [v]
            while todo:
                for e in todo.pop().link_edges:
                    for w in e.verts:
                        if w not in seen:
                            seen.add(w)
                            piece.append(w)
                            todo.append(w)
            pieces.append(piece)
        big = max(map(len, pieces), default=0)
        bmesh.ops.delete(bm, geom=[v for p in pieces if len(p) < big * 0.2 for v in p], context="VERTS")

    def add(self, name, prims, color, bind="auto", voxel=0.0075, melt=4, cut=None, thick=0.0, paint=None, raw=False, floor=None, sharp=False):
        """Melts the bodies into one surface, colors it, and ties it to bones."""
        verts, faces = [], []
        for v, fs in prims:
            base = len(verts)
            verts += v
            faces += [[base + i for i in f] for f in fs]
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], faces)
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        if not raw:
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(me)
            bm.free()
            r = obj.modifiers.new("melt", "REMESH")
            r.mode, r.voxel_size, r.use_smooth_shade = "VOXEL", voxel, True
            if melt:
                m = obj.modifiers.new("soft", "SMOOTH")
                m.factor, m.iterations = 0.5, melt
            self.bake(obj)
        cloth = self.made_of(color)
        if cloth and raw and cloth.detailed(name, color):
            self.refine(obj)
        if cut:
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if cut(f.calc_center_median())], context="FACES")
            bm.to_mesh(obj.data)
            bm.free()
        heights = [v.co.z for v in obj.data.vertices] or [0]
        ragged = materials.tatter(name, cloth, min(heights), max(heights))
        if ragged:
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            fs = list(bm.faces)
            gone = ragged(np.array([f.calc_center_median() for f in fs])) if fs else []
            bmesh.ops.delete(bm, geom=[f for f, g in zip(fs, gone) if g], context="FACES")
            self.drop_scraps(bm)
            bm.to_mesh(obj.data)
            bm.free()
        if thick:
            m = obj.modifiers.new("thick", "SOLIDIFY")
            m.thickness, m.offset, m.use_even_offset = thick, 1, False
            self.bake(obj)
        me = obj.data
        n = len(me.vertices)
        if floor is not None:  # everything below the floor becomes a flat sole
            for v in me.vertices:
                v.co.z = max(v.co.z, floor)
            me.update()
        if not n:
            bpy.data.objects.remove(obj)
            return None
        me.shade_smooth()
        if sharp:
            me.set_sharp_from_angle(angle=math.radians(38))
        co = np.empty(n * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        rgb = np.tile(np.array(linear(color)[:3], np.float32), (n, 1))
        nor = np.empty(n * 3, np.float32)
        me.vertices.foreach_get("normal", nor)
        nor = nor.reshape(-1, 3)
        bend = self.relief(me, co)
        tufts = materials.ruffle(cloth.of(name, color), co, nor) if cloth else None
        arms = [(self.J[s + "Arm"], self.J[s + "Hand"]) for s, _ in SIDES] if hasattr(self, "J") else []
        two = materials.fine and cloth and cloth.patterned(name, color)
        look = lambda printed: materials.finish(name, color, cloth, rgb.copy(), co, nor, bend, arms, paint(co) if paint else [], linear, printed)
        if two:
            materials.detail.lay_print(me, look(1)[0] * bend[:, None], cloth.pattern)
        rgb, *light = look(0 if two else None)
        if tufts is not None:
            co = tufts.astype(np.float32)
            me.vertices.foreach_set("co", co.ravel())
            me.update()
        if materials.fine:
            materials.detail.lay_cloth(me, co, nor, arms, light[1][:, 2])
        for key, data in zip(("surf", "surf2"), light):
            me.color_attributes.new(key, "FLOAT_COLOR", "POINT").data.foreach_set("color", np.concatenate([data, np.ones((n, 1), np.float32)], 1).ravel())
        rgb *= bend[:, None]
        layer = me.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", np.concatenate([rgb, np.ones((n, 1), np.float32)], 1).ravel())
        me.materials.clear()
        me.materials.append(self.material())
        obj["bind"] = "Head" if callable(bind) or bind in FACE_BONES else bind if isinstance(bind, str) else "auto"
        self.parts.append((obj, co, bind))
        return obj

    def bake(self, obj):
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), depsgraph=dg)
        old = obj.data
        obj.modifiers.clear()
        obj.data = me
        bpy.data.meshes.remove(old)

    def relief(self, me, co):
        """Darker creases and lighter edges, like a hand-painted texture."""
        e = np.empty(len(me.edges) * 2, np.int32)
        me.edges.foreach_get("vertices", e)
        e = e.reshape(-1, 2)
        if not len(e):
            return np.ones(len(co), np.float32)
        nor = np.empty(len(co) * 3, np.float32)
        me.vertices.foreach_get("normal", nor)
        nor = nor.reshape(-1, 3)
        count = np.maximum(np.bincount(e.ravel(), minlength=len(co)), 1)
        def mean(v):
            out = np.zeros_like(v)
            np.add.at(out, e[:, 0], v[e[:, 1]])
            np.add.at(out, e[:, 1], v[e[:, 0]])
            return out / (count[:, None] if v.ndim == 2 else count)
        size = np.linalg.norm(co[e[:, 0]] - co[e[:, 1]], axis=1).mean() + 1e-9
        bend = ((mean(co) - co) * nor).sum(1) / size
        for _ in range(3):
            bend = 0.4 * bend + 0.6 * mean(bend)
        return 1 + np.clip(-bend * 2.2, -0.34, 0.16)

    def material(self):
        mat = bpy.data.materials.get("character")
        if not mat:
            mat = bpy.data.materials.new("character")
            mat["surf"] = 1
            mat.use_nodes = True
            nt = mat.node_tree
            col = nt.nodes.new("ShaderNodeVertexColor")
            col.layer_name = "tint"
            bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
            bsdf.inputs["Roughness"].default_value = 0.8
            nt.links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
        return mat

    # Head --------------------------------------------------------------------------------------

    def on_face(self, u, v, out=0.0):
        """Point on the face; u and v are fractions of the head's half width and half height."""
        r = self.hr3
        y = -r.y * math.sqrt(max(0.05, 1 - u * u - v * v))
        return self.hc + Vector((u * r.x, y - out, v * r.z))

    def build_head(self):
        d, r, c = self.d, self.hr3, self.hc
        skin = d["skin"]
        bones = d.get("body") == "bones"
        H = self.head
        jaw = (0.72 if bones else (0.8 if self.gender == "feminine" else 0.9)) * H["jaw"]
        prims = [
            ball(c + Vector((0, 0, r.z * 0.1)), (r.x, r.y, r.z * 0.9)),
            ball(c + Vector((0, -r.y * 0.16, -r.z * 0.45)), (r.x * jaw, r.y * 0.78, r.z * 0.52)),
            ball(c + Vector((0, -r.y * 0.07, -r.z * 0.16)), (r.x * (0.94 + jaw * 0.05), r.y * 0.93, r.z * 0.62)),
        ]
        if H["cheeks"] < 0:  # hollow
            prims[2] = ball(c + Vector((0, -r.y * 0.07, -r.z * 0.16)), (r.x * (0.94 + 0.16 * H["cheeks"]), r.y * 0.93, r.z * 0.62))
        for s in (-1, 1):
            if H["cheeks"]:
                high = H["cheeks"] < 0
                k = abs(H["cheeks"])
                prims.append(ball(c + Vector((s * r.x * 0.62, -r.y * 0.55, r.z * (-0.2 if high else -0.36))), (r.x * 0.3, r.y * (0.2 + 0.16 * k), r.z * (0.1 if high else 0.24))))
            if H["brow"]:
                prims.append(capsule(c + Vector((s * r.x * 0.12, -r.y * (0.84 + 0.07 * H["brow"]), r.z * 0.24)), c + Vector((s * r.x * 0.66, -r.y * (0.62 + 0.06 * H["brow"]), r.z * 0.22)), r.x * 0.15, r.x * 0.13))
        if H["chin"]:
            k = H["chin"]
            prims.append(ball(c + Vector((0, -r.y * (0.52 + 0.2 * k), -r.z * (0.82 + 0.06 * k))), (r.x * (0.26 + 0.2 * k * H["jaw"]), r.y * 0.24, r.z * 0.2)))
        nose = d.get("nose", "normal")
        size = {"none": 0, "small": 0.1, "normal": 0.135, "big": 0.2, "hook": 0.17}[nose]
        if size and not bones:
            tip = self.on_face(0, -0.2, r.y * size * 0.6)
            prims.append(capsule(self.on_face(0, 0.06, -r.y * 0.06), tip, r.x * size * 0.6, r.x * size))
            if nose == "hook":
                prims.append(spike(tip, tip + Vector((0, -r.y * 0.16, -r.z * 0.12)), r.x * 0.13))
        ears = "none" if bones else d.get("ears", "round")
        for s in (-1, 1):
            e = c + Vector((s * r.x * 0.97, r.y * 0.06, -r.z * 0.06))
            if ears == "round":
                prims.append(ball(e, (r.x * 0.12, r.y * 0.2, r.z * 0.22)))
            elif ears == "pointed":
                prims.append(capsule(e, e + Vector((s * r.x * 0.32, r.y * 0.28, r.z * 0.32)), r.x * 0.15, r.x * 0.02, 0.5, Vector((0, 1, 0))))
            elif ears == "long":
                prims.append(capsule(e, e + Vector((s * r.x * 0.95, r.y * 0.3, r.z * 0.22)), r.x * 0.2, r.x * 0.02, 0.45, Vector((0, 1, 0))))
        prims.append(capsule(self.J["Neck"] - Vector((0, 0, 0.02)), c - Vector((0, 0, r.z * 0.5)), 0.03 * self.t * self.g ** 0.6, 0.031 * self.t * self.g ** 0.6))
        mouth, beard = d.get("mouth", "neutral"), d.get("beard") or {}
        paint_info = d.get("facePaint") or {}

        def paint(co):
            u, v = (co[:, 0] - c.x) / r.x, (co[:, 2] - c.z) / r.z
            front = co[:, 1] < c.y - r.y * 0.2
            out = []
            if bones:
                for s in (-1, 1):
                    out.append((front & (((u - s * 0.38) / 0.26) ** 2 + ((v + 0.05) / 0.25) ** 2 < 1), "#1b1420"))
                out.append((front & (np.abs(u) < 0.1 * (0.6 - (v + 0.3) * 4)) & (v < -0.26) & (v > -0.42), "#2a1f28"))
                out.append((front & (np.abs(v + 0.62) < 0.03) & (np.abs(u) < 0.42), "#2a1f28"))
                out.append((front & (np.abs(v + 0.62) < 0.12) & (np.abs(u) < 0.42) & (np.abs((u * 9) % 1 - 0.5) > 0.38), "#4a3a40"))
                return out
            out.append((front & (((np.abs(u) - 0.56) / 0.17) ** 2 + ((v + 0.38) / 0.12) ** 2 < 1), blend(skin, "#d8483a", 0.14)))
            if beard.get("style") == "stubble":
                out.append((front & (v < -0.38) | ((np.abs(u) > 0.72) & (v < -0.1) & (co[:, 1] < c.y)), blend(skin, beard.get("color", "#3a2a22"), 0.38)))
            if paint_info:
                pc = paint_info.get("color", "#a02a2a")
                style = paint_info.get("style", "stripes")
                if style == "mask":
                    out.append((front & (np.abs(v + 0.04) < 0.2), pc))
                elif style == "scar":
                    out.append((front & (np.abs(u - 0.42 - v * 0.18) < 0.035) & (np.abs(v + 0.02) < 0.42), pc))
                else:
                    out.append((front & (np.abs(u) > 0.34) & (np.abs(u) < 0.8) & (np.abs((v + 0.34) * 9 % 1 - 0.5) < 0.2) & (np.abs(v + 0.36) < 0.12), pc))
            return out

        jaw_at = lambda co: smooth01((c.z - r.z * 0.6 - co[:, 2]) / (r.z * 0.22)) * smooth01((c.y + r.y * 0.1 - co[:, 1]) / (r.y * 0.35)) * (co[:, 2] > self.chin - r.z * 0.12)
        self.jaw = (lambda co: {"Head": 1 - jaw_at(co), "FaceJaw": jaw_at(co)}) if not bones else "Head"
        head = self.add("Head", prims, skin, self.jaw, 0.0052, 3, paint=paint)
        self.skull = BVHTree.FromPolygons([v.co for v in head.data.vertices], [p.vertices for p in head.data.polygons])
        self.build_eyes(bones)
        if not bones and mouth != "none":
            self.build_mouth()
        if mouth in ("fangs", "tusks"):
            size, up = (0.17, -1) if mouth == "fangs" else (0.3, 1)
            for s in (-1, 1):
                a = self.surface(s * (0.15 if up < 0 else 0.24), -0.57 if up < 0 else -0.6, 0.0)
                self.add("Teeth", [spike(a, a + Vector((s * r.x * 0.05, -r.y * 0.07, up * r.z * size)), r.x * (0.06 if up < 0 else 0.085))], "#f4ead0", "FaceMouthUp" if up < 0 else "FaceMouthLow", raw=True)
        horns = d.get("horns")
        if horns:
            col = horns.get("color", "#d8c8a4")
            for s in (-1, 1):
                a = c + Vector((s * r.x * 0.62, -r.y * 0.1, r.z * 0.66))
                k = horns.get("size", 1) * r.x
                pts = {
                    "curved": [(0, 0, 0), (0.5, 0, 0.16), (0.86, -0.06, 0.62), (0.8, -0.14, 1.15)],
                    "ram": [(0, 0, 0), (0.5, 0.35, 0.18), (0.76, 0.42, -0.4), (0.8, -0.1, -0.72), (0.86, -0.5, -0.42)],
                    "small": [(0, 0, 0), (0.12, -0.1, 0.42)],
                }[horns.get("style", "curved")]
                P = [a + Vector((s * x, y, z)) * k for x, y, z in pts]
                R = [0.2 * k * (1 - 0.85 * i / (len(P) - 1)) for i in range(len(P))]
                self.add("Horn", chain(P, R), col, "Head", 0.006, 1, paint=lambda co, a=a, k=k: [(np.linalg.norm(co - np.array(a), axis=1) < 0.2 * k, shade(col, 0.6))])

    def surface(self, u, v, out=0.0):
        """Point on the finished face, straight behind (u, v) as seen from the front."""
        r, c = self.hr3, self.hc
        at = Vector((c.x + u * r.x, 0, c.z + v * r.z))
        hit = self.skull.ray_cast(at + Vector((0, -1, 0)), Vector((0, 1, 0)))[0]
        return (hit if hit and hit.y < c.y else self.on_face(u, v)) + Vector((0, -out, 0))

    def sheet(self, name, rows, colors, weights, out):
        """Thin layer lying on the face: rows of (u, v), with a color and {bone: weight} for every point."""
        cols = len(rows[0])
        out *= max(1, self.hr / 0.265) * max(1, (self.d.get("eyes") or {}).get("size", 1) ** 0.5)  # bigger faces curve more under a layer
        co = [self.surface(u, v, out) for row in rows for u, v in row]
        faces = [[j * cols + i, j * cols + i + 1, (j + 1) * cols + i + 1, (j + 1) * cols + i] for j in range(len(rows) - 1) for i in range(cols - 1)]
        me = bpy.data.meshes.new(name)
        me.from_pydata(co, [], faces)
        me.update()
        if sum(p.normal.y for p in me.polygons) > 0:
            me.flip_normals()
        me.shade_smooth()
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        co = np.array(co, np.float32)
        W = {}
        for i, w in enumerate(w for row in weights for w in row):
            for bone, k in w.items():
                W.setdefault(bone, np.zeros(len(co)))[i] = k
        # Move it to the look at rest; the bones start from there.
        home = np.concatenate([co, np.ones((len(co), 1))], 1)
        still = np.ones(len(co)) - sum(W.values())
        co = co * still[:, None] + sum((home @ np.array(self.look[b]).T)[:, :3] * w[:, None] for b, w in W.items())
        me.vertices.foreach_set("co", co.astype(np.float32).ravel())
        W["Head"] = W.get("Head", 0) + still
        table = {c: linear(c)[:3] for row in colors for c in row}
        layer = me.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", np.array([[*table[c], 1] for row in colors for c in row], np.float32).ravel())
        me.materials.append(self.material())
        obj["bind"] = "Head"
        obj["thin"] = True  # no outline of its own
        self.parts.append((obj, co.astype(np.float32), W))
        return obj

    def build_eyes(self, bones):
        e = self.d.get("eyes") or {}
        style, iris = e.get("style", "normal"), e.get("color", "#5a3a22")
        r, skin, k = self.hr3, self.d["skin"], e.get("size", 1)
        fem = self.gender == "feminine"
        U, V, a, b = 0.37, -0.03, 0.2 * k * (1.06 if fem else 1), 0.235 * k * (1.06 if fem else 1)
        if style == "dot":
            a, b = 0.12 * k, 0.17 * k
        wide, high, rise = EYE_SHAPES[e.get("shape", "round")]
        a, b, rise = a * wide, b * high, rise * b
        size = {"rx": r.x, "rz": r.z, "a": a * r.x, "b": b * r.z, "rest": face.rest_of(self.d)}
        self.face = size
        if bones:
            size["slope"] = 0
            for s in (-1, 1):
                p = self.on_face(s * 0.38, -0.05, -r.y * 0.05)
                self.add("Eye", [ball(p, (r.x * 0.11, r.y * 0.08, r.z * 0.11))], iris, "Head", raw=True)
            self.face = None
            return
        m0, m1 = self.surface(0, -0.56), self.surface(0, -0.74)
        size["slope"] = max(-0.2, min(0.8, (m0.y - m1.y) / (m0.z - m1.z) * -1))
        for n, s in SIDES:
            size["Eye" + n] = size["Lid" + n] = size["LowLid" + n] = self.surface(s * U, V)
            size["Brow" + n] = self.surface(s * 0.4, 0.33)
            size["Mouth" + n] = self.surface(s * 0.26, -0.58)
        # How the surface falls back to the side of the eye and above it.
        size["round"] = (self.surface(U + 0.12, V).y - self.surface(U - 0.12, V).y) / (0.24 * r.x)
        size["lean"] = (self.surface(U, V + 0.12).y - self.surface(U, V - 0.12).y) / (0.24 * r.z)
        size["MouthUp"] = size["MouthLow"] = self.surface(0, -0.58)
        size["Jaw"] = self.surface(0, -0.8)
        self.look = face.moves(size["rest"], size)
        dark, crease = "#1a1218", blend(skin, "#6a2030", 0.3)
        N = 25
        X = [math.sin(math.pi / 2 * (2 * i / (N - 1) - 1)) for i in range(N)]
        half = lambda x: math.sqrt(max(0, 1 - min(1, abs(x)) ** 2.3))
        for n, s in SIDES:
            if style == "patch" and s == 1:
                self.add("Patch", [ball(self.on_face(0.38, -0.02, 0.002), (r.x * 0.27, r.y * 0.1, r.z * 0.25))], "#241c20", "Head", raw=True)
                self.add("PatchBand", [hoop(self.hc + Vector((0, 0.004, r.z * 0.2)), r.x * 1.0, r.y * 1.0, 0.004, Matrix.Rotation(math.radians(-24), 3, "Y"), 40, 6, 1.6)], "#241c20", "Head", raw=True)
                continue
            at = lambda x, z: (s * U + x * a, V + z * b + s * x * rise)
            white = {"glow": iris, "dot": dark}.get(style, "#f7f2ea")
            rows = 9
            z = [[half(x) * (1 - 2 * j / (rows - 1)) for x in X] for j in range(rows)]
            tone = lambda x, h: white if style in ("glow", "dot") else blend(white, "#8a86a8", 0.55) if h > 0.55 else white
            self.sheet("Eye", [[at(x, h) for x, h in zip(X, row)] for row in z], [[tone(x, h) for x, h in zip(X, row)] for row in z], [[{}] * N for _ in z], 0.0012)
            if style == "glow":
                discs = [(0.0, 0.0, 0.6, 0.6, lambda q, t: "#ffffff")]
            elif style == "dot":
                discs = [(0.25, 0.4, 0.28, 0.28, lambda q, t: "#ffffff")]
            else:
                rim, lit = shade(iris, 0.42), blend(iris, "#ffffff", 0.38)
                color = lambda q, t: "#140f18" if q < 0.45 else rim if q > 0.86 else blend(iris, lit, max(0, -math.sin(t))) if math.sin(t) < 0 else shade(iris, 0.8)
                discs = [(-s * 0.1, -0.08, 0.66, 0.74, color), (-0.3, 0.26, 0.21, 0.21, lambda q, t: "#ffffff"), (0.12, -0.42, 0.11, 0.11, lambda q, t: "#ffffff")]
            for i, (x0, z0, w, h, color) in enumerate(discs):
                Q, T = [0.02, 0.44, 0.46, 0.65, 0.85, 0.87, 1.0], [2 * math.pi * j / 28 for j in range(29)]
                self.sheet("Iris", [[at(x0 + q * w * math.cos(t), z0 + q * h * math.sin(t)) for t in T] for q in Q], [[color(q, t) for t in T] for q in Q],
                           [[{"FaceEye" + n: 1}] * len(T) for _ in Q], 0.0022 + 0.0006 * min(i, 1))
            # Lids: curtains fixed around the eye, whose edge is carried by a bone.
            line = (0.25 if fem else 0.2) * (0.6 if style in ("glow", "dot") else 1)
            wide = 1.12
            for lower in (False, True):
                sign = -1 if lower else 1
                steps = [0, 0.12, 0.3, 0.5, 0.7, 0.86, 0.999, 1, 1.0001, 1.0002]
                P, C, B = [], [], []
                for t in steps:
                    row, tint, tie = [], [], []
                    for x in X:
                        x *= wide
                        h = half(x)
                        outer = sign * (h + 0.1)
                        edge = sign * (h - (0 if lower else 2 * face.LID * h)) if not lower else sign * (h + 0.02)
                        q = min(t, 1)
                        zz = outer + (edge - outer) * q
                        lash = 0 if lower else line * (0.45 + 0.55 * h) * (1.25 if x * s > 0 else 0.9)
                        if t == 1.0001:
                            zz += lash * 0.0
                        if t == 1.0002:
                            zz -= lash
                        row.append(at(x, zz))
                        tint.append((dark if t > 1 else crease if 0.12 < t < 0.4 else skin) if not lower else (crease if t > 0.99 else skin))
                        tie.append({f"Face{'LowLid' if lower else 'Lid'}{n}": q * h})
                    P.append(row), C.append(tint), B.append(tie)
                self.sheet("Lid", P, C, B, 0.0052 if not lower else 0.0046)
            if e.get("brows", True) and style != "glow":
                hair = (self.d.get("hair") or {}).get("color") or (self.d.get("beard") or {}).get("color") or "#3a2a22"
                K = 0.05 if fem else 0.08
                pts = [self.surface(s * u, v, 0.001) for u, v in ((0.17, 0.385), (0.36, 0.41), (0.53, 0.375), (0.65, 0.3))]
                m = np.array(self.look["FaceBrow" + n])
                pts = [Vector((m @ np.array([*p, 1]))[:3]) for p in pts]
                self.add("Brow", chain(pts, [r.x * K, r.x * K * 1.05, r.x * K * 0.8, r.x * K * 0.25]), shade(e.get("browColor", hair), 0.72), "FaceBrow" + n, raw=True)

    def build_mouth(self):
        skin, fem = self.d["skin"], self.gender == "feminine"
        N, half, thick = 25, 0.26, 0.026
        X = [2 * i / (N - 1) - 1 for i in range(N)]
        lip = blend(skin, "#8a1c2c" if fem else "#3a1018", 0.72)
        dark, teeth, tongue = "#3a1420", "#f6efe0", "#c2545c"
        # (place when closed, share of the opening, color)
        R = [(1, 0, lip), (-0.8, 0.02, lip), (-0.81, 0.021, dark), (-0.82, 0.08, dark), (-0.83, 0.081, teeth), (-0.84, 0.34, teeth), (-0.85, 0.341, dark), (-0.88, 0.66, dark), (-0.89, 0.661, tongue), (-0.92, 0.93, tongue), (-0.93, 0.931, lip), (-1, 1, lip)]
        rows, colors, ties = [], [], []
        for place, w, color in R:
            rows.append([(x * half, -0.58 + place * thick * (1 - 0.75 * x * x)) for x in X])
            colors.append([dark if color == teeth and abs(x) > 0.86 or color == tongue and abs(x) > 0.6 else color for x in X])
            ties.append([{("FaceMouthLeft" if x > 0 else "FaceMouthRight"): x * x, "FaceMouthUp": (1 - x * x) * (1 - w), "FaceMouthLow": (1 - x * x) * w} for x in X])
        self.sheet("Mouth", rows, colors, ties, 0.0016)

    # Hair ---------------------------------------------------------------------------------------

    def on_hair(self, az, el, k=1.08):
        """Point over the skull: az 0 = forehead, + to the character's left, 180 = back; el 90 = crown."""
        r, a, e = self.hr3, math.radians(az), math.radians(el)
        return self.hc + Vector((math.sin(a) * math.cos(e) * r.x * k, -math.cos(a) * math.cos(e) * r.y * k, math.sin(e) * r.z * k))

    def lock(self, path, radii, flat=0.55):
        """Flat, tapering strand along (az, el, distance) or free points."""
        P = [self.on_hair(*p) if isinstance(p, tuple) else p for p in path]
        out, c = [], self.hc
        for p, q, a, b in zip(P, P[1:], radii, radii[1:]):
            n = (p + q) / 2 - c
            n.z *= 0.6 if n.z > 0 else 0.0
            out.append(capsule(p, q, a * self.hr3.x, b * self.hr3.x, flat, n.normalized()))
        return out

    def build_hair(self, covered):
        h = self.d.get("hair") or {}
        style, col = h.get("style", "none"), h.get("color", "#4a3020")
        r, c, rng = self.hr3, self.hc, self.rng
        jig = lambda k: rng.uniform(-k, k)
        light, deep = blend(col, "#fff0d0", 0.22), blend(shade(col, 0.72), "#2a1030", 0.12)

        def strands(co):
            x, y, z = (co[:, 0] - c.x) / r.x, (co[:, 1] - c.y) / r.y, (co[:, 2] - c.z) / r.z
            az = np.arctan2(x, -y)
            el = np.arctan2(z, np.hypot(x, y))
            wave = np.sin(az * 23) * 0.5 + np.sin(az * 9 + 1) * 0.5
            shine = np.abs(el - 0.86 - wave * 0.1) < 0.085 + 0.05 * np.sin(az * 17)
            return [((np.sin(az * 17 + el * 2) > 0.8) & (el < 1.15), deep), (shine & (z > 0), light)]

        def scalp(front=40, side=-8, back=-42, k=1.055):
            """Close cap that ends at a real hairline."""
            line = np.interp
            def below(p):
                x, y, z = (p.x - c.x) / r.x, (p.y - c.y) / r.y, (p.z - c.z) / r.z
                az, el = abs(math.degrees(math.atan2(x, -y))), math.degrees(math.atan2(z, math.hypot(x, y)))
                return el < line(az, [0, 38, 58, 74, 92, 108, 135, 180], [front, front - 2, front - 12, side + 10, side, side - 14, back + 4, back])
            self.add("Scalp", [ball(c + Vector((0, r.y * 0.015, r.z * 0.02)), (r.x * k, r.y * k, r.z * k), None, 40, 28)], col, "Head", raw=True, cut=below, thick=0.0035, paint=strands)

        P = []
        top = covered == "top"
        def fringe(part=30, ends=(50, 22, -8, -36, -62), low=18, size=0.25):
            for i, e in enumerate(ends):
                a = part + (e - part) * 0.25
                P.extend(self.lock([(a, 70, 1.04), (part + (e - part) * 0.72, 48, 1.11), (e - 9, low + 7 * (i % 2) + jig(3), 1.1)], [size * 0.8, size, 0.012]))
        def temples(low=-14, size=0.17):
            for s in (-1, 1):
                P.extend(self.lock([(s * 62, 12 if top else 46, 1.0 if top else 1.06), (s * 76, 6 if top else 18, 1.02 if top else 1.09), (s * 80, low, 1.05)], [size, size, 0.03]))
        def nape(low=-44, n=6, size=0.24):
            for i in range(n):
                a = 108 + (252 - 108) * i / (n - 1)
                P.extend(self.lock([(a, 8 if top else 34, 1.0 if top else 1.06), (a, -6, 1.1), (a + jig(5), low - 6 * (i % 2), 1.06)], [size, size, 0.04]))
        def curtain(low, n=9, spread=0.0, curl=0.0, size=0.27):
            """Hair falling around the back and sides down to low (in half heads)."""
            for i in range(n):
                a = 82 + (278 - 82) * i / (n - 1)
                s, w = math.sin(math.radians(a)), -math.cos(math.radians(a))
                way = Vector((s * r.x, w * r.y, 0))
                back = 1 - abs(s)
                tip = low * (0.82 + 0.2 * back) + jig(0.06)
                P.extend(self.lock([(a, 8 if top else 40, 0.96 if top else 1.05), (a, -8 if top else 4, 1.1 if top else 1.13), c + way * (1.13 + spread * 0.5) + Vector((0, 0, r.z * tip * 0.6)),
                                    c + way * (1.1 + spread - curl) + Vector((0, 0, r.z * tip))], [size, size * 1.1, size, 0.05 + curl * 0.6], 0.6))

        if style != "none" and covered != "all":
            if style == "monk":
                n = 17
                for i in range(n):
                    a = 66 + (294 - 66) * i / (n - 1)
                    edge = -4 if min(a, 360 - a) < 100 else -36
                    P.extend(self.lock([(a, 38, 1.0), (a, 22, 1.09), (a, edge, 1.07)], [0.09, 0.2, 0.1]))
            elif style == "mohawk" and not top:
                scalp(k=1.012)
                for i in range(10):
                    e = 40 + i * 17
                    a, e2 = (0, e) if e <= 90 else (180, 180 - e)
                    p, d = self.on_hair(a, e2, 0.97), (self.on_hair(a, e2, 1) - c).normalized()
                    P.append(spike(p, p + d * r.x * (0.62 + 0.22 * math.sin(i / 9 * math.pi)) + Vector((0, r.y * 0.26, r.z * 0.06)), r.x * 0.26, 0.6, Vector((1, 0, 0))))
            elif style in ("afro", "curly") and not top:
                scalp()
                big = style == "afro"
                for i in range(46 if big else 38):
                    z = 1 - 1.42 * (i + 0.5) / (46 if big else 38)
                    a = i * 2.39996
                    n = Vector((math.cos(a) * math.sqrt(1 - z * z), math.sin(a) * math.sqrt(1 - z * z), z))
                    if n.y < -0.2 and n.z < (0.5 if big else 0.62) or n.z < -0.05 and n.y < 0.15:
                        continue
                    k = 1.2 if big else 1.04
                    P.append(ball(c + Vector((n.x * r.x * k, n.y * r.y * k, n.z * r.z * k)), r.x * (0.34 if big else 0.21 + jig(0.03))))
            elif not top:
                pulled = style in ("ponytail", "bun", "topknot", "slicked")
                if style == "undercut":
                    scalp(k=1.012)
                else:
                    scalp(front=44 if pulled else 40)
                if style in ("short", "messy"):
                    messy = style == "messy"
                    fringe(low=13 if messy else 19)
                    temples()
                    nape(-40)
                    if messy:
                        for i in range(13):
                            a, e = i * 137.5 % 360, 38 + 42 * ((i * 0.37) % 1)
                            if abs((a + 180) % 360 - 180) < 40 and e < 60:
                                e = 66
                            P.extend(self.lock([(a, e, 1.0), (a + 16, e - 8, 1.2), (a + 30, e - 24, 1.27)], [0.24, 0.2, 0.03], 0.7))
                if style == "spiky":
                    for e, n, k, w in ((78, 4, 0.72, 0.33), (50, 8, 0.66, 0.31), (20, 7, 0.5, 0.27), (-10, 5, 0.36, 0.23)):
                        for i in range(n):
                            a = (i + (0.5 if e == 50 else 0)) * 360 / n + jig(6) if e > 30 else 88 + 184 * i / (n - 1) + jig(4)
                            p = self.on_hair(a, e, 0.98)
                            d = (p - c).normalized() + Vector((0, 0.12, 0.5 if e > 0 else 0.0))
                            P.append(spike(p, p + d.normalized() * r.x * k * rng.uniform(0.9, 1.15), r.x * w))
                    fringe(part=12, ends=(52, 26, 0, -26, -50), low=15, size=0.24)
                    temples()
                if style == "undercut":
                    for i, e in enumerate((58, 38, 16, -8, -34)):
                        P.extend(self.lock([(180 - e * 0.6, 44, 1.03), (e * 1.3 + 14, 80, 1.14), (e + 6, 52, 1.2), (e - 18, 26, 1.13)], [0.2, 0.28, 0.26, 0.04], 0.6))
                if style in ("long", "bob"):
                    curtain(-1.75, 10, 0.06) if style == "long" else curtain(-0.82, 10, 0.1, 0.16, 0.28)
                    if style == "long":  # middle parting, open over the eyes
                        for s in (-1, 1):
                            P.extend(self.lock([(s * 6, 72, 1.05), (s * 30, 50, 1.12), (s * 58, 20, 1.13), (s * 72, -20, 1.1)], [0.17, 0.23, 0.2, 0.05]))
                            P.extend(self.lock([(s * 10, 74, 1.06), (s * 50, 46, 1.14), (s * 74, 6, 1.15), c + Vector((s * r.x * 1.02, -r.y * 0.3, -r.z * 1.0))], [0.16, 0.23, 0.2, 0.05]))
                    else:
                        fringe(part=6, ends=(58, 34, 10, -14, -40), low=15, size=0.25)
                if style in ("braids", "twintails"):
                    for s in (-1, 1):
                        P.extend(self.lock([(s * 5, 74, 1.05), (s * 28, 50, 1.11), (s * 56, 24, 1.1), (s * 78, -6, 1.07)], [0.16, 0.22, 0.2, 0.05]))
                        P.extend(self.lock([(s * 8, 86, 1.05), (s * 70, 52, 1.09), (s * 96, 8, 1.09)], [0.16, 0.26, 0.2]))
                        P.extend(self.lock([(s * 172, 60, 1.05), (s * 140, 26, 1.1), (s * 108, 2, 1.09)], [0.2, 0.26, 0.2]))
                    if style == "twintails":
                        fringe(part=6, ends=(44, 18, -8, -32), low=18, size=0.23)
                if pulled:  # combed back in broad strands
                    for a in (-66, -40, -14, 14, 40, 66):
                        P.extend(self.lock([(a, 41 - abs(a) * 0.14, 1.03), (a * 1.1, 62 - abs(a) * 0.2, 1.1), (180 - a * 0.8, 62, 1.09), (180 - a * 0.45, 24 if style != "slicked" else -40, 1.08)], [0.12, 0.24, 0.24, 0.14 if style != "slicked" else 0.05]))
                    for s in (-1, 1):
                        P.extend(self.lock([(s * 82, 18, 1.03), (s * 118, 20, 1.09), (s * 160, 24, 1.08)], [0.12, 0.22, 0.14]))
                    if style in ("ponytail", "bun") and self.gender != "masculine":
                        for s in (-1, 1):
                            P.extend(self.lock([(s * 44, 42, 1.05), (s * 62, 20, 1.13), (s * 66, -16, 1.1)], [0.1, 0.12, 0.025]))
                if style == "bun":
                    P.append(ball(c + Vector((0, r.y * 0.86, r.z * 0.72)), r.x * 0.44))
                if style == "topknot":
                    P += [ball(c + Vector((0, r.y * 0.3, r.z * 1.2)), (r.x * 0.32, r.x * 0.34, r.x * 0.27))]
                    for x, y, z in ((-0.16, 0.7, 1.2), (0.05, 0.85, 1.36), (0.2, 0.6, 1.1)):
                        P.append(spike(c + Vector((x * r.x * 0.4, r.y * 0.34, r.z * 1.24)), c + Vector((x * r.x, r.y * y * 1.15, r.z * z)), r.x * 0.17))
            elif style in ("long", "bob"):
                curtain(-1.75, 10, 0.06) if style == "long" else curtain(-0.82, 10, 0.1, 0.16, 0.28)
                temples()
            elif style not in ("mohawk", "undercut"):  # under a hat only the lower hair shows
                temples()
                nape()
            if P:
                self.add("Hair", P, col, "Head", 0.0056, 2, paint=strands)
            tie = h.get("accent", "#a83232")
            if style == "topknot" and not top:
                self.add("HairTie", [ball(c + Vector((0, r.y * 0.26, r.z * 1.02)), (r.x * 0.25, r.x * 0.25, r.x * 0.1))], tie, "Head", raw=True)
            if style == "ponytail":
                a = c + Vector((0, r.y * 1.08, r.z * (-0.25 if top else 0.5)))
                self.tail("Pony", [a, a + Vector((0, r.y * 0.5, -r.z * 0.15)), a + Vector((0, r.y * 0.62, -r.z * 1.0)), a + Vector((0, r.y * 0.5, -r.z * 1.8))], [r.x * 0.2, r.x * 0.34, r.x * 0.28, r.x * 0.05], col, "Head")
                self.add("HairTie", [ball(a, r.x * 0.25)], tie, "Head", raw=True)
            if style == "twintails":
                for n, s in SIDES:
                    a = c + Vector((s * r.x * 1.02, r.y * 0.42, r.z * (-0.2 if top else 0.42)))
                    self.tail("Twin" + n, [a, a + Vector((s * r.x * 0.5, r.y * 0.12, -r.z * 0.1)), a + Vector((s * r.x * 0.66, r.y * 0.16, -r.z * 1.0)), a + Vector((s * r.x * 0.5, r.y * 0.1, -r.z * 1.85))], [r.x * 0.18, r.x * 0.3, r.x * 0.25, r.x * 0.05], col, "Head")
                    self.add("HairTie", [ball(a, r.x * 0.22)], tie, "Head", raw=True)
            if style == "braids":
                for s in (-1, 1):
                    a = c + Vector((s * r.x * 0.98, 0, -r.z * 0.3))
                    beads = []
                    for i in range(6):
                        for j in (-1, 1):  # two strands crossing over each other
                            p = a + Vector((s * r.x * 0.06 + j * r.x * 0.075, -r.y * 0.11 * i / 3, -r.z * (0.24 * i + 0.06 * j)))
                            beads.append(ball(p, (r.x * (0.17 - 0.012 * i), r.x * (0.16 - 0.012 * i), r.x * (0.2 - 0.012 * i)), Matrix.Rotation(j * 0.6, 3, "Y")))
                    self.add("Braid", beads, col, "Head", 0.0048, 1, paint=lambda co: [])
                    self.add("BraidTie", [ball(a + Vector((s * r.x * 0.06, -r.y * 0.2, -r.z * 1.42)), r.x * 0.13)], tie, "Head", raw=True)
                    self.add("BraidEnd", [spike(a + Vector((s * r.x * 0.06, -r.y * 0.2, -r.z * 1.45)), a + Vector((s * r.x * 0.08, -r.y * 0.2, -r.z * 1.85)), r.x * 0.12)], col, "Head", raw=True)
        b = self.d.get("beard") or {}
        style, col = b.get("style", "none"), b.get("color", h.get("color", "#4a3020"))
        if style in ("none", "stubble") or self.d.get("body") == "bones":
            return
        deep = shade(col, 0.74)
        streak = lambda co: [(np.sin((co[:, 0] - c.x) / r.x * 21) > 0.6, deep)]
        P, top = [], self.surface(0, -0.44)
        chin = self.surface(0, -0.8)
        if style in ("short", "full", "long", "braided"):
            k = {"short": 0.62, "full": 1.1, "long": 1.15, "braided": 0.95}[style]
            for i in range(11):  # from ear to ear along the jaw, leaving the mouth free
                a = -78 + 15.6 * i
                f = math.cos(math.radians(a))
                hi, lo = (a, -10 - 30 * f ** 1.2, 0.985), (a * 0.96, -34 - 20 * f, 0.985)
                p = self.on_hair(*lo)
                P.extend(self.lock([hi, lo, p + Vector((0, -r.y * 0.1 * f, -r.z * 0.46 * k * (0.35 + 0.65 * f)))], [0.13, 0.2 * min(1, k + 0.2), 0.03], 0.7))
        if style == "long":
            for x in (-0.34, -0.12, 0.12, 0.34):
                P.append(spike(chin + Vector((x * r.x, r.y * 0.1, 0)), chin + Vector((x * r.x * 0.4, -r.y * 0.1, -r.z * (1.4 - abs(x)))), r.x * 0.27))
        if style == "braided":
            for x in (-0.3, 0.3):
                P += [ball(chin + Vector((x * r.x, -r.y * 0.02, -r.z * (0.22 + 0.25 * i))), r.x * (0.21 - 0.025 * i)) for i in range(4)]
        if style == "goatee":
            P.append(spike(chin + Vector((0, r.y * 0.04, r.z * 0.02)), chin + Vector((0, -r.y * 0.12, -r.z * 0.5)), r.x * 0.2))
        if P:
            self.add("Beard", P, col, self.jaw, 0.0056, 2, paint=streak)
        M = []
        for s in (-1, 1):  # mustache, over the lip
            q = [self.surface(s * x, v, r.y * 0.02) for x, v in ((0.03, -0.4), (0.22, -0.45), (0.42, -0.6 if style != "mustache" else -0.5))]
            if style == "mustache":
                q[2] = self.surface(s * 0.46, -0.47, r.y * 0.08)
            M += chain(q, [r.x * 0.085, r.x * 0.1, r.x * 0.02])
        self.add("Mustache", M, col, "FaceMouthUp", 0.0048, 1, paint=streak)

    # Swinging parts ----------------------------------------------------------------------------

    def tail(self, name, points, radii, color, parent, paint=None):
        self.chains[name] = (parent, points)
        self.add(name, chain(points, radii), color, ("chain", name), 0.0068, 3, paint=paint)

    # Clothes and armor ---------------------------------------------------------------------------

    def radius_at(self, z):
        """Half width and depth of the torso, for belts and skirts."""
        x = y = 0
        for c, r in ((self.zh + 0.004, self.pelvis), (self.zw, self.waist + Vector((0, 0, 0.02))), (self.zs - self.rib.z * 0.72, self.rib)):
            z0 = max(z, c) if r is self.pelvis else z
            k = math.sqrt(max(0, 1 - ((z0 - c) / r.z) ** 2))
            x, y = max(x, r.x * k), max(y, r.y * k)
        if z > self.zs - self.rib.z * 0.72:
            x, y = max(x, self.rib.x * 0.8), max(y, self.rib.y * 0.8)
        if self.belly and z > self.zh - 0.03:
            y += 0.028 * self.belly * self.t
        return x, y

    @staticmethod
    def closed_ring(z, rx, ry, r):
        """Belt with a filled middle, so no gap shows where the body narrows above it."""
        return [hoop((0, 0, z), rx, ry, r, stretch=1.6), ball((0, 0, z), (rx, ry, r * 2.6), None, 28, 10)]

    def girth(self, z):
        """Half width and depth of everything worn so far at this height, measured on the finished parts."""
        x = y = 0.0
        for _, co, bind in self.parts:
            if not isinstance(bind, str) or not (bind in ("auto", "torso", "skirt") or bind.startswith("leg")):
                continue
            near = co[(np.abs(co[:, 2] - z) < 0.009) & (np.abs(co[:, 0]) < self.hx + self.R["leg"][0] + 0.07)]
            if len(near):
                x, y = max(x, float(np.abs(near[:, 0]).max())), max(y, float(np.abs(near[:, 1]).max()))
        return (x, y) if x else self.radius_at(z)

    def skirt(self, name, top, hem, flare, color, accent, f=0.014, folds=9, split=0.0, band=0.022):
        f += 0.005
        rows, n = 14, 64
        verts, faces = [], []
        steps = np.linspace(top, min(hem, self.zh - 0.05), 9)
        worn = [self.girth(z) for z in steps]
        for i in range(1, len(worn)):  # cloth hangs from the widest place above it
            worn[i] = tuple(max(p, q) for p, q in zip(worn[i], worn[i - 1]))

        def size(z):
            w = max(0, min(1, (top - z) / (top - hem)))
            rx, ry = (float(np.interp(-z, -steps, [v[n] for v in worn])) for n in (0, 1))
            return rx + f * 0.6 + flare * w ** 1.2, ry + f * 0.6 + flare * 0.85 * w ** 1.2

        for k in range(rows + 1):
            w = k / rows
            z = top + (hem - top) * w
            ax, ay = size(z)
            for i in range(n):
                a = 2 * math.pi * i / n
                q = 1 + 0.05 * w * math.sin(a * folds)
                verts.append(Vector((ax * q * math.cos(a), ay * q * math.sin(a), z)))
        for k in range(rows):
            for i in range(n):
                a = 2 * math.pi * (i + 0.5) / n
                if split and abs(math.sin((a + math.pi / 2) / 2 * (1))) < 2 and abs(math.cos(a)) < split * (k / rows) and math.sin(a) < 0:
                    continue
                faces.append([k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i])
        self.add(name + "Top", [ball((0, 0, top - 0.002), (*size(top), 0.024), None, 28, 10)], color, "Hips", raw=True)
        self.add(name, [(verts, faces)], color, "skirt", raw=True, thick=0.006, paint=lambda co: [(co[:, 2] < hem + band, accent)] if accent else [])

    def leave_out_hidden(self, worn):
        """Legs under a long robe and arms in long sleeves are never seen, only when they come through the cloth."""
        robe = worn.get("robe")
        long_robe = robe and robe.get("length", 1) >= 0.9
        sleeves = any(worn[k].get("sleeves", default) in ("long", "wide") for k, default in (("shirt", "long"), ("robe", "wide"), ("tunic", "short"), ("chainmail", "short")) if k in worn)
        if self.d.get("body") == "bones" or not (long_robe or sleeves or "pants" in worn):
            return
        for n, (obj, co, bind) in enumerate(self.parts):
            if bind == "skirt" or not isinstance(bind, str) or obj.name.startswith(("Tunic", "Robe", "Leather", "Chain", "Shirt", "Belt", "Sash", "Glove", "Bracer", "Gauntlet", "Custom")):
                continue
            gone = np.zeros(len(co), bool)
            if long_robe and (bind == "auto" or bind.startswith("leg")):
                gone |= (co[:, 2] > 0.15) & (co[:, 2] < self.zh) & (np.abs(co[:, 0]) < self.hx + self.R["leg"][0] + 0.05)
            if "pants" in worn and obj.name.startswith("Leg") and not obj.name.startswith("LegS"):
                gone |= (co[:, 2] > self.J["LeftFoot"].z + 0.06) & (co[:, 2] < self.zh)
            if sleeves and (bind == "auto" or bind.startswith("arm")):
                for side, _ in SIDES:
                    a, b, c = (np.array(self.J[side + k]) for k in ("Arm", "ForeArm", "Hand"))
                    for p, q, lo, hi in ((a, b, 0.25, 1.1), (b, c, -0.1, 0.6)):
                        w = ((co - p) @ (q - p)) / ((q - p) @ (q - p))
                        away = np.linalg.norm(co - (p + np.outer(np.clip(w, 0, 1), q - p)), axis=1)
                        gone |= (w > lo) & (w < hi) & (away < 0.075) & (np.sign(co[:, 0]) == np.sign(b[0]))
            if not gone.any():
                continue
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            bmesh.ops.delete(bm, geom=[v for v, g in zip(bm.verts, gone.tolist()) if g], context="VERTS")
            bm.to_mesh(obj.data)
            bm.free()
            self.parts[n] = (obj, co[~gone], bind)
        self.parts = [p for p in self.parts if len(p[1])]

    def leave_out_covered(self, own):
        """Skin under own covers without openings is left out, so it never comes through a suit."""
        if self.d.get("body") == "bones":
            return
        closed = {}  # body part and side: [(from, to)]
        for o in own:
            for p in o["parts"]:
                if p["shape"] == "cover" and not p.get("open"):
                    side = p.get("side") or o.get("side", "both")
                    for n, _ in SIDES:
                        if side in ("both", n.lower()):
                            closed.setdefault((p.get("on") or o.get("on"), n), []).append((p.get("from", 0), p.get("to", 1)))
        for i, (obj, co, bind) in enumerate(self.parts):
            if obj.name.split(".")[0] not in ("Body", "Leg"):
                continue
            gone = np.zeros(len(co), bool)
            for (where, n), spans in closed.items():
                near = np.sign(co[:, 0]) == np.sign(self.J[n + "Arm"].x)
                if where in ("arm", "leg"):
                    arm = where == "arm"
                    if arm != obj.name.startswith("Body"):
                        continue
                    a, b, c = (np.array(self.J[n + k]) for k in (("Arm", "ForeArm", "Hand") if arm else ("UpLeg", "Leg", "Foot")))
                    end = ("hand" if arm else "foot", n) in closed
                    d, u = [], []
                    for p, q, start in ((a, b, 0), (b, c, 0.5)):
                        w = np.clip(((co - p) @ (q - p)) / ((q - p) @ (q - p)), 0, 1)
                        d.append(np.linalg.norm(co - (p + np.outer(w, q - p)), axis=1))
                        u.append(start + w / 2)
                    away, along = np.minimum(*d), np.where(d[0] < d[1], u[0], u[1])
                    for lo, hi in spans:
                        top = max(lo + 0.05, 0.2 if arm else 0.12)  # the shoulder also belongs to the body
                        gone |= near & (along > top) & (along < (1.01 if end and hi >= 0.95 else hi - 0.06)) & (away < 0.09 * max(1, self.t))
                elif where == "hand" and obj.name.startswith("Body"):
                    w, e = np.array(self.J[n + "Hand"]), np.array(self.J[n + "HandEnd"])
                    gone |= near & ((co - w) @ (e - w) > 0.12 * ((e - w) @ (e - w)))
                elif where == "foot" and obj.name.startswith("Leg"):
                    gone |= near & (co[:, 2] < self.J[n + "Foot"].z - 0.004)
                elif where == "body" and n == "Left" and obj.name.startswith("Body"):
                    a, _ = self.area("body")
                    for lo, hi in spans:
                        low, high = a.middle.z + a.unit.z * (lo * 2 - 1) + 0.02, a.middle.z + a.unit.z * (hi * 2 - 1) - 0.045
                        gone |= (co[:, 2] > (low if lo > 0 else -1)) & (co[:, 2] < high) & (np.abs(co[:, 0]) < self.sx * 0.8)
            if gone.any():
                bm = bmesh.new()
                bm.from_mesh(obj.data)
                bmesh.ops.delete(bm, geom=[v for v, g in zip(bm.verts, gone.tolist()) if g], context="VERTS")
                bm.to_mesh(obj.data)
                bm.free()
                self.parts[i] = (obj, co[~gone], bind)
        self.parts = [p for p in self.parts if len(p[1])]

    def slim_under_cloth(self, worn):
        """Hips and thighs hidden by a skirt give way, so they do not come through it when the body bends."""
        zh = self.zh
        self.leave_out_hidden(worn)
        hems = [zh - drop * worn[k].get("length", 1) for k, drop in (("tunic", 0.11), ("robe", 0.16), ("leather-armor", 0.07), ("chainmail", 0.1), ("skirt", 0.12)) if k in worn]
        if not hems or self.d.get("body") == "bones":
            return
        hem = max(min(hems), zh - 0.16)
        cover = ("Tunic", "Robe", "Leather", "Chain", "Skirt", "Belt", "Sash", "Backpack", "Bedroll", "Quiver", "Arrow", "Pouch", "Buckle", "Apron", "Custom")
        for n, (obj, co, bind) in enumerate(self.parts):
            if isinstance(bind, tuple) or bind == "skirt" or bind == "Hips" or obj.name.startswith(cover):
                continue
            z = co[:, 2]
            k = np.clip((z - hem) / 0.045, 0, 1) * np.clip((zh + 0.07 - z) / 0.045, 0, 1) * (np.abs(co[:, 0]) < self.hx + self.R["leg"][0] + 0.05)
            if not k.any():
                continue
            axis = np.sign(co[:, 0]) * np.minimum(np.abs(co[:, 0]), self.hx * 0.8)
            s = 1 - 0.3 * k * k * (3 - 2 * k)
            co = co.copy()
            co[:, 0] = axis + (co[:, 0] - axis) * s
            co[:, 1] *= s
            obj.data.vertices.foreach_set("co", co.astype(np.float32).ravel())
            obj.data.update()
            self.parts[n] = (obj, co, bind)

    def garment(self, o):
        """One entry of the outfit list."""
        J, t, zs, zw, zh = self.J, self.t, self.zs, self.zw, self.zh
        kind = o["type"]
        if kind == "custom":
            return self.custom(o)
        base = {
            "shirt": ("#c9bda4", "#8a7a5e"), "tunic": ("#3f6b4a", "#c9a24a"), "robe": ("#3a3f8a", "#d2a83c"), "vest": ("#6b4326", "#3a2416"),
            "pants": ("#4a4038", "#2e2822"), "shorts": ("#5a4a3a", "#3a2e24"), "skirt": ("#7a3040", "#c9a24a"), "loincloth": ("#7a5232", "#c9a24a"),
            "boots": ("#5a3a24", "#38241a"), "shoes": ("#4a3428", "#2e2018"), "gloves": ("#5a3a24", "#38241a"), "bracers": ("#6b4326", "#c9a24a"),
            "belt": ("#4a2e1c", "#d2a83c"), "sash": ("#a83232", "#d2a83c"), "chestplate": ("#8494a8", "#d2a83c"), "chainmail": ("#7d8896", "#5a636e"),
            "leather-armor": ("#6b4326", "#a8763c"), "pauldrons": ("#8494a8", "#d2a83c"), "greaves": ("#8494a8", "#d2a83c"), "gauntlets": ("#8494a8", "#d2a83c"),
            "helmet": ("#8494a8", "#d2a83c"), "hood": ("#3f4a3a", "#2a3228"), "wizard-hat": ("#3a3f8a", "#d2a83c"), "crown": ("#e0b03a", "#c8324a"),
            "headband": ("#a83232", "#a83232"), "mask": ("#3a3038", "#3a3038"), "cape": ("#a02c34", "#d2a83c"), "scarf": ("#a83232", "#7a2024"),
            "backpack": ("#7a5232", "#4a2e1c"), "quiver": ("#6b4326", "#d8d2c0"), "necklace": ("#e0b03a", "#4ac0e0"), "apron": ("#cfc4ac", "#8a7a5e"),
            "bandolier": ("#4a2e1c", "#c9a24a"), "tail": (self.d["skin"], self.d["skin"]), "wings": ("#6a2430", "#3a1620"),
        }
        if kind not in base:
            raise ValueError(f"Unknown outfit type {kind}. Available: {', '.join(base)}")
        col, acc = o.get("color", base[kind][0]), o.get("accent", base[kind][1])
        self.cloth = materials.Cloth(o, col, acc)
        style, size = o.get("style"), o.get("size", 1)
        sleeves = o.get("sleeves", {"shirt": "long", "tunic": "short", "robe": "wide", "chainmail": "short"}.get(kind, "none"))

        def top(name, f, low, paint=None, cut=None, thick=0.0):
            P = self.torso(f)
            for n, _ in SIDES:
                if sleeves == "short":
                    P += self.limb(n, "arm", f + 0.004, 0, 0.36, 0.006)
                elif sleeves == "long":
                    P += self.limb(n, "arm", f, 0, 0.95)
                elif sleeves == "wide":
                    P += self.limb(n, "arm", f + 0.002, 0, 0.97, 0.042 * t)
                else:
                    P += self.limb(n, "arm", f, 0, 0.06)
            neck = lambda p: p.z > zs + 0.012 and abs(p.x) < 0.03 * t
            self.add(name, P, col, "auto", 0.0075, 5, cut=lambda p: neck(p) or p.z < low or (cut and cut(p)), thick=thick or 0.004, paint=paint)

        def cuffs(co):
            m = np.zeros(len(co), bool)
            for n, _ in SIDES:
                a, b = np.array(J[n + "ForeArm"]), np.array(J[n + "Hand"])
                e = 0.95 if sleeves in ("long", "wide") else -0.32
                w = ((co - a) @ (b - a)) / ((b - a) @ (b - a))
                near = np.abs(co[:, 0]) > self.sx * 1.15
                m |= near & (w > e - 0.16) & (np.sign(co[:, 0]) == np.sign(b[0]))
            return m

        if kind == "shirt":
            top("Shirt", 0.007, zh - 0.02, lambda co: [(cuffs(co), acc)] if sleeves != "none" else [])
        elif kind == "tunic":
            top("Tunic", 0.011, zh + 0.0, lambda co: [(cuffs(co), acc), ((co[:, 1] < 0) & (np.abs(co[:, 0]) < 0.018 * t) & (co[:, 2] > zs - 0.07), acc)])
            self.skirt("TunicSkirt", zh + 0.03, zh - 0.11 * o.get("length", 1), 0.022, col, acc, 0.012)
        elif kind == "robe":
            top("Robe", 0.013, zh + 0.0, lambda co: [(cuffs(co), acc), ((co[:, 1] < 0) & (np.abs(co[:, 0]) < 0.02 * t), acc), (co[:, 2] > zs + 0.004, acc)])
            self.skirt("RobeSkirt", zh + 0.03, 0.035 if o.get("length", 1) >= 1 else zh * (1 - 0.9 * o["length"]), 0.05 * t, col, acc, 0.014, 11, band=0.035)
        elif kind == "vest":
            top("Vest", 0.014, zh + 0.01, lambda co: [(np.abs(co[:, 0]) < 0.04 * t, shade(col, 0.75))], lambda p: p.y < 0 and abs(p.x) < 0.024 * t, 0.007)
        elif kind == "leather-armor":
            def straps(co):
                f = co[:, 1] < 0.0
                return [(np.abs((co[:, 2] - zh) / 0.052 % 1 - 0.5) < 0.1, shade(col, 0.62)), (f & (np.abs(co[:, 0]) < 0.014 * t), shade(col, 0.6)), (co[:, 2] > zs - 0.004, acc)]
            top("LeatherArmor", 0.015, zh + 0.0, straps, None, 0.008)
            self.skirt("LeatherSkirt", zh + 0.02, zh - 0.07, 0.02, shade(col, 0.9), acc, 0.017, 12, band=0.012)
        elif kind == "chainmail":
            rings = lambda co: [((np.sin(co[:, 2] * 420) * np.sin((np.abs(co[:, 0]) + np.abs(co[:, 1])) * 420)) > 0.35, acc)]
            # With a tunic, the piece that comes later in the list is worn on top.
            order = [w["type"] for w in self.d.get("outfit", [])]
            over = 0 if "tunic" not in order else 1 if order.index("chainmail") > order.index("tunic") else -1
            top("Chainmail", 0.011 + 0.0045 * over, zh + 0.0, rings)
            self.skirt("ChainSkirt", zh + 0.03, zh - 0.1, 0.018 + (0.007 if over > 0 else 0), col, acc, 0.013 + 0.004 * over, 7)
        elif kind == "chestplate":
            f = 0.02
            P = self.torso(f)
            if self.gender != "feminine":
                P.append(ball((0, -self.rib.y * 0.42, zs - self.rib.z * 0.55), (self.rib.x * 0.95 + f, self.rib.y * 0.72 + f, 0.062 * t + f)))
            low = zw - 0.01
            hole = lambda p: any((p - J[n + "Arm"]).length < self.R["arm"][0] + 0.026 for n, _ in SIDES)
            trims = lambda co: [(co[:, 2] < low + 0.018, acc), ((np.hypot(co[:, 0], co[:, 1]) < 0.056 * t) & (co[:, 2] > zs - 0.01), acc), ((co[:, 1] < 0) & (np.abs(co[:, 0]) < 0.007 * t) & (co[:, 2] > low), shade(col, 0.72))]
            self.add("Chestplate", P, col, "torso", 0.0075, 3, cut=lambda p: p.z < low or (p.z > zs + 0.014 and abs(p.x) < 0.036 * t) or hole(p), thick=0.01, paint=trims)
            if o.get("tassets", True):
                self.skirt("Tassets", zw - 0.005, zh - 0.055, 0.02, shade(col, 0.9), acc, 0.018, 8, band=0.014)
            if style == "emblem":
                c = Vector((0, -self.rib.y - 0.052 * min(t, 1.15), zs - self.rib.z * 0.75))
                self.add("Emblem", [ball(c, (0.024 * t, 0.012, 0.03 * t))], acc, "Spine1", raw=True)
        elif kind in ("pants", "shorts"):
            P = [ball((0, 0, zh + 0.004), self.pelvis + Vector((0.011,) * 3)), ball((0, 0, zw - 0.01), self.waist + Vector((0.006, 0.006, 0)))]
            wide = 0.012 if style == "baggy" else 0
            stripe = (lambda co: [(np.abs(np.abs(co[:, 0]) - self.hx * 1.08 - self.R["leg"][1]) < 0.012, acc)]) if style == "striped" else None
            # Under a long top the waistband would only push through the cloth when the character bends.
            over = any(w["type"] in ("tunic", "robe", "leather-armor", "chainmail") for w in self.d.get("outfit", []))
            waist = zh + 0.012 if over else zw + 0.01
            self.add("Pants", P, col, "auto", 0.0075, 4, cut=lambda p: p.z > waist, thick=0.003)
            for n, _ in SIDES:
                self.add("PantsLeg", self.limb(n, "leg", 0.0095 + wide, 0, 0.93 if kind == "pants" else 0.46), col, "leg" + n, 0.0075, 4, thick=0.003, paint=stripe)
        elif kind == "skirt":
            self.skirt("Skirt", zw - 0.01, zh - 0.12 * o.get("length", 1), 0.04, col, acc, 0.012, 10)
        elif kind == "loincloth":
            for s in (-1, 1):
                rx, ry = self.girth(zh + 0.03)
                self.panel("Loin", s, 0.05 * t, zh + 0.03, zh - 0.15 * o.get("length", 1), max(ry, self.pelvis.y) + 0.012, col, acc)
            self.add("LoinBelt", self.closed_ring(zh + 0.03, rx, ry, 0.011), shade(col, 0.7), "Hips", raw=True)
        elif kind in ("boots", "shoes"):
            high = o.get("height", 0.66 if kind == "boots" else 0.95)
            for n, s in SIDES:
                P = self.foot(n, 0.008)
                if kind == "boots":
                    P += self.limb(n, "leg", 0.02, high, 1.0)
                    a, r = J[n + "Leg"].lerp(J[n + "Foot"], high * 2 - 1), self.R["leg"][1]
                    cuff = lambda co, z=a.z: [(co[:, 2] > z - 0.004, acc), (co[:, 2] < 0.015, shade(col, 0.5))]
                    P.append(hoop(a + Vector((0, 0.006, 0)), r * 1.02 + 0.012, r * 1.02 + 0.012, 0.011, stretch=1.5))
                else:
                    cuff = lambda co: [(co[:, 2] < 0.015, shade(col, 0.5))]
                self.add("Boot", P, col, "leg" + n, 0.0072, 3, paint=cuff, floor=0.0)
        elif kind == "greaves":
            for n, s in SIDES:
                P = self.limb(n, "leg", 0.019, 0.56, 0.93)
                k = J[n + "Leg"] + Vector((0, -self.R["leg"][1] * 0.75, 0))
                self.add("Greave", P, col, "leg" + n, 0.0072, 2, cut=lambda p: p.y > 0.03 * t, thick=0.007, paint=lambda co, s=s: [(np.abs(co[:, 0] - s * self.hx * 1.1) < 0.006, acc)])
                self.add("Knee", [ball(k, (0.036 * t * self.g, 0.024 * t, 0.038 * t))], acc, n + "Leg", raw=True)
                self.add("Sabaton", self.foot(n, 0.012), col, "leg" + n, 0.0072, 2, paint=lambda co: [(np.abs(co[:, 1] / 0.022 % 1 - 0.5) < (0 if materials.coarse else 0.12), shade(col, 0.65)), (co[:, 2] < 0.013, shade(col, 0.45))], floor=-0.003)
        elif kind in ("gloves", "gauntlets"):
            metal = kind == "gauntlets"
            for n, _ in SIDES:
                P = self.fist(n, 0.007 if metal else 0.005) + self.limb(n, "arm", 0.014 if metal else 0.009, 0.8, 0.98)
                self.add("Glove", P, col, "auto", 0.0068, 2)
                a = J[n + "ForeArm"].lerp(J[n + "Hand"], 0.58)
                b = J[n + "ForeArm"].lerp(J[n + "Hand"], 0.72)
                r = self.R["arm"][2]
                self.add("Cuff", [capsule(b, a, r + 0.012, r + (0.026 if metal else 0.017))], acc, n + "ForeArm", raw=True)
        elif kind == "bracers":
            for n, _ in SIDES:
                a, b = np.array(J[n + "ForeArm"]), np.array(J[n + "Hand"])
                stripes = lambda co, a=a, b=b: [(np.abs(((co - a) @ (b - a)) / ((b - a) @ (b - a)) - k) < 0.05, acc) for k in (0.34, 0.86)]
                self.add("Bracer", self.limb(n, "arm", 0.011, 0.64, 0.95), col, n + "ForeArm", 0.0068, 1, paint=stripes)
        elif kind in ("belt", "sash"):
            z = zh + 0.035 + (0.012 if self.belly else 0)
            rx, ry = (v - 0.011 for v in self.girth(z))
            k = 0.013 if kind == "belt" else 0.017
            self.add("Belt", self.closed_ring(z, rx + 0.014, ry + 0.014, k), col, "Hips", raw=True)
            if kind == "belt":
                self.add("Buckle", [block((0, -ry - 0.028, z), (0.024 * t, 0.009, 0.022 * t))], acc, "Hips", raw=True)
                if o.get("pouches"):
                    for s in (-1, 1):
                        self.add("Pouch", [ball((s * (rx + 0.012), -ry * 0.5, z - 0.026), (0.022 * t, 0.022 * t, 0.027 * t))], shade(col, 1.25), "Hips", raw=True)
            else:
                self.add("Knot", [ball((self.waist.x * 0.7, -ry - 0.02, z), 0.021 * t), spike((self.waist.x * 0.7, -ry - 0.022, z), (self.waist.x * 0.85, -ry - 0.045, z - 0.12), 0.02 * t, 0.5, Vector((0, 1, 0)))], col, "Hips", 0.007, 1)
        elif kind == "pauldrons":
            for n, s in SIDES:
                a = J[n + "Arm"] + Vector((s * 0.006, 0, 0.012))
                r = 0.056 * t * self.g ** 0.7 * size
                tilt = Matrix.Rotation(s * math.radians(32), 3, "Y")
                if style == "fur":
                    P = [ball(a, (r * 1.05, r * 1.1, r * 0.8), tilt)]
                    for i in range(22):
                        q = Vector((self.rng.uniform(-1, 1), self.rng.uniform(-1, 1), self.rng.uniform(-0.3, 0.8))).normalized()
                        P.append(spike(a + q * r * 0.8, a + q * r * 1.35 + Vector((0, 0, -r * 0.35)), r * 0.24))
                    self.add("Pauldron", P, col, "pauldron" + n, 0.0068, 1, paint=lambda co: [(np.sin(co[:, 0] * 260 + co[:, 1] * 190) > 0.5, shade(col, 0.78))])
                    continue
                for k, (drop, rr) in enumerate(((0.62, 0.84), (0.0, 1.0))):
                    c = a + Vector((s * 0.55, 0, -0.62)) * r * drop
                    local = tilt.inverted()
                    self.add("Pauldron", [ball(c, (r * rr, r * rr * 1.06, r * rr * 0.82), tilt, 28, 18)], col if k else shade(col, 0.86), "pauldron" + n, raw=True,
                             cut=lambda p, c=c: (local @ (p - c)).z < -r * 0.12, thick=0.007,
                             paint=lambda co, c=c, rr=rr: [((co - np.array(c)) @ np.array(tilt.col[2]) < r * 0.02 * rr + 0.004, acc)])
                if style == "spiked":
                    for q in ((s * 0.35, 0, 1), (s * 0.95, -0.35, 0.45), (s * 0.95, 0.35, 0.45)):
                        q = Vector(q).normalized()
                        self.add("Spike", [spike(a + q * r * 0.8, a + q * r * 1.65, r * 0.24)], acc, "pauldron" + n, raw=True)
        elif kind == "helmet":
            self.helmet(style or "open", col, acc)
        elif kind == "hood":
            r, c = self.hr3, self.hc
            P = [ball(c + Vector((0, r.y * 0.16, r.z * 0.08)), (r.x * 1.2, r.y * 1.2, r.z * 1.1)), spike(c + Vector((0, r.y * 0.6, r.z * 0.7)), c + Vector((0, r.y * 1.5, r.z * 0.75)), r.x * 0.6)]
            face = lambda p: p.y < c.y - r.y * 0.25 and ((p.x / (r.x * 0.9)) ** 2 + ((p.z - c.z + r.z * 0.26) / (r.z * 0.92)) ** 2) < 1
            self.add("Hood", P, col, "Head", 0.0068, 4, cut=lambda p: face(p) or p.z < c.z - r.z * 0.98, thick=0.009)
            self.add("HoodCollar", [ball((0, 0.004, zs + 0.004), (self.sx * 1.02, self.rib.y + 0.03, 0.05 * t))], shade(col, 0.88), "collar", 0.0075, 3, cut=lambda p: p.z < zs - 0.036)
        elif kind == "wizard-hat":
            r, c = self.hr3, self.hc
            z = c.z + r.z * 0.42
            P = [ball((0, 0.01, z), (r.x * 1.95, r.y * 1.85, r.z * 0.1))]
            P += chain([Vector((0, 0.01, z)), Vector((0, 0.03, z + r.z * 0.8)), Vector((r.x * 0.12, 0.08, z + r.z * 1.5)), Vector((r.x * 0.4, 0.15, z + r.z * 1.85))], [r.x * 1.1, r.x * 0.74, r.x * 0.36, r.x * 0.05])
            self.add("WizardHat", P, col, "Head", 0.007, 3, paint=lambda co: [((co[:, 2] > z + r.z * 0.12) & (co[:, 2] < z + r.z * 0.36) & (np.hypot(co[:, 0], co[:, 1]) < r.x * 1.25), acc)])
        elif kind == "crown":
            r, c = self.hr3, self.hc
            z = c.z + r.z * 0.55
            P = [hoop((0, 0.006, z), r.x * 0.98, r.y * 1.0, 0.009, stretch=2.4)]
            for i in range(8):
                a = 2 * math.pi * i / 8 + math.pi / 8 * 0
                p = Vector((math.cos(a) * r.x * 0.98, 0.006 + math.sin(a) * r.y, z))
                P.append(spike(p, p + Vector((math.cos(a) * 0.008, math.sin(a) * 0.008, r.z * 0.42)), 0.013))
            self.add("Crown", P, col, "Head", raw=True)
            self.add("Jewel", [ball((0, -r.y - 0.004, z), 0.013)], acc, "Head", raw=True)
        elif kind == "headband":
            r, c = self.hr3, self.hc
            k = 0.98 if (self.d.get("hair") or {}).get("style", "none") == "none" else 1.09  # over the hair
            self.add("Headband", [hoop((0, 0.006, c.z + r.z * 0.42), r.x * k, r.y * k, 0.012, stretch=2)], col, "Head", raw=True)
        elif kind == "mask":
            r, c = self.hr3, self.hc
            self.add("Mask", [ball(c + Vector((0, -r.y * 0.1, -r.z * 0.45)), (r.x * 0.99, r.y * 0.98, r.z * 0.56))], col, "Head", 0.006, 2, cut=lambda p: p.z > c.z - r.z * 0.24)
        elif kind == "scarf":
            self.add("Scarf", [hoop((0, 0.0, self.zn - 0.004), 0.05 * t, 0.05 * t, 0.022 * t), hoop((0, -0.006, self.zn - 0.026), 0.058 * t, 0.056 * t, 0.02 * t)], col, "collar", 0.007, 2)
            a = Vector((0.03 * t, self.rib.y + 0.016, zs))
            self.tail("ScarfEnd", [a, a + Vector((0.01, 0.03, -0.1)), a + Vector((0.02, 0.035, -0.21)), a + Vector((0.02, 0.03, -0.32))], [0.02 * t, 0.024 * t, 0.026 * t, 0.024 * t], acc, "Spine1")
        elif kind == "cape":
            self.cape(col, acc, o.get("length", 1), o.get("fur", False))
        elif kind == "backpack":
            y = self.rib.y + 0.048 * t
            self.add("Backpack", [ball((0, y, zw + 0.06), (0.07 * t, 0.045 * t, 0.085 * t)), block((0, y, zw + 0.05), (0.058 * t, 0.034 * t, 0.06 * t))], col, "Spine1", 0.0075, 3, paint=lambda co: [(np.abs(np.abs(co[:, 0]) - 0.035 * t) < 0.009, acc)])
            self.add("Bedroll", [capsule((-0.075 * t, y, zs + 0.012), (0.075 * t, y, zs + 0.012), 0.026 * t, 0.026 * t)], shade(acc, 1.6), "Spine1", raw=True)
        elif kind == "quiver":
            a, b = Vector((0.075 * t, self.rib.y + 0.04, zw - 0.01)), Vector((-0.06 * t, self.rib.y + 0.045, zs + 0.055))
            self.add("Quiver", [capsule(a, b, 0.024 * t, 0.032 * t)], col, "Spine1", raw=True)
            for i in range(5):
                q = b + Vector(((i % 3 - 1) * 0.015, (i // 3) * 0.018 - 0.006, 0))
                self.add("Arrow", [capsule(q, q + (b - a).normalized() * 0.075, 0.005, 0.005), ball(q + (b - a).normalized() * 0.085, (0.012, 0.012, 0.018))], acc, "Spine1", raw=True)
        elif kind == "necklace":
            self.add("Necklace", [hoop((0, -0.012, zs + 0.0), 0.062 * t, 0.07 * t, 0.007, Matrix.Rotation(math.radians(24), 3, "X"))], col, "Spine1", raw=True)
            self.add("Pendant", [ball((0, -self.rib.y - 0.026, zs - 0.045), (0.017 * t, 0.012, 0.021 * t))], acc, "Spine1", raw=True)
        elif kind == "apron":
            rx, ry = self.girth(zh)
            self.panel("Apron", -1, 0.085 * t, zs - 0.06, zh - 0.17, max(ry, self.rib.y) + 0.024, col, acc)
        elif kind == "bandolier":
            m = Matrix.Rotation(math.radians(48), 3, "Y")
            self.add("Bandolier", [hoop((0, 0, zs - self.rib.z * 0.72), self.rib.x * 1.18 + 0.018, self.rib.y + 0.022, 0.009, m, stretch=2)], col, "torso", raw=True)
        elif kind == "tail":
            a = Vector((0, self.pelvis.y * 0.7, zh))
            k = size * t
            self.tail("Tail", [a, a + Vector((0, 0.09, -0.05)) * k, a + Vector((0, 0.18, -0.13)) * k, a + Vector((0, 0.27, -0.15)) * k, a + Vector((0, 0.35, -0.1)) * k], [0.036 * k, 0.03 * k, 0.022 * k, 0.014 * k, 0.004 * k], col, "Hips")
        elif kind == "wings":
            for n, s in SIDES:
                self.wing(n, s, col, acc, size, style or "bat")

    # Own pieces, put together from simple shapes ------------------------------------------------

    def area(self, name, n="Left"):
        """The part of the body an own piece is built on, and the bones it follows."""
        s = -1 if n == "Right" else 1
        J, t, rib = self.J, self.t, self.rib
        front, up = Vector((0, -1, 0)), Vector((0, 0, 1))
        middle = {
            "head": (self.hc, self.hr3, "Head"),
            "neck": (Vector((0, 0, self.zn)), (0.036 * t * self.g ** 0.6, 0.036 * t * self.g ** 0.6, 0.03 * t), "collar"),
            "chest": (Vector((0, 0.002, self.zs - rib.z * 0.72)), rib, "Spine1"),
            "belly": (Vector((0, 0, self.zw)), self.waist, "Spine"),
            "hips": (Vector((0, 0, self.zh + 0.004)), self.pelvis, "Hips"),
            "body": (Vector((0, 0, (self.zh - self.pelvis.z * 0.7 + self.zs + 0.02) / 2)), (rib.x, rib.y, (self.zs + 0.02 - self.zh + self.pelvis.z * 0.7) / 2), "auto"),
        }
        if name in middle:
            c, unit, bind = middle[name]
            return shapes.Area(c, Vector((-1, 0, 0)), front, up, unit), bind
        limbs = {
            "upper-arm": ("Arm", "ForeArm", "arm", 0.25), "forearm": ("ForeArm", "Hand", "arm", 0.7), "thigh": ("UpLeg", "Leg", "leg", 0.25), "shin": ("Leg", "Foot", "leg", 0.7),
            "arm": ("Arm", "Hand", "arm", 0.4), "leg": ("UpLeg", "Foot", "leg", 0.4),
        }
        if name in limbs:
            a, b, kind, u = limbs[name]
            top, low = J[n + a], J[n + b]
            along = (top - low).normalized()
            out = (Vector((s, 0, 0)) - along * along.x * s).normalized()
            ahead = (front - along * front.dot(along)).normalized()
            R = self.R[kind]
            r = R[0] + (R[1] - R[0]) * u * 2 if u < 0.5 else R[1] + (R[2] - R[1]) * (u * 2 - 1)
            bind = "leg" + n if name == "leg" else "auto" if name == "arm" else n + a
            return shapes.Area((top + low) / 2, out, ahead, along, (r * 1.1, r * 1.1, (top - low).length / 2)), bind
        if name == "shoulder":
            r = self.R["arm"][0] * 1.25
            return shapes.Area(J[n + "Arm"], Vector((s, 0, 0)), front, up, (r, r, r)), "pauldron" + n
        if name == "hand":
            w = J[n + "Hand"]
            down = (J[n + "HandEnd"] - w).normalized()
            r = 0.036 * t * self.g ** 0.4 * self.fig["hands"]
            out = (Vector((s, 0, 0)) + down * -down.x * s).normalized()
            return shapes.Area(w + down * 0.052, out, front, -down, (r * 1.1, r * 1.15, r * 1.25)), n + "Hand"
        if name == "foot":
            a, e = J[n + "Foot"], J[n + "ToeEnd"]
            ahead = Vector((e.x - a.x, e.y - a.y, 0)).normalized()
            k = t * self.fig["feet"]
            c = (a + e) / 2
            return shapes.Area((c.x, c.y, 0.026 * k), ahead.cross(up) * (1 if s < 0 else -1), ahead, up, (0.036 * k, (e - a).length / 2 + 0.03 * k, 0.026 * k)), n + "Foot"
        raise ValueError(f"Unknown body part {name}. Use one of: {', '.join(shapes.AREAS)}")

    def cover(self, name, n, p, color, cut):
        """A skin around a part of the body, from tight cloth to a padded suit."""
        f = 0.007 + 0.045 * p.get("puff", 0.1)
        lo, hi = p.get("from", 0), p.get("to", 1)
        wall = 0.004 + min(0.01, f * 0.25)
        soft = 4 if p.get("puff", 0.1) < 0.6 else 6
        if name == "head":
            self.add("CustomCover", [ball(self.hc, self.hr3 + Vector((f, f, f)) * 1.3)], color, "Head", 0.0062, 2, cut=cut, thick=wall)
        elif name == "body":
            a, _ = self.area("body")
            low, high = a.middle.z - a.unit.z * 1.6 if lo <= 0 else a.middle.z + a.unit.z * (lo * 2 - 1), a.middle.z + a.unit.z * (hi * 2 - 1)
            P = self.torso(f)
            if not p.get("rigid") and hi >= 0.8:
                for m, _ in SIDES:
                    P += self.limb(m, "arm", f, 0, 0.08)
            self.add("CustomCover", P, color, "torso" if p.get("rigid") else "auto", 0.0075, soft, thick=wall,
                     cut=lambda q: q.z < low or (hi < 1 and q.z > high) or bool(cut and cut(q)))
        elif name in ("arm", "leg"):
            self.add("CustomCover", self.limb(n, name, f, lo, hi, 0.04 * p.get("flare", 0)), color, "leg" + n if name == "leg" else "auto", 0.0072, soft, cut=cut, thick=wall if cut else 0)
        elif name == "hand":
            self.add("CustomCover", self.fist(n, f * 0.8), color, "auto", 0.0068, 3, cut=cut)
        elif name == "foot":
            self.add("CustomCover", self.foot(n, f), color, "leg" + n, 0.0072, 3, cut=cut, floor=0.0)
        else:
            raise ValueError(f"A cover wraps {', '.join(shapes.COVERS)}, not {name}.")

    def custom(self, o):
        """An own piece: every part is a simple shape on some part of the body."""
        main, accent = o.get("color", "#8a929c"), o.get("accent", "#3a4048")
        for i, p in enumerate(o["parts"]):
            where = p.get("on") or o.get("on", "chest")
            c = p.get("color", "color")
            color = {"color": main, "accent": accent}.get(c, c)
            # The trim has a material of its own only when this part does not choose one.
            self.cloth = materials.Cloth({
                "type": "custom", "wear": o.get("wear", 0), "material": p.get("material") or (o.get("accentMaterial") if c == "accent" else None) or o.get("material"),
                "pattern": o.get("pattern") if c == "color" else None,
            }, color, accent)
            both = where in ("shoulder", "upper-arm", "forearm", "hand", "thigh", "shin", "foot", "arm", "leg")
            side = p.get("side") or o.get("side", "both")
            for n, _ in SIDES if both else (("Left", 1),):
                if both and side not in ("both", n.lower()):
                    continue
                area, bind = self.area(where, n)
                gone = shapes.holes(p["open"], area) if p.get("open") else None
                try:
                    if p["shape"] == "cover":
                        self.cover(where, n, p, color, gone)
                        continue
                    if bind == "auto":
                        raise ValueError(f'on "{where}" takes only the shape cover; put single shapes on the parts of it.')
                    bodies = [shapes.outward(*b) for b in shapes.build(p, area)]
                    if gone:  # a hollow shell with an opening
                        tall = shapes.width(bodies)
                        self.add("Custom", bodies, color, bind, max(0.0045, min(0.0068, tall / 40)), 1, cut=gone, thick=0.007)
                    else:
                        self.add("Custom", bodies, color, bind, raw=True, sharp=True)
                except (ValueError, IndexError, ZeroDivisionError) as exc:
                    raise ValueError(f"{o.get('name', 'custom')}, part {i + 1} ({p['shape']}): {exc}")

    def panel(self, name, front, half, top, low, y, color, accent):
        """Hanging cloth in front (-1) or behind (1)."""
        rows, cols = 10, 8
        verts, faces = [], []
        for r in range(rows + 1):
            for c in range(cols + 1):
                u, w = c / cols * 2 - 1, r / rows
                verts.append(Vector((u * half * (1 + 0.1 * w), front * (y * (1 - 0.16 * u * u) + 0.006 * math.sin(u * 7) * w), top + (low - top) * w)))
        for r in range(rows):
            for c in range(cols):
                i = r * (cols + 1) + c
                faces.append([i, i + 1, i + cols + 2, i + cols + 1])
        self.add(name, [(verts, faces)], color, "skirt", raw=True, thick=0.006, paint=lambda co: [((co[:, 2] < low + 0.02) | (np.abs(co[:, 0]) > half * 0.9), accent)])

    def cape(self, col, acc, length, fur):
        t, zs = self.t, self.zs
        low = max(0.05, zs - (zs - 0.06) * length)
        y0 = max(self.girth(zs - self.rib.z * k)[1] for k in (0.3, 0.7)) + 0.022
        rows, cols = (56, 54) if self.cloth and self.cloth.detailed("Cape", col) else (16, 18)
        # Room for what sticks out at the hips
        bulge = max([k for t0, k in (("chestplate", 0.055), ("leather-armor", 0.035), ("chainmail", 0.03), ("robe", 0.04), ("tunic", 0.03), ("skirt", 0.03)) if any(w["type"] == t0 for w in self.d.get("outfit", []))], default=0) * t
        out = lambda w: bulge * float(smooth01(np.float64(((zs - low) * w) / max(0.01, zs - self.zh))))
        verts, faces = [], []
        for r in range(rows + 1):
            w = r / rows
            for c in range(cols + 1):
                u = c / cols * 2 - 1
                half = self.sx * (0.95 + 0.42 * w)
                wrap = 0.05 * t * (1 - w) ** 2 * abs(u) ** 2.2  # over the shoulders
                verts.append(Vector((u * half, y0 + out(w) + 0.045 * w * t - wrap + 0.012 * w * math.cos(u * 11), zs + 0.014 - 0.012 * abs(u) + (low - zs) * w)))
        for r in range(rows):
            for c in range(cols):
                i = r * (cols + 1) + c
                faces.append([i, i + 1, i + cols + 2, i + cols + 1])
        pts = [Vector((0, y0 + out(w) + 0.045 * w * t, zs + (low - zs) * w)) for w in (0, 0.25, 0.5, 0.75, 1)]
        self.chains["Cape"] = ("Spine1", pts)
        self.add("Cape", [(verts, faces)], col, ("chain", "Cape"), raw=True, thick=0.008, paint=lambda co: [(co[:, 2] < low + 0.028, acc)])
        if fur:
            P = [hoop((0, 0.0, zs + 0.004), self.sx * 0.92, self.rib.y + 0.018, 0.028 * t)]
            for i in range(26):
                a = 2 * math.pi * i / 26
                p = Vector((math.cos(a) * self.sx * 0.95, math.sin(a) * (self.rib.y + 0.02), zs + 0.004))
                P.append(spike(p, p + Vector((math.cos(a) * 0.045, math.sin(a) * 0.045, -0.025)) * t, 0.018 * t))
            self.add("FurCollar", P, fur if isinstance(fur, str) else "#cfc3ae", "collar", 0.0072, 1)
        else:
            for s in (-1, 1):
                self.add("Clasp", [ball((s * self.sx * 0.56, -self.rib.y * 0.62, zs + 0.004), 0.017 * t)], acc, "Spine1", raw=True)

    def wing(self, n, s, col, acc, size, style):
        k = size * self.t
        a = Vector((s * 0.03 * k, self.rib.y + 0.004, self.zs - 0.04))
        tip, mid = a + Vector((s * 0.36, 0.12, 0.17)) * k, a + Vector((s * 0.17, 0.08, 0.16)) * k
        ends = [a + Vector((s * x, 0.1, z)) * k for x, z in ((0.4, -0.04), (0.3, -0.16), (0.17, -0.2), (0.05, -0.17))]
        self.chains["Wing" + n] = ("Spine1", [a, mid, tip])
        if style == "feather":
            P = []
            for i in range(13):
                w = i / 12
                b = a.lerp(mid, w * 2) if w < 0.5 else mid.lerp(tip, w * 2 - 1)
                P.append(spike(b, b + Vector((s * (0.02 + 0.1 * w), 0.02, -0.2 - 0.05 * math.sin(w * 3))) * k, 0.03 * k, 0.3, Vector((0, 1, 0))))
            self.add("Wing", P + chain([a, mid, tip], [0.022 * k, 0.024 * k, 0.016 * k]), col, ("chain", "Wing" + n), 0.0068, 1, paint=lambda co: [(co[:, 2] < a.z - 0.09 * k, acc)])
            return
        verts, faces = [a, mid, tip, *ends], [[0, 1, 6], [1, 5, 6], [1, 4, 5], [1, 3, 4], [1, 2, 3]]
        self.add("WingSkin", [(verts, faces)], col, ("chain", "Wing" + n), raw=True, thick=0.006)
        self.add("WingBones", chain([a, mid, tip], [0.017 * k, 0.014 * k, 0.006 * k]) + [spike(mid, e, 0.011 * k) for e in ends[:3]], acc, ("chain", "Wing" + n), 0.0066, 1)

    def helmet(self, style, col, acc):
        r, c = self.hr3, self.hc
        shell = [ball(c + Vector((0, r.y * 0.04, r.z * 0.1)), (r.x * 1.17, r.y * 1.17, r.z * 1.06))]
        u, v = (lambda p: (p.x - c.x) / r.x), (lambda p: (p.z - c.z) / r.z)
        band = lambda co: [(np.abs((co[:, 2] - c.z) / r.z - 0.3) < 0.07, acc), (np.abs(co[:, 0]) < r.x * 0.075, acc)]
        if style in ("full", "great"):
            shell.append(ball(c + Vector((0, -r.y * 0.1, -r.z * 0.42)), (r.x * 1.06, r.y * 1.1, r.z * 0.62)))
            slit = lambda p: p.y < c.y - r.y * 0.2 and abs(v(p) + 0.04) < 0.1 and abs(u(p)) < 0.78 and abs(u(p)) > 0.06
            holes = lambda co: [((co[:, 1] < c.y - r.y * 0.5) & (np.abs(np.abs((co[:, 0] - c.x) / r.x) - 0.3) < 0.16) & (np.abs(((co[:, 2] - c.z) / r.z + 0.5) * 7 % 1 - 0.5) < 0.17) & ((co[:, 2] - c.z) / r.z < -0.32), "#1a1620")]
            self.add("Dark", [ball(c + Vector((0, 0, r.z * 0.02)), (r.x * 1.07, r.y * 1.09, r.z * 0.98))], "#17131c", "Head", raw=True)
            self.add("Helmet", shell, col, "Head", 0.0058, 2, cut=lambda p: slit(p) or v(p) < -0.94, thick=0.008, paint=lambda co: band(co) + holes(co))
            if style == "full":
                P = [ball(c + Vector((0, r.y * (0.75 - 0.35 * i), r.z * (1.25 + 0.1 * math.sin(i)))), (r.x * 0.16, r.y * 0.36, r.z * 0.3)) for i in range(4)]
                self.add("Plume", P, acc, "Head", 0.0065, 2)
            return
        face = lambda p: p.y < c.y - r.y * 0.1 and v(p) < 0.24 and abs(u(p)) < 0.82
        self.add("Helmet", shell, col, "Head", 0.0062, 2, cut=lambda p: face(p) or v(p) < (-0.62 if p.y < c.y + r.y * 0.3 else -0.75), thick=0.008, paint=band)
        self.add("NoseGuard", [capsule(self.on_face(0, 0.3, r.y * 0.14), self.on_face(0, -0.16, r.y * 0.2), r.x * 0.1, r.x * 0.075, 0.6, Vector((0, 1, 0)))], acc, "Head", raw=True)
        if style == "horned":
            for s in (-1, 1):
                a = c + Vector((s * r.x * 1.05, 0, r.z * 0.48))
                pts = [a, a + Vector((s * 0.55, 0, 0.1)) * r.x, a + Vector((s * 0.95, -0.1, 0.55)) * r.x, a + Vector((s * 1.0, -0.2, 1.15)) * r.x]
                self.add("HelmetHorn", chain(pts, [r.x * 0.27, r.x * 0.23, r.x * 0.15, r.x * 0.02]), "#e3d6b4", "Head", 0.006, 1, paint=lambda co, a=a: [(np.linalg.norm(co - np.array(a), axis=1) < r.x * 0.32, acc)])
        elif style == "winged":
            for s in (-1, 1):
                a = c + Vector((s * r.x * 1.14, r.y * 0.1, r.z * 0.3))
                self.add("HelmetWing", [spike(a + Vector((0, 0.1 * i, 0.12 * i)) * r.x, a + Vector((s * 0.25, 0.75 + 0.1 * i, 0.5 + 0.35 * i)) * r.x, r.x * 0.16, 0.4, Vector((1, 0, 0))) for i in range(4)], "#f0ead8", "Head", 0.006, 1)

    # Skin or bones -----------------------------------------------------------------------------

    def build_body(self):
        J, t, col = self.J, self.t, self.d["skin"]
        if self.d.get("body") != "bones":
            P = self.torso()
            for n, _ in SIDES:
                P += self.limb(n, "arm") + self.fist(n)
                # Legs are bodies of their own; melted together they would stretch like a skirt.
                self.add("Leg", self.limb(n, "leg") + self.foot(n), col, "leg" + n, 0.0072, 5, floor=0.006)
            P.append(capsule(J["Neck"] - Vector((0, 0, 0.03)), J["Head"], 0.034 * t * self.g ** 0.6, 0.03 * t * self.g ** 0.6))
            self.add("Body", P, col, "auto", 0.0072, 5)
            return
        rib, zs = self.rib, self.zs
        P = chain([J["Hips"], J["Spine"], J["Spine1"], J["Neck"], J["Head"]], [0.019 * t] * 5)
        P += [ball(J["Hips"].lerp(J["Neck"], i / 9) + Vector((0, 0.012, 0)), 0.02 * t) for i in range(10)]
        for s in (-1, 1):
            P.append(ball((s * self.pelvis.x * 0.5, 0, self.zh + 0.004), (self.pelvis.x * 0.56, 0.036 * t, 0.045 * t)))
            for i in range(4):  # ribs
                z = zs - 0.03 - i * rib.z * 0.36
                k = 0.9 - 0.09 * abs(i - 1)
                arc = [Vector((s * rib.x * k * math.sin(a), rib.y * k * math.cos(a) * 1.05, z - 0.02 * a)) for a in (0.1, 0.8, 1.5, 2.2, 2.85)]
                P += chain(arc, [0.0085 * t] * 5)
            P.append(capsule((0, 0, zs), (s * self.sx, 0, zs - 0.004), 0.012 * t, 0.012 * t))
        P.append(capsule((0, -rib.y * 0.9, zs - 0.03), (0, -rib.y * 0.9, zs - rib.z * 1.05), 0.012 * t, 0.009 * t))
        for n, _ in SIDES:
            for a, b, r in (("Arm", "ForeArm", 0.013), ("ForeArm", "Hand", 0.011), ("UpLeg", "Leg", 0.017), ("Leg", "Foot", 0.014)):
                P += [capsule(J[n + a], J[n + b], r * t, r * t), ball(J[n + a], r * t * 1.65), ball(J[n + b], r * t * 1.45)]
            w, e = J[n + "Hand"], J[n + "HandEnd"]
            dv = (e - w).normalized()
            for y in (-1, 0, 1):
                P += chain([w, w + dv * 0.045 + Vector((0, y * 0.017, 0)), w + dv * 0.066 + Vector((0, y * 0.018, 0.004))], [0.01 * t, 0.0085 * t, 0.0075 * t])
            f, b = J[n + "Foot"], J[n + "ToeEnd"]
            for x in (-1, 0, 1):
                P.append(capsule(f - Vector((0, 0, 0.022)), Vector((b.x + x * 0.018, b.y, 0.012)), 0.013 * t, 0.009 * t))
        self.add("Bones", P, col, "auto", 0.0062, 2)

    # Rig ---------------------------------------------------------------------------------------

    def build_rig(self):
        J = self.J
        data = bpy.data.armatures.new("Armature")
        arm = bpy.data.objects.new("Armature", data)
        bpy.context.scene.collection.objects.link(arm)
        bpy.context.view_layer.objects.active = arm
        bpy.ops.object.mode_set(mode="EDIT")
        def bone(name, a, b, parent=None):
            e = data.edit_bones.new(name)
            e.head, e.tail = a, b
            e.roll = 0
            if parent:
                e.parent = data.edit_bones[parent]
        bone("Hips", J["Hips"], J["Spine"])
        bone("Spine", J["Spine"], J["Spine1"], "Hips")
        bone("Spine1", J["Spine1"], J["Neck"], "Spine")
        bone("Neck", J["Neck"], J["Head"], "Spine1")
        bone("Head", J["Head"], J["HeadTop"], "Neck")
        for n, _ in SIDES:
            bone(n + "Shoulder", J[n + "Shoulder"], J[n + "Arm"], "Spine1")
            for a, b, p in (("Arm", "ForeArm", "Shoulder"), ("ForeArm", "Hand", "Arm"), ("Hand", "HandEnd", "ForeArm"), ("UpLeg", "Leg", None), ("Leg", "Foot", "UpLeg"), ("Foot", "ToeBase", "Leg"), ("ToeBase", "ToeEnd", "Foot")):
                bone(n + a, J[n + a], J[n + b], n + p if p else "Hips")
        for name in FACE_BONES if self.face else ():
            p = Vector(self.face[name[4:]])
            bone(name, p, p + Vector((0, 0, self.hr3.z * 0.15)), "Head")
        for name, (parent, pts) in self.chains.items():
            for i, (a, b) in enumerate(zip(pts, pts[1:])):
                bone(f"{name}{i + 1}", a, b, f"{name}{i}" if i else parent)
        bpy.ops.object.mode_set(mode="OBJECT")
        for name, (parent, pts) in self.chains.items():
            for i in range(len(pts) - 1):
                data.bones[f"{name}{i + 1}"]["spring"] = name
        if self.face:
            data["face"] = {k: list(v) if hasattr(v, "__len__") else v for k, v in self.face.items()}
        self.arm = arm
        return arm

    def skin(self, obj, co, bind):
        J, n = self.J, len(co)
        W = {}
        def dist(a, b):
            a, b = np.array(a), np.array(b)
            w = np.clip(((co - a) @ (b - a)) / max(1e-9, (b - a) @ (b - a)), 0, 1)
            return np.linalg.norm(co - (a + w[:, None] * (b - a)), axis=1)
        x, z = co[:, 0], co[:, 2]
        if callable(bind):
            W = bind(co)
        elif isinstance(bind, dict):
            W = bind
        elif isinstance(bind, tuple):
            name = bind[1]
            parent, pts = self.chains[name]
            d = np.stack([dist(a, b) for a, b in zip(pts, pts[1:])], 1)
            w = 1 / np.maximum(d, 0.004) ** 3
            if name == "Cape":  # follow by height, so both edges move alike
                mids = np.array([(a.z + b.z) / 2 for a, b in zip(pts, pts[1:])])
                w = np.exp(-(((z[:, None] - mids) / (abs(mids[0] - mids[1]) * 0.62)) ** 2))
                hold = smooth01(1 - (pts[0].z - z) / 0.07)[:, None]
                W[parent] = hold[:, 0]
                w = w / w.sum(1, keepdims=True) * (1 - hold)
            for i in range(len(pts) - 1):
                W[f"{name}{i + 1}"] = w[:, i]
        elif bind == "skirt":
            top = self.zh + 0.02
            leg = smooth01((top - z) / 0.12) * 0.86
            left = smooth01(x / (self.hx * 1.5) * 0.5 + 0.5)
            low = smooth01((J["LeftLeg"].z + 0.03 - z) / 0.08) * 0.75
            W["Hips"] = 1 - leg
            for nme, part in (("Left", left), ("Right", 1 - left)):
                W[nme + "UpLeg"] = leg * part * (1 - low)
                W[nme + "Leg"] = leg * part * low
        elif bind in ("auto", "torso", "collar") or bind.startswith(("pauldron", "leg")):
            segs = [("Hips", J["Hips"] + Vector((0, 0, -0.02)), J["Spine"], 1.5), ("Spine", J["Spine"], J["Spine1"], 1.5), ("Spine1", J["Spine1"], J["Neck"], 1.9)]
            if bind in ("auto",):
                segs.append(("Neck", J["Neck"], J["Head"], 0.8))
                for nme, s in SIDES:
                    for a, b, k in (("Arm", "ForeArm", 1.0), ("ForeArm", "Hand", 0.9), ("Hand", "HandEnd", 0.95), ("UpLeg", "Leg", 1.25), ("Leg", "Foot", 1.0), ("Foot", "ToeBase", 0.9), ("ToeBase", "ToeEnd", 0.8)):
                        segs.append((nme + a, J[nme + a], J[nme + b], k))
                    segs.append((nme + "Shoulder", J[nme + "Shoulder"], J[nme + "Arm"], 0.9))
            if bind.startswith("leg"):
                nme = bind[3:]
                segs = [("Hips", J["Hips"] + Vector((0, 0, -0.01)), J["Spine"], 1.1)]
                segs += [(nme + a, J[nme + a], J[nme + b], k) for a, b, k in (("UpLeg", "Leg", 1.25), ("Leg", "Foot", 1.0), ("Foot", "ToeBase", 0.9), ("ToeBase", "ToeEnd", 0.8))]
            if bind.startswith("pauldron"):
                nme = bind[8:]
                W[nme + "Shoulder"], W[nme + "Arm"] = np.full(n, 0.55), np.full(n, 0.45)
                segs = []
            for name, a, b, k in segs:
                w = (k / np.maximum(dist(a, b), 0.006)) ** 5
                if name.startswith(("Left", "Right")) and not bind.startswith("leg"):
                    s = 1 if name.startswith("Left") else -1
                    w = w * smooth01(x * s / (self.hx * 0.5) * 0.5 + 0.5)
                W[name] = w
        else:
            W[bind] = np.ones(n)
        names = list(W)
        w = np.stack([W[k] for k in names], 1)
        w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
        w[w < 0.03] = 0
        w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
        self.write_weights(obj, names, w)

    def write_weights(self, obj, names, w):
        groups = [obj.vertex_groups.new(name=k) for k in names]
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        layer = bm.verts.layers.deform.verify()
        for v, row in zip(bm.verts, w.tolist()):
            dv = v[layer]
            for g, val in zip(groups, row):
                if val > 0:
                    dv[g.index] = val
        bm.to_mesh(obj.data)
        bm.free()
        obj.parent = self.arm
        m = obj.modifiers.new("Armature", "ARMATURE")
        m.object = self.arm

    def build(self):
        worn = {o["type"]: o for o in self.d.get("outfit", []) if o["type"] != "custom"}
        own = [o for o in self.d.get("outfit", []) if o["type"] == "custom"]
        wraps = [p for o in own for p in o["parts"] if p["shape"] == "cover" and (p.get("on") or o.get("on")) == "body"]
        self.build_body()
        self.build_head()
        helm = worn.get("helmet")
        covered = "all" if (helm and helm.get("style") in ("full", "great")) or "hood" in worn else "top" if helm or "wizard-hat" in worn else None
        if any(o.get("hidesHair") for o in own):
            covered = "all"
        self.build_hair(covered)
        if self.d.get("body") != "bones":  # nobody is ever drawn undressed
            if not worn.keys() & {"pants", "shorts", "skirt", "robe", "loincloth"} and not any(p.get("from", 0) <= 0.05 and not p.get("open") for p in wraps):
                self.garment({"type": "shorts", "color": "#6b5a48"})
                self.cloth = None
            if self.gender == "feminine" and not worn.keys() & {"shirt", "tunic", "robe", "chestplate", "chainmail", "leather-armor"} and not any(p.get("from", 0) <= 0.5 and p.get("to", 1) >= 0.85 and not p.get("open") for p in wraps):
                hi, lo = self.zs - self.rib.z * 0.2, self.zs - self.rib.z * 1.25
                self.add("Wrap", self.torso(0.007), "#cfc4ac", "torso", 0.0075, 4, cut=lambda p: not lo < p.z < hi, thick=0.004)
        late = ("custom", "cape", "belt", "sash", "bandolier", "necklace", "apron", "backpack", "quiver")
        for o in sorted(self.d.get("outfit", []), key=lambda o: o["type"] in late):
            self.garment(o)
        self.cloth = None
        self.slim_under_cloth(worn)
        self.leave_out_covered(own)
        self.build_rig()
        for obj, co, bind in self.parts:
            self.skin(obj, co, bind)
        self.arm.scale = (self.d.get("height", 1),) * 3
        self.objects = [self.arm] + [p[0] for p in self.parts]
        bpy.context.view_layer.update()
        return self.objects


def blend(a, b, t):
    return "#" + "".join(f"{round(int(a[i:i + 2], 16) * (1 - t) + int(b[i:i + 2], 16) * t):02x}" for i in (1, 3, 5))
