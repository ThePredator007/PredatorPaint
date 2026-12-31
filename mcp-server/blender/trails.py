"""The streak a weapon, fist or foot leaves behind while it moves fast."""
import bpy
import numpy as np
from mathutils import Matrix, Vector

import sprite_items
import weapons

SAMPLES, STEPS = 13, 37  # moments looked at, points along the drawn streak
LIMBS = ("rightHand", "leftHand", "rightFoot", "leftFoot")


def straight(m):
    return Matrix.Translation(m.translation) @ m.to_quaternion().to_matrix().to_4x4()


def sample(clip, body):
    """Where hands and feet were during the moments before every frame."""
    names = [body.names[k] for k in LIMBS]
    back = clip.trail["length"] / max(1, clip.count - (0 if clip.loop else 1))
    out = []
    for i in range(clip.count):
        t = clip.time(i)
        poses = []
        for k in range(SAMPLES):
            before = t - back * k / (SAMPLES - 1)
            pose, _ = body.solve(clip.motion.at(before if clip.loop else max(0, before)))
            poses.append([straight(pose[n]) for n in names])
        out.append(poses)
    return out


def rounded(rows):
    """The same path with more points on a curve through the looked-at moments (axis 1)."""
    p = np.concatenate([rows[:, :1], rows, rows[:, -1:]], 1)
    out = []
    for x in np.linspace(0, SAMPLES - 1, STEPS):
        k = min(int(x), SAMPLES - 2)
        u = x - k
        a, b, c, d = (p[:, k + n] for n in range(4))
        out.append(0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3))
    return np.stack(out, 1)


