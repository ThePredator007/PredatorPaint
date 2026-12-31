"""Draws story scenes: a place with things, people, light and weather, seen by any number of cameras.

Run by the MCP server:  blender -b --factory-startup -P render_scene.py -- job.json
Meters; x = right, y = away from the viewer, z = up. Things and people with turn 0 look at the viewer (-Y), 90 = to the right.
Every shot becomes separate pictures from back to front (sky, back, middle, front), a glow picture and one for each blinking
light, so that the timeline can move and flicker them. Model files are only read.
"""
import fnmatch
import json
import math
import os
import random
import re
import sys

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import materials  # noqa: E402
import parts as shapes  # noqa: E402
import render_sprites as sprites  # noqa: E402
import scene_kit  # noqa: E402
import scene_moods  # noqa: E402
import scene_paint as paint  # noqa: E402
from sprite_scene import base_color_source, fail, import_file  # noqa: E402

TALL = 1.8  # meters of a character with height 1
SIZES = {"detail": 0.45, "close": 1.0, "bust": 1.0, "half": 1.0, "full": 1.45, "wide": 3.2, "far": 8.0}
OF_BODY = {"detail": 0.17, "close": 0.32, "bust": 0.52, "half": 0.72, "full": 1.3, "wide": 3.2, "far": 8.0}  # picture height in body heights
FINE = ("grass", "flower", "wheat")  # too thin for an outline


# --- Colors -----------------------------------------------------------------------------------

class Paint:
    """The material of everything in the scene: own colors, light in soft steps, haze with distance."""

    def __init__(self, mood):
        self.mood = mood
        self.done = {}
        self.group = self.make_haze()
        self.line = bpy.data.materials.new("line")
        self.line.use_nodes = True
        self.line.use_backface_culling = True
        nt = self.line.node_tree
        nt.nodes.clear()
        rgb = nt.nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = (0.007, 0.004, 0.008, 1)
        self.finish(nt, rgb.outputs[0], None)
        self.plain = bpy.data.materials.new("kit")
        self.plain.use_nodes = True
        nt = self.plain.node_tree
        nt.nodes.clear()
        color = nt.nodes.new("ShaderNodeVertexColor")
        color.layer_name = "tint"
        self.shade(nt, color.outputs["Color"], color.outputs["Alpha"])

    def make_haze(self):
        g = bpy.data.node_groups.new("haze", "ShaderNodeTree")
        for name, kind in (("Color", "NodeSocketColor"), ("Glow", "NodeSocketColor")):
            g.interface.new_socket(name, in_out="INPUT", socket_type=kind)
        g.interface.new_socket("Color", in_out="OUTPUT", socket_type="NodeSocketColor")
        n, link = g.nodes, g.links.new
        inp, out = n.new("NodeGroupInput"), n.new("NodeGroupOutput")

        def math_(op, a, b):
            m = n.new("ShaderNodeMath")
            m.operation = op
            for i, v in enumerate((a, b)):
                if isinstance(v, (int, float)):
                    m.inputs[i].default_value = v
                else:
                    link(v, m.inputs[i])
            return m.outputs[0]

        self.glow = n.new("ShaderNodeVectorMath")
        self.glow.operation = "SCALE"
        self.glow.inputs["Scale"].default_value = 1
        link(inp.outputs["Glow"], self.glow.inputs[0])
        both = n.new("ShaderNodeVectorMath")
        link(inp.outputs["Color"], both.inputs[0])
        link(self.glow.outputs[0], both.inputs[1])
        cam, geo, cut = n.new("ShaderNodeCameraData"), n.new("ShaderNodeNewGeometry"), n.new("ShaderNodeSeparateXYZ")
        link(geo.outputs["Position"], cut.inputs[0])
        color, much = self.mood["fog"]
        thick = -math.log(max(0.001, 1 - min(0.995, much))) / 100
        low = math_("ADD", 0.35, math_("MULTIPLY", 0.65, math_("POWER", 2.718, math_("MULTIPLY", math_("MAXIMUM", cut.outputs[2], 0), -0.09))))  # lies on the ground
        self.haze = math_("SUBTRACT", 1.0, math_("POWER", 2.718, math_("MULTIPLY", math_("MULTIPLY", cam.outputs["View Distance"], -thick), low)))
        mix = n.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        pick = lambda socks, kind: [s for s in socks if s.type == kind and s.enabled]
        link(self.haze, pick(mix.inputs, "VALUE")[0])
        a, self.fog = pick(mix.inputs, "RGBA")
        link(both.outputs[0], a)
        self.fog.default_value = (*paint.linear(color), 1)
        link(pick(mix.outputs, "RGBA")[0], out.inputs[0])
        return g

    def finish(self, nt, color, glow, alpha=None):
        g = nt.nodes.new("ShaderNodeGroup")
        g.node_tree = self.group
        nt.links.new(color, g.inputs["Color"])
        if glow:
            nt.links.new(glow, g.inputs["Glow"])
        else:
            g.inputs["Glow"].default_value = (0, 0, 0, 1)
        emit = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(g.outputs[0], emit.inputs[0])
        last = emit.outputs[0]
        if alpha:
            mix = nt.nodes.new("ShaderNodeMixShader")
            nt.links.new(alpha, mix.inputs[0])
            nt.links.new(nt.nodes.new("ShaderNodeBsdfTransparent").outputs[0], mix.inputs[1])
            nt.links.new(last, mix.inputs[2])
            last = mix.outputs[0]
        outs = [n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"] or [nt.nodes.new("ShaderNodeOutputMaterial")]
        for o in outs:
            nt.links.new(last, o.inputs["Surface"])

    def shade(self, nt, src, glow=None, alpha=None, normal=None):
        """src: color socket. glow: 0 to 1, how much it shines by itself."""
        n, link = nt.nodes, nt.links.new

        def vec(op, a, b=None, scale=None):
            v = n.new("ShaderNodeVectorMath")
            v.operation = op
            link(a, v.inputs[0])
            if b is not None:
                link(b, v.inputs[1])
            if scale is not None:
                link(scale, v.inputs["Scale"])
            return v.outputs["Vector"]

        diff = n.new("ShaderNodeBsdfDiffuse")
        diff.inputs["Color"].default_value = (1, 1, 1, 1)
        if normal:
            link(normal, diff.inputs["Normal"])
        lit = n.new("ShaderNodeShaderToRGB")
        link(diff.outputs[0], lit.inputs[0])
        hsv = n.new("ShaderNodeSeparateColor")
        hsv.mode = "HSV"
        link(lit.outputs[0], hsv.inputs[0])
        # The brightness goes in soft steps, as if mixed from a few pots of paint; the light keeps its color.
        ramp = n.new("ShaderNodeValToRGB")
        cr = ramp.color_ramp
        cr.interpolation = "EASE"
        stops = [(0.0, 0.0), (0.07, 0.075), (0.15, 0.1), (0.24, 0.24), (0.36, 0.29), (0.5, 0.55), (0.68, 0.66), (0.86, 1.0)]
        while len(cr.elements) < len(stops):
            cr.elements.new(0.5)
        for el, (p, v) in zip(cr.elements, stops):
            el.position, el.color = p, (v, v, v, 1)
        link(hsv.outputs[2], ramp.inputs[0])
        back = n.new("ShaderNodeCombineColor")
        back.mode = "HSV"
        link(hsv.outputs[0], back.inputs[0])
        link(hsv.outputs[1], back.inputs[1])
        link(ramp.outputs[0], back.inputs[2])
        color = vec("MULTIPLY", src, back.outputs[0])
        shine = None
        if glow:
            shine = vec("SCALE", src, None, glow)
            dark = n.new("ShaderNodeMath")
            dark.operation = "SUBTRACT"
            dark.inputs[0].default_value = 1
            link(glow, dark.inputs[1])
            color = vec("SCALE", color, None, dark.outputs[0])
        self.finish(nt, color, shine, alpha)

    def model(self, mat, texture=None):
        """Repaints the material of a character or a model file."""
        if mat.name in self.done:
            return
        self.done[mat.name] = 1
        mat.use_nodes = True
        nt = mat.node_tree
        src, flat, bsdf = base_color_source(mat)
        if texture:
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = bpy.data.images.load(texture, check_existing=True)
            src = t.outputs[0]
        if not src:
            rgb = nt.nodes.new("ShaderNodeRGB")
            rgb.outputs[0].default_value = (*flat[:3], 1)
            src = rgb.outputs[0]
        alpha = bsdf.inputs["Alpha"].links[0].from_socket if bsdf and bsdf.inputs["Alpha"].links else None
        glow = None
        if mat.get("surf"):
            a, s = nt.nodes.new("ShaderNodeVertexColor"), nt.nodes.new("ShaderNodeSeparateColor")
            a.layer_name = "surf2"
            nt.links.new(a.outputs["Color"], s.inputs[0])
            glow = s.outputs[1]
        elif bsdf and bsdf.inputs["Emission Strength"].default_value > 0 and max(bsdf.inputs["Emission Color"].default_value[:3]) > 0.05 and not bsdf.inputs["Emission Color"].links:
            v = nt.nodes.new("ShaderNodeValue")
            v.outputs[0].default_value = min(1, bsdf.inputs["Emission Strength"].default_value)
            glow = v.outputs[0]
        self.shade(nt, src, glow, alpha)


# --- Things -----------------------------------------------------------------------------------

def lettering(p):
    """Flat letters on something. path: line on which they stand, as the reader sees it, [to the right, up]."""
    cu = bpy.data.curves.new("text", "FONT")
    if p.get("font"):
        if not os.path.isfile(p["font"]):
            fail(f"font not found: {p['font']}")
        cu.font = bpy.data.fonts.load(p["font"], check_existing=True)
    cu.body, cu.size, cu.align_x, cu.align_y = p["text"], p["size"] / 100, "CENTER", "CENTER"
    cu.extrude, cu.resolution_u = min(0.002, cu.size * 0.01), 3
    o = bpy.data.objects.new("text", cu)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    v = np.array([x.co[:] for x in me.vertices])
    fs = [list(f.vertices) for f in me.polygons]
    bpy.data.objects.remove(o)
    if not len(v):
        return []
    r, f, u = (c / 100 for c in p.get("at") or (0, 0, 0))
    x, y = v[:, 0].copy(), v[:, 1].copy()
    if p.get("path"):  # bend the line of text along the path, its middle on the middle of the path
        q = np.array(p["path"], float) / 100
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))])
        d = x + s[-1] / 2
        i = np.clip(np.searchsorted(s, d) - 1, 0, len(q) - 2)
        t = (q[i + 1] - q[i]) / (s[i + 1] - s[i])[:, None]
        at = q[i] + t * (d - s[i])[:, None]
        x, y = at[:, 0] - t[:, 1] * y, at[:, 1] + t[:, 0] * y
    a = math.radians(p.get("lean", 0))
    return [([Vector((xx - r, -f - zz, u + yy)) for xx, yy, zz in zip(x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), v[:, 2])], fs)]


