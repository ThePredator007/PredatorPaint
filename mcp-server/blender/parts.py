"""Things put together from simple shapes: the language in which own clothes, gear and items are written.

Coordinates are always [right, forward, up]. On arms and legs "right" means outwards, so that one
description fits both sides. What 1 means is decided by the caller (Area): the half width of a body
part, or a centimeter for items.
"""
import math

import bmesh
import numpy as np
from mathutils import Matrix, Vector

SHAPES = ("box", "cylinder", "ball", "dome", "pill", "ring", "tube", "plate", "cover")
COVERS = ("head", "body", "arm", "leg", "hand", "foot")  # what a cover can wrap
AREAS = ("head", "neck", "chest", "belly", "hips", "shoulder", "upper-arm", "forearm", "hand", "thigh", "shin", "foot", "body", "arm", "leg")
PLANES = {"side": ((0, 1, 0), (0, 0, 1), (1, 0, 0)), "front": ((1, 0, 0), (0, 0, 1), (0, 1, 0)), "top": ((1, 0, 0), (0, 1, 0), (0, 0, 1))}


class Area:
    """A place to build on: its middle, the directions right, forward and up, and how long 1 is along each."""

    def __init__(self, middle, right, forward, up, unit):
        self.middle = Vector(middle)
        self.axes = Matrix((Vector(right).normalized(), Vector(forward).normalized(), Vector(up).normalized())).transposed()
        self.unit = Vector(unit)

    def world(self, v):
        return self.middle + self.axes @ v

    def local(self, p):
        q = self.axes.transposed() @ (Vector(p) - self.middle)
        return Vector((q.x / self.unit.x, q.y / self.unit.y, q.z / self.unit.z))


def turned(deg):
    """[lean forward, turn left, tilt right] in degrees, as in key poses."""
    f, l, r = (math.radians(x) for x in deg or (0, 0, 0))
    return Matrix.Rotation(l, 3, "Z") @ Matrix.Rotation(-f, 3, "X") @ Matrix.Rotation(r, 3, "Y")


def rings(levels, sides):
    """Closed body from (height, half width, half depth)."""
    verts = [Vector((rx * k * math.cos(a), ry * k * math.sin(a), z)) for z, rx, ry in levels for k in ((1.4142 if sides == 4 else 1),)
             for a in (2 * math.pi * (s + (0.5 if sides in (4, 6, 8) else 0)) / sides for s in range(sides))]
    faces = [[k * sides + s, k * sides + (s + 1) % sides, (k + 1) * sides + (s + 1) % sides, (k + 1) * sides + s] for k in range(len(levels) - 1) for s in range(sides)]
    faces += [list(range(sides))[::-1], [(len(levels) - 1) * sides + s for s in range(sides)]]
    return verts, faces