class Trails:
    """One ribbon, put into the layer of the item that swings, or into the body for fists and feet."""

    def __init__(self, clips, items, away, solid):
        self.clips = {id(c): c for c in clips if c.trail}
        self.away, self.solid = away, solid
        self.streaks = {}  # per clip and frame: item or None, path, shortest streak worth drawing
        self.item = None  # the layer being drawn
        self.obj = None
        if not self.clips:
            return
        for c in self.clips.values():
            self.follow(c, items)
        me = bpy.data.meshes.new("trail")
        quads = [(r * STEPS + k, r * STEPS + k + 1, (r + 1) * STEPS + k + 1, (r + 1) * STEPS + k) for r in range(2) for k in range(STEPS - 1)]
        me.from_pydata([(0, 0, 0)] * (STEPS * 3), [], quads)
        me.color_attributes.new("trail", "FLOAT_COLOR", "POINT")
        self.obj = bpy.data.objects.new("trail", me)
        bpy.context.scene.collection.objects.link(self.obj)
        me.materials.append(self.material())
        self.obj.hide_render = True

    def follow(self, c, items):
        """Finds what moves fastest at each hit and stores the outer and inner edge of its path."""
        held = {("rightHand" if it.slot == "main-hand" else "leftHand"): it for it in items if it.slot != "back" and not it.gun and it.kind not in ("shield", "bow", "crossbow", "book", "orb", "lantern")}
        near = lambda i: min(c.hits, key=lambda h: abs(i - h)) if c.hits else None
        best, size = {}, c.rig.body.top - c.rig.low
        for n, limb in enumerate(LIMBS):
            it = held.get(limb)
            tip = max(v.co.z for v in it.obj.data.vertices) if it else 0
            rows = []
            for poses in c.trail_poses:
                row = []
                for p in poses:
                    m = p[n]
                    if it:
                        place = m @ it.local @ Matrix.Scale(it.size, 4)
                        row.append((place @ Vector((0, 0, tip)), place @ Vector((0, 0, tip * weapons.BLADE_FROM.get(it.kind, 0.38)))))
                    else:
                        row.append((m.translation, m.translation))
                rows.append(row)
            path = rounded(np.array([[[list(o), list(i)] for o, i in row] for row in rows]))
            speed = np.linalg.norm(np.diff(path[:, :, 0], axis=1), axis=2).sum(1)
            for h in c.hits or [None]:
                fast = speed.max() if h is None else speed[h]
                kick = limb.endswith("Foot") and h is not None and path[h, 0, 0, 2] > c.rig.low + 0.22 * size
                rank = fast * (1.8 if kick else 1.4 if it else 1)  # a raised foot is a kick, however fast the arms swing
                if h not in best or rank > best[h][0]:
                    best[h] = (rank, it, path, max(0.16 * size, fast * 0.5))
        # Wind-ups and recoveries leave no streak.
        self.streaks[id(c)] = [best[near(i)][1:] if near(i) is None or -1 <= i - near(i) <= 2 else (None, None, 0) for i in range(c.count)]

    def color(self, c):
        if c.trail.get("color"):
            return sprite_items.linear(c.trail["color"])
        it = self.streaks[id(c)][c.now][0]
        return sprite_items.linear(weapons.streak(it.tier, it.design) if it and it.tier else "#bcd4ff")

    def shape(self, c, i):
        """The three rows of points at frame i, before the character is turned; None when it is slow."""
        _, path, least = self.streaks[id(c)][i]
        if path is None:
            return None
        path = path[i]
        size = c.height
        tip, inner = path[:, 0], path[:, 1]
        steps = np.diff(tip, axis=0)
        length = np.linalg.norm(steps, axis=1).sum()
        if length < least:
            return None
        age = np.linspace(0, 1, STEPS)[:, None]
        blade = tip - inner
        wide = np.linalg.norm(blade, axis=1).max()
        go = steps / np.maximum(1e-9, np.linalg.norm(steps, axis=1, keepdims=True))
        along = np.abs((go * blade[1:] / max(1e-9, wide)).sum(1))
        weight = np.linalg.norm(steps, axis=1)
        if wide < 0.02 * size or (along * weight).sum() / weight.sum() > 0.8:  # a stab, a fist, a foot: a thin streak
            away = c.pivot.matrix_world.to_3x3().inverted() @ self.away
            side = np.cross(np.vstack([go[:1], go]), np.array(away.normalized()))
            side /= np.maximum(1e-9, np.linalg.norm(side, axis=1, keepdims=True))
            half = side * size * (0.022 if wide > 0.02 * size else 0.034) * (1 - age ** 1.5)
            return np.stack([tip - half, tip, tip + half])
        low = inner + (tip - inner) * age ** 1.2
        return np.stack([low, low + (tip - low) * 0.55, tip])

    def points(self, c, item):
        """World points of the streak in the pose shown now, for measuring the canvas."""
        if id(c) not in self.clips or self.streaks[id(c)][c.now][0] is not item:
            return None
        rows = self.shape(c, c.now)
        if rows is None:
            return None
        m = np.array(c.pivot.matrix_world)
        return rows.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]

    def draw(self, c, item, flat=False):
        if not self.obj:
            return
        pts = None
        who = self.streaks[id(c)][c.now][0] if id(c) in self.clips else None
        if flat or who is item:
            pts = self.points(c, who)
        self.obj.hide_render = pts is None
        if pts is None:
            return
        me = self.obj.data
        me.vertices.foreach_set("co", pts.astype(np.float32).ravel())
        color, age = np.array(self.color(c)[:3]), np.linspace(0, 1, STEPS)
        light = (0.0, 0.25, 0.9) if who else (0.25, 0.9, 0.25)  # how white each row is
        rgba = np.ones((3, STEPS, 4), np.float32)
        for r in range(3):
            w = (light[r] * (1 - age * 0.6))[:, None]
            rgba[r, :, :3] = color * (1 - w) + w
            rgba[r, :, 3] = 1 if self.solid else (0.9 if r else 0.35) * (1 - age) ** 0.8
        me.color_attributes["trail"].data.foreach_set("color", rgba.ravel())
        me.update()

    def material(self):
        mat = bpy.data.materials.new("trail")
        mat["sprite_done"] = 1
        mat.use_nodes = True
        mat.surface_render_method = "BLENDED"
        mat.use_backface_culling = False
        nt = mat.node_tree
        nt.nodes.clear()
        paint, glow, clear, both, out = (nt.nodes.new("ShaderNode" + n) for n in ("VertexColor", "Emission", "BsdfTransparent", "MixShader", "OutputMaterial"))
        paint.layer_name = "trail"
        nt.links.new(paint.outputs["Color"], glow.inputs["Color"])
        nt.links.new(paint.outputs["Alpha"], both.inputs[0])
        nt.links.new(clear.outputs[0], both.inputs[1])
        nt.links.new(glow.outputs[0], both.inputs[2])
        nt.links.new(both.outputs[0], out.inputs["Surface"])
        return mat
