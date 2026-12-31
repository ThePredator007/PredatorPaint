"""Renders animated 3D character files as 8-direction sprite atlases.

Run by the MCP server:  blender -b --factory-startup -P render_sprites.py -- job.json
Never saves or changes the source files. Writes one PNG atlas per clip (rows = directions,
columns = frames) and manifest.json into job["outDir"].
"""
import json
import math
import os
import re
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import face as faces  # noqa: E402
import blend  # noqa: E402
import motions  # noqa: E402
import motion_check  # noqa: E402
import reference  # noqa: E402
import looks  # noqa: E402
import sprite_items  # noqa: E402
import materials  # noqa: E402
import trails  # noqa: E402
import weapons  # noqa: E402
import creature_motions  # noqa: E402
import machine_motions  # noqa: E402
from character_builder import Character  # noqa: E402
from creature_builder import Creature  # noqa: E402
from machine_builder import Machine  # noqa: E402
from sprite_scene import add_lights, base_color_source, fail, import_file, outline_material, stylize  # noqa: E402

YAW = {"S": 0, "SE": 45, "E": 90, "NE": 135, "N": 180, "NW": 225, "W": 270, "SW": 315}
MAX_CANVAS = 512
WIDE_CANVAS = 1024  # painted: big machines and long tails
MAX_STRIP = 16000  # one clip lies side by side in one picture, and browsers open no wider ones
ITEM_EDGE = 0.045  # size of the triangles of a low poly weapon
BONES = {
    "head": r"head$",
    "neck": r"neck(_?0?1)?$",
    "hips": r"(hips?|pelvis)$",
    "leftHand": r"(left_?hand|hand[_.]?l|l[_.]hand|lhand)$",
    "rightHand": r"(right_?hand|hand[_.]?r|r[_.]hand|rhand)$",
    "leftFoot": r"(left_?foot|foot[_.]?l|l[_.]foot|lfoot)$",
    "rightFoot": r"(right_?foot|foot[_.]?r|r[_.]foot|rfoot)$",
}


def find_bones(arm):
    found = {}
    names = sorted((b.name for b in arm.data.bones), key=len)
    for key, pattern in BONES.items():
        for n in names:
            if re.search(r"(^|[:_\-. |])" + pattern, n, re.I) or re.search("^" + pattern, n, re.I):
                found[key] = n
                break
    return found


class Rig:
    """One imported character. Clips from an animation library share a single rig."""

    def __init__(self, path, bone_map, extra=(), design=None):
        self.design = design
        self.body = self.creature = None
        if design:
            self.creature = Creature(design) if design.get("species") else Machine(design) if design.get("machine") else None
            self.acts = machine_motions if design.get("machine") else creature_motions
            maker = self.creature or Character(design)
            self.objects, self.actions, self.hr = maker.build(), [], getattr(maker, "hr", 0.2)
        else:
            if not os.path.isfile(path):
                fail(f"File not found: {path}")
            self.objects, self.actions = import_file(path)
        self.meshes = [o for o in self.objects if o.type == "MESH"]
        arms = [o for o in self.objects if o.type == "ARMATURE"]
        self.arm = max(arms, key=lambda a: len(a.data.bones)) if arms else None
        for part in extra:
            self.add_part(part)
        self.bones = find_bones(self.arm) if self.arm and not (design and design.get("machine")) else {}
        for key, name in (bone_map or {}).items():
            if not self.arm or name not in self.arm.data.bones:
                fail(f"boneMap: no bone named '{name}'. Bones: {', '.join(b.name for b in self.arm.data.bones) if self.arm else 'none'}")
            self.bones[key] = name
        # A turntable every top-level object hangs from: rotates, scales and re-centers the model.
        self.pivot = bpy.data.objects.new("pivot", None)
        bpy.context.scene.collection.objects.link(self.pivot)
        bpy.context.view_layer.update()
        for o in self.objects:
            if o.parent not in self.objects:
                m = o.matrix_world.copy()
                o.parent = self.pivot
                o.matrix_parent_inverse = Matrix()
                o.matrix_world = m

    def add_part(self, path):
        """Hair, beard or armor made for the same rig: re-target its meshes to our armature."""
        if not os.path.isfile(path):
            fail(f"File not found: {path}")
        objs, _ = import_file(path)
        parts = [o for o in objs if o.type == "MESH"]
        bpy.context.view_layer.update()
        for o in parts:
            m = o.matrix_world.copy()
            mods = [md for md in o.modifiers if md.type == "ARMATURE"]
            if not mods or not self.arm:
                fail(f"Part {os.path.basename(path)} is not skinned to a skeleton.")
            for md in mods:
                md.object = self.arm
            o.parent = self.arm
            o.matrix_world = m
            self.objects.append(o)
            self.meshes.append(o)
        for o in objs:
            if o not in parts:
                bpy.data.objects.remove(o)

    def rest_range(self):
        """Lowest and highest point of the model in its rest pose, before any turning."""
        self.pivot.matrix_world = Matrix()
        self.arm.data.pose_position = "REST"
        bpy.context.view_layer.update()
        z = mesh_points(self.meshes)[:, 2]
        self.arm.data.pose_position = "POSE"
        bpy.context.view_layer.update()
        return float(z.min()), float(z.max())

    def humanoid(self, front):
        """The skeleton as arms, legs and spine, for written and borrowed motions."""
        if not self.body:
            if not self.arm:
                fail("Written motions need a model with a skeleton.")
            self.pivot.matrix_world = Matrix()
            bpy.context.view_layer.update()
            if self.creature:
                self.body, self.low = self.acts.Body(self.creature, self.arm, front), 0
                return self.body
            low, high = self.rest_range() if self.meshes else (0, 0)
            if self.design:
                high = self.design.get("height", 1)
            if not self.meshes:
                zs = [(self.arm.matrix_world @ b.head_local).z for b in self.arm.data.bones]
                low, high = min(zs), max(zs)
            height = high - low
            axis = lambda side: grip_axes(self.arm, self.bones[side + "Hand"], front, height)[:2]
            try:
                self.body = motions.Body(self.arm, self.bones, front, height, axis)
            except ValueError as exc:
                fail(str(exc))
            self.body.top, self.low = high, low
        return self.body

    def play(self, action):
        ad = self.arm.animation_data or self.arm.animation_data_create()
        for t in ad.nla_tracks:
            t.mute = True
        if ad.action != action:
            for pb in self.arm.pose.bones:
                pb.matrix_basis = Matrix()
        ad.action = action
        if hasattr(ad, "action_slot") and action.slots:
            ad.action_slot = action.slots[0]


