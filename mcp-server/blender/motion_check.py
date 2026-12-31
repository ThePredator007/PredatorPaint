"""Looks at every frame of a clip the way an animator would and says what is wrong, where, and how to fix it.

Everything is measured on the posed 3D character, so it works for built-in motions, written key
poses, animation files and creatures. Sizes are fractions of the character's height.
"""
import math
import re

import bpy
import numpy as np
from mathutils import Matrix, Vector

CELL = 0.024  # detail of the simplified body used for touching tests
SOFT = {"shoot", "cast", "channel", "drink", "interact", "block", "throw", "hurt", "breath", "roar", "eat"}  # nothing swings at their hit frame
BALL = np.array([(x, y, z) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if x or y or z], np.float32)
BALL /= np.linalg.norm(BALL, axis=1)[:, None]
LIMITS = {"weapon": 0.03, "arm": 0.06, "leg": 0.03, "cape": 0.03}


def winding(points, tris):
    """How often a surface encloses each point: about 1 inside, 0 outside. Copes with small holes."""
    out = np.zeros(len(points), np.float32)
    for k in range(0, len(points), 64):
        # Written out per axis: many times faster than summing over a third dimension.
        q = points[k:k + 64].T[:, :, None]
        (ax, bx, cx), (ay, by, cy), (az, bz, cz) = (tris[:, :, d].T[:, None] - q[d] for d in range(3))
        la, lb, lc = (np.sqrt(x * x + y * y + z * z) for x, y, z in ((ax, ay, az), (bx, by, bz), (cx, cy, cz)))
        num = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)
        den = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb
        out[k:k + 64] = np.arctan2(num, den).sum(1) / (2 * math.pi)
    return out


class Shape:
    """A light copy of the character: few points, each tied to a part of the body."""

    def __init__(self, rig, part_of, size):
        self.meshes = rig.meshes
        arm = rig.arm
        rig.pivot.matrix_world = Matrix()
        if arm:
            arm.data.pose_position = "REST"
        bpy.context.view_layer.update()
        names, codes = ["none"], {}
        def code(bone):
            part = part_of(bone)
            if part not in codes:
                codes[part] = len(names)
                names.append(part)
            return codes[part]
        co, tri, group, self.counts = [], [], [], []
        base = 0
        dg = bpy.context.evaluated_depsgraph_get()
        for o in self.meshes:
            me = o.evaluated_get(dg).to_mesh()
            n = len(me.vertices)
            co.append(self.points(o, me))
            me.calc_loop_triangles()
            t = np.empty(len(me.loop_triangles) * 3, np.int32)
            me.loop_triangles.foreach_get("vertices", t)
            tri.append(t.reshape(-1, 3) + base)
            groups = {g.index: code(g.name) if arm and g.name in arm.data.bones else 0 for g in o.vertex_groups}
            fixed = code(o.parent_bone) if o.parent_type == "BONE" else 0
            g = np.full(n, fixed, np.int32)
            if groups:
                for i, v in enumerate(me.vertices):
                    best = max(v.groups, key=lambda x: x.weight, default=None)
                    if best:
                        g[i] = groups.get(best.group, 0)
            group.append(g)
            self.counts.append(n)
            base += n
            o.evaluated_get(dg).to_mesh_clear()
        if arm:
            arm.data.pose_position = "POSE"
        co, tri, group = np.concatenate(co), np.concatenate(tri), np.concatenate(group)
        cell = np.floor(co / (size * CELL)).astype(np.int64) + 4096
        key = ((cell[:, 0] * 8192 + cell[:, 1]) * 8192 + cell[:, 2]) * 64 + group
        _, self.pick, back = np.unique(key, return_index=True, return_inverse=True)
        back = back.ravel()
        tri = back[tri]
        tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
        self.tri, self.rest = tri, co[self.pick]
        self.part = np.array(names, object)[group[self.pick]]
        self.tri_part = self.part[tri[:, 0]]

    @staticmethod
    def points(o, me):
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        mw = np.array(o.matrix_world, np.float32)
        return co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]

    def posed(self):
        dg = bpy.context.evaluated_depsgraph_get()
        out = []
        for o in self.meshes:
            ev = o.evaluated_get(dg)
            out.append(self.points(ev, ev.to_mesh()))
            ev.to_mesh_clear()
        return np.concatenate(out)[self.pick]


