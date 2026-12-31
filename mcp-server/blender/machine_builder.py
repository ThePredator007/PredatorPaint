"""Builds rigged vehicles, robots and other machines out of simple shapes on moving joints.

Sizes are centimeters next to a person of 180 cm (CM turns them into the units of character_builder).
Coordinates are [right, forward, up] from the joint a thing sits on; the body starts at the floor below
its middle. Machines stand on z = 0 and face -Y; their right side is -X. Of a mirrored joint the right one
is described and the left one is its mirror image, so there "right" means outwards.
"""
import math

import bpy
import numpy as np
from mathutils import Matrix, Vector

import machine_kit
import materials
import parts as shapes
from character_builder import shade
from creature_builder import Creature

CM = 1 / 180
V = Vector
UP = V((0, 0, 1))
# What each kind of joint knows; everything else about it is in its parts.
JOINTS = {
    "joint": (), "turret": (), "head": (),
    "wheel": ("radius", "width", "style", "steer", "spokes"),
    "track": ("size", "wheels"),
    "leg": ("foot", "knee", "thick", "style"),
    "arm": ("length", "thick", "hand", "style"),
    "gun": ("style", "length", "caliber", "count"),
    "rotor": ("axis", "radius", "blades", "speed", "when"),
}
WHEELS = ("road", "offroad", "disc", "none")
LEGS = ("plain", "heavy", "thin", "none")
HANDS = ("claw", "fist", "hammer", "drill", "saw", "blade", "none")
GUNS = ("cannon", "machine-gun", "gatling", "laser", "rockets", "flamethrower", "none")
PALETTE = ("color", "accent", "dark", "light", "glass")
DARK, GLASS, LIGHT = "#2c2f36", "#27435c", "#ffe9a8"
LAYS = {"up": (0, 0, 0), "forward": (90, 0, 0), "right": (0, 0, 90)}


def P(shape, at, size=None, color="color", **k):
    return {"shape": shape, "at": list(at), **({"size": list(size)} if size is not None else {}), "color": color, **k}


class Place:
    """One joint after mirroring: where it is, what it hangs from, which side it is on."""

    def __init__(self, spec, name, base, parent, side, pos):
        self.spec, self.name, self.base, self.parent, self.side, self.pos = spec, name, base, parent, side, pos
        self.type = spec.get("type", "joint")
        self.bones = [name]  # everything that belongs to it