def mesh_points(meshes):
    dg = bpy.context.evaluated_depsgraph_get()
    out = []
    for o in meshes:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        mw = np.array(ev.matrix_world, np.float32)
        out.append(co.reshape(-1, 3)[:: max(1, len(me.vertices) // 6000)] @ mw[:3, :3].T + mw[:3, 3])
        ev.to_mesh_clear()
    return np.concatenate(out)


def rest_front_yaw(arm, bones):
    """Turn that makes the character face the viewer, read from where its hands are at rest."""
    if not {"leftHand", "rightHand"} <= set(bones):
        return 0
    left, right = [arm.matrix_world @ arm.data.bones[bones[k]].head_local for k in ("leftHand", "rightHand")]
    side = right - left
    side.z = 0
    if side.length < 1e-6:
        return 0
    f = Vector((0, 0, 1)).cross(side)
    return round(math.degrees(math.atan2(-f.x, -f.y)) / 5) * 5


def front_of(yaw):
    return Matrix.Rotation(-math.radians(yaw), 3, "Z") @ Vector((0, -1, 0))


def grip_axes(arm, hand, front, height):
    """How a hand holds things at rest: (along the hand, axis of the held item, palm, hand width)."""
    head = lambda n: arm.matrix_world @ arm.data.bones[n].head_local
    fingers = {f: next((c.name for c in arm.data.bones[hand].children if re.search(f, c.name, re.I)), None) for f in ("index", "middle", "pinky")}
    wrist = head(hand)
    parent = arm.data.bones[hand].parent
    if all(fingers.values()):
        along = head(fingers["middle"]) - wrist
        axis = head(fingers["index"]) - head(fingers["pinky"])
        return along, axis, wrist + along * 0.85, axis.length
    reach = (wrist - head(parent.name)).normalized() if parent else Vector((0, 0, -1))
    along = reach * height * 0.055
    return along, front.copy(), wrist + along, height * 0.045


def action_bones(action):
    """Names of the bones an action moves."""
    curves = []
    if hasattr(action, "layers"):
        for layer in action.layers:
            for strip in layer.strips:
                for bag in getattr(strip, "channelbags", []):
                    curves += list(bag.fcurves)
    if not curves:
        curves = list(getattr(action, "fcurves", []))
    return {m.group(1) for m in (re.match(r'pose\.bones\["(.+?)"\]', c.data_path) for c in curves) if m}


class Clip:
    others = {}  # skeletons that came with animation files
    manner = None  # how this character does everything, from its design
    known = {}  # clips by name, for motions made out of other motions

    def __init__(self, spec, model, libraries):
        self.name = spec["name"]
        self.loop = bool(spec.get("loop", True))
        self.fps = spec.get("fps", 12)
        self.count = int(spec.get("frames") or 8)
        self.baked = None  # poses worked out here instead of read from an animation file
        self.motion = self.source = self.hit = None
        self.travel = 0
        self.speed = None  # read from the feet by motion_check when the motion does not know it
        self.held = []
        self.face = spec.get("face")
        self.now = 0
        self.hits = []
        self.stop = spec.get("hitStop") or 0
        self.trail = None
        if any(spec.get(k) for k in ("motion", "keys", "from", "chain", "legs")):
            if not model:
                fail(f"{self.name}: a written motion needs a character (model or design).")
            try:
                self.motion = self.written(spec, model)
            except ValueError as exc:
                fail(f"{self.name}: {exc}")
            info = self.motion.info
            self.loop = self.motion.loop
            self.count = int(spec.get("frames") or info["frames"])
            self.seconds = (spec.get("seconds") or info["seconds"]) / spec.get("speed", 1)
            passage = isinstance(self.motion, blend.Passage)
            if passage:
                self.motion.seconds = self.seconds
            self.fps = max(1, min(30, round((self.count if self.loop else self.count + 1 if passage else max(1, self.count - 1)) / self.seconds, 1)))
            self.travel = info.get("travel", 0)
            hit = spec.get("hit", info.get("hit"))
            self.hit_times = sorted([hit] if hit is not None else getattr(self.motion, "hits", ()))
            if self.count > 1:
                self.hits = sorted({min(self.count - 1, round(h * (self.count if self.loop else self.count - 1))) for h in self.hit_times})
            self.hit = self.hits[0] if self.hits else None
            if spec.get("trail"):
                if model.creature:
                    fail(f"{self.name}: trail is only for characters with hands.")
                self.trail = {"length": 1.4, **(spec["trail"] if isinstance(spec["trail"], dict) else {})}
            self.rig = model
            self.arm, self.bones, self.meshes, self.pivot = model.arm, model.bones, model.meshes, model.pivot
            self.action = None
            self.frames = list(range(self.count))
            self.offsets, self.scale, self.ground = [Vector((0, 0, 0))] * self.count, 1.0, 0.0
            return
        path = spec["path"]
        if model:
            self.rig = model
            if path not in libraries:
                if not os.path.isfile(path):
                    fail(f"File not found: {path}")
                if model.path and os.path.normcase(path) == os.path.normcase(model.path):
                    libraries[path] = model.actions
                else:
                    other = Rig(path, spec.get("boneMap"))
                    for o in other.meshes:  # only its skeleton and actions are needed
                        bpy.data.objects.remove(o)
                    other.meshes = []
                    libraries[path], self.others[path] = other.actions, other
            actions = libraries[path]
            if not actions:
                fail(f"{self.name}: no animation in {path}")
        else:
            if path not in libraries:
                libraries[path] = Rig(path, spec.get("boneMap"))
            self.rig = libraries[path]
            actions = self.rig.actions
            if not self.rig.meshes:
                fail(f"{self.name}: no mesh in {path}. Pass the character as model when the file only holds animations.")
        self.arm, self.bones, self.meshes, self.pivot = self.rig.arm, self.rig.bones, self.rig.meshes, self.rig.pivot
        names = ", ".join(a.name.split("|")[-1] for a in actions)
        self.action = None
        wanted = spec.get("action")
        if wanted:
            exact = [a for a in actions if a.name.split("|")[-1].lower() == wanted.lower()]
            match = exact or [a for a in actions if wanted.lower() in a.name.lower()]
            if not match:
                fail(f"{self.name}: no action containing '{wanted}'. Available: {names or 'none'}")
            self.action = match[0]
        elif len(actions) > 1 and self.arm:
            fail(f"{self.name}: the file holds several animations, choose one with action. Available: {names}")
        elif actions and self.arm:
            self.action = actions[0]
        if self.action and model:
            moved = action_bones(self.action)
            if moved and len(moved & {b.name for b in self.arm.data.bones}) < len(moved) * 0.6:
                self.source = self.others.get(path)
                if not self.source or not self.source.arm:
                    fail(f"{self.name}: the animation was made for a different skeleton than the model.")
                if set(k for k in ("hips", "leftHand", "rightHand", "leftFoot", "rightFoot")) - set(self.source.bones):
                    fail(f"{self.name}: the animation's skeleton is not a humanoid that can be read. Bones: {', '.join(b.name for b in self.source.arm.data.bones)}")
        start, end = self.action.frame_range if self.action else (1, 1)
        if self.action is None or end <= start:
            self.count = 1
        step = (end - start) / (self.count if self.loop else max(1, self.count - 1))
        self.frames = [start + i * step for i in range(self.count)]
        self.offsets = [Vector((0, 0, 0))] * self.count
        self.scale = 1.0
        self.ground = 0.0

    def written(self, spec, model, inside=()):
        """The motion of a clip; names in from, to, chain, legs and upper mean other clips or built-in motions."""
        spec = {"manner": self.manner, **spec}

        def get(name):
            other = self.known.get(name) if name not in (self.name, *inside) else None
            if other and other.get("path"):
                raise ValueError(f"{name} is an animation file. Only written motions can be blended.")
            other = other or {"name": name, "motion": name, "hold": spec.get("hold", "none"), "manner": spec["manner"]}
            try:
                m = self.written(other, model, (*inside, name))
            except (ValueError, KeyError) as exc:
                raise ValueError(f"{name} is neither a clip of this character nor a built-in motion ({exc})") if not self.known.get(name) else exc
            return blend.Part(m, (other.get("seconds") or m.info["seconds"]) / other.get("speed", 1))

        if model.creature and (spec.get("legs") or spec.get("upper")):
            raise ValueError("legs and upper are only for characters with hands.")
        mixed = blend.make(spec, get)
        if mixed:
            return mixed
        m = model.acts.Motion(spec, model.creature) if model.creature else motions.Motion(spec)
        if spec.get("hit") is not None:
            m.info = {**m.info, "hit": spec["hit"]}
        return m

    def time(self, i):
        """Moment of the motion shown by frame i. The marked frame shows the impact itself, not a moment close to it."""
        if isinstance(self.motion, blend.Passage):  # the first and last pose belong to the clips around it
            return (i + 1) / (self.count + 1)
        if self.loop:
            return i / self.count
        last = max(1, self.count - 1)
        frames, times = [0], [0]
        for h in self.hit_times:
            f = round(h * last)
            if frames[-1] < f < last and times[-1] < h < 1:
                frames.append(f)
                times.append(h)
        return float(np.interp(i, [*frames, last], [*times, 1]))

    def durations(self):
        """Seconds each frame is shown; the picture freezes on every hit."""
        return [1 / self.fps + (self.stop if i in self.hits else 0) for i in range(self.count)]

    def apply(self, i):
        """Puts the skeleton in this clip's pose number i."""
        if self.baked:
            ad = self.arm.animation_data
            if ad:
                ad.action = None
            for pb in self.arm.pose.bones:
                pb.matrix_basis = self.baked[i].get(pb.name, Matrix())
            return
        if self.action:
            self.rig.play(self.action)
        set_frame(self.frames[i])

    def at(self, i):
        self.apply(i)
        bpy.context.view_layer.update()

    def bake(self, front):
        """Works out the poses of written motions and of animations made for another skeleton."""
        if not self.motion and not self.source:
            return
        body = self.rig.humanoid(front)
        poses = []
        mixed = isinstance(self.motion, blend.Blend)
        if mixed and self.rig.creature:
            self.baked = []
            for i in range(self.count):
                parts = [(body.basis(body.solve(p.m.at(t))[0]), share) for p, t, share in self.motion.parts(self.time(i))]
                out = parts[0][0]
                for other, share in parts[1:]:
                    out = {n: m.lerp(other[n], share) for n, m in out.items()}
                self.baked.append(out)
            return
        if self.motion:
            for i in range(self.count):
                pose, held = body.solve(self.motion.at(self.time(i)))
                poses.append(pose)
                self.held.append(held)
            seconds = self.seconds
            if self.trail:
                self.trail_poses = trails.sample(self, body)
        else:
            other = self.source
            other.pivot.matrix_world = Matrix()
            bpy.context.view_layer.update()
            src = other.humanoid(front_of(rest_front_yaw(other.arm, other.bones)))
            for f in self.frames:
                other.play(self.action)
                set_frame(f)
                bpy.context.view_layer.update()
                mw = other.arm.matrix_world
                poses.append(motions.retarget(src, body, {b.name: mw @ b.matrix for b in other.arm.pose.bones}))
            seconds = self.count / self.fps
        if mixed and not self.loop:  # cape and hair come in the way the motion before left them
            dt = seconds / max(1, self.count)
            lead = round(0.8 / dt) if self.motion.lead else 0
            early = [body.solve(self.motion.before((lead - k) * dt))[0] for k in range(lead)]
            flow = [self.motion.flow(0)] * lead + [self.motion.flow(self.time(i)) for i in range(self.count)]
            body.swing(early + poses, False, dt * (lead + self.count), flow)
        else:
            body.swing(poses, self.loop, seconds, self.travel)
        self.baked = [body.basis(p) for p in poses]
        for i, b in enumerate(self.baked):
            if self.motion:
                b.update(faces.basis(self.arm, self.motion.face_at(self.time(i), self.count)))
            elif self.face:
                b.update(faces.basis(self.arm, self.face))

    def front_yaw(self):
        self.pivot.matrix_world = Matrix()
        bpy.context.view_layer.update()
        return rest_front_yaw(self.arm, self.bones) if self.arm else 0

    def show(self, visible):
        for o in self.meshes:
            o.hide_render = not visible

    def pose(self, i, yaw):
        self.now = i
        self.apply(i)
        self.pivot.matrix_world = (
            Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Scale(self.scale, 4) @ Matrix.Translation(self.offsets[i])
        )
        bpy.context.view_layer.update()

    def bone(self, key, end="head"):
        n = self.bones.get(key)
        return self.arm.matrix_world @ getattr(self.arm.pose.bones[n], end) if n else None

    def verts(self):
        return mesh_points(self.meshes)


class Item:
    """An item bolted to a bone. Its place is worked out from the finger bones in the rest pose."""

    def __init__(self, spec, clip, height, front):
        self.name = spec["name"]
        self.slot = spec.get("slot", "main-hand")
        self.builtin = not spec.get("path")
        self.kind = spec.get("kind")
        self.tier = spec.get("tier", "steel") if self.builtin else None
        self.design = spec.get("design")
        if spec.get("path"):
            if not os.path.isfile(spec["path"]):
                fail(f"File not found: {spec['path']}")
            objs, _ = import_file(spec["path"])
            bpy.context.view_layer.update()
            self.obj = sprite_items.prepare_model(objs, spec.get("axis"), spec.get("gripAt", 0.3 if weapons.is_gun(spec) else 0.15), spec.get("length", 0.55), weapons.is_gun(spec))
            if not self.obj:
                fail(f"No mesh in {spec['path']}")
        else:
            try:
                self.obj = weapons.make(spec.get("kind"), spec.get("tier", "steel"), self.design, spec.get("parts"))
            except ValueError as exc:
                fail(f"{self.name}: {exc}")
        self.gun = weapons.is_gun(spec)
        self.size = height * spec.get("sizeFactor", 1)
        arm, bones = clip.arm, clip.bones
        shield = spec.get("kind") == "shield"
        need = {"main-hand": "rightHand", "off-hand": "leftHand", "back": "hips"}[self.slot]
        if not arm or need not in bones:
            fail(f"Bone for {self.slot} not found; pass boneMap with {need}.")
        # Rest pose in world space, at the character's natural size.
        clip.pivot.matrix_world = Matrix()
        clip.at(0)
        rest = lambda n: arm.matrix_world @ arm.data.bones[n].matrix_local
        head = lambda n: rest(n).translation
        if self.slot == "back":
            spine = arm.data.bones[bones["hips"]]
            chain = [b.name for b in arm.data.bones if b != spine and re.search(r"spine|chest", b.name, re.I)]
            self.bone = chain[-1] if chain else bones["hips"]
            up, back = Vector((0, 0, 1)), -front
            right = front.cross(up)
            tilt = 1 if not shield else 0
            z = (-up * 1.0 + right * -0.55 * tilt).normalized()  # tip down across the back, handle over the right shoulder
            y = back
            x = y.cross(z)
            z = x.cross(y)
            place = head(self.bone) + back * height * 0.105
            if not shield:
                pts = [v.co[0 if self.gun else 2] for v in self.obj.data.vertices]
                place -= z * (max(pts) + min(pts)) / 2 * self.size
            else:
                z = up
                x = y.cross(z)
            if self.gun:  # slung with the barrel down
                x, z = z, -x
        else:
            self.bone = bones[need]
            side = "right" if need == "rightHand" else "left"
            wrist = head(self.bone)
            parent = arm.data.bones[self.bone].parent
            reach = (wrist - head(parent.name)).normalized() if parent else Vector((0, 0, -1))
            along, axis, palm, width = grip_axes(arm, self.bone, front, height)
            f = along.normalized()
            z = (axis - f * axis.dot(f)).normalized()
            inner = z.cross(f) if side == "right" else f.cross(z)
            if shield:
                y, z = -inner, -f  # strapped to the forearm, face outwards
                x = y.cross(z)
                place = wrist - reach * height * 0.05 - inner * height * 0.035
            else:
                x = f
                y = z.cross(x)
                place = palm + inner * width * 0.35
        world = Matrix((x, y, z)).transposed().to_4x4()
        world.translation = place
        base = rest(self.bone)
        self.local = (Matrix.Translation(base.translation) @ base.to_quaternion().to_matrix().to_4x4()).inverted() @ world

    def tip(self):
        """Muzzle of a gun, or the far end of anything else, where the item is now."""
        co = np.empty(len(self.obj.data.vertices) * 3, np.float32)
        self.obj.data.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        along = co[:, 0 if self.gun else 2]
        end = co[along > along.max() - 0.01]
        return self.obj.matrix_world @ Vector(((end.min(0) + end.max(0)) / 2).tolist())

    def follow(self, clip):
        m = clip.arm.matrix_world @ clip.arm.pose.bones[self.bone].matrix
        self.obj.matrix_world = Matrix.Translation(m.translation) @ m.to_quaternion().to_matrix().to_4x4() @ self.local @ Matrix.Scale(self.size * clip.scale, 4)
        bpy.context.view_layer.update()

    def verts(self):
        co = np.empty(len(self.obj.data.vertices) * 3, np.float32)
        self.obj.data.vertices.foreach_get("co", co)
        mw = np.array(self.obj.matrix_world, np.float32)
        return co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]


def set_frame(f):
    bpy.context.scene.frame_set(int(math.floor(f)), subframe=f - math.floor(f))


def merge_parts(model, triangles=None, ratio=None):
    """Turns the many dense parts of a built character into one mesh with fewer triangles.

    The thin layers of the face are never thinned out. Without a triangle budget they stay a
    mesh of their own, because they are drawn without an outline.
    """
    def join(parts):
        with bpy.context.temp_override(active_object=parts[0], object=parts[0], selected_objects=parts, selected_editable_objects=parts):
            bpy.ops.object.join()
        return parts[0]

    count = lambda objs: sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
    thin = [o for o in model.meshes if o.get("thin")]
    solid = [o for o in model.meshes if not o.get("thin")]
    if triangles:
        ratio = max(0.02, (triangles - count(thin)) / count(solid))
    first = join(solid)
    first.name = "Character"
    if ratio < 1:
        dec = first.modifiers.new("light", "DECIMATE")
        dec.ratio = ratio
        with bpy.context.temp_override(active_object=first, object=first, selected_objects=[first], selected_editable_objects=[first]):
            bpy.ops.object.modifier_move_to_index(modifier=dec.name, index=0)
            bpy.ops.object.modifier_apply(modifier=dec.name)
    model.meshes = [first]
    if thin:
        model.meshes.append(join(thin))
        model.meshes[1].name = "Face"
        if triangles:
            model.meshes = [join(model.meshes)]
    model.objects = [model.arm, *model.meshes]


def split_by_shine(meshes):
    """Game engines take shine from materials, so faces get one of up to four: matte, glossy, metal, glow."""
    kinds = {"Glossy": (0.0, 0.35), "Metal": (0.75, 0.35), "Glow": (0.0, 1.0)}
    for o in meshes:
        me = o.data
        n = len(me.vertices)
        if not len(o.material_slots) or "surf" not in me.color_attributes:
            continue
        def read(name):
            buf = np.empty(n * 4, np.float32)
            me.color_attributes[name].data.foreach_get("color", buf)
            return buf.reshape(-1, 4)
        surf, surf2 = read("surf"), read("surf2")
        corner = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", corner)
        start = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get("loop_start", start)
        first = corner[start]
        slot = np.empty(len(start), np.int32)
        me.polygons.foreach_get("material_index", slot)
        plain = o.material_slots[0].material
        for name, mask in (("Glossy", surf[first, 1] > 0.25), ("Metal", surf[first, 0] > 0.4), ("Glow", surf2[first, 1] > 0.5)):
            if not mask.any():
                continue
            mat = bpy.data.materials.get(name)
            if not mat:
                mat = plain.copy()
                mat.name = name
                bsdf = base_color_source(mat)[2]
                bsdf.inputs["Metallic"].default_value, bsdf.inputs["Roughness"].default_value = kinds[name]
                if name == "Glow":
                    dye = me.color_attributes["tint"]
                    if dye.domain == "POINT":
                        tint = read("tint")[first[mask]].mean(0)
                    else:  # low poly: one color per face
                        tint = np.mean([dye.data[i].color for i in start[mask]], 0)
                    bsdf.inputs["Emission Color"].default_value = (*[float(v) for v in tint[:3]], 1)
                    bsdf.inputs["Emission Strength"].default_value = 1.0
            me.materials.append(mat)
            slot[mask] = len(me.materials) - 1
        me.polygons.foreach_set("material_index", slot)
        me.update()


def export_model(path, model, clips, triangles):
    """Writes the character with all clips as a 3D file for a game engine."""
    if not model or not model.arm:
        fail("Only a character with a skeleton can be exported.")
    arm = model.arm
    model.pivot.matrix_world = Matrix()
    if model.design:
        merge_parts(model, triangles=triangles)
    ad = arm.animation_data_create()
    made = []
    bpy.context.scene.render.fps = 60  # keys must fall on whole frames, or files cut the end of a loop
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    for c in clips:
        frames = []
        for i in range(c.count):
            c.at(i)
            frames.append({pb.name: pb.matrix_basis.copy() for pb in arm.pose.bones})
        if c.loop and c.count > 1:
            frames.append(frames[0])
        ad.action = None
        action = bpy.data.actions.new(c.name)
        ad.action = action
        step, stop = max(1, round(bpy.context.scene.render.fps / c.fps)), round(c.stop * bpy.context.scene.render.fps)
        if stop:  # the hit is keyed twice, so it stands still in between
            frames = [p for i, p in enumerate(frames) for p in ([p, p] if i in c.hits else [p])]
            when, at = [], 0
            for i in range(c.count + (c.loop and c.count > 1)):
                when.append(at)
                if i in c.hits:
                    at += stop
                    when.append(at)
                at += step
        else:
            when = [i * step for i in range(len(frames))]
        last = {}
        for i, pose in enumerate(frames):
            for pb in arm.pose.bones:
                loc, rot, size = pose[pb.name].decompose()
                if pb.name in last and last[pb.name].dot(rot) < 0:
                    rot.negate()
                last[pb.name] = rot
                pb.location, pb.rotation_quaternion, pb.scale = loc, rot, size if model.creature else (1, 1, 1)
                if model.creature and model.creature.s["plan"] == "blob":
                    pb.keyframe_insert("scale", frame=when[i])
                pb.keyframe_insert("rotation_quaternion", frame=when[i])
                pb.keyframe_insert("location", frame=when[i])
        made.append((c.name, action))
    ad.action = None
    for t in list(ad.nla_tracks):
        ad.nla_tracks.remove(t)
    for name, action in made:
        track = ad.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.name = name
    for o in model.meshes:
        o.data.calc_loop_triangles()
    for o in bpy.data.objects:
        o.select_set(o == arm or o in model.meshes)
    bpy.context.view_layer.objects.active = arm
    for o in [arm, *model.meshes]:
        if o.parent == model.pivot:
            m = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = m
    kind = os.path.splitext(path)[1].lower()
    if kind == ".blend":
        bpy.ops.wm.save_as_mainfile(filepath=path, copy=True)
    elif kind == ".fbx":
        bpy.ops.export_scene.fbx(filepath=path, use_selection=True, bake_anim=True, bake_anim_use_nla_strips=True, bake_anim_use_all_actions=False, add_leaf_bones=False, path_mode="COPY", embed_textures=True)
    else:
        extra = {}
        if model.design:
            split_by_shine(model.meshes)
        if model.design:  # colors go to the file's first color channel, over a plain white material
            for o in model.meshes:
                tint = o.data.color_attributes.find("tint")
                o.data.color_attributes.active_color_index = o.data.color_attributes.render_color_index = tint
                for slot in o.material_slots:
                    bsdf = base_color_source(slot.material)[2]
                    if not bsdf:
                        continue
                    for link in list(bsdf.inputs["Base Color"].links):
                        slot.material.node_tree.links.remove(link)
                    bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
            known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
            extra = {k: v for k, v in {"export_vertex_color": "ACTIVE", "export_all_vertex_colors": False}.items() if k in known}
        bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_animation_mode="NLA_TRACKS", export_format="GLB", **extra)


def render_setup(scene):
    for name in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            scene.render.engine = name
            break
        except TypeError:
            continue
    scene.eevee.taa_render_samples = 8
    scene.render.film_transparent = True
    scene.render.filter_size = 0.8
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.compression = 0
    scene.view_settings.view_transform = "Standard"


def save_picture(pixels, path):
    img = bpy.data.images.new("sheet", pixels.shape[1], pixels.shape[0], alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(pixels.astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()


def portraits(job, clip, face, cam, cam_data, unit, out_dir):
    """Head and shoulders, one picture for each expression."""
    scene, size, model = bpy.context.scene, job["portraitSize"], clip.rig
    render_setup(scene)
    scene.render.resolution_x = scene.render.resolution_y = size
    elev = math.radians(10)
    out = []
    for p in job["portraits"]:
        clip.baked[0].update(faces.basis(clip.arm, p["face"]))
        clip.pose(0, face + job.get("portraitYaw", 25))
        head = clip.arm.matrix_world @ clip.arm.pose.bones["Head"].head
        look = head + Vector((0, 0, model.hr * model.design.get("height", 1) * 0.36))
        away = Vector((0, math.cos(elev), -math.sin(elev)))
        cam.rotation_euler = (math.pi / 2 - elev, 0, 0)
        cam.location = look - away * MAX_CANVAS * unit
        cam_data.ortho_scale = size * unit
        file = re.sub(r"[^A-Za-z0-9_-]", "_", p["name"]) + ".png"
        scene.render.filepath = os.path.join(out_dir, file)
        bpy.ops.render.render(write_still=True)
        out.append({"name": p["name"], "file": file})
    cols = contact_sheet(out, size, out_dir)
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump({"portraits": out, "perRow": cols}, fh)
    print("SPRITE_DONE")


def contact_sheet(out, size, out_dir):
    """All pictures in one, on grey."""
    cols = min(5, len(out))
    rows = math.ceil(len(out) / cols)
    k = min(size, 256)
    sheet = np.ones((rows * k, cols * k, 4), np.float32)
    sheet[..., :3] = (0.47, 0.5, 0.53)
    for i, p in enumerate(out):
        img = bpy.data.images.load(os.path.join(out_dir, p["file"]), check_existing=False)
        img.colorspace_settings.name = "Non-Color"
        img.scale(k, k)
        buf = np.empty(k * k * 4, np.float32)
        img.pixels.foreach_get(buf)
        buf = buf.reshape(k, k, 4)
        y, x = (rows - 1 - i // cols) * k, i % cols * k
        sheet[y:y + k, x:x + k, :3] = buf[..., :3] * buf[..., 3:] + sheet[y:y + k, x:x + k, :3] * (1 - buf[..., 3:])
    save_picture(sheet, os.path.join(out_dir, "sheet.png"))
    return cols


UPRIGHT = ("shield", "book", "orb", "lantern", "torch", "crossbow")


def icons(job, out_dir):
    """Every item alone, as large as the picture allows: for inventories, shops and skill trees."""
    scene, size = bpy.context.scene, job["iconSize"]
    render_setup(scene)
    add_lights(scene)
    if job["look"] == "rendered":
        looks.studio(scene, job.get("brightness", 1))
    scene.render.resolution_x = scene.render.resolution_y = size
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.rotation_euler = (math.pi / 2, 0, 0)
    line, made, out = outline_material(), [], []
    for spec in job["items"]:
        if spec.get("path"):
            objs, _ = import_file(spec["path"]) if os.path.isfile(spec["path"]) else fail(f"File not found: {spec['path']}")
            bpy.context.view_layer.update()
            obj = sprite_items.prepare_model(objs, spec.get("axis"), spec.get("gripAt", 0.3 if weapons.is_gun(spec) else 0.15), spec.get("length", 0.55), weapons.is_gun(spec)) or fail(f"No mesh in {spec['path']}")
        else:
            try:
                obj = weapons.make(spec.get("kind"), spec.get("tier", "steel"), spec.get("design"), spec.get("parts"))
            except ValueError as exc:
                fail(f"{spec['name']}: {exc}")
        kind = spec.get("kind")
        base = Matrix.Rotation(math.radians(180 - 24 if kind == "shield" else -28 if kind in ("book", "lantern", "orb") else 0), 4, "Z")
        if kind == "lantern":
            base = base @ Matrix.Rotation(math.radians(90), 4, "Y")
        elif kind == "torch":
            base = base @ Matrix.Rotation(math.radians(50), 4, "Y")
        elif kind == "crossbow":
            base = Matrix.Rotation(math.radians(35), 4, "Y") @ Matrix.Rotation(math.radians(-62), 4, "Z")
        elif weapons.is_gun(spec):  # from the side, a little from the front
            base = Matrix.Rotation(math.radians(-12), 4, "Y") @ Matrix.Rotation(math.radians(-24), 4, "Z")
        elif kind not in UPRIGHT:
            base = Matrix.Rotation(math.radians(spec.get("angle", 45)), 4, "Y") @ Matrix.Rotation(math.radians(-22), 4, "Z")
        if kind in ("book", "orb", "shield", "lantern"):
            base = Matrix.Rotation(math.radians(14), 4, "X") @ base
        obj.matrix_world = base
        pts = np.array([base @ v.co for v in obj.data.vertices])
        lo, hi = pts.min(0), pts.max(0)
        scale = max(hi[0] - lo[0], hi[2] - lo[2]) * 1.12
        if job["look"] == "lowpoly":
            looks.facet(obj, 1, ITEM_EDGE)
        if materials.fine:
            materials.detail.split(obj)
        for slot in obj.material_slots:
            slot.material = slot.material or bpy.data.materials.new("plain")
            slot.material.use_nodes = True
            stylize(slot.material, job["look"], job.get("brightness", 1) * (2.2 if spec.get("path") else 1.45), None, (scale / size, 1, job.get("texture", 1) * looks.LOOKS.get(job["look"], {}).get("texture", 1)))
        if job.get("outline3d"):
            n = len(obj.material_slots)
            obj.data.materials.append(line)
            sol = obj.modifiers.new("outline", "SOLIDIFY")
            sol.thickness, sol.offset, sol.use_flip_normals, sol.material_offset = scale / size * job["outline3d"], 1, True, n
        cam.location = ((lo[0] + hi[0]) / 2, -5, (lo[2] + hi[2]) / 2)
        cam_data.ortho_scale = scale
        file = re.sub(r"[^A-Za-z0-9_-]", "_", spec["name"]) + ".png"
        scene.render.filepath = os.path.join(out_dir, file)
        bpy.ops.render.render(write_still=True)
        obj.hide_render = True
        out.append({"name": spec["name"], "file": file})
    contact_sheet(out, size, out_dir)
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump({"icons": out, "perRow": min(5, len(out))}, fh)
    print("SPRITE_DONE")


def main():
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as fh:
        job = json.load(fh)
    out_dir = job["outDir"]
    dirs = job["directions"]
    grid = job["gridSize"]
    ss = job["supersample"]
    look = job["look"]
    elev = math.radians(job.get("cameraElevation", 40))
    body_ratio = job.get("bodyHeight", 0.8)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    texture = job.get("texture", 1)
    # Real pixel art keeps the plain surfaces: at its size a texture is only noise.
    materials.fine = (texture > 0 or look != "soft") and looks.detailed(look) and not job.get("exportModel")
    materials.coarse = look == "lowpoly"
    if job.get("icons"):
        return icons(job, out_dir)
    scene = bpy.context.scene
    model, libraries = None, {}
    if job.get("model"):
        design = job["model"].get("design")
        try:
            model = Rig(job["model"].get("path"), job["clips"][0].get("boneMap"), job["model"].get("parts") or [], design)
        except (ValueError, KeyError) as exc:
            fail(f"Character design: {exc}")
        if any("face" in c or any("face" in k for k in c.get("keys") or []) for c in job["clips"]) and not (model.arm and "face" in model.arm.data):
            fail("face: this character has no face that can move. Only create_character makes one, and not for skeletons (body bones).")
        model.path = job["model"].get("path")
        if not model.meshes:
            fail("The model file contains no mesh.")
        if look == "lowpoly":
            tall = max(v.z for o in model.meshes for v in (o.matrix_world @ Vector(c) for c in o.bound_box))
            for o in model.meshes:
                looks.facet(o, tall / (sum(abs(v) for v in o.matrix_world.to_scale()) / 3))
        if design and not job.get("sheet") and not job.get("portraits") and not job.get("exportModel"):
            merge_parts(model, ratio=1 if look == "lowpoly" or design.get("machine") or any(o.get("pattern") for o in design.get("outfit", [])) else 0.75 if any( o.get("material") or o.get("wear") for o in [design, *design.get("outfit", [])]) else 0.4)  # finer than a sprite can show; saves a third of the time
    Clip.manner = (job["model"].get("design") or {}).get("manner") if job.get("model") else None
    Clip.known = {c["name"]: c for c in [*(job.get("library") or []), *job["clips"]]}
    clips = [Clip(c, model, libraries) for c in job["clips"]]
    warnings = []
    for c in clips:
        sources = [base_color_source(s.material) for o in c.meshes for s in o.material_slots if s.material]
        if not any(o.data.color_attributes for o in c.meshes) and not any(src for src, _, _ in sources) and all(max(col[:3]) - min(col[:3]) < 0.05 for _, col, _ in sources):
            warnings.append(f"{c.name}: the file has no textures or colors, so the sprite is plain grey or white.")

    # Screen axes of an orthographic camera looking north and down.
    up_axis = np.array([0, math.sin(elev), math.cos(elev)])
    away = Vector((0, math.cos(elev), -math.sin(elev)))
    project = lambda p: (float(p[0]), float(np.dot(up_axis, np.asarray(p, float))))

    face = job.get("frontYaw")
    if face is None:
        face = clips[0].front_yaw()
    front = front_of(face)
    for c in clips:
        c.bake(front)

    # Center every clip on its first pose and take forward root motion out of loops.
    for c in clips:
        def center():
            hip = c.bone("hips")
            if hip:
                return Vector((hip.x, hip.y, 0))
            v = c.verts()
            return Vector((*((v[:, :2].min(0) + v[:, :2].max(0)) / 2), 0))

        c.pivot.matrix_world = Matrix()
        c.at(0)
        if c.motion:  # measured standing at rest, so every written clip shares one place and size
            c.ground, top = c.rig.low, c.rig.body.top
            c.height = top - c.ground
            rest = getattr(c.rig.body, "center", None) or c.rig.body.head_pos[c.rig.body.names["hips"]]
            c.offsets = [Vector((-rest.x, -rest.y, -c.ground))] * c.count
            continue
        first = center()
        v0 = c.verts()
        # Different exports of one model may use different units, so match standing height.
        c.height = float(v0[:, 2].max() - v0[:, 2].min())
        c.ground = float(v0[:, 2].min())
        centers = [first] * c.count
        if c.loop and c.count > 1:
            path = []
            for f in range(c.count):
                c.at(f)
                path.append(center())
            # Small sway belongs to the motion; real travel is the game's job, so pin the hips.
            if max((p - first).length for p in path) > c.height * 0.15:
                centers = path
                warnings.append(f"{c.name}: the animation travels, so the hips were pinned in place.")
        c.offsets = [-p - Vector((0, 0, clips[0].ground)) for p in centers]
        ratio = clips[0].height / c.height
        if ratio > 5 or ratio < 0.2:
            c.scale = 10 ** round(math.log10(ratio))
            c.offsets = [o + Vector((0, 0, clips[0].ground)) - Vector((0, 0, c.ground)) for o in c.offsets]

    clips[0].pose(0, face)
    v = clips[0].verts() @ up_axis
    unit = float(v.max() - v.min()) / (grid * body_ratio)  # world units per sprite pixel
    if model and model.design:
        # Built characters keep one scale, so height makes them bigger or smaller and hats do not shrink them.
        unit = 0.87 / (grid * body_ratio)

    body_height = model.design.get("height", 1) if model and model.design and not model.creature else clips[0].height
    items = [Item(spec, clips[0], body_height, front) for spec in job.get("items") or []]
    findings = []
    if job.get("check"):  # "only" looks without drawing; a list names the clips to look at
        wanted, only = job["check"], job.get("renderClips")
        look_at = [c for c in clips if (not isinstance(wanted, list) or c.name in wanted) and (not only or c.name in only)]
        for c in look_at:
            if c.rig.arm and not c.rig.body and {"hips", "leftHand", "rightHand", "leftFoot", "rightFoot"} <= set(c.rig.bones):
                c.rig.humanoid(front)
        findings = motion_check.check(look_at, items, front, face, unit)
        if wanted == "only":
            with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as fh:
                json.dump({"warnings": warnings, "findings": findings, "clips": [{"name": c.name, "frames": c.count, "fps": c.fps, "hitFrame": c.hit, "hitFrames": c.hits} for c in clips]}, fh)
            print("SPRITE_DONE")
            return
    foot = max(2, round(grid * 0.13))  # pixels between pivot row and the bottom of the base canvas
    margin = 3

    def fit(points):
        """Canvas padding that holds every pose in every direction, so nothing is ever cut off."""
        half, lo, hi = 0.0, 0.0, 0.0
        for c in clips:
            for i in range(c.count):
                c.pose(i, face)
                v = points(c)
                for d in dirs:
                    a = math.radians(YAW[d])
                    x = v[:, 0] * math.cos(a) - v[:, 1] * math.sin(a)
                    y = v[:, 0] * math.sin(a) + v[:, 1] * math.cos(a)
                    u = y * math.sin(elev) + v[:, 2] * math.cos(elev)
                    half, lo, hi = max(half, float(np.abs(x).max())), min(lo, float(u.min())), max(hi, float(u.max()))
        pad = {
            "x": max(0, math.ceil(half / unit + margin - grid / 2)),
            "top": max(0, math.ceil(hi / unit + margin - (grid - foot))),
            "bottom": max(0, math.ceil(-lo / unit + margin - foot)),
        }
        w, h = grid + pad["x"] * 2, grid + pad["top"] + pad["bottom"]
        ss = job["supersample"]
        limit = min(WIDE_CANVAS, MAX_STRIP // max(c.count for c in clips)) if ss == 1 else MAX_CANVAS
        if max(w, h) > limit:
            fits = int(grid * limit / max(w, h) * 0.97) // 4 * 4
            fail(f"Animation needs a {w}x{h} canvas (limit {limit}). gridSize {fits} fits; to keep the size on the page equal to the others use displayScale {round(grid / fits, 2)}. Or use fewer frames, or a smaller size.")
        return pad

    def item_points(item):
        def points(c):
            item.follow(c)
            streak = trail.points(c, item)
            return item.verts() if streak is None else np.concatenate([item.verts(), streak])

        return points

    def body_points(c):
        streak = trail.points(c, None)
        return c.verts() if streak is None else np.concatenate([c.verts(), streak])

    trail = trails.Trails([] if job.get("exportModel") or job.get("portraits") else clips, items, away, ss > 1)

    # Before the scene is set up: the drawing materials and outlines must not end up in the file.
    if job.get("exportModel"):
        export_model(job["exportModel"], model, clips, job.get("triangles"))
        with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as fh:
            json.dump({"warnings": warnings, "clips": [c.name for c in clips], "triangles": sum(len(o.data.loop_triangles) for o in model.meshes)}, fh)
        print("SPRITE_DONE")
        return

    # Scene
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    dist = MAX_CANVAS * unit * 2
    cam_data.clip_end = dist * 3
    cam_data.clip_start = dist * 0.01
    cam.rotation_euler = (math.pi / 2 - elev, 0, 0)

    add_lights(scene)

    line = outline_material()
    tints = job.get("tints") or {}
    names = {s.material.name for c in clips for o in c.meshes for s in o.material_slots if s.material}
    for key in tints:
        if not any(key.lower() in n.lower() for n in names):
            fail(f"tints: no material containing '{key}'. Materials: {', '.join(sorted(names))}")

    def dress(o, scale, strength):
        if materials.fine:
            materials.detail.split(o)
        if not o.data.materials:
            o.data.materials.append(bpy.data.materials.new("plain"))
        for slot in o.material_slots:
            if slot.material is None:
                slot.material = bpy.data.materials.new("plain")
            slot.material.use_nodes = True
            src, flat, bsdf = base_color_source(slot.material)
            if bsdf and not src and min(flat[:3]) > 0.75 and o.data.color_attributes:  # colors stored only in the points, as in FBX
                paint = slot.material.node_tree.nodes.new("ShaderNodeVertexColor")
                paint.layer_name = o.data.color_attributes[0].name
                slot.material.node_tree.links.new(paint.outputs["Color"], bsdf.inputs["Base Color"])
            if look != "original":
                tint = next((v for k, v in tints.items() if k.lower() in slot.material.name.lower()), None)
                stylize(slot.material, look, job.get("brightness", 1) * strength, tint, (unit / (scale or 1), scale or 1, texture * looks.LOOKS.get(look, {}).get("texture", 1)))
        if job.get("outline3d") and not o.get("thin"):
            n = len(o.material_slots)
            o.data.materials.append(line)
            sol = o.modifiers.new("outline", "SOLIDIFY")
            sol.thickness = unit * job["outline3d"] / (scale or 1)
            sol.offset = 1
            sol.use_flip_normals = True
            sol.use_rim = False
            sol.material_offset = n

    bodies = []
    for c in clips:
        for o in c.meshes:
            if o not in bodies:
                bodies.append(o)
    if job.get("portraits"):
        if not model or not model.design or model.creature:
            fail("Portraits need a character made by create_character.")
        unit = model.hr * 2.15 * model.design.get("height", 1) / job["portraitSize"]
        for o in bodies:
            dress(o, sum(abs(v) for v in o.matrix_world.to_scale()) / 3, 1.65)
        portraits(job, clips[0], face, cam, cam_data, unit, out_dir)
        return
    body_pad = fit(body_points)  # measured before outlines are added
    pads = {it.name: fit(item_points(it)) for it in items}
    clips[0].pose(0, face)
    for o in bodies:
        dress(o, sum(abs(v) for v in o.matrix_world.to_scale()) / 3, 1.65 if model and model.design else 2.2)
    for it in items:
        if look == "lowpoly":
            looks.facet(it.obj, 1, ITEM_EDGE)
        dress(it.obj, it.size, 1.45 if it.builtin else 2.2)

    render_setup(scene)
    if look == "rendered":
        looks.studio(scene, job.get("brightness", 1))

    w, h, pad_b = 0, 0, 0

    def frame_camera(pad, ss):
        nonlocal w, h, pad_b
        w, h, pad_b = grid + pad["x"] * 2, grid + pad["top"] + pad["bottom"], pad["bottom"]
        cam_data.ortho_scale = max(w, h) * unit
        cam.location = Vector(up_axis) * (h / 2 - (foot + pad_b)) * unit - away * dist
        scene.render.resolution_x, scene.render.resolution_y = w * ss, h * ss

    def to_px(p):
        x, y = project(p)
        return [round(w / 2 + x / unit, 2), round(h - (foot + pad_b) - y / unit, 2)]

    def joints(c, i):
        if not {"hips", "leftHand", "rightHand"} <= set(c.bones):
            return None
        pts = {k: c.bone(k) for k in BONES if k in c.bones}
        pts.setdefault("head", pts["hips"])
        pts.setdefault("neck", pts["head"])
        for k in ("leftFoot", "rightFoot"):
            pts.setdefault(k, pts["hips"])
        res = {k: to_px(p) for k, p in pts.items()}
        fwd = c.pivot.matrix_world.to_3x3() @ Matrix.Rotation(-math.radians(face), 3, "Z") @ Vector((0, -1, 0))
        fwd.normalize()
        right = fwd.cross(Vector((0, 0, 1)))
        body_h = clips[0].height
        for key, grip, ang, behind, side in (
            ("rightHand", "grip", "weaponAngleDeg", "gripBehind", 1),
            ("leftHand", "offGrip", "offAngleDeg", "offGripBehind", -1),
        ):
            bone = c.arm.pose.bones[c.bones[key]]
            wrist = pts[key]
            elbow = c.arm.matrix_world @ bone.parent.head if bone.parent else wrist + Vector((0, 0, 0.1))
            arm = wrist - elbow
            palm = wrist + arm * 0.3
            arm.normalize()
            # A held weapon points forward and up, at a right angle to the forearm.
            v = fwd + Vector((0, 0, 0.7)) + right * side * 0.35
            v = v - arm * v.dot(arm)
            if v.length < 0.05:
                v = Vector((0, 0, 1))
            if c.held:
                v = c.pivot.matrix_world.to_3x3() @ c.held[i][key[:-4]]
            sx, sy = project(v)
            res[grip] = to_px(palm)
            res[ang] = round(math.degrees(math.atan2(-sy, sx)), 1)
            res[behind] = (palm - pts["hips"]).dot(away) > body_h * 0.06
        return res

    only = job.get("renderClips")
    todo = [c for c in clips if not only or c.name in only]
    tmp = os.path.join(out_dir, "_frame.png")
    scene.render.filepath = tmp

    flat = bool(job.get("sheet"))  # quick look: body and items in one picture
    if flat:
        body_pad = {k: max(p[k] for p in [body_pad, *pads.values()]) for k in body_pad}

    def render_layer(pad, prefix, item):
        """Renders one layer. For an item the body is a holdout, so parts behind it are really cut away."""
        w, h = grid + pad["x"] * 2, grid + pad["top"] + pad["bottom"]
        ss = job["supersample"]
        # Keep atlases within what a browser canvas can load.
        widest = max(c.count for c in clips)
        while ss > 1 and (w * ss * widest > 16000 or h * ss * len(dirs) > 16000 or w * ss * widest * h * ss * len(dirs) > 1.2e8):
            ss -= 1
        frame_camera(pad, ss)
        layer = {
            "gridWidth": w, "gridHeight": h, "supersample": ss, "directions": dirs,
            "canvasPad": pad, "pivotFromBottom": foot + pad["bottom"], "clips": [],
        }
        for o in bodies:
            o.hide_render = True
            o.is_holdout = item is not None
        for it in items:
            it.obj.hide_render = it is not item and not flat
        for c in todo:
            c.show(True)
            cw, ch = w * ss, h * ss
            atlas = np.zeros((ch * len(dirs), cw * c.count, 4), np.float32)
            sk = {}
            for r, d in enumerate(dirs):
                sk[d] = []
                for i in range(c.count):
                    c.pose(i, YAW[d] + face)
                    for it in items if flat else [item] if item else []:
                        it.follow(c)
                    trail.draw(c, item, flat)
                    if not item:
                        sk[d].append(joints(c, i) if c.arm else None)
                    bpy.ops.render.render(write_still=True)
                    img = bpy.data.images.load(tmp, check_existing=False)
                    img.colorspace_settings.name = "Non-Color"
                    buf = np.empty(cw * ch * 4, np.float32)
                    img.pixels.foreach_get(buf)
                    bpy.data.images.remove(img)
                    y0 = ch * (len(dirs) - 1 - r)  # image rows start at the bottom
                    atlas[y0:y0 + ch, cw * i:cw * (i + 1)] = buf.reshape(ch, cw, 4)
            c.show(False)
            if flat:
                sheets.append(atlas)
            img = bpy.data.images.new("atlas", cw * c.count, ch * len(dirs), alpha=True)
            img.colorspace_settings.name = "Non-Color"
            img.alpha_mode = "STRAIGHT"
            img.pixels.foreach_set(atlas.ravel())
            file = re.sub(r"[^A-Za-z0-9_-]", "_", prefix + c.name) + ".png"
            img.filepath_raw = os.path.join(out_dir, file)
            img.file_format = "PNG"
            img.save()
            bpy.data.images.remove(img)
            if item and item.slot != "back":  # where effects like a muzzle flash belong, at the hit: ahead, to its right, up, in sprite pixels
                c.pose(c.hit or 0, YAW["S"] + face)
                item.follow(c)
                p = item.tip()
                reach = [round(v / unit, 1) for v in (-p.y, -p.x, p.z)]
            else:
                reach = None
            guns = []
            if not item and model and getattr(model.creature, "muzzles", None):
                c.pose(c.hit or 0, YAW["S"] + face)
                for bone, at in model.creature.muzzles:
                    b = c.arm.data.bones[bone]
                    p = c.arm.matrix_world @ c.arm.pose.bones[bone].matrix @ b.matrix_local.inverted() @ at
                    guns.append([round(v / unit, 1) for v in (-p.y, -p.x, p.z)])
            layer["clips"].append({
                "name": c.name, "tip": reach, **({"muzzles": guns} if guns else {}), "file": file, "frames": c.count, "fps": c.fps, "loop": c.loop,
                "hitFrame": c.hit,
                "hitFrames": c.hits,
                "durations": [round(d, 4) for d in c.durations()],
                # Ground speed that matches the feet, in sprite pixels per second.
                "moveSpeed": round(c.travel * c.rig.body.leg / unit / c.seconds, 1) if c.travel else round(c.speed * c.fps * c.height * c.scale / unit, 1) if c.speed else None,
                "skeleton": sk if not item and all(all(f) for f in sk.values()) else None,
            })
        return layer

    sheets = []
    manifest = {
        "warnings": warnings,
        "findings": findings,
        "boneNames": [b.name for b in clips[0].arm.data.bones] if clips[0].arm else [],
        "body": None if job.get("itemsOnly") else render_layer(body_pad, "body_", None),
        "items": [dict(render_layer(pads[it.name], f"item{n}_", it), name=it.name, slot=it.slot) for n, it in enumerate(items) if not flat],
    }
    if flat:  # clips from top to bottom, each with one row per direction
        wide = max(a.shape[1] for a in sheets)
        rows = [np.concatenate([a, np.zeros((a.shape[0], wide - a.shape[1], 4), np.float32)], 1) for a in sheets]
        sheet = np.concatenate(rows[::-1], 0)
        back = np.array([0.47, 0.5, 0.53], np.float32)
        sheet[..., :3] = sheet[..., :3] * sheet[..., 3:] + back * (1 - sheet[..., 3:])
        sheet[..., 3] = 1
        cw, ch, top = w * ss, h * ss, sheet.shape[0]
        for c, first in zip(todo, range(0, len(todo) * len(dirs), len(dirs))):  # a bar under every frame with a finding
            for level, color in (("hint", (0.95, 0.7, 0.1)), ("fix", (0.9, 0.12, 0.1))):
                for f in {n for x in findings if x["clip"] == c.name and x["level"] == level for n in x["frames"]}:
                    for r in range(first, first + len(dirs)):
                        y = top - (r + 1) * ch
                        sheet[y + 1:y + 5, (f - 1) * cw + 4:f * cw - 4, :3] = color
        save_picture(sheet, os.path.join(out_dir, "sheet.png"))
    if job.get("reference"):
        try:
            manifest["reference"] = reference.compare(job["reference"], sheets[0][-h * ss:, :w * ss], out_dir)
        except (ValueError, RuntimeError) as exc:
            fail(f"Reference picture: {str(exc).splitlines()[0]}")
    os.remove(tmp)
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh)
    print("SPRITE_DONE")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as exc:  # reported to the MCP caller
        import traceback

        traceback.print_exc()
        fail(f"{type(exc).__name__}: {exc}")