def solid(name, items, material):
    """One mesh from a list of parts in centimeters. A glowing part keeps its color without light."""
    area = shapes.Area((0, 0, 0), (-1, 0, 0), (0, -1, 0), (0, 0, 1), (0.01, 0.01, 0.01))
    verts, faces, colors, letters = [], [], [], []
    for p in items:
        ring = p.get("_ring")
        for vs, fs in lettering(p) if p["shape"] == "text" else shapes.build(p, area, 0.12):
            if ring:  # stones of a round wall
                r, a, z = ring
                m = Matrix.Rotation(math.radians(a), 3, "Z")
                vs = [m @ (v + Vector((0, r / 100, 0))) + Vector((0, 0, z / 100)) for v in vs]
            if p["shape"] != "text":
                vs, fs = shapes.outward(vs, fs)
            base = len(verts)
            verts += vs
            letters += [p["shape"] == "text"] * len(vs)
            faces += [[base + i for i in f] for f in fs]
            c = paint.linear(p.get("color", "#888888"))
            colors += [(*c, 1.0 if p.get("material") == "glow" else 0.0)] * len(fs)
    me = bpy.data.meshes.new(name)
    me.from_pydata([v[:] for v in verts], [], faces)
    count = np.array([len(f) for f in faces])
    col = np.repeat(np.array(colors, np.float32), count, 0)
    me.color_attributes.new("tint", "FLOAT_COLOR", "CORNER").data.foreach_set("color", col.ravel())
    me.materials.append(material)
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(36))
    if any(letters):
        me.attributes.new("letters", "BOOLEAN", "POINT").data.foreach_set("value", letters)
    return me


class Thing:
    """A prop, a model file or something put together from parts, standing somewhere."""

    def __init__(self, spec, stage):
        self.spec, self.name = spec, spec["name"]
        self.root = bpy.data.objects.new(self.name, None)
        bpy.context.scene.collection.objects.link(self.root)
        self.objects = stage.copy_of(spec)
        for o in self.objects:
            if o.parent not in self.objects:
                o.parent = self.root
        self.fine = spec.get("prop") in FINE
        self.place(spec)

    def place(self, s):
        self.now = s
        at = list(s.get("at") or (0, 0))
        k = s.get("size", 1)
        self.root.matrix_world = Matrix()
        if s.get("height"):
            bpy.context.view_layer.update()
            v = corners(self.objects)
            k = s["height"] / max(0.01, v[:, 2].max() - v[:, 2].min())
        f, l, r = s.get("tilt") or (0, 0, 0)
        turn = Matrix.Rotation(math.radians(s.get("turn", 0)), 4, "Z")
        self.root.matrix_world = Matrix.Translation((at[0], at[1], at[2] if len(at) > 2 else 0)) @ turn @ Euler((math.radians(f), math.radians(r), math.radians(l))).to_matrix().to_4x4() @ Matrix.Scale(k, 4)

    def points(self):
        return corners(self.objects)


def corners(objects):
    out = [np.array([(o.matrix_world @ Vector(c))[:] for c in o.bound_box]) for o in objects if o.type == "MESH"]
    return np.concatenate(out) if out else np.zeros((1, 3))


def recolor(me, colors, shine=0):
    """New flat colors for the materials of a mesh, in order. shine: light of its own, keeps eyes white in the shade."""
    if colors and not me.materials:
        me.materials.append(None)
    for i, color in enumerate(colors[:len(me.materials)]):
        m = bpy.data.materials.new("color")
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = b.inputs["Emission Color"].default_value = (*paint.linear(color), 1)
        b.inputs["Emission Strength"].default_value = shine
        me.materials[i] = m