class Machine(Creature):
    def __init__(self, design):
        kind = design.get("machine")
        if kind != "own" and kind not in machine_kit.MACHINES:
            raise ValueError(f"unknown machine {kind}. Machines: own, {', '.join(machine_kit.MACHINES)}")
        kit = machine_kit.MACHINES[kind]() if kind != "own" else {}
        self.d, self.kind = design, kind
        self.s = {"plan": "machine", "body": "machine", "attack": None}
        color = design.get("color", kit.get("color", "#8a929c"))
        accent = design.get("accent", kit.get("accent", shade(color, 0.55)))
        self.palette = {"color": color, "accent": accent, "dark": design.get("dark", kit.get("dark", DARK)),
                        "light": design.get("light", kit.get("light", LIGHT)), "glass": design.get("glass", kit.get("glass", GLASS))}
        self.stuff = design.get("material", kit.get("material", "plastic"))
        self.joint_specs = [dict(j) for j in kit.get("joints", [])]
        self.part_specs = [dict(p) for p in kit.get("parts", [])]
        self.leave_out(design.get("without") or [])
        for j in design.get("joints") or []:  # one with a known name changes that joint
            old = next((o for o in self.joint_specs if o["name"] == j["name"]), None)
            if old:
                old.update({k: v for k, v in j.items() if v is not None})
            else:
                self.joint_specs.append(dict(j))
        self.part_specs += [dict(p) for p in design.get("parts") or []]
        gun = design.get("gun")
        if gun:
            mounts = [j for j in self.joint_specs if j.get("type") == "gun"]
            if not mounts:
                raise ValueError(f"gun: this machine has no gun to change. Add a joint of type gun, e.g. {{ name: 'gun', type: 'gun', on: 'body', at: [0, 40, 100], style: '{gun}' }}.")
            for j in mounts:
                j.pop("length", None), j.pop("caliber", None)
                j["style"] = gun
        self.fly = design.get("fly", kit.get("fly", 0))
        self.parks = kit.get("parks", False) if "fly" not in design else False
        self.floats = design.get("floats", kit.get("floats", False))
        self.stretch = design.get("stretch", (1, 1, 1))
        self.parts, self.chains, self.objects = [], {}, []
        self.B, self.K, self.hull, self.places, self.sub = {}, {}, {}, {}, {}
        self.legs, self.tails, self.wing = [], [], {}
        self.belts, self.wheels, self.rotors = [], [], []
        self.muzzles = []
        self.sill = 0
        self.unit, self.lift = CM, 0

    def leave_out(self, names):
        """Takes joints, with all that hangs from them, and named parts away."""
        for n in names:
            gone = {n} if any(j["name"] == n for j in self.joint_specs) else set()
            grew = bool(gone)
            while grew:
                more = {j["name"] for j in self.joint_specs if j.get("on") in gone} - gone
                gone |= more
                grew = bool(more)
            if not gone and not any(p.get("name") == n for p in self.part_specs):
                known = [*dict.fromkeys([j["name"] for j in self.joint_specs] + [p["name"] for p in self.part_specs if p.get("name")])]
                raise ValueError(f"without: this machine has no {n}. It has: {', '.join(known)}")
            self.joint_specs = [j for j in self.joint_specs if j["name"] not in gone]
            self.part_specs = [p for p in self.part_specs if p.get("name") != n and p.get("on", "body").split("/")[0] not in gone]

    # Joints --------------------------------------------------------------------------------------

    def cm(self, v, side=1):
        """[right, forward, up] in cm as a direction in the world."""
        return V((-v[0] * side, -v[1], v[2])) * CM

    def lay_joints(self):
        x, y, z = self.stretch
        low = max([j.get("radius", 28) for j in self.joint_specs if j.get("type") == "wheel"] + [0])  # stretching up starts at the axles
        self.level = lambda h: low + (h - low) * z
        self.sill = low * (1 - z) * CM
        todo, seen = list(self.joint_specs), {"body"}
        self.places["body"] = [Place({"name": "body"}, "Body", "body", None, 0, V((0, 0, 0)))]
        while todo:
            ready = [j for j in todo if j.get("on", "body").split("/")[0] in seen]
            if not ready:
                raise ValueError(f"joint {todo[0]['name']}: there is no joint {todo[0].get('on')} it could sit on.")
            for j in ready:
                todo.remove(j)
                kind = j.get("type", "joint")
                if kind not in JOINTS:
                    raise ValueError(f"joint {j['name']}: unknown type {kind}. Types: {', '.join(JOINTS)}")
                on, _, piece = j.get("on", "body").partition("/")
                made = []
                for host in self.places[on]:
                    sides = [host.side] if host.side else [1, -1] if j.get("mirror") else [0]
                    for s in sides:
                        at = list(j.get("at", (0, 0, 0)))
                        at = [at[0] * x, at[1] * y, at[2] if on != "body" else self.level(at[2])]
                        if on == "body" and kind in ("wheel", "track"):  # these always stand on the floor
                            at[2] = j.get("radius", 28) if kind == "wheel" else j.get("size", (34, 220, 54))[2] / 2
                        name = j["name"] + {0: "", 1: "-right", -1: "-left"}[s]
                        base = self.frame(host, piece).middle if piece else host.pos
                        made.append(Place(j, name, j["name"], host, s, base + self.cm(at, s or 1)))
                self.places[j["name"]] = made
                for p in made:
                    getattr(self, "lay_" + kind.replace("joint", "plain"), self.lay_plain)(p)
                seen.add(j["name"])

    def host_bone(self, p):
        """The bone a joint hangs from: limbs carry things at their end."""
        on, _, piece = p.spec.get("on", "body").partition("/")
        return self.sub.get((p.parent.name, piece), self.sub.get((p.parent.name, ""), p.parent.name)) if p.parent else None

    def lay_plain(self, p):
        self.bone(p.name, p.pos, p.pos + UP * 0.06, self.host_bone(p), 0.02)

    def lay_wheel(self, p):
        self.lay_plain(p)
        r = p.spec.get("radius", 28)
        p.r = r
        p.spokes = p.spec.get("spokes") or (5 if p.spec.get("style", "road") != "none" else 1)
        self.wheels.append(p)

    def lay_track(self, p):
        """A belt of links that travel around; every link is a bone of its own."""
        wide, long, high = p.spec.get("size", (34, 220, 54))
        long *= self.stretch[1]
        r = high / 2
        flat = max(4, long - high)
        around = 2 * flat + 2 * math.pi * r
        n = max(12, round(around / 17))
        p.pitch, p.flat, p.r, p.around, p.wide = around / n, flat, r, around, wide
        self.lay_plain(p)
        for i in range(n):
            q, _ = belt_point(p, i * p.pitch)
            b = f"{p.name}_l{i:02d}"
            self.bone(b, p.pos + q * CM, p.pos + q * CM + UP * 0.04, p.name, 0.01)
            p.bones.append(b)
        count = p.spec.get("wheels") or max(3, round(flat / 42) + 1)
        p.small = []
        for i in range(count):
            b = f"{p.name}_w{i}"
            y = flat * (i / (count - 1) - 0.5)
            self.bone(b, p.pos + V((0, -y, 0)) * CM, p.pos + V((0, -y, 0)) * CM + UP * 0.04, p.name, 0.01)
            p.small.append(b)
            p.bones.append(b)
        self.belts.append(p)

    def lay_leg(self, p):
        s = p.side or 1
        foot = p.spec.get("foot", (0, 0))
        hip = p.pos
        ankle = V((hip.x - foot[0] * s * CM, hip.y - foot[1] * CM, min(9 * CM, hip.z * 0.16)))
        way = p.spec.get("knee", "back")
        bend = {"back": V((0, 1, 0)), "forward": V((0, -1, 0)), "out": V((-s, 0, 0.9))}[way]
        d = ankle - hip
        # With a bent knee there is enough leg left for steps.
        knee = hip + d * (0.42 if way == "out" else 0.5) + bend * d.length * (0.55 if way == "out" else 0.3)
        floor = V((ankle.x, ankle.y, 0))
        n = p.name
        host = self.host_bone(p)
        for i, (a, b) in enumerate(((hip, knee), (knee, ankle), (ankle, floor), (floor, floor + V((0, -8 * CM, 0))))):
            self.bone(f"{n}_{i + 1}", a, b, host if i in (0, 3) else f"{n}_{i}", 0.02)
        p.line, p.host = (hip, knee, ankle, floor), host
        p.bones = [f"{n}_{i}" for i in (1, 2, 3, 4)]
        self.sub.update({(n, "thigh"): f"{n}_1", (n, "shin"): f"{n}_2", (n, "foot"): f"{n}_3", (n, ""): f"{n}_1"})
        self.legs.append((n, host, -s))

    def lay_arm(self, p):
        long = p.spec.get("length", 56)
        n, a = p.name, p.pos
        b, c = a - UP * long * 0.48 * CM, a - UP * long * CM
        self.bone(n, a, b, self.host_bone(p), 0.02)
        self.bone(n + "_fore", b, c, n, 0.02)
        self.bone(n + "_hand", c, c - UP * 0.05, n + "_fore", 0.02)
        p.line = (a, b, c)
        p.bones = [n, n + "_fore", n + "_hand"]
        hand = p.spec.get("hand", "claw")
        if hand == "claw":
            for i, x in enumerate((1, -1)):
                self.bone(f"{n}_f{i}", c + V((-x * 5, 0, -5)) * CM, c + V((-x * 5, 0, -12)) * CM, n + "_hand", 0.01)
                p.bones.append(f"{n}_f{i}")
        if hand in ("drill", "saw"):
            self.bone(n + "_tool", c - UP * 0.05, c - UP * 0.1, n + "_hand", 0.01)
            p.bones.append(n + "_tool")
            self.rotors.append(dict(bone=n + "_tool", axis="up" if hand == "drill" else "right", blades=2 if hand == "drill" else 12, speed=1, when="attack", side=p.side))
        self.sub.update({(n, "upper"): n, (n, "fore"): n + "_fore", (n, "hand"): n + "_hand", (n, ""): n + "_hand"})

    def lay_rotor(self, p):
        self.lay_plain(p)
        s = p.spec
        self.rotors.append(dict(bone=p.name, axis=s.get("axis", "up"), blades=s.get("blades", 3 if s.get("radius") else 1), speed=s.get("speed", 1), when=s.get("when", "always"), side=p.side))

    def lay_gun(self, p):
        self.lay_plain(p)
        if p.spec.get("style", "cannon") == "gatling":
            b = p.name + "_spin"
            self.bone(b, p.pos, p.pos + UP * 0.06, p.name, 0.01)
            p.bones.append(b)
            self.rotors.append(dict(bone=b, axis="forward", blades=6, speed=1, when="attack", side=p.side))

    # Shapes --------------------------------------------------------------------------------------

    def frame(self, p, piece=""):
        """Where parts of a joint are built. Pieces of limbs have their middle and their length axis."""
        s = p.side or 1
        right, front = V((-s, 0, 0)), V((0, -1, 0))
        unit = [CM * k for k in (self.stretch if p.base == "body" else (1, 1, 1))]
        ends = {"thigh": (0, 1), "shin": (1, 2), "upper": (0, 1), "fore": (1, 2)}.get(piece)
        if ends:
            a, b = p.line[ends[0]], p.line[ends[1]]
            up = (a - b).normalized()
            r = (right - up * right.dot(up)).normalized()
            f = up.cross(r) * s * -1
            return shapes.Area((a + b) / 2, r, f if f.dot(front) > 0 else -f, up, unit)
        mid = p.line[3] if piece == "foot" else p.line[2] if piece == "hand" else p.pos + (UP * self.sill if p.base == "body" else V((0, 0, 0)))
        return shapes.Area(mid, right, front, UP, unit)

    def put(self, area, bone, part):
        """Colors one part and ties it to its bone."""
        c = part.get("color", "color")
        color = self.palette.get(c, c)
        stuff = part.get("material") or {"dark": "cloth", "light": "glow", "glass": "glass"}.get(c) or self.stuff
        wear = self.d.get("wear", 0) if c not in ("light", "glass") else 0
        print_ = self.d.get("pattern") if c == "color" else None
        if isinstance(print_, str):
            print_ = {"type": print_, "size": 2.6}
        self.cloth = materials.Cloth({"type": "custom", "material": stuff, "wear": wear, "pattern": print_}, color, self.palette["accent"])
        for b in shapes.build(part, area):
            body = shapes.outward(*b)
            self.add("Custom", [body], color, bone, raw=True, sharp=True)
            self.hull.setdefault(bone, []).extend(corners(body[0]))

    def made_of(self, color):
        return self.cloth

    def own_parts(self):
        for i, part in enumerate(self.part_specs):
            on, _, piece = part.get("on", "body").partition("/")
            if on not in self.places:
                raise ValueError(f"part {i + 1} ({part['shape']}): there is no joint {on}. Joints: {', '.join(self.places)}")
            for p in self.places[on]:
                if part.get("side", "both") not in ("both", {1: "right", -1: "left"}.get(p.side, "both")):
                    continue
                if p.type == "leg" and piece not in ("thigh", "shin", "foot") or p.type == "arm" and piece not in ("upper", "fore", "hand"):
                    raise ValueError(f"part {i + 1} ({part['shape']}): say which piece of {on}: {on}/" + (f"thigh, {on}/shin or {on}/foot" if p.type == "leg" else f"upper, {on}/fore or {on}/hand"))
                try:
                    self.put(self.frame(p, piece), self.sub.get((p.name, piece), p.name), part)
                except (ValueError, IndexError, ZeroDivisionError) as exc:
                    raise ValueError(f"part {i + 1} ({part['shape']}): {exc}")

    def ready_parts(self):
        for group in list(self.places.values()):
            for p in group:
                make = getattr(self, "make_" + p.type, None)
                if make:
                    make(p)

    def make_wheel(self, p):
        style, r, w = p.spec.get("style", "road"), p.r, p.spec.get("width", 18)
        if style == "none":
            return
        A, flat = self.frame(p), {"rotate": [0, 0, 90]}
        put = lambda q: self.put(A, p.name, q)
        put(P("cylinder", (0, 0, 0), (r * 2, r * 2, w), "dark", bevel=0.35 if style == "road" else 0.2, sides=28, **flat))
        out = w / 2
        if style == "disc":
            put(P("cylinder", (out, 0, 0), (r * 1.3, r * 1.3, 2.4), "accent", sides=24, **flat))
            put(P("cylinder", (out + 1, 0, r * 0.34), (r * 0.2, r * 0.2, 3), "dark", copies={"count": 5, "around": "right"}, **flat))
        else:
            rim = r * (0.66 if style == "road" else 0.56)
            put(P("ring", (out - 0.6, 0, 0), (rim * 2.1, rim * 2.1, 5), "accent", thickness=r * 0.13, material="steel", **flat))
            put(P("cylinder", (out - 1.4, 0, 0), (rim * 1.9, rim * 1.9, 3.4), "#16181c", sides=24, material="cloth", **flat))
            put(P("box", (out + 0.4, 0, rim * 0.5), (2.6, r * 0.2, rim), "accent", material="steel", copies={"count": 5, "around": "right"}))
            put(P("cylinder", (out + 0.8, 0, 0), (r * 0.36, r * 0.36, 4), "accent", material="steel", **flat))
        if style == "offroad":
            put(P("box", (0, 0, r * 0.985), (w * 1.04, r * 0.2, r * 0.13), "dark", copies={"count": 15, "around": "right"}))

    def make_track(self, p):
        A = self.frame(p)
        for i, b in enumerate(b for b in p.bones if "_l" in b):
            q, angle = belt_point(p, i * p.pitch)
            turn = Matrix.Rotation(-math.radians(angle), 3, V((-1, 0, 0)))
            area = shapes.Area(p.pos + q * CM, turn @ V((-1, 0, 0)), turn @ V((0, -1, 0)), turn @ UP, (CM,) * 3)
            self.put(area, b, P("box", (0, 0, -2), (p.wide, p.pitch * 0.9, 4), "dark", bevel=0.3, material="steel"))
            self.put(area, b, P("box", (0, 0, 0.8), (p.wide * 0.94, p.pitch * 0.32, 3), "dark", bevel=0.3, material="steel"))
        n = len(p.small)
        for i, b in enumerate(p.small):
            r = p.r - 5
            gap = p.flat / max(1, n - 1)
            r = r if i in (0, n - 1) else min(r, gap * 0.47)
            y = p.flat * (i / (n - 1) - 0.5)
            low = 0 if i in (0, n - 1) else -(p.r - 5 - r)  # the wheels in between stand on the belt
            area = shapes.Area(p.pos + V((0, -y, low)) * CM, A.axes @ V((1, 0, 0)), V((0, -1, 0)), UP, (CM,) * 3)
            for x in (1, -1):
                self.put(area, b, P("cylinder", (x * p.wide * 0.3, 0, 0), (r * 2, r * 2, p.wide * 0.3), "color", rotate=[0, 0, 90], sides=20))
            self.put(area, b, P("cylinder", (p.wide * 0.46, 0, 0), (r * 0.8, r * 0.8, 3), "accent", rotate=[0, 0, 90], sides=12))
            self.put(area, b, P("cylinder", (p.wide * 0.45, 0, r * 0.62), (r * 0.22, r * 0.22, 2), "dark", rotate=[0, 0, 90], sides=8, copies={"count": 5, "around": "right"}))
            head, tail, parent = self.B[b]
            self.B[b] = (head + V((0, 0, low)) * CM, tail + V((0, 0, low)) * CM, parent)

    def make_leg(self, p):
        style = p.spec.get("style", "plain")
        if style == "none":
            return
        hip, knee, ankle, _ = p.line
        t = p.spec.get("thick", (hip - ankle).length / CM * 0.2)
        a, b = (hip - knee).length / CM, (knee - ankle).length / CM
        thigh, shin, foot = (lambda q, k=k, piece=piece: self.put(self.frame(p, piece), f"{p.name}_{k}", q) for k, piece in ((1, "thigh"), (2, "shin"), (3, "foot")))
        if style == "thin":
            thigh(P("cylinder", (0, 0, 0), (t * 0.62, t * 0.62, a), "color", sides=10))
            shin(P("cylinder", (0, 0, 0), (t * 0.24, t * 0.24, b), "accent", taper=2.4, sides=10))
            thigh(P("ball", (0, 0, -a / 2), (t * 0.95,) * 3, "dark", material="steel"))
            thigh(P("ball", (0, 0, a / 2), (t * 1.15,) * 3, "dark", material="steel"))
            high = ankle.z / CM
            foot(P("cylinder", (0, 0, high / 2), (t * 0.12, t * 0.12, high * 1.1), "dark", taper=2.2, sides=10))
            return
        heavy = style == "heavy"
        w = t * (1.25 if heavy else 1)
        thigh(P("box", (0, 0, 0), (w * 0.8, w * 0.9, a * 0.92), "color", taper=1.25, bevel=0.25))
        thigh(P("cylinder", (0, 0, a / 2), (w * 1.15, w * 1.15, w * 1.05), "dark", rotate=[0, 0, 90], material="steel"))
        thigh(P("cylinder", (0, 0, -a / 2), (w * 0.95, w * 0.95, w * 1.05), "accent", rotate=[0, 0, 90]))
        shin(P("box", (0, 0, -b * 0.04), (w * 0.62, w * 0.72, b * 0.9), "color" if heavy else "accent", taper=1.3, bevel=0.25))
        if heavy:
            shin(P("box", (0, w * 0.42, 0), (w * 0.72, w * 0.24, b * 0.55), "accent", bevel=0.3))
        for x in (1, -1):
            shin(P("cylinder", (x * w * 0.3, -w * 0.5, 0), (w * 0.17, w * 0.17, b * 0.7), "dark", material="steel", sides=10))
        high = ankle.z / CM
        foot(P("cylinder", (0, 0, high), (w * 0.66, w * 0.66, w * 0.84), "dark", rotate=[0, 0, 90], material="steel"))
        foot(P("box", (0, w * 0.22, high * 0.36), (w * 1.05, w * (1.9 if heavy else 1.5), high * 0.72), "color", taper=[0.8, 0.7], bevel=0.25))
        foot(P("box", (0, w * 0.22, high * 0.09), (w * 1.12, w * (2.0 if heavy else 1.6), high * 0.18), "dark"))

    def make_arm(self, p):
        if p.spec.get("style", "plain") == "none":
            return
        long = p.spec.get("length", 56)
        t = p.spec.get("thick", long * 0.2)
        a = long * 0.48
        b = long - a
        upper, fore, hand = (lambda q, bone=bone, piece=piece: self.put(self.frame(p, piece), bone, q) for bone, piece in ((p.name, "upper"), (p.name + "_fore", "fore"), (p.name + "_hand", "hand")))
        upper(P("ball", (0, 0, a / 2), (t * 1.5,) * 3, "accent"))
        upper(P("cylinder", (0, 0, 0), (t * 0.7, t * 0.7, a), "dark", material="steel", sides=12))
        upper(P("cylinder", (0, 0, -a / 2), (t * 1.05, t * 1.05, t * 1.05), "dark", rotate=[0, 0, 90], material="steel"))
        fore(P("box", (0, 0, 0), (t * 0.95, t * 0.95, b * 0.78), "color", taper=0.85, bevel=0.3))
        kind = p.spec.get("hand", "claw")
        k = t * 0.95
        if kind == "none":
            return
        hand(P("cylinder", (0, 0, -1), (k * 1.1, k * 1.1, 4), "dark", material="steel"))
        if kind == "claw":
            for i, x in enumerate((1, -1)):
                area = shapes.Area(self.B[f"{p.name}_f{i}"][0], V((-x, 0, 0)), V((0, -1, 0)), UP, (CM * k / 11,) * 3)
                self.put(area, f"{p.name}_f{i}", P("plate", (0, 0, 0), None, "accent", plane="front", points=[[-2, 2], [3, 1], [6, -7], [1, -17], [-3, -18], [1.5, -8], [-2, -3]], thickness=8, material="steel"))
        elif kind == "fist":
            hand(P("box", (0, 1, -k * 0.75), (k * 1.25, k * 1.35, k * 1.2), "accent", bevel=0.35))
            hand(P("box", (-k * 0.65, 0.6 * k, -k * 0.6), (k * 0.35, k * 0.6, k * 0.5), "accent", bevel=0.4))
        elif kind == "hammer":
            hand(P("cylinder", (0, 0, -k * 1.1), (k * 1.9, k * 1.9, k * 1.6), "accent", material="steel"))
        elif kind == "blade":
            hand(P("plate", (0, 0, 0), None, "accent", points=[[-k * 0.35, -2], [k * 0.45, -2], [k * 0.55, -k * 2.4], [-k * 0.1, -k * 3.6], [-k * 0.35, -k * 2.4]], thickness=2.6, material="steel"))
        elif kind == "drill":
            self.put(self.frame(p, "hand"), p.name + "_tool", P("cylinder", (0, 0, -4 - k * 1.1), (k * 0.1, k * 0.1, k * 2.2), "accent", taper=13, material="steel", sides=8))
            self.put(self.frame(p, "hand"), p.name + "_tool", P("box", (k * 0.36, 0, -4 - k * 0.7), (k * 0.3, k * 0.24, k * 1.2), "dark", rotate=[0, 0, -20], copies={"count": 2, "around": "up"}))
        elif kind == "saw":
            head = self.B[p.name + "_tool"][0]
            area = shapes.Area(head - UP * k * 0.8 * CM, V((-(p.side or 1), 0, 0)), V((0, -1, 0)), UP, (CM,) * 3)
            _, _, parent = self.B[p.name + "_tool"]
            self.B[p.name + "_tool"] = (area.middle, area.middle + UP * 0.05, parent)
            self.put(area, p.name + "_tool", P("cylinder", (0, 0, 0), (k * 2.5, k * 2.5, 1.8), "accent", rotate=[0, 0, 90], material="steel"))
            self.put(area, p.name + "_tool", P("box", (0, 0, k * 1.25), (1.8, k * 0.32, k * 0.32), "accent", rotate=[45, 0, 0], copies={"count": 12, "around": "right"}, material="steel"))
            hand(P("box", (k * 0.35, 0, -k * 0.7), (k * 0.25, k * 0.7, k * 1.4), "color"))

    def make_rotor(self, p):
        r = p.spec.get("radius")
        if not r:
            return
        axis, n = p.spec.get("axis", "up"), p.spec.get("blades", 3)
        A, lay = self.frame(p), {"rotate": list(LAYS[axis])}
        self.put(A, p.name, P("cylinder", (0, 0, 0), (r * 0.2, r * 0.2, r * 0.14), "dark", material="steel", **lay))
        at, size, tilt = {"up": ((r * 0.52, 0, 0), (r * 0.96, r * 0.13, 1.6), [14, 0, 0]), "forward": ((r * 0.52, 0, 0), (r * 0.96, 1.6, r * 0.17), [14, 0, 0]),
                          "right": ((0, 0, r * 0.52), (1.6, r * 0.17, r * 0.96), [0, 14, 0])}[axis]
        self.put(A, p.name, P("box", at, size, "dark", rotate=tilt, copies={"count": n, "around": axis}))
        tip = [x * 1.72 if x else 0 for x in at]
        self.put(A, p.name, P("box", tip, [s * (0.16 if s > r * 0.5 else 1.08) for s in size], "accent", rotate=tilt, copies={"count": n, "around": axis}))

    def make_gun(self, p):
        style = p.spec.get("style", "cannon")
        long = p.spec.get("length", {"cannon": 90, "machine-gun": 52, "gatling": 62, "laser": 62, "rockets": 40, "flamethrower": 54, "none": 0}[style])
        c = p.spec.get("caliber", {"cannon": long * 0.12, "machine-gun": 7, "gatling": 18, "laser": 10, "rockets": 30, "flamethrower": 12, "none": 1}[style])
        n = p.spec.get("count", 1)
        A, ahead = self.frame(p), {"rotate": [90, 0, 0]}
        for i in range(n):
            x = (i - (n - 1) / 2) * c * (2.1 if style != "rockets" else 1.15)
            put = lambda q, bone=p.name: self.put(A, bone, q)
            if style == "cannon":
                put(P("box", (x, long * 0.06, 0), (c * 2, long * 0.2, c * 2.1), "color", bevel=0.3))
                put(P("cylinder", (x, long * 0.52, 0), (c * 1.12, c * 1.12, long * 0.84), "color", taper=0.86, **ahead))
                put(P("cylinder", (x, long * 0.42, 0), (c * 1.45, c * 1.45, long * 0.14), "color", **ahead))
                put(P("cylinder", (x, long * 0.94, 0), (c * 1.7, c * 1.7, long * 0.12), "accent", **ahead))
                put(P("cylinder", (x, long * 0.998, 0), (c * 0.85, c * 0.85, 1), "#0c0d10", **ahead))
            elif style == "machine-gun":
                put(P("box", (x, long * 0.12, 0), (c * 1.5, long * 0.44, c * 2), "dark", material="steel", bevel=0.2))
                put(P("cylinder", (x, long * 0.62, 0), (c * 0.75, c * 0.75, long * 0.66), "dark", material="steel", **ahead))
                put(P("cylinder", (x, long * 0.94, 0), (c * 1.15, c * 1.15, long * 0.12), "accent", **ahead))
                put(P("box", (x, long * 0.06, -c * 1.4), (c * 1.1, long * 0.22, c * 1.4), "accent"))
            elif style == "gatling":
                put(P("cylinder", (x, long * 0.1, 0), (c * 1.2, c * 1.2, long * 0.34), "color", **ahead))
                b = p.name + "_spin"
                put(P("cylinder", (x, long * 0.64, c * 0.3), (c * 0.3, c * 0.3, long * 0.72), "dark", material="steel", sides=10, copies={"count": 6, "around": "forward"}, **ahead), b)
                for y in (0.44, 0.92):
                    put(P("cylinder", (x, long * y, 0), (c, c, long * 0.05), "accent", material="steel", **ahead), b)
            elif style == "laser":
                put(P("box", (x, long * 0.18, 0), (c * 1.5, long * 0.5, c * 1.6), "color", bevel=0.35))
                put(P("cylinder", (x, long * 0.64, 0), (c * 0.6, c * 0.6, long * 0.6), "dark", material="steel", **ahead))
                put(P("ring", (x, long * 0.52, 0), (c * 1.25, c * 1.25, c * 0.36), "light", thickness=c * 0.3, copies={"count": 3, "step": [0, long * 0.14, 0]}, **ahead))
                put(P("ball", (x, long * 0.96, 0), (c * 0.8, c * 0.8, c * 0.8), "light"))
            elif style == "rockets":
                put(P("box", (x, long * 0.3, 0), (c, long, c), "color", bevel=0.12))
                for u in (-1, 1):
                    for w in (-1, 1):
                        put(P("cylinder", (x + u * c * 0.24, long * 0.8, w * c * 0.24), (c * 0.4, c * 0.4, 2), "#0c0d10", **ahead))
                        put(P("cylinder", (x + u * c * 0.24, long * 0.82, w * c * 0.24), (c * 0.03, c * 0.03, c * 0.26), "#d8402c", taper=9, rotate=[-90, 0, 0]))
            elif style == "flamethrower":
                put(P("cylinder", (x, long * 0.45, 0), (c * 0.6, c * 0.6, long * 0.8), "dark", material="steel", **ahead))
                put(P("cylinder", (x, long * 0.92, 0), (c * 0.85, c * 0.85, long * 0.18), "accent", taper=1.5, **ahead))
                put(P("pill", (x, 0, c * 0.9), (c * 1.3, c * 1.3, long * 0.6), "#c8402c", **ahead))
        p.long = max(long, 12)
        p.recoil = {"cannon": 0.2, "machine-gun": 0.07, "gatling": 0.05, "laser": 0.1, "rockets": 0.16, "flamethrower": 0.03, "none": 0.1}[style] * p.long

    def find_muzzles(self):
        for group in self.places.values():
            for p in group:
                if p.type == "gun":
                    pts = [q for b in p.bones for q in self.hull.get(b, [])] or [p.pos]
                    far = min(q.y for q in pts)
                    end = [q for q in pts if q.y < far + 1.5 * CM]
                    mid = sum(end, V((0, 0, 0))) / len(end)
                    self.muzzles.append((p.name, V((mid.x, far, mid.z))))

    # All together --------------------------------------------------------------------------------

    def build(self):
        self.bone("Body", V((0, 0, 0)), V((0, 0, 0.1)), None, 0.05)
        self.lay_joints()
        self.ready_parts()
        self.own_parts()
        if not self.parts:
            raise ValueError("This machine has no parts that can be seen.")
        self.find_muzzles()
        pts = [q for v in self.hull.values() for q in v]
        self.top = max(q.z for q in pts)
        self.wide = max(max(abs(q.x), abs(q.y)) for q in pts) * 2
        own = self.hull.get("Body", pts)
        ground = [p for p in self.wheels if p.parent.base == "body"]
        # Two wheels in a row lean with the body around the line where they stand.
        self.leans = bool(ground) and not self.belts and max(abs(p.pos.x) for p in ground) < 6 * CM
        rolls = [p.r for p in ground] + [p.r for p in self.belts]
        middle = (min(q.z for q in own) + max(q.z for q in own)) / 2
        self.mid = V((0, 0, 0 if self.leans else max(rolls) * CM if rolls else middle))
        self.objects = []
        data = bpy.data.armatures.new("Armature")
        arm = bpy.data.objects.new("Armature", data)
        bpy.context.scene.collection.objects.link(arm)
        bpy.context.view_layer.objects.active = arm
        bpy.ops.object.mode_set(mode="EDIT")
        for name, (a, b, parent) in self.B.items():
            e = data.edit_bones.new(name)
            e.head, e.tail, e.roll = a, b, 0
            if parent:
                e.parent = data.edit_bones[parent]
        bpy.ops.object.mode_set(mode="OBJECT")
        self.arm = arm
        for obj, co, bind in self.parts:
            self.write_weights(obj, [bind], np.ones((len(co), 1)))
        size = self.d.get("size", 1)
        arm.scale = (size,) * 3
        self.objects = [arm] + [p[0] for p in self.parts]
        bpy.context.view_layer.update()
        return self.objects


def corners(pts, k=0.7071):
    """The points of a body that reach farthest, enough to know where it touches something."""
    co = np.array([list(p) for p in pts])
    ways = np.array([(x, y, z) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if x or y or z], float)
    return [pts[i] for i in sorted(set((co @ ways.T).argmax(0).tolist()))]


def belt_point(p, s):
    """Place (cm from the middle of the track, in the world's directions) and pitch in degrees at length s of the belt.

    s grows the way the links move when the machine drives forward: back along the floor, up behind,
    forward on top, down in front.
    """
    s %= p.around
    half, bow = p.flat / 2, math.pi * p.r
    if s < p.flat:
        return V((0, -(half - s), -p.r)), 180.0
    s -= p.flat
    if s < bow:
        a = s / p.r
        return V((0, half + math.sin(a) * p.r, -math.cos(a) * p.r)), 180 + math.degrees(a)
    s -= bow
    if s < p.flat:
        return V((0, half - s, p.r)), 360.0
    a = (s - p.flat) / p.r
    return V((0, -half - math.sin(a) * p.r, math.cos(a) * p.r)), 360 + math.degrees(a)