def soften(verts, faces, amount):
    """Cuts the sharp edges off, so that they catch light."""
    if amount <= 0:
        return verts, faces
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(40)]
    if sharp:
        bmesh.ops.bevel(bm, geom=sharp, offset=amount, segments=2, profile=0.6, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    out = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return out


def body_of(p, unit, bevel=0.0):
    """Points of one shape around its own middle, already as large as in the end."""
    kind, size = p["shape"], Vector(p.get("size", (1, 1, 1)))
    turn = turned(p.get("rotate"))
    # A turned shape is stretched along its own axes, so that it never gets skewed.
    grow = [math.sqrt(sum((turn[k][i] * unit[k]) ** 2 for k in range(3))) for i in range(3)]
    half = Vector([size[i] * grow[i] / 2 for i in range(3)])
    small = min(half)
    top = p.get("taper", 1)
    top = Vector(top if hasattr(top, "__len__") else (top, top))
    top = [max(0.02, x) for x in top]
    sides = int(p.get("sides", 20))
    round_edge = p.get("bevel", bevel) * small
    if kind == "box":
        verts = [Vector((x * half.x * (top[0] if z > 0 else 1), y * half.y * (top[1] if z > 0 else 1), z * half.z)) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
        verts, faces = soften(verts, [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]], round_edge)
    elif kind == "cylinder":
        verts, faces = rings([(-half.z, half.x, half.y), (half.z, half.x * top[0], half.y * top[1])], sides)
        verts, faces = soften(verts, faces, round_edge * min(1, *(x if x > 0.2 else 0 for x in top)))
    elif kind in ("ball", "dome"):
        first = 0 if kind == "dome" else -math.pi / 2
        steps = 7 if kind == "dome" else 12
        levels = [first + (math.pi / 2 - first) * i / steps for i in range(steps + 1)]
        tall, base = (2, half.z) if kind == "dome" else (1, 0)
        verts, faces = rings([(math.sin(a) * half.z * tall - base, max(0.01, math.cos(a)) * half.x, max(0.01, math.cos(a)) * half.y) for a in levels], sides)
    elif kind == "pill":
        r = min(half.x, half.y, half.z)
        ends = [math.pi / 2 * i / 5 for i in range(6)]
        levels = [(-half.z + r - r * math.sin(a), max(0.02, math.cos(a))) for a in ends[::-1]] + [(half.z - r + r * math.sin(a), max(0.02, math.cos(a))) for a in ends]
        verts, faces = rings([(z, half.x * k, half.y * k) for z, k in levels], sides)
    elif kind == "ring":
        wide = p.get("thickness", 0.2) * (unit.x + unit.y) / 4
        n, k = max(sides, 24), 8
        verts, faces = [], []
        for i in range(n):
            a = 2 * math.pi * i / n
            for j in range(k):
                b = 2 * math.pi * j / k
                w = wide * math.cos(b)
                verts.append(Vector(((half.x - wide + w) * math.cos(a), (half.y - wide + w) * math.sin(a), half.z * math.sin(b))))
        faces = [[i * k + j, (i + 1) % n * k + j, (i + 1) % n * k + (j + 1) % k, i * k + (j + 1) % k] for i in range(n) for j in range(k)]
    elif kind == "plate":
        a, b, c = (Vector(v) for v in PLANES[p.get("plane", "side")])
        pts = [Vector([x * g for x, g in zip(a * q[0] + b * q[1], unit)]) for q in p["points"]]
        thick = p.get("thickness", 0.2) * abs(c.dot(unit)) / 2
        verts = [q - c * thick for q in pts] + [q + c * thick for q in pts]
        n = len(pts)
        faces = [list(range(n))[::-1], list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
        verts, faces = soften(verts, faces, p.get("bevel", bevel) * thick)
    elif kind == "tube":
        pts = [Vector([x * g for x, g in zip(q, unit)]) for q in p["points"]]
        radius = p.get("radius", 0.1)
        rad = [r * (unit.x + unit.y) / 2 for r in (radius if hasattr(radius, "__len__") else [radius] * len(pts))]
        if p.get("smooth", True) and len(pts) > 2:
            pts, rad = curve(pts, rad)
        verts, faces = bar(pts, rad, min(sides, 12))
    else:
        raise ValueError(f"Unknown shape {kind}. Use one of: {', '.join(SHAPES)}")
    return [turn @ v for v in verts], faces


def curve(pts, rad, steps=6):
    out, thick = [], []
    ends = [pts[0] * 2 - pts[1], *pts, pts[-1] * 2 - pts[-2]]
    for i in range(len(pts) - 1):
        a, b, c, d = ends[i:i + 4]
        for k in range(steps):
            u = k / steps
            out.append(0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3))
            thick.append(rad[i] + (rad[i + 1] - rad[i]) * u)
    return [*out, pts[-1]], [*thick, rad[-1]]


def bar(pts, rad, sides):
    """Round bar; its cross section is carried along, so it never twists."""
    verts, n, side = [], len(pts), None
    for i, q in enumerate(pts):
        d = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
        d = d.normalized() if d.length > 1e-9 else Vector((0, 0, 1))
        side = side if side is not None else (Vector((1, 0, 0)) if abs(d.x) < 0.8 else Vector((0, 1, 0)))
        side = (side - d * side.dot(d)).normalized()
        up = d.cross(side)
        verts += [q + (side * math.cos(2 * math.pi * s / sides) + up * math.sin(2 * math.pi * s / sides)) * rad[i] for s in range(sides)]
    faces = [[k * sides + s, k * sides + (s + 1) % sides, (k + 1) * sides + (s + 1) % sides, (k + 1) * sides + s] for k in range(n - 1) for s in range(sides)]
    return verts, faces + [list(range(sides))[::-1], [(n - 1) * sides + s for s in range(sides)]]


def build(p, area, bevel=0.12):
    """All bodies of one part, with copies and mirror image, as [(points in the world, faces)]."""
    verts, faces = body_of(p, area.unit, bevel)
    at = Vector([x * u for x, u in zip(p.get("at", (0, 0, 0)), area.unit)])
    verts = [v + at for v in verts]
    copies = p.get("copies") or {}
    n = int(copies.get("count", 1))
    step = Vector([x * u for x, u in zip(copies.get("step", (0, 0, 0)), area.unit)])
    axis = {"right": "X", "forward": "Y", "up": "Z"}.get(copies.get("around"))
    angle = math.radians(copies.get("angle", 360 / max(1, n)))
    out = []
    for i in range(n):
        turn = Matrix.Rotation(angle * i, 3, axis) if axis else Matrix.Identity(3)
        out.append([turn @ v + step * i for v in verts])
    if p.get("mirror"):
        out += [[Vector((-v.x, v.y, v.z)) for v in vs] for vs in out]
    return [([area.world(v) for v in vs], faces) for vs in out]


def holes(openings, area):
    """Test for points that fall into one of the openings."""
    tests = []
    for o in openings or []:
        at, half = Vector(o.get("at", (0, 0, 0))), Vector(o.get("size", (1, 1, 1))) / 2
        tests.append((at, half, o.get("shape", "box") == "ball"))

    def inside(p):
        q = area.local(p)
        for at, half, round_ in tests:
            d = [abs(q[i] - at[i]) / max(1e-6, half[i]) for i in range(3)]
            if (sum(x * x for x in d) < 1) if round_ else max(d) < 1:
                return True
        return False
    return inside


def outward(verts, faces):
    """Faces looking outwards, whatever mirroring did to them, and without points used twice."""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        try:
            bm.faces.new([vs[i] for i in f])
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.index_update()
    out = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return out


def width(bodies):
    pts = np.array([v for verts, _ in bodies for v in verts])
    return float((pts.max(0) - pts.min(0)).max())