class Person:
    """A character of create_character, a creature, a machine or a rigged model file in one pose for each shot."""

    def __init__(self, spec, stage):
        self.spec, self.name, self.fine = spec, spec["name"], False
        design = spec.get("design")
        try:
            self.rig = sprites.Rig(spec.get("path"), spec.get("boneMap"), [], design)
        except (ValueError, KeyError) as exc:
            fail(f"{self.name}: {exc}")
        if not self.rig.meshes:
            fail(f"{self.name}: the file contains no mesh.")
        self.stage, self.clips, self.libraries, self.items, self.worn, self.turned = stage, {}, {}, [], [], []
        self.prepare_model(spec)
        self.face = None
        sprites.Clip.manner = (design or {}).get("manner")
        first = self.clip(spec)
        for it in spec.get("items") or []:
            self.items.append(sprites.Item(it, first, (design or {}).get("height", 1) if design else first.height, sprites.front_of(self.face)))
        self.objects = [*self.rig.meshes, *(i.obj for i in self.items)]
        big = max(self.rig.meshes, key=lambda o: len(o.data.polygons))
        for o in self.objects:
            for slot in o.material_slots:
                if slot.material:
                    stage.paint.model(slot.material, spec.get("texture") if o == big and spec.get("path") else None)
        for i, w in enumerate(spec.get("wear") or []):
            self.put_on({**w, "name": f"{self.name}-wear-{i + 1}"})
        self.place(spec)

    def prepare_model(self, spec):
        """Leaves out and recolors single meshes of a model file."""
        plain = lambda o: re.sub(r"\.\d{3}$", "", o.name)
        names = [plain(o) for o in self.rig.meshes]
        for key in [*(spec.get("without") or []), *(spec.get("colors") or {})]:
            if not fnmatch.filter(names, key):
                fail(f"{self.name}: no mesh named '{key}'. Meshes: {', '.join(names)}")
        for o in list(self.rig.meshes):
            if any(fnmatch.fnmatch(plain(o), k) for k in spec.get("without") or []):
                self.rig.meshes.remove(o)
                self.rig.objects.remove(o)
                bpy.data.objects.remove(o)
                continue
            for key, color in (spec.get("colors") or {}).items():
                if fnmatch.fnmatch(plain(o), key):
                    recolor(o.data, [color] * max(1, len(o.data.materials)) if isinstance(color, str) else color, 0.1 if "eye" in key.lower() else 0)
        if not self.rig.meshes:
            fail(f"{self.name}: without leaves nothing over.")
        keys = {k.name for o in self.rig.meshes if o.data.shape_keys for k in o.data.shape_keys.key_blocks[1:]}
        for s in [spec, *(m.get(self.name) or {} for shot in self.stage.job["shots"] for m in (shot.get("move") or {}, shot.get("act") or {}))]:
            for k in s.get("shapes") or {}:
                if k not in keys:
                    fail(f"{self.name}: the model has no shape '{k}'. Shapes: {', '.join(sorted(keys)) or 'none'}")
            for b in s.get("bones") or {}:
                self.need_bone(b)

    def need_bone(self, name):
        bones = self.rig.arm.data.bones if self.rig.arm else {}
        if name not in bones:
            fail(f"{self.name}: no bone named '{name}'. Bones: {', '.join(b.name for b in bones)}")
        return bones[name]

    def put_on(self, w):
        """A hat, beard or bag of its own file or of parts, fixed to one bone."""
        name = w.get("bone") or self.rig.bones.get("head")
        bone = self.need_bone(name)
        arm = self.rig.arm
        back = arm.matrix_world.to_3x3().normalized().inverted().to_4x4() if w.get("model") else Matrix()
        if w.get("model"):
            if not os.path.isfile(w["model"]):
                fail(f"{w['name']}: file not found: {w['model']}")
            objs, _ = import_file(w["model"])
            bpy.context.view_layer.update()
            out = []
            for o in objs:
                if o.type == "MESH":
                    me = o.data.copy()
                    me.transform(o.matrix_world)
                    out.append(me)
            for o in objs:
                bpy.data.objects.remove(o)
            colors = list(w.get("colors") or [])
            for me in out:
                recolor(me, colors)
                del colors[:len(me.materials)]
                for m in me.materials:
                    self.stage.paint.model(m)
        else:
            try:
                out = [solid(w["name"], w["parts"], self.stage.paint.plain)]
            except ValueError as exc:
                fail(f"{w['name']}: {exc}")
        at = [c / 100 for c in w.get("at") or (0, 0, 0)]
        f, l, r = (math.radians(v) for v in w.get("tilt") or (0, 0, 0))
        size = w.get("size", 1)
        local = back @ Matrix.Translation((-at[0], -at[1], at[2])) @ Euler((f, r, l)).to_matrix().to_4x4() @ Matrix.Scale(size, 4)
        for me in out:
            o = bpy.data.objects.new(w["name"], me)
            bpy.context.scene.collection.objects.link(o)
            self.worn.append((o, bone.name, bone.matrix_local.inverted() @ Matrix.Translation(bone.head_local) @ local))
            self.objects.append(o)

    def clip(self, s):
        spec = {"name": self.name, "loop": False}
        if s.get("pose"):
            spec.update(keys=[{"at": 0, **s["pose"]}, {"at": 1, **s["pose"]}], seconds=2, frames=2)
        elif s.get("action") is not None or (s.get("path") and not s.get("motion")):
            spec.update(path=s["path"], frames=25, **({"action": s["action"]} if s.get("action") else {}))
        else:
            spec.update(motion=s.get("motion", "idle"), frames=25)
        for k in ("face", "hold"):
            if s.get(k) is not None:
                spec[k] = s[k]
        key = json.dumps(spec, sort_keys=True)
        if key not in self.clips:
            sprites.Clip.known = {}
            c = sprites.Clip(spec, self.rig, self.libraries)
            if self.face is None:
                self.face = c.front_yaw() if not self.spec.get("design") else 0
            c.bake(sprites.front_of(self.face))
            c.pivot.matrix_world = Matrix()
            c.at(0)
            if c.motion:
                rest = getattr(c.rig.body, "center", None) or c.rig.body.head_pos[c.rig.body.names["hips"]]
                c.ground, c.height = c.rig.low, c.rig.body.top - c.rig.low
                c.offsets = [Vector((-rest.x, -rest.y, -c.ground))] * c.count
            else:
                v = c.verts()
                mid = (v[:, :2].min(0) + v[:, :2].max(0)) / 2
                c.ground, c.height = float(v[:, 2].min()), float(v[:, 2].max() - v[:, 2].min())
                c.offsets = [Vector((-mid[0], -mid[1], -c.ground))] * c.count
            self.clips[key] = c
        return self.clips[key]

    def place(self, s):
        self.now = s
        c = self.clip(s)
        for pb in self.turned:
            pb.matrix_basis = Matrix()
        c.pose(min(c.count - 1, round(s.get("moment", 0) * (c.count - 1))), self.face)
        self.turned = []
        for name, (x, y, z) in (s.get("bones") or {}).items():
            pb = c.arm.pose.bones[name]
            b = pb.bone.matrix_local.to_3x3()
            pb.matrix_basis = pb.matrix_basis @ (b.inverted() @ Euler((math.radians(x), math.radians(y), math.radians(z))).to_matrix() @ b).to_4x4()
            self.turned.append(pb)
        for o in self.rig.meshes:
            if o.data.shape_keys and self.spec.get("path"):
                for k in o.data.shape_keys.key_blocks[1:]:
                    k.value = (s.get("shapes") or {}).get(k.name, 0)
        self.seconds = getattr(c, "seconds", None) or 1.5
        self.again = bool(c.motion and c.motion.loop) or s.get("motion") == "talk"
        tall = s.get("height") or (TALL if self.spec.get("design") else None)
        k = (tall if self.spec.get("design") else tall / c.height) if tall else 1
        at = list(s.get("at") or (0, 0))
        self.place_matrix = Matrix.Translation((at[0], at[1], at[2] if len(at) > 2 else 0)) @ Matrix.Rotation(math.radians(s.get("turn", 0)), 4, "Z") @ Matrix.Scale(k, 4)
        for it in self.items:
            it.follow(c)
            it.obj.matrix_world = self.place_matrix @ it.obj.matrix_world
        c.pivot.matrix_world = self.place_matrix @ c.pivot.matrix_world
        bpy.context.view_layer.update()
        for o, bone, local in self.worn:
            o.matrix_world = c.arm.matrix_world @ c.arm.pose.bones[bone].matrix @ local
        bpy.context.view_layer.update()
        self.tall = c.height * k
        self.current = c

    def points(self):
        return sprites.mesh_points(self.rig.meshes)

    def head(self):
        b = self.current.bone("head")
        if b is None and self.current.arm and "Head" in self.current.arm.pose.bones:
            b = self.current.arm.matrix_world @ self.current.arm.pose.bones["Head"].head
        return b