def item_points(item, size):
    """Points along an item, close enough together to notice a leg between them."""
    me = item.obj.data
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    pts = [co]
    step = size * 0.03 / max(1e-6, item.size)
    for e in me.edges:
        a, b = co[e.vertices[0]], co[e.vertices[1]]
        n = int(np.linalg.norm(b - a) / step)
        if n:
            pts.append(a + (b - a) * (np.arange(1, n + 1) / (n + 1))[:, None])
    co = np.concatenate(pts)
    _, keep = np.unique(np.floor(co / step).astype(np.int64), axis=0, return_index=True)
    return co[keep]


def spans(frames):
    """[3, 4, 5, 8] -> '3-5, 8'"""
    out = []
    for f in frames:
        if out and out[-1][1] == f - 1:
            out[-1][1] = f
        else:
            out.append([f, f])
    return ", ".join(str(a) if a == b else f"{a}-{b}" for a, b in out)


class Checker:
    def __init__(self, clips, items, front, unit):
        self.clips, self.front, self.unit = clips, front.normalized(), unit
        self.up = Vector((0, 0, 1))
        self.right = self.front.cross(self.up)
        self.items = [i for i in items if i.slot != "back"]
        self.shapes = {}
        self.found = []

    # What belongs to what ------------------------------------------------------------------------

    def setup(self, c):
        rig = c.rig
        if id(rig) in self.shapes:
            return self.shapes[id(rig)]
        b, creature = rig.bones, rig.creature
        machine = bool(creature) and creature.s["plan"] == "machine"
        marks = {}
        limbs = {}  # bone -> part of the body
        if creature:
            size = max(float(x) for x in (np.array(rig.body.top), rig.body.leg * 0.6))
            for l in rig.body.legs:
                for i in (1, 2, 3, 4):
                    limbs[f"{l['name']}_{i}"] = "leg " + l["name"]
            limbs.update({n: "loose" for n in rig.arm.data.bones.keys() if n.startswith("Wing")})
            joints = [n for n in rig.arm.data.bones.keys() if re.fullmatch(r"Hips|Head|Jaw|Tail\d+|Claw[RL]\d|.*_[234]|Wing[RL](2|F1)|Seg\d+", n)]
            feet = {l["name"]: [f"{l['name']}_4"] for l in rig.body.legs}
            if machine:  # what turns on its joint is watched at its far end; wheels and rotors only at their middle
                marks = rig.body.marks()
                joints = list(marks)
        else:
            size = c.height * c.scale
            names = {k: v for k, v in (rig.body.names if rig.body else b).items() if v}
            loose = {n for chain in getattr(rig.body, "springs", {}).values() for n in chain}
            tags = {"hips": "torso", "neck": "torso", "head": "head"}
            for s in ("right", "left"):
                tags.update({s + "Shoulder": "torso", s + "Arm": s + " upper arm", s + "ForeArm": s + " forearm", s + "Hand": s + " forearm",
                             s + "UpLeg": s + " thigh", s + "Leg": s + " shin", s + "Foot": s + " shin"})
            by_bone = {names[k]: t for k, t in tags.items() if k in names}
            if rig.arm:
                for bone in rig.arm.data.bones:
                    line = [bone.name] + [p.name for p in bone.parent_recursive]
                    if bone.name in loose:
                        limbs[bone.name] = "cape" if re.fullmatch(r"Cape([2-9]|\d\d)", bone.name) else "loose"
                    else:
                        limbs[bone.name] = next((by_bone[n] for n in line if n in by_bone), "none")
            keys = [k for k in ("hips", "head", "rightHand", "leftHand", "rightForeArm", "leftForeArm", "rightLeg", "leftLeg", "rightFoot", "leftFoot") if k in names]
            joints = [names[k] for k in keys]
            feet = {s + " foot": [names[s + "Foot"]] for s in ("right", "left") if s + "Foot" in names}
        info = dict(shape=Shape(rig, lambda n: limbs.get(n, "none"), size), size=size, joints=joints, feet=feet, creature=creature, machine=machine, marks=marks)
        # Where each foot touches the floor when standing: heel and ball, held by the foot bone.
        rest = lambda n: rig.arm.matrix_world @ rig.arm.data.bones[n].matrix_local
        info["soles"] = {}
        if rig.arm:
            shape = info["shape"]
            floor = float(shape.rest[:, 2].min())
            for label, (bone,) in feet.items():
                p = rest(bone).translation
                bones = rig.arm.data.bones
                toe = next((t.name for t in bones[bone].children), None)
                ball = rest(toe).translation if toe else rig.arm.matrix_world @ bones[bone].tail_local
                pts = [Vector((q.x, q.y, floor)) for q in (p, ball)]
                info["soles"][label] = (bone, [rest(bone).inverted() @ q for q in pts])
        self.shapes[id(rig)] = info
        return info

    def add(self, c, kind, frames, amount, limit, text, fix):
        """frames: numbers from 0. amount and limit: share of the height."""
        frames = sorted(set(frames))
        last = c.count if c.loop else max(1, c.count - 1)
        self.found.append(dict(
            clip=c.name, kind=kind, level="fix" if amount >= limit * 1.8 else "hint", frames=[f + 1 for f in frames],
            px=round(amount * self.size / self.unit, 1),
            text=f"frame {spans([f + 1 for f in frames])} (at {round(frames[0] / last, 2)}{'-' + str(round(frames[-1] / last, 2)) if len(frames) > 1 else ''}): {text}", fix=fix, weight=amount / limit))

    def way(self, v, side=None):
        """Plain words for a direction, seen from the character."""
        r, f, u = v.dot(self.right), v.dot(self.front), v.dot(self.up)
        k = max((abs(r), 0), (abs(f), 1), (abs(u), 2))[1]
        if k == 0:
            if side:
                return "outward (x up)" if (r > 0) == (side == "right") else "to the other side (x down)"
            return "to its right" if r > 0 else "to its left"
        return (("forward (y up)" if f > 0 else "back (y down)") if k == 1 else ("up (z up)" if u > 0 else "down (z down)"))

    # One clip --------------------------------------------------------------------------------------

    def look(self, c, face):
        info = self.setup(c)
        shape, size = info["shape"], info["size"]
        self.size = size
        n = c.count
        arm = c.rig.arm
        J, soles, low, touching, tips, item_low = [], {k: [] for k in info["soles"]}, [], {}, {}, {}
        loose_pts = {id(i): item_points(i, size) for i in self.items}
        pairs = self.pairs(c, shape) if not info["creature"] else []
        for i in range(n):
            c.pose(i, face)  # facing -Y or wherever the front is does not matter: distances only
            co = shape.posed()
            solid = co[~np.isin(shape.part, ("loose", "cape"))]
            low.append(float((solid if len(solid) else co)[:, 2].min()))
            if arm:
                mw = arm.matrix_world
                J.append([mw @ (arm.pose.bones[b].matrix @ info["marks"][b] if info["marks"] else arm.pose.bones[b].head) for b in info["joints"]])
                for k, (bone, pts) in info["soles"].items():
                    m = mw @ arm.pose.bones[bone].matrix
                    soles[k].append([m @ p for p in pts])
            hit_tests = [(name, limit, side, co[pick], body, words) for name, limit, side, pick, body, words in pairs]
            for it in self.items:
                it.follow(c)
                mw = np.array(it.obj.matrix_world, np.float32)
                pts = loose_pts[id(it)] @ mw[:3, :3].T + mw[:3, 3]
                hand = arm.matrix_world @ arm.pose.bones[it.bone].head
                far = pts[np.argmax(((pts - np.array(hand)) ** 2).sum(1))]
                tips.setdefault(it.name, []).append(Vector(far))
                item_low.setdefault(it.name, []).append(float(pts[:, 2].min()))
                side = "right" if it.slot == "main-hand" else "left"
                other = "left" if side == "right" else "right"
                body = {"head": ["head"], "torso": ["torso"], "legs": ["right thigh", "left thigh", "right shin", "left shin"]}
                if side == "right" and not (c.motion and self.two_hands(c, i)):
                    body[f"{other} arm"] = [other + " upper arm", other + " forearm"]
                for words, parts in body.items():
                    hit_tests.append((it.name, "weapon", side, pts, parts, words))
            for name, limit, side, pts, parts, words in hit_tests:
                pick = np.isin(shape.tri_part, parts)
                if not pick.any() or not len(pts):
                    continue
                own = co[np.isin(shape.part, parts)]
                reach = size * 0.02
                near = ((pts > own.min(0) - reach) & (pts < own.max(0) + reach)).all(1)
                if not near.any():
                    continue
                pts = pts[near]
                pts = pts[np.linspace(0, len(pts) - 1, min(len(pts), 60)).astype(int)]
                inside = pts[winding(pts, co[shape.tri[pick]]) > 0.6]
                if not len(inside):
                    continue
                depth, away = self.depth(inside, co[shape.tri[pick]], LIMITS[limit] * size)
                if limit == "weapon":  # a thin blade is also wrong when a long piece of it is inside, even near the surface
                    piece = float(np.linalg.norm(inside.max(0) - inside.min(0))) / size
                    depth = max(depth, 0 if piece < 0.13 else size * piece * 0.24)
                if not depth:
                    continue
                away = Matrix.Rotation(-math.radians(face), 3, "Z") @ away
                touching.setdefault((name, limit, side, words), []).append((i, depth / size, away))
        self.report_touching(c, touching)
        self.report_floor(c, low, item_low, info)
        if J:
            self.report_motion(c, J, info, tips)
            c.speed = self.report_feet(c, soles, J, info, face)
        if c.motion and self.items and not info["creature"]:
            self.report_grip(c, face)

    @staticmethod
    def depth(inside, tris, limit):
        """How deep points lie under the outer surface, 0 if less than the limit, and the shortest way out.

        Clothes and armor leave surfaces inside the body, so the nearest surface says nothing. A point
        is deep when a whole ball around it is inside too."""
        pts = inside[np.linspace(0, len(inside) - 1, min(len(inside), 8)).astype(int)]
        best, way = 0, None
        for r in (1, 1.5, 2, 3):
            probe = (pts[:, None] + BALL[None] * limit * r).reshape(-1, 3).astype(np.float32)
            w = winding(probe, tris).reshape(len(pts), -1)
            k = int(w.min(1).argmax())
            free = BALL[w[k] < 0.5]
            if len(free):
                way = Vector(free.mean(0))
            deep = w.min(1) > 0.5
            if not deep.any():
                break
            best, pts = limit * r * 1.05, pts[deep]
        return best, way or Vector((0, 0, 1))

    def two_hands(self, c, i):
        return self.pose_at(c, i).get("twoHands", [0])[0] > 0.5

    @staticmethod
    def pose_at(c, i):
        return c.motion.at(c.time(i))

    def pairs(self, c, shape):
        has = set(shape.part)
        out = []
        for s, o in (("right", "left"), ("left", "right")):
            pick = np.flatnonzero(shape.part == s + " forearm")
            for words, parts in (("head", ["head"]), ("torso", ["torso"]), ("legs", ["right thigh", "left thigh"])):
                out.append((s + " hand", "arm", s, pick, parts, words))
        out.append(("right leg", "leg", "right", np.flatnonzero(shape.part == "right shin"), ["left thigh", "left shin"], "left leg"))
        if "cape" in has:
            out.append(("cape", "cape", None, np.flatnonzero(shape.part == "cape"), ["torso", "right thigh", "left thigh", "right shin", "left shin"], "body"))
        return out

    # Reports ---------------------------------------------------------------------------------------

    def report_touching(self, c, touching):
        for (name, limit, side, words), hits in touching.items():
            worst = max(hits, key=lambda h: h[1])
            text = f"{name} goes through the {words}, deepest on frame {worst[0] + 1}"
            way = self.way(worst[2], side)
            if limit == "weapon":
                fix = f"Near there move {side}Hand {way}, or point {side}Weapon away from the {words}."
            elif limit == "arm":
                fix = f"Move {side}Hand {way}, or raise {side}Elbow x so the elbow stays out."
            elif limit == "leg":
                fix = "Move the feet apart: raise x of rightFoot and leftFoot."
            else:
                fix = "Lean chest less far back or make the turn slower; short capes clear the legs more easily."
            self.add(c, "through", [h[0] for h in hits], worst[1], LIMITS[limit], text, fix)

    def report_floor(self, c, low, item_low, info):
        size = self.size
        sunk = [i for i, z in enumerate(low) if z < (-0.06 if info["creature"] else -0.035) * size]
        if sunk:
            deep = -min(low) / size
            fix = "Set grounded: 1 on those keys, or raise body z." if not info["creature"] else "Raise body z on those keys."
            self.add(c, "floor", sunk, deep, 0.06 if info["creature"] else 0.035, f"the body sinks {deep * 100:.0f}% of its height into the floor", fix)
        for name, zs in item_low.items():
            sunk = [i for i, z in enumerate(zs) if z < -0.03 * size]
            if sunk:
                deep = -min(zs) / size
                side = next("right" if i.slot == "main-hand" else "left" for i in self.items if i.name == name)
                self.add(c, "floor", sunk, deep, 0.05, f"{name} goes through the floor", f"Raise {side}Hand z or point {side}Weapon higher (z up).")
        flies = info["creature"] and (not info["feet"] or c.name in ("fly", "hover") or min(low) > 0.1 * size)
        if min(low) > 0.03 * size and not flies:
            self.add(c, "floor", range(c.count), min(low) / size, 0.03, "the character never touches the floor", "Lower body z, or lower z of the feet.")

    def report_motion(self, c, J, info, tips):
        size, n, names = self.size, c.count, info["joints"]
        if n < 2:
            return
        if c.motion and c.motion.kind == "passage":  # nearly still or rushing, both are right between two clips
            return
        P = np.array([[list(p) for p in f] for f in J]) / size
        moved = float(np.linalg.norm(P - P[:1], axis=2).max())
        if moved < 0.008:
            self.add(c, "still", range(n), 0.03, 0.02, "almost nothing moves, the clip looks like a still picture", "Make the keys differ more, or raise exaggerate.")
            return
        steps = np.linalg.norm(np.diff(P, axis=0), axis=2)  # frame, joint
        plain = lambda k: re.sub(r"^mixamorig:?|_", " ", names[k]).strip()
        if c.loop and n > 3:
            gap = np.linalg.norm(P[0] - P[-1], axis=1)
            k = int(gap.argmax())
            usual = steps.max() * 0.65 if info["machine"] else steps[:, k].max()  # legs take turns: what one does over the seam, another does in the middle
            if gap[k] > 0.06 and gap[k] > usual * 1.7:
                self.add(c, "loop", [n - 1, 0], float(gap[k]), 0.06, f"the loop jumps when it starts again, most at {plain(k)}",
                         "Loops continue from the last key to the first by themselves: leave out a key at 1 and place the last one earlier." if c.motion else "Choose a clip made to loop, or set loop: false.")
        for i in range(n - 1):  # one jump with stillness around it
            k = int(steps[i].argmax())
            around = max(steps[i - 1, k] if i else 0, steps[i + 1, k] if i + 2 < n else 0)
            edge = c.loop and i in (0, n - 2)
            strike = c.motion and c.motion.kind in ("hurt", "dash") or any(abs(i + 0.5 - h) < 2 for h in c.hits)  # hits are meant to snap
            if steps[i, k] > 0.5 and around < steps[i, k] * 0.12 and not edge and not strike:
                self.add(c, "jump", [i, i + 1], float(steps[i, k]), 0.28, f"{plain(k)} jumps in a single frame", "Move the two keys further apart in time, or add frames.")
        rolling = c.motion and any(abs(self.pose_at(c, i).get("spin", [0])[0]) > 60 for i in range(n))
        if n > 5 and not rolling:
            d = np.diff(P, axis=0)
            for k in range(P.shape[1]):
                shaky = [i for i in range(n - 3) if min(steps[i:i + 3, k]) > (0.1 if info["creature"] else 0.07) and all((d[a, k] @ d[a + 1, k]) < -0.6 * steps[a, k] * steps[a + 1, k] for a in (i, i + 1))]
                if shaky:
                    self.add(c, "shake", sorted({j + 1 for i in shaky for j in range(3)}), float(steps[shaky[0]:shaky[0] + 3, k].min()), 0.05, f"{plain(k)} shakes back and forth every frame", "Spread the keys, or use more frames for this motion.")
                    break
        if not info["creature"] and not rolling:
            self.report_bends(c, J, names)
        self.report_hit(c, P, info, tips)

    def report_bends(self, c, J, names):
        at = {n: k for k, n in enumerate(names)}
        body = c.rig.body
        if not body:
            return
        for side in ("right", "left"):
            for mid, end, what in (("ForeArm", "Hand", "elbow"), ("Leg", "Foot", "knee")):
                a, b = at.get(body.names[side + mid]), at.get(body.names[side + end])
                if a is None or b is None:
                    continue
                root = body.names[side + ("Arm" if mid == "ForeArm" else "UpLeg")]
                poles, ends = [], []
                for i in range(c.count):
                    c.at(i)
                    s = c.rig.arm.matrix_world @ c.rig.arm.pose.bones[root].head
                    m, e = (c.rig.arm.matrix_world @ c.rig.arm.pose.bones[body.names[side + x]].head for x in (mid, end))
                    line = (e - s).normalized()
                    q = (m - s) - line * (m - s).dot(line)
                    base = c.rig.arm.pose.bones[(body.spine or [body.names["hips"]])[-1] if what == "elbow" else body.names["hips"]].matrix.to_quaternion().inverted()
                    poles.append(base @ q / (m - s).length)
                    ends.append(base @ (e - s) / (e - s).length)
                bad = [i for i in range(c.count - 1) if min(poles[i].length, poles[i + 1].length) > 0.35 and poles[i].normalized().dot(poles[i + 1].normalized()) < -0.35 and (ends[i] - ends[i + 1]).length < 0.6]  # a big swing may turn the joint
                if bad:
                    self.add(c, "flip", sorted({j for i in bad for j in (i, i + 1)}), 0.1, 0.05, f"the {side} {what} flips to the other side in one frame",
                             f"Set {side}Elbow to similar values on both keys." if what == "elbow" else f"Keep {side}Foot from crossing the hip in one step, or add a key between.")

    def report_hit(self, c, P, info, tips):
        """A strike needs a wind-up, its fastest move at the hit frame, and reach."""
        n = c.count
        if c.loop or n < 5:
            return
        reach = {k: np.array([list(p) for p in v]) / self.size for k, v in tips.items()}
        for name in info["joints"]:
            if info["creature"] or re.search(r"hand|foot", name, re.I):
                reach[name] = P[:, info["joints"].index(name)]
        if not reach:
            return
        speed = {k: np.linalg.norm(np.diff(v, axis=0), axis=1) for k, v in reach.items()}
        most = max(float(np.linalg.norm(v - v[:1], axis=1).max()) for v in reach.values())
        if most < 0.08 and not (info["machine"] and c.motion and c.motion.kind in ("shoot", "burst", "aim")):  # recoil is meant to be short
            self.add(c, "weak", range(n), 0.05, 0.04, "the whole action moves so little that it hardly reads at game size", "Raise exaggerate to 1.4 or more, or make the poses bigger.")
            return
        if info["machine"] or c.hit is None or not c.motion or c.motion.kind in ("chain", "layers") or any(s in c.motion.kind for s in SOFT) or c.hit >= n:
            return
        k = max(speed, key=lambda k: speed[k].max())
        v = speed[k]  # v[i]: from frame i to i + 1
        fast = int(v.argmax()) + 1
        near = max((v[i - 1] for i in range(max(1, c.hit - 1), min(n, c.hit + 2))), default=0)
        if v.max() > 0.2 and near < v.max() * 0.6:
            self.add(c, "hit", [c.hit], 0.1, 0.06, f"the hit is marked here, but the strike is fastest on frame {fast + 1}", f"Set hit to {round(fast / max(1, n - 1), 2)}, or move the strike keys.")
            return
        out = np.linalg.norm(reach[k] - reach[k][:1], axis=1)  # already on its way back at the marked frame?
        if not info["creature"] and fast < c.hit - 1 and out[c.hit] < out[:c.hit].max() * 0.8:
            best = int(out[:c.hit].argmax())
            self.add(c, "hit", [c.hit], 0.1, 0.06, f"the hit is marked here, but the strike already ended on frame {best + 1}", f"Set hit to {round(best / max(1, n - 1), 2)}.")
            return
        if near < 0.12:
            self.add(c, "weak", [c.hit], 0.05, 0.04, "nothing moves fast at the hit, so it has no force", "Put the strike key 0.1-0.15 after the wind-up key with ease: \"in\".")
            return
        path = reach[k]
        go = path[c.hit] - path[max(0, c.hit - 1)]
        go = go / max(1e-6, np.linalg.norm(go))
        along = (path[:c.hit + 1] - path[0]) @ go
        if float(-along.min()) < 0.07 and along[-1] < 0.5 and c.hit > 1 and c.motion.kind not in ("kick", "backslash"):
            self.add(c, "windup", range(c.hit), 0.05, 0.04, "there is no wind-up: the strike starts without first pulling back", "Add a key before the hit that moves the hand and chest the opposite way.")

    def report_feet(self, c, soles, J, info, face):
        """Returns the ground speed of a loop in heights per frame, read from its planted feet."""
        size, n = self.size, c.count
        if n < 3 or not soles:
            return None
        if info["machine"] and c.motion and c.motion.kind.startswith("turn-"):  # turns on the spot, the game does the turning
            return None
        if c.travel and not c.loop or c.motion and c.motion.kind == "passage":  # rolls and dashes are moved by the game
            return None
        lying = [False] * n
        if c.motion and not info["creature"]:
            pose = [self.pose_at(c, i) for i in range(n)]
            lying = [p["grounded"][0] > 0.3 or abs(p["spin"][0]) > 5 for p in pose]
            turning = [abs(pose[(i + 1) % n]["spin"][1] - pose[i]["spin"][1]) > 5 for i in range(n)]
        else:
            turning = [False] * n
            if info["creature"] and c.motion:
                lying = [self.pose_at(c, i)["loose"][0] > 0.3 or info["machine"] and self.pose_at(c, i)["grounded"][0] > 0.02 for i in range(n)]
        moves = []  # (foot, frame, flat movement)
        for foot, pts in soles.items():
            for i in range(n if c.loop else n - 1):
                j = (i + 1) % n
                if lying[i] or lying[j] or turning[i]:
                    continue
                down = [k for k in (0, 1) if max(pts[i][k].z, pts[j][k].z) < 0.022 * size]
                if down:
                    d = min(((pts[j][k] - pts[i][k]) for k in down), key=lambda v: v.xy.length)
                    d = Matrix.Rotation(-math.radians(face), 3, "Z") @ d
                    moves.append((foot, i, Vector((d.x, d.y, 0)) / size))
        if not moves:
            return None
        flow = Vector((0, 0, 0))
        speed = None
        if c.loop:
            if c.travel:
                flow = self.front * -(c.travel * c.rig.body.leg / n / size)
            else:
                back = np.array([-v.dot(self.front) for _, _, v in moves])
                usual = float(np.median(back))
                # A walk: standing feet all move back at about the same speed.
                if usual > 0.02 and len(moves) >= 2 and (abs(back - usual) < usual * 0.4).mean() > 0.6:
                    flow, speed = self.front * -usual, usual
        limit = 0.05
        for foot in soles:
            off = [(i, (v - flow).length) for f, i, v in moves if f == foot and (v - flow).length > limit]
            if not off:  # slow sliding: small steps that add up while the foot never leaves the floor
                run, total = [], Vector((0, 0, 0))
                for f, i, v in moves:
                    if f != foot:
                        continue
                    if run and i != run[-1] + 1:
                        run, total = [], Vector((0, 0, 0))
                    run.append(i)
                    total += v - flow
                    if total.length > 0.1:
                        off = [(j, total.length * 0.5) for j in run]
            if off:
                worst = max(x for _, x in off)
                label = foot if foot.endswith("foot") else "leg " + foot
                fix = ("Lift the foot (z 0.1) on a key between the two places, or keep its x and y the same while it stands." if not c.loop else
                       "While a foot stands, move its y back evenly from key to key." if c.motion else "Small sliding in animation files is normal; try another clip or fewer directions if it shows.")
                self.add(c, "slide", sorted({j for i, _ in off for j in (i, (i + 1) % n)}), worst, limit, f"{label} slides over the floor while standing on it", fix)
        return speed

    def report_grip(self, c, face):
        main = next((i for i in self.items if i.slot == "main-hand"), None)
        names = c.rig.body.names if c.rig.body else {}
        if not main or not names.get("leftHand"):
            return
        off = []
        for i in range(c.count):
            if self.pose_at(c, i).get("twoHands", [0])[0] < 0.95:
                continue
            c.pose(i, face)
            arm = c.rig.arm
            side = c.rig.body.fingers["left"][0].normalized()
            hand = arm.matrix_world @ arm.pose.bones[names["leftHand"]].matrix
            rest = c.rig.body.rest[names["leftHand"]]
            turn = (hand.to_quaternion() @ rest.to_quaternion().inverted())
            palm = hand.translation + (turn @ side) * 0.05 * self.size
            m = arm.matrix_world @ arm.pose.bones[names["rightHand"]].matrix
            rturn = m.to_quaternion() @ c.rig.body.rest[names["rightHand"]].to_quaternion().inverted()
            axis = (rturn @ c.rig.body.fingers["right"][1]).normalized()
            grip = m.translation + (rturn @ c.rig.body.fingers["right"][0].normalized()) * 0.05 * self.size
            if self.pose_at(c, i)["gun"][0] > 0.5:  # the other hand lies under the barrel
                axis = (rturn @ c.rig.body.fingers["right"][0]).normalized()
            d = palm - grip
            gap = (d - axis * d.dot(axis)).length / self.size
            if gap > 0.06:
                off.append((i, gap))
        if off:
            self.add(c, "grip", [i for i, _ in off], max(g for _, g in off), 0.05, "the left hand lets go of the two-handed weapon", "Bring rightHand closer to the middle of the body (x near 0, y 0.4-0.7), or turn chest to the left.")


def check(clips, items, front, face, unit):
    """List of findings for the given clips, worst first within each clip."""
    k = Checker(clips, items, front, unit)
    for c in clips:
        try:
            k.look(c, face)
        finally:
            c.pose(0, face)
    order = [c.name for c in clips]
    k.found.sort(key=lambda f: (order.index(f["clip"]), f["level"] != "fix", -f["weight"]))
    for f in k.found:
        f.pop("weight")
    return k.found