# --- The place --------------------------------------------------------------------------------

class Stage:
    def __init__(self, job):
        self.job = job
        place = job.get("place") or {}
        self.seed = place.get("seed", 1)
        try:
            self.mood = scene_moods.read(place.get("time", "day"), {k: v for k, v in place.items() if k not in ("time", "seed", "ground", "inside")})
        except ValueError as exc:
            fail(str(exc))
        self.paint = Paint(self.mood)
        self.models = {}
        self.things = {}
        self.ground = None if place.get("inside") else self.make_ground(place.get("ground", {}))
        if place.get("inside"):
            self.things["room"] = Thing({"name": "room", "parts": scene_kit.room(random.Random(self.seed), **place["inside"]), "layer": "back"}, self)
        for s in job.get("things") or []:
            self.things[s["name"]] = Thing(s, self)
        for s in job.get("people") or []:
            self.things[s["name"]] = Person(s, self)
        for i, s in enumerate(job.get("scatter") or []):
            self.sow(s, i)
        self.outline_slots()
        self.light()

    def copy_of(self, spec):
        """Objects of a prop or model; the same one a second time shares its mesh."""
        if spec.get("model"):
            key = (spec["model"], spec.get("texture"), tuple(spec.get("colors") or ()))
        else:
            key = json.dumps({k: spec.get(k) for k in ("prop", "color", "accent", "lit", "parts", "seed", "label")}, sort_keys=True)
        if key not in self.models:
            if spec.get("model"):
                if not os.path.isfile(spec["model"]):
                    fail(f"{spec['name']}: file not found: {spec['model']}")
                objs, _ = import_file(spec["model"])
                bpy.context.view_layer.update()
                objs = [o for o in objs if o.type == "MESH"]
                if not objs:
                    fail(f"{spec['name']}: no mesh in {spec['model']}")
                v = corners(objs)
                mid = Vector((*((v[:, :2].min(0) + v[:, :2].max(0)) / 2), v[:, 2].min()))
                meshes, colors = [], list(spec.get("colors") or [])
                for o in objs:
                    me = o.data.copy()
                    me.transform(Matrix.Translation(-mid) @ o.matrix_world)
                    if o.matrix_world.determinant() < 0:
                        me.flip_normals()
                    if not me.materials:
                        me.materials.append(bpy.data.materials.new("plain"))
                    recolor(me, colors)
                    del colors[:len(me.materials)]
                    for m in me.materials:
                        if m:
                            self.paint.model(m, spec.get("texture"))
                    meshes.append(me)
                    bpy.data.objects.remove(o)
            else:
                try:
                    items = spec.get("parts") or scene_kit.make(spec["prop"], spec.get("seed", 0), color=spec.get("color"), accent=spec.get("accent"), lit=spec.get("lit"))
                    items = [*items, *({"shape": "text", **x} for x in spec.get("label") or [])]
                    meshes = [solid(spec["name"], items, self.paint.plain)]
                except ValueError as exc:
                    fail(f"{spec['name']}: {exc}")
            self.models[key] = meshes
        out = []
        for me in self.models[key]:
            o = bpy.data.objects.new(spec["name"], me)
            bpy.context.scene.collection.objects.link(o)
            out.append(o)
        return out

    def make_ground(self, g):
        if g is None or g is False:
            return None
        n = 380
        t = np.linspace(-1, 1, n)
        line = np.sinh(t * 5.2) / np.sinh(5.2) * 260  # fine where the story happens, wide at the horizon
        mid = g.get("middle") or [0, 0]
        x, y = np.meshgrid(line + mid[0], line + mid[1])
        far = np.hypot(x, y)
        z = (paint.noise(x / 40 + 50, y / 40 + 50, self.seed, 3) - 0.35) * 26 * g.get("hills", 0.5) * paint.step(38, 150, far) + (paint.noise(x / 3 + 90, y / 3 + 90, self.seed + 1, 2) - 0.5) * 0.12 * paint.step(1, 6, far)
        a, b = paint.linear(g.get("color", "#6f9a4a")), paint.linear(g.get("color2") or scene_kit.tint(g.get("color", "#6f9a4a"), 0.78))
        mix = paint.step(0.35, 0.65, 0.6 * paint.noise(x / 5 + 20, y / 5 + 20, self.seed + 2, 3) + 0.4 * paint.noise(x * 1.7 + 20, y * 1.7 + 20, self.seed + 3, 2))
        col = a + (b - a) * mix[..., None]
        for p in g.get("paths") or []:
            pts = np.array(p["points"], float)
            d = np.full(x.shape, 1e9)
            for (x0, y0), (x1, y1) in zip(pts[:-1], pts[1:]):
                dx, dy = x1 - x0, y1 - y0
                s = np.clip(((x - x0) * dx + (y - y0) * dy) / max(1e-6, dx * dx + dy * dy), 0, 1)
                d = np.minimum(d, np.hypot(x - x0 - s * dx, y - y0 - s * dy))
            d += (paint.noise(x * 1.1 + 30, y * 1.1 + 30, self.seed + 4, 3) - 0.5) * 0.9
            w = p.get("width", 2.4) / 2
            c = paint.linear(p.get("color", "#8a6a4a"))
            on = paint.step(w + 0.22, w - 0.22, d)[..., None]
            rut = 1 - 0.28 * np.exp(-((np.abs(d) - w * 0.55) / 0.16) ** 2)[..., None]
            col = col * (1 - on) + c * (0.8 + 0.4 * mix[..., None]) * rut * on
            z -= 0.05 * on[..., 0]
        self.height_at = lambda px, py: float(z[np.abs(line + mid[1] - py).argmin(), np.abs(line + mid[0] - px).argmin()])
        self.on_path = lambda px, py: any(_near(p["points"], px, py) < p.get("width", 2.4) / 2 + 0.25 for p in g.get("paths") or [])
        i = np.arange(n * n).reshape(n, n)
        faces = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
        me = bpy.data.meshes.new("ground")
        me.from_pydata(np.stack([x, y, z], -1).reshape(-1, 3).tolist(), [], faces.tolist())
        me.color_attributes.new("tint", "FLOAT_COLOR", "POINT").data.foreach_set("color", np.dstack([col, np.zeros(x.shape)]).astype(np.float32).ravel())
        me.materials.append(self.paint.plain)
        me.shade_smooth()
        o = bpy.data.objects.new("ground", me)
        bpy.context.scene.collection.objects.link(o)
        return o

    def sow(self, s, i):
        """Many of one kind over an area, away from paths and from everything that has a place."""
        rng = random.Random(self.seed * 100 + i)
        x0, y0, x1, y1 = s["area"]
        lo, hi = s.get("size") or (0.8, 1.2)
        taken = [t.points() for t in self.things.values() if t.name != "room" and not t.name.startswith("~")]
        taken = [(p[:, 0].min() - 0.1, p[:, 1].min() - 0.1, p[:, 0].max() + 0.1, p[:, 1].max() + 0.1) for p in taken if p[:, 2].min() < 0.5]
        kinds = min(5, s["count"])
        n = 0
        for _ in range(s["count"] * 8):
            if n >= s["count"]:
                break
            x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
            if any(a < x < c and b < y < d for a, b, c, d in taken) or (self.ground and not s.get("onPaths") and self.on_path(x, y)):
                continue
            spec = {**s, "name": f"~{i}-{n}", "at": [x, y, self.height_at(x, y) - 0.03 if self.ground else 0], "turn": rng.uniform(0, 360) if not s.get("turn") else s["turn"], "size": rng.uniform(lo, hi), "seed": n % kinds}
            spec.pop("height", None)
            self.things[spec["name"]] = Thing(spec, self)
            n += 1

    def outline_slots(self):
        self.lined = []
        seen = {}
        for t in self.things.values():
            if t.fine:
                continue
            for o in t.objects:
                if o.type != "MESH" or o.get("thin"):
                    continue
                if o.data.name not in seen:
                    if not o.data.materials:
                        o.data.materials.append(self.paint.plain)
                    seen[o.data.name] = len(o.data.materials)
                    o.data.materials.append(self.paint.line)
                m = o.modifiers.new("line", "SOLIDIFY")
                m.offset, m.use_flip_normals, m.use_rim, m.material_offset = 1, True, False, seen[o.data.name]
                self.lined.append((o, m))

    def light(self):
        scene = bpy.context.scene
        turn, high, color, strength = self.mood["key"]
        d = bpy.data.lights.new("key", "SUN")
        d.energy, d.color, d.angle = strength, paint.linear(color), math.radians(3)
        self.key = bpy.data.objects.new("key", d)
        self.key.rotation_euler = (-Vector(paint.toward(turn, high).tolist())).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(self.key)
        world = bpy.data.worlds.new("w")
        scene.world = world
        world.use_nodes = True
        self.air = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
        self.air.inputs[0].default_value = (*paint.linear(self.mood["air"][0]), 1)
        self.air_strength = self.mood["air"][1]
        self.fill = None
        room = (self.job.get("place") or {}).get("inside")
        if room:  # sun or moon come in through the window; the room itself has a soft light in front of the open wall
            self.air_strength *= 0.55
            if "sun" not in self.job["place"]:
                self.key.rotation_euler = (-Vector(paint.toward(-24, 34).tolist())).to_track_quat("-Z", "Y").to_euler()
            w, dep, h = (room.get(k, v) for k, v in (("width", 5), ("depth", 4), ("height", 2.6)))
            f = bpy.data.lights.new("fill", "AREA")
            f.shape, f.size = "DISK", 0.9
            f.color = paint.linear(room.get("lightColor", "#ffe9cf"))
            f.energy = 6.5 * (w * w + dep * dep) * room.get("light", 1)
            self.fill = bpy.data.objects.new("fill", f)
            self.fill.location = (-w * 0.36, -dep * 0.62, h * 0.93)
            self.fill.rotation_euler = (Vector((w * 0.1, dep * 0.15, h * 0.3)) - self.fill.location).to_track_quat("-Z", "Y").to_euler()
            scene.collection.objects.link(self.fill)
        self.air.inputs[1].default_value = self.air_strength
        self.lamps = []
        for s in self.job.get("lights") or []:
            spec = dict(s)
            beam = spec.get("to") is not None
            d = bpy.data.lights.new(spec["name"], "SPOT" if beam else "POINT")
            d.color = paint.linear(spec.get("color", "#ffd9a0"))
            reach = spec.get("reach", 5)
            d.energy = 20 * reach * reach * spec.get("strength", 1) * (0.35 if beam else 1)
            d.shadow_soft_size = 0.12
            if beam:
                d.spot_size, d.spot_blend = math.radians(spec.get("angle", 34)), 0.5
            o = bpy.data.objects.new(spec["name"], d)
            scene.collection.objects.link(o)
            self.lamps.append((spec, o))

    def lamp_places(self):
        for s, o in self.lamps:
            host = self.things.get(s.get("on"))
            if s.get("on") and not host:
                fail(f"light {s['name']}: there is no {s['on']}.")
            m = host.root.matrix_world if isinstance(host, Thing) else host.place_matrix if host else Matrix()
            put = lambda p: m @ Vector((-p[0] / 100, -p[1] / 100, p[2] / 100)) if host else Vector((p[0], p[1], p[2] if len(p) > 2 else 1))
            o.location = put(s["at"])
            if s.get("to") is not None:
                s["_to"] = put(s["to"])
                o.rotation_euler = (s["_to"] - o.location).to_track_quat("-Z", "Y").to_euler()

    # --- One shot -----------------------------------------------------------------------------

    def look(self, cam, data, c, aspect):
        data.lens = c.get("lens", 40)
        data.sensor_fit = "HORIZONTAL"
        data.sensor_width = 36
        high = 36 / aspect / data.lens / 2  # tangent of half the height
        name = c.get("on")
        if name:
            t = self.things.get(name)
            if not t:
                fail(f"camera: there is no {name}. On stage: {', '.join(n for n in self.things if not n.startswith('~'))}")
            size = c.get("size", "full")
            v = t.points()
            lo, hi = v.min(0), v.max(0)
            mid = Vector(((lo + hi) / 2).tolist())
            if isinstance(t, Person) and t.head() is not None:
                see = OF_BODY[size] * t.tall
                head = t.head() + Vector((0, 0, t.tall * 0.055))
                if size in ("detail", "close"):
                    mid = head
                elif size in ("bust", "half"):
                    mid = head + (mid - head).normalized() * t.tall * (0.1 if size == "bust" else 0.2)
            else:
                see = SIZES[size] * max(hi[2] - lo[2], math.hypot(hi[0] - lo[0], hi[1] - lo[1]) / aspect, 0.1) * (1.1 if size in ("close", "bust", "half") else 1)
            away = see * c.get("zoom", 1) / (2 * high)
            a, e = math.radians(c.get("side", 0)), math.radians(c.get("above", 6))
            pos = mid + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * away
            target = mid
            floor = (self.height_at(pos.x, pos.y) if self.ground else 0) + 0.06
            pos.z = max(pos.z, floor)
        else:
            pos, target = Vector(c["from"]), Vector(c["at"])
        cam.location = pos
        q = (target - pos).to_track_quat("-Z", "Y")
        cam.matrix_world = Matrix.Translation(pos) @ q.to_matrix().to_4x4() @ Matrix.Rotation(math.radians(c.get("roll", 0)), 4, "Z")
        u, w = c.get("place", (0.5, 0.5))
        data.shift_x, data.shift_y = 0.5 - u, (w - 0.5) / aspect
        data.clip_start, data.clip_end = 0.02, 900
        bpy.context.view_layer.update()
        return (target - pos).length

    def shoot(self, shot, cam, out_dir):
        scene = bpy.context.scene
        w, h = self.job["width"], self.job["height"]
        hidden = set(shot.get("hide") or [])
        moved = shot.get("move") or {}
        for n in [*hidden, *moved]:
            if n not in self.things:
                fail(f"shot {shot['name']}: there is no {n}. On stage: {', '.join(k for k in self.things if not k.startswith('~'))}")
        for n, t in self.things.items():
            want = {**t.spec, **moved.get(n, {})}
            if moved.get(n, {}).get("motion"):
                want.pop("pose", None)
            if want != t.now:
                t.place(want)
        bpy.context.view_layer.update()
        self.lamp_places()
        focus = self.look(cam, cam.data, shot["camera"], w / h)
        if shot["camera"].get("on") is None and shot["camera"].get("focus"):
            focus = shot["camera"]["focus"]
        eye, ahead = cam.matrix_world.translation, cam.matrix_world.to_quaternion() @ Vector((0, 0, -1))
        px = 36 / cam.data.lens / w  # size of a pixel one meter away
        layers = {"back": [self.ground] if self.ground else [], "middle": [], "front": []}
        travel, act = shot.get("travel") or {}, shot.get("act") or {}
        for n in [*travel, *act]:
            if n not in self.things or n in hidden:
                fail(f"shot {shot['name']}: {n} is not on stage.")
        alone = list(dict.fromkeys([*(shot.get("alone") or []), *travel, *act]))
        near = {}
        for n, t in self.things.items():
            if n in hidden:
                for o in t.objects:
                    o.hide_render = True
                continue
            for o in t.objects:
                o.hide_render = False
            p = t.points()
            d = float(((p - np.array(eye)) @ np.array(ahead)).mean())
            near[n] = d
            on = "alone-" + n if n in alone else t.now.get("layer") or ("front" if d < focus * 0.62 else "middle" if d < focus * 1.45 + 0.5 else "back")
            layers.setdefault(on, []).extend(o for o in t.objects if o.type == "MESH")
        line = shot.get("line", self.job.get("line", 1)) * 1.9 * h / 1080
        for o, m in self.lined:
            d = max(0.3, (o.matrix_world @ (sum((Vector(c) for c in o.bound_box), Vector()) / 8) - eye).length)
            s = sum(abs(x) for x in o.matrix_world.to_scale()) / 3
            m.thickness = line * px * d / max(1e-6, s)
            m.show_render = line > 0 and d < 70
        order = ["back", *(k for k in layers if k.startswith("alone-") and near[k[6:]] >= focus * 1.45), "middle", *(k for k in layers if k.startswith("alone-") and near[k[6:]] < focus * 1.45), "front"]
        everything = [o for objs in layers.values() for o in objs]
        steady = [x for x in self.lamps if not x[0].get("blink") and x[0].get("on") not in alone and x[0].get("on") not in hidden]
        carried = {}  # lamps on something that moves by itself shine in a picture that moves with it
        for x in self.lamps:
            if not x[0].get("blink") and x[0].get("on") in alone:
                carried.setdefault(x[0]["on"], []).append(x)
        blinking = [x for x in self.lamps if x[0].get("blink") and x[0].get("on") not in hidden]
        for n, t in self.things.items():
            for o in t.objects:
                o.visible_shadow = n not in alone
        rides = {n: self.ride(self.things[n], cam, {**self.things[n].now, **v}) for n, v in travel.items()}

        def render(objs, name):
            for o in everything:
                o.visible_camera = o in objs
            path = os.path.join(out_dir, "raw.png")
            scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            return paint.load(path)

        def lights(sun, lamps, glow, fog):
            self.key.hide_render = not sun
            if self.fill:
                self.fill.hide_render = not sun
            self.air.inputs[1].default_value = self.air_strength if sun else 0
            for s, o in self.lamps:
                o.hide_render = not any(o is b for _, b in lamps)
            self.paint.glow.inputs["Scale"].default_value = glow
            self.paint.fog.default_value = (*paint.linear(self.mood["fog"][0]), 1) if fog else (0, 0, 0, 1)

        apart = [("light-" + s["name"], [(s, o)], s["blink"], s.get("on")) for s, o in blinking] + [("lit-by-" + n, lamps, None, n) for n, lamps in carried.items()]
        k = h / 1080
        brush = self.job.get("brush", 1)
        soft = {"back": 0, "middle": 0, "front": 0, **(shot.get("blur") or {})}
        file = re.sub(r"[^A-Za-z0-9_-]", "_", shot["name"])
        grain = paint.strokes((h, w), self.seed, k)[..., None] if brush > 0 else None
        done, whole = [], None
        near_of = lambda layer: round(focus / max(0.3, near[layer[6:]]), 2) if layer.startswith("alone-") else {"front": 1.7, "middle": 1, "back": 0.7}[layer]

        def keep(a, layer, blend="normal", **more):
            name = f"{file}_{layer}.png"
            paint.save(a, os.path.join(out_dir, name))
            done.append({"layer": layer, "file": name, "blend": blend, **more})

        # Sky, from the direction in which every pixel looks
        proj = cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=w, y=h)
        inv = np.array((proj @ cam.matrix_world.inverted()).inverted(), np.float64)
        y, x = np.mgrid[0:h, 0:w]
        ndc = np.stack([(x + 0.5) / w * 2 - 1, (y + 0.5) / h * 2 - 1, np.ones((h, w)), np.ones((h, w))], -1)
        rays = ndc @ inv.T
        rays = rays[..., :3] / rays[..., 3:] - np.array(eye)
        rays = (rays / np.linalg.norm(rays, axis=-1, keepdims=True)).astype(np.float32)
        sky = paint.sky(rays, self.mood, self.seed, k)
        sky[..., :3] = paint.brushed(sky, 5 * k * brush, 0.55)[..., :3]
        if grain is not None:
            sky[..., :3] = np.clip(sky[..., :3] * (1 + 0.1 * brush * grain), 0, 1)
        sky = paint.blur(sky, soft["back"] * k)
        keep(sky, "sky")
        whole = sky
        weather = [(kind, i, *f) for kind in shot.get("weather") or [] for i, f in enumerate(self.falling(kind, w, h, out_dir))]

        def fall(whole):
            for kind, i, name, by, seconds, first in weather:
                shine = {"blend": "plus-lighter", "blink": "flicker"} if kind == "fireflies" else {"blend": "normal"}
                done.append({"layer": f"{kind}-{i + 1}", "file": name, "drift": {"by": by, "seconds": round(seconds, 3), "size": [w + abs(by[0]), 2 * h]}, **shine})
                whole = paint.over(first, whole)
            return whole

        indoors = bool(self.job["place"].get("inside"))
        if indoors:  # seen through the window
            whole = fall(whole)
        for name in order:
            objs = set(layers.get(name) or [])
            if not objs:
                continue
            lights(True, steady, 1, True)
            who = name[6:] if name.startswith("alone-") else None
            if who in act:
                whole = self.perform(who, act[who], render, objs, cam, w, h, k, brush, soft.get(name, soft["middle"]), grain, file, out_dir, done, whole)
                continue
            a = render(objs, name)
            if a[..., 3].max() < 0.01:
                continue
            if who:
                a = paint.over(a, self.contact(self.things[who], cam, w, h, k))
            text = self.lettered(objs, cam, w, h, k) if brush else None
            painted = paint.brushed(a, 3.6 * k * brush, 0.85)
            a = painted if text is None else painted + (a - painted) * text[..., None]
            if grain is not None:
                a[..., :3] = np.clip(a[..., :3] * (1 + 0.09 * brush * grain), 0, 1)
            a = paint.blur(a, soft.get(name, soft["middle"]) * k)
            a[..., :3] = np.minimum(a[..., :3], a[..., 3:4])
            keep(a, name, near=near_of(name), **({"path": rides[who]} if who in rides else {}))
            whole = paint.over(a, whole)
            shape = a[..., 3:4]
            for label, lamps, blink, host in apart:
                # On its own picture right above the layer, so that it follows the layer exactly.
                lights(False, lamps, 0, False)
                a = render(objs, label)
                a = np.dstack([a[..., :3], a[..., :3].max(-1)])
                if a.max() < 0.04:
                    continue
                a = paint.blur(paint.brushed(a, 3.6 * k * brush, 0.85), soft.get(name, soft["middle"]) * k)[..., :3] * (0.8 if blink else 1) * shape
                more = {"path": rides[who]} if who in rides else {"fade": self.leaving(rides[host])} if host in rides else {}
                keep(a, f"{label}-{name}", "plus-lighter", near=near_of(name), **more, **({"light": label, "blink": blink} if blink else {}))
                whole = whole.copy()
                whole[..., :3] = np.clip(whole[..., :3] + a * (0.8 if blink and len(blinking) == 1 else 0.6 if blink else 1), 0, 1)
        # Light that hangs in the air: around lamps, windows and along beams
        lights(False, [], 1, False)
        moving = {o for n in alone for o in layers.get("alone-" + n, [])}
        glow = render(set(everything) - moving, "glow")[..., :3]
        shine = paint.blur(glow, 7 * k) * 0.16 + paint.blur(glow, 40 * k) * 0.55
        shine += self.halos(steady, cam, w, h, k)
        if shine.max() > 0.02:
            keep(shine, "glow", "plus-lighter")
            whole = whole.copy()
            whole[..., :3] = np.clip(whole[..., :3] + shine, 0, 1)
        for n in alone:
            own = set(layers.get("alone-" + n) or [])
            if n in act or not own:
                continue
            lights(False, [], 1, False)
            glow = render(own, "own")[..., :3]
            a = paint.blur(glow, 7 * k) * 0.16 + paint.blur(glow, 40 * k) * 0.55 + self.halos(carried.get(n, []), cam, w, h, k)
            if a.max() > 0.02:
                keep(a, "glow-" + n, "plus-lighter", near=near_of("alone-" + n), **({"path": rides[n]} if n in rides else {}))
                whole = whole.copy()
                whole[..., :3] = np.clip(whole[..., :3] + a, 0, 1)
        for s, o in blinking:
            a = self.halos([(s, o)], cam, w, h, k)
            if a.max() > 0.02:
                keep(a, "halo-" + s["name"], "plus-lighter", near=1, light="light-" + s["name"], blink=s["blink"], **({"path": rides[s["on"]]} if s.get("on") in rides else {}))
                whole = whole.copy()
                whole[..., :3] = np.clip(whole[..., :3] + a * (0.8 if len(blinking) == 1 else 0.6), 0, 1)
        if not indoors:
            whole = fall(whole)
        name = f"{file}.png"
        paint.save(whole[..., :3], os.path.join(out_dir, name))
        notes = [f"the camera stands inside {n}" for n, t in self.things.items() if n not in hidden and n != "room" and not t.fine and inside(t.points(), eye)]
        if whole[..., :3].mean() < 0.035:
            notes.append("the picture is almost black")
        return {"name": shot["name"], "picture": name, "notes": notes, "layers": done, "camera": {"from": [round(v, 2) for v in eye], "lens": cam.data.lens, "distance": round(focus, 2)}}

    def falling(self, kind, w, h, out_dir):
        if not hasattr(self, "sky_falls"):
            self.sky_falls = {}
        if kind not in self.sky_falls:
            made = []
            for i, (a, by, seconds) in enumerate(paint.weather(kind, w, h, self.seed)):
                name = f"weather_{kind}_{i + 1}.png"
                paint.save(a, os.path.join(out_dir, name))
                made.append((name, list(by), seconds, a[:h, :w] if by[1] > 0 else a[-h:, :w]))
            self.sky_falls[kind] = made
        return self.sky_falls[kind]

    def spot(self, cam, w, h, p):
        """Where a point is in the picture, as parts of its width and height from the top left, and how far away."""
        proj = cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=w, y=h) @ cam.matrix_world.inverted()
        q = proj @ Vector((*p, 1))
        return q.x / max(0.01, q.w) * 0.5 + 0.5, 0.5 - q.y / max(0.01, q.w) * 0.5, q.w

    def ride(self, t, cam, to):
        """The way of something that drives or walks through the picture, as places and sizes of its flat picture."""
        w, h = self.job["width"], self.job["height"]
        v = t.points()
        mid = Vector(((v.min(0) + v.max(0)) / 2).tolist())
        a, b = list(t.now.get("at") or (0, 0)), list(to["at"])
        step = Vector((b[0] - a[0], b[1] - a[1], (b[2] if len(b) > 2 else 0) - (a[2] if len(a) > 2 else 0)))
        first = self.spot(cam, w, h, mid)
        out = []
        for i in range(9):
            x, y, far = self.spot(cam, w, h, mid + step * i / 8)
            if far < 0.5:
                break
            out.append({"t": i / 8, "x": round(x, 4), "y": round(y, 4), "scale": round(first[2] / far, 4)})
        return out

    @staticmethod
    def leaving(ride):
        return round(max(0.0, min(1.0, ride[-1]["scale"] ** 2)), 3)

    def lettered(self, objs, cam, w, h, k):
        """Where writing is, 0-1: brush strokes would smear small letters."""
        out = None
        m = np.array(cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=w, y=h) @ cam.matrix_world.inverted())
        for o in objs:
            if "letters" not in o.data.attributes:
                continue
            n = len(o.data.vertices)
            on, co = np.zeros(n, bool), np.zeros(n * 3, np.float32)
            o.data.attributes["letters"].data.foreach_get("value", on)
            o.data.vertices.foreach_get("co", co)
            p = np.c_[co.reshape(-1, 3)[on], np.ones(on.sum())] @ (m @ np.array(o.matrix_world)).T
            p = p[p[:, 3] > 0.01]
            x, y = ((p[:, 0] / p[:, 3] + 1) * w / 2).astype(int), ((p[:, 1] / p[:, 3] + 1) * h / 2).astype(int)
            ok = (x >= 0) & (x < w) & (y >= 0) & (y < h)
            out = np.zeros((h, w), np.float32) if out is None else out
            out[y[ok], x[ok]] = 1
        return None if out is None else np.clip(paint.blur(out, 5 * k) * 160 * k * k, 0, 1)

    def contact(self, t, cam, w, h, k):
        """Soft shadow right under something that is cut out of the ground."""
        v = t.points()
        x0, y0, z0 = v.min(0)
        x1, y1, _ = v.max(0)
        c, rx, ry = ((x0 + x1) / 2, (y0 + y1) / 2), (x1 - x0) * 0.5, (y1 - y0) * 0.5
        ring = np.array([self.spot(cam, w, h, (c[0] + rx * math.cos(a), c[1] + ry * math.sin(a), max(0, z0)))[:2] for a in np.linspace(0, 2 * math.pi, 24, False)]) * (w, h)
        y, x = np.mgrid[0:h, 0:w].astype(np.float32)
        y = h - y
        on = np.ones((h, w), np.float32)
        turn = np.sign(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(ring, np.roll(ring, -1, 0)))) or 1
        for p, q in zip(ring, np.roll(ring, -1, 0)):
            on *= ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) * turn > 0
        soft = paint.blur(on, max(2 * k, 0.1 * (ring[:, 1].max() - ring[:, 1].min()))) * 0.5
        return np.dstack([np.zeros((h, w, 3), np.float32), soft])

    def perform(self, name, how, render, objs, cam, w, h, k, brush, blur, grain, file, out_dir, done, whole):
        """A person who moves: one small picture for each drawn moment, all in one sheet."""
        t = self.things[name]
        if not isinstance(t, Person):
            fail(f"act: {name} is not one of the people.")
        base = {**t.now, **how}
        if how.get("motion"):
            base.pop("pose", None)
        t.place({**base, "moment": 0})
        fps = how.get("fps", 10)
        count = max(2, min(36, round(t.seconds / how.get("speed", 1) * fps)))
        again = how.get("loop", t.again)
        shots = []
        shadow = self.contact(t, cam, w, h, k)
        for i in range(count):
            t.place({**base, "moment": i / (count if again else count - 1)})
            bpy.context.view_layer.update()
            a = paint.brushed(render(objs, name), 3.6 * k * brush, 0.85)
            if grain is not None:
                a[..., :3] = np.clip(a[..., :3] * (1 + 0.09 * brush * grain), 0, 1)
            a = paint.over(paint.blur(a, blur * k), shadow)
            a[..., :3] = np.minimum(a[..., :3], a[..., 3:4])
            shots.append(a)
        on = np.max([a[..., 3] for a in shots], 0) > 0.004
        if not on.any():
            return whole
        ys, xs = np.where(on.any(1))[0], np.where(on.any(0))[0]
        y0, y1, x0, x1 = max(0, ys[0] - 2), min(h, ys[-1] + 3), max(0, xs[0] - 2), min(w, xs[-1] + 3)
        cols = max(1, min(count, 8192 // (x1 - x0)))
        rows = -(-count // cols)
        sheet = np.zeros((rows * (y1 - y0), cols * (x1 - x0), 4), np.float32)
        for i, a in enumerate(shots):
            r, c = rows - 1 - i // cols, i % cols  # pictures start at the bottom row
            sheet[r * (y1 - y0):(r + 1) * (y1 - y0), c * (x1 - x0):(c + 1) * (x1 - x0)] = a[y0:y1, x0:x1]
        out = f"{file}_alone-{name}.png"
        paint.save(sheet, os.path.join(out_dir, out))
        done.append({"layer": "alone-" + name, "file": out, "blend": "normal", "near": 1, "sheet": {"columns": cols, "count": count, "box": [int(x0), int(h - y1), int(x1 - x0), int(y1 - y0)], "fps": fps, "loop": again}})
        return paint.over(shots[count // 3], whole)

    def halos(self, lamps, cam, w, h, k):
        out = np.zeros((h, w, 3), np.float32)
        y, x = np.mgrid[0:h, 0:w].astype(np.float32)
        proj = cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=w, y=h)
        focal = proj[0][0] * w / 2
        proj = proj @ cam.matrix_world.inverted()
        eye = cam.matrix_world.translation

        def spot(p):
            q = proj @ Vector((*p, 1))
            return None if q.w < 0.05 else ((q.x / q.w * 0.5 + 0.5) * w, (q.y / q.w * 0.5 + 0.5) * h, focal / q.w)

        for s, o in lamps:
            color, much = paint.hexed(s.get("color", "#ffd9a0")), s.get("halo", 0.5)
            if much <= 0:
                continue
            at = spot(o.location)
            if at:
                way = o.location - eye
                hit, where, *_ = bpy.context.scene.ray_cast(bpy.context.evaluated_depsgraph_get(), eye, way.normalized(), distance=max(0.01, way.length - 0.45))
                seen = (0.04 if s.get("_to") is not None else 0.3) if hit else 1
                r = min(h * 0.34, s.get("reach", 5) * 0.32 * at[2])
                outside = max(0, -at[0], at[0] - w, -at[1], at[1] - h)
                seen *= math.exp(-outside / (h * 0.12))
                d = np.hypot(x - at[0], y - at[1])
                out += ((np.exp(-(d / (r * 0.5)) ** 1.3) * 0.55 + np.exp(-(d / (r * 0.1)) ** 1.5) * 0.7) * much * seen)[..., None] * color
            if s.get("_to") is not None:
                way = s["_to"] - o.location
                cone = np.zeros((h, w), np.float32)
                spread = math.tan(math.radians(s.get("angle", 34)) / 2) * 0.55
                n = 60
                for i in range(1, n):
                    t = (i / n) ** 1.4
                    q = spot(o.location + way * t)
                    if not q:
                        continue
                    r = max(2.0, (0.06 + spread * way.length * t) * q[2])
                    clear = min(1, (focal / q[2] / 4) ** 2)  # no wall of fog right before the eye
                    x0, x1, y0, y1 = (int(np.clip(v, 0, m)) for v, m in ((q[0] - r * 2.2, w), (q[0] + r * 2.2, w), (q[1] - r * 2.2, h), (q[1] + r * 2.2, h)))
                    if x1 > x0 and y1 > y0:
                        d2 = (x[y0:y1, x0:x1] - q[0]) ** 2 + (y[y0:y1, x0:x1] - q[1]) ** 2
                        c = cone[y0:y1, x0:x1]
                        np.maximum(c, np.exp(-d2 / (r * r) * 1.1) * (1 - t) ** 1.1 * clear, out=c)
                out += (paint.blur(cone, 5 * k) * much * 0.75)[..., None] * color
        return out


def contact_sheet(files, job):
    """All shots in one picture, in reading order."""
    cols = 1 if len(files) == 1 else 2 if len(files) < 7 else 3
    step = max(1, round(job["width"] / (960 if cols == 1 else 640)))
    small = []
    for f in files:
        a = paint.load(f)
        h, w = a.shape[0] // step * step, a.shape[1] // step * step
        small.append(a[:h, :w].reshape(h // step, step, w // step, step, 4).mean((1, 3)))
    h, w = small[0].shape[:2]
    rows = -(-len(small) // cols)
    out = np.zeros((rows * (h + 6) - 6, cols * (w + 6) - 6, 3), np.float32)
    for i, a in enumerate(small):
        y, x = (rows - 1 - i // cols) * (h + 6), i % cols * (w + 6)
        out[y:y + h, x:x + w] = a[..., :3]
    paint.save(out, os.path.join(job["outDir"], "sheet.png"))


def inside(p, eye):
    return bool((p.min(0) < np.array(eye)).all() and (np.array(eye) < p.max(0)).all())


def _near(points, x, y):
    best = 1e9
    for (x0, y0), (x1, y1) in zip(points[:-1], points[1:]):
        dx, dy = x1 - x0, y1 - y0
        s = min(1, max(0, ((x - x0) * dx + (y - y0) * dy) / max(1e-6, dx * dx + dy * dy)))
        best = min(best, math.hypot(x - x0 - s * dx, y - y0 - s * dy))
    return best


def main():
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as fh:
        job = json.load(fh)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials.fine = False
    materials.coarse = False
    scene = bpy.context.scene
    sprites.render_setup(scene)
    scene.eevee.taa_render_samples = job.get("samples", 16)
    scene.render.resolution_x, scene.render.resolution_y = job["width"], job["height"]
    stage = Stage(job)
    data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    only = job.get("renderShots")
    shots = [stage.shoot(s, cam, job["outDir"]) for s in job["shots"] if not only or s["name"] in only]
    if job.get("sheet"):
        contact_sheet([os.path.join(job["outDir"], s["picture"]) for s in shots], job)
    with open(os.path.join(job["outDir"], "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump({"shots": shots}, fh)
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
