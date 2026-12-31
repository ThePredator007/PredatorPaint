"""Builds rigged animals and monsters from a species name plus changes, without any model files.

Units are those of character_builder: a normal human is 1 tall, so a wolf stands right next to one.
Creatures stand on z = 0 around the origin and face -Y; their right side is -X.
"""
import math
import random

import bpy
import numpy as np
from mathutils import Matrix, Vector

import materials
from character_builder import Character, ball, block, capsule, chain, shade, smooth01, spike

SIDES = (("R", -1), ("L", 1))
V = Vector

# trunk: length, shoulder height, hip height; chest, belly, hips: half width and half height; leg: radius
_BEAST = dict(plan="walker", pairs=2, length=0.42, front=0.42, back=0.40, chest=(0.105, 0.125), belly=(0.082, 0.092), hips=(0.086, 0.098), leg=0.032, gap=0.07,
              sprawl=0.0, foot="paw", neck=0.16, neckUp=35, neckR=0.075, head=0.105, snout=0.13, snoutR=0.046, face="furry", ears="pointed", tail=("bushy", 0.34),
              horns=None, wings=None, spikes=None, mane=False, teeth="fangs", pattern="none", eyes="angry", attack="bite", flying=0.0)
SCALY = ("dragon", "snake", "lizard", "raptor")  # what their skin looks like when no material is chosen
FURRY = ("wolf", "bear", "boar", "panther", "lion", "horse", "deer", "rat", "bat")
SPECIES = {
    "wolf": dict(_BEAST, color="#7d8494", belly2="#d9d6cf", accent="#4a4f5c", eye="#f0c040", mane=True),
    "bear": dict(_BEAST, length=0.46, front=0.45, back=0.42, chest=(0.175, 0.185), belly=(0.18, 0.18), hips=(0.168, 0.172), leg=0.06, gap=0.11, neck=0.12, neckUp=20, neckR=0.13,
                 head=0.145, snout=0.115, snoutR=0.062, ears="round", tail=("stub", 0.07), color="#7a5236", belly2="#a87a52", accent="#4e3322", eye="#2a1a10", attack="claw"),
    "boar": dict(_BEAST, length=0.38, front=0.34, back=0.32, chest=(0.14, 0.165), belly=(0.13, 0.14), hips=(0.115, 0.125), leg=0.034, gap=0.08, foot="hoof", neck=0.09, neckUp=-5, neckR=0.125,
                 head=0.12, snout=0.15, snoutR=0.054, face="snouted", ears="pointed", tail=("thin", 0.16), spikes="bristle", teeth="tusks", color="#6b4a3a", belly2="#8a6650", accent="#33241e", eye="#e05030", attack="charge"),
    "panther": dict(_BEAST, length=0.46, front=0.38, back=0.38, chest=(0.09, 0.105), belly=(0.074, 0.08), hips=(0.084, 0.092), leg=0.031, neck=0.13, neckUp=30, neckR=0.066, head=0.1, snout=0.07, snoutR=0.05,
                    ears="round", tail=("thick", 0.5), color="#34323f", belly2="#45424f", accent="#22202a", eye="#7ae05a", attack="pounce"),
    "lion": dict(_BEAST, length=0.46, front=0.44, back=0.42, chest=(0.115, 0.13), belly=(0.09, 0.098), hips=(0.095, 0.105), leg=0.04, neck=0.14, neckUp=32, neckR=0.085, head=0.115, snout=0.08, snoutR=0.058,
                 ears="round", tail=("tuft", 0.42), mane="full", color="#d29a4e", belly2="#ecd2a0", accent="#8a4a22", eye="#6a3a10", attack="pounce"),
    "horse": dict(_BEAST, length=0.5, front=0.62, back=0.62, chest=(0.12, 0.15), belly=(0.12, 0.135), hips=(0.12, 0.14), leg=0.036, gap=0.075, foot="hoof", neck=0.32, neckUp=55, neckR=0.085, head=0.1, snout=0.2, snoutR=0.055,
                  face="long", tail=("hair", 0.42), mane="crest", teeth=None, eyes="dot", color="#8a5a3a", belly2="#9a6a48", accent="#2e211c", eye="#2a1a10", attack="kick-back"),
    "deer": dict(_BEAST, length=0.4, front=0.52, back=0.52, chest=(0.09, 0.115), belly=(0.085, 0.1), hips=(0.088, 0.105), leg=0.024, gap=0.06, foot="hoof", neck=0.26, neckUp=58, neckR=0.058, head=0.09, snout=0.13, snoutR=0.04,
                 face="long", ears="leaf", tail=("stub", 0.08), horns=("antlers", "#c9b28a", 1.0), teeth=None, eyes="dot", pattern="spots", color="#b07842", belly2="#efe2cc", accent="#f0e4cc", eye="#241810", attack="headbutt"),
    "rat": dict(_BEAST, length=0.24, front=0.15, back=0.17, chest=(0.075, 0.08), belly=(0.09, 0.09), hips=(0.095, 0.1), leg=0.018, gap=0.055, neck=0.06, neckUp=15, neckR=0.062, head=0.08, snout=0.09, snoutR=0.03,
                ears="big", tail=("bare", 0.42), color="#6f6660", belly2="#a89c90", accent="#d89a94", eye="#e03838", attack="bite"),
    "lizard": dict(_BEAST, length=0.44, front=0.19, back=0.19, chest=(0.095, 0.075), belly=(0.105, 0.078), hips=(0.09, 0.072), leg=0.03, gap=0.08, sprawl=1.0, foot="claw", neck=0.11, neckUp=18, neckR=0.062, head=0.09, snout=0.15, snoutR=0.05,
                   face="scaly", ears=None, tail=("taper", 0.6), spikes="small", color="#5d8a4a", belly2="#cfcf90", accent="#36583a", eye="#f0b030", pattern="stripes", attack="bite"),
    "raptor": dict(_BEAST, pairs=1, length=0.34, front=0.5, back=0.46, chest=(0.085, 0.1), belly=(0.085, 0.095), hips=(0.088, 0.1), leg=0.042, gap=0.075, foot="claw", neck=0.24, neckUp=58, neckR=0.052, head=0.1, snout=0.16, snoutR=0.05,
                   face="scaly", ears=None, tail=("taper", 0.6), arms=True, spikes="small", pattern="stripes", color="#4f8a86", belly2="#dcd6a8", accent="#28505c", eye="#f0d030", attack="pounce"),
    "chicken": dict(_BEAST, pairs=1, length=0.13, front=0.24, back=0.24, chest=(0.092, 0.1), belly=(0.098, 0.1), hips=(0.085, 0.09), leg=0.014, gap=0.045, foot="talon", neck=0.13, neckUp=68, neckR=0.05, head=0.07, snout=0.05, snoutR=0.026,
                    face="beak", ears=None, tail=("fan", 0.17), wings=("feather", 0.3), comb=True, teeth=None, eyes="dot", color="#f0e8dc", belly2="#fbf6ee", accent="#d8c8b0", eye="#241810", attack="bite"),
    "dragon": dict(_BEAST, length=0.58, front=0.52, back=0.5, chest=(0.15, 0.17), belly=(0.135, 0.145), hips=(0.13, 0.14), leg=0.058, gap=0.115, sprawl=0.25, foot="claw", neck=0.36, neckUp=52, neckR=0.085, head=0.135, snout=0.2, snoutR=0.07,
                   face="scaly", ears=None, tail=("spade", 0.8), horns=("swept", "#e6d9b8", 1.0), wings=("bat", 1.0), spikes="large", color="#b23a34", belly2="#e8c07a", accent="#6a1f2a", eye="#ffd040", attack="breath"),
    "spider": dict(plan="walker", pairs=4, body="spider", radius=0.4, front=0.2, size3=(0.1, 0.11, 0.075), rear=(0.15, 0.17, 0.13), leg=0.02, foot="tip", tail=None, neck=0, color="#3d3547", belly2="#5a4d66", accent="#c83a3a", eye="#ff4040", eyes="glow",
                   teeth="fangs", pattern="mark", wings=None, spikes=None, horns=None, attack="pounce", flying=0.0),
    "scorpion": dict(plan="walker", pairs=4, body="scorpion", radius=0.32, front=0.15, size3=(0.11, 0.15, 0.06), rear=(0.095, 0.13, 0.055), leg=0.018, foot="tip", tail=("sting", 0.56), claws=1.0, neck=0, color="#a8642e", belly2="#c98a4a", accent="#5e2f1c",
                     eye="#201410", eyes="dot", teeth="fangs", pattern="bands", wings=None, spikes=None, horns=None, attack="sting", flying=0.0),
    "beetle": dict(plan="walker", pairs=3, body="beetle", radius=0.27, front=0.16, size3=(0.115, 0.08, 0.08), rear=(0.15, 0.18, 0.125), leg=0.021, foot="tip", tail=None, neck=0, color="#2f5f6e", belly2="#28333c", accent="#d8a840", eye="#201410", eyes="dot",
                   teeth="fangs", pattern="none", wings=None, spikes=None, horns=("rhino", None, 1.0), attack="headbutt", flying=0.0),
    "crab": dict(plan="walker", pairs=3, body="crab", radius=0.31, front=0.16, size3=(0.19, 0.12, 0.08), rear=None, leg=0.021, foot="tip", tail=None, claws=1.5, neck=0, color="#d0583a", belly2="#f0c8a0", accent="#8e2f28", eye="#201410", eyes="stalk",
                 teeth=None, pattern="none", wings=None, spikes=None, horns=None, attack="claw", flying=0.0),
    "snake": dict(plan="serpent", length=1.5, thick=0.048, head=0.075, snout=0.075, snoutR=0.042, face="scaly", color="#5c9a48", belly2="#e0dc9a", accent="#2f5a34", eye="#f0c030", eyes="angry", pattern="bands", hood=False, teeth="fangs", tail=None,
                  wings=None, spikes=None, horns=None, ears=None, attack="bite", flying=0.0),
    "cobra": dict(plan="serpent", length=1.6, thick=0.05, head=0.075, snout=0.075, snoutR=0.042, face="scaly", color="#8a6a3c", belly2="#ecd8a0", accent="#3c2a22", eye="#ff5030", eyes="angry", pattern="bands", hood=True, teeth="fangs", tail=None,
                  wings=None, spikes=None, horns=None, ears=None, attack="bite", flying=0.0),
    "worm": dict(plan="serpent", length=1.5, thick=0.1, head=0.1, snout=0.02, snoutR=0.08, face="maw", color="#c88a7a", belly2="#e8bca4", accent="#8a4a4a", eye="#201410", eyes=None, pattern="rings", hood=False, teeth="ring", tail=None,
                 wings=None, spikes=None, horns=None, ears=None, attack="bite", flying=0.0),
    "bat": dict(_BEAST, pairs=1, length=0.09, front=0.14, back=0.13, chest=(0.072, 0.08), belly=(0.062, 0.07), hips=(0.05, 0.056), leg=0.012, gap=0.03, foot="talon", neck=0.045, neckUp=45, neckR=0.055, head=0.09, snout=0.035, snoutR=0.034,
                face="furry", ears="bat", tail=None, wings=("bat", 0.5), color="#5a4468", belly2="#8a6a8e", accent="#3a2a48", eye="#ffd040", eyes="glow", flying=0.42, attack="bite"),
    "crow": dict(_BEAST, pairs=1, length=0.13, front=0.17, back=0.16, chest=(0.068, 0.072), belly=(0.064, 0.066), hips=(0.052, 0.056), leg=0.011, gap=0.032, foot="talon", neck=0.055, neckUp=42, neckR=0.05, head=0.068, snout=0.08, snoutR=0.024,
                 face="beak", ears=None, tail=("fan", 0.2), wings=("feather", 0.46), teeth=None, color="#2e3140", belly2="#3c4052", accent="#1f212c", beak="#3a3a40", eye="#f0c040", eyes="normal", flying=0.42, attack="bite"),
    "slime": dict(plan="blob", radius=0.23, tall=0.36, color="#58c86a", belly2="#a8f0a0", accent="#2f8a4c", eye="#1c2a24", eyes="dot", teeth=None, tail=None, wings=None, spikes=None, horns=None, attack="slam", flying=0.0, pattern="none"),
    "mushroom": dict(plan="blob", radius=0.125, tall=0.4, cap=0.2, color="#e8dcc4", belly2="#f4ecdc", accent="#c8403a", eye="#241810", eyes="angry", teeth=None, tail=None, wings=None, spikes=None, horns=None, attack="slam", flying=0.0, pattern="spots"),
    "eyeball": dict(plan="floater", radius=0.2, color="#8a4a8e", belly2="#c890b8", accent="#4e2a5c", eye="#f0b030", eyes="giant", teeth="fangs", tail=None, stalks=6, wings=None, spikes=None, horns=None, attack="breath", flying=0.42, pattern="none"),
    "ghost": dict(plan="floater", radius=0.17, color="#dfe8f4", belly2="#b8c8e4", accent="#8a9cc8", eye="#1c2030", eyes="hollow", teeth=None, tail=None, sheet=True, wings=None, spikes=None, horns=None, attack="slam", flying=0.2, pattern="none"),
}
BUILD = {"lean": 0.84, "normal": 1.0, "bulky": 1.22}


class Creature(Character):
    """Shares coloring, melting and materials with Character; body, bones and binding are its own."""

    def __init__(self, design):
        kind = design.get("species")
        if kind not in SPECIES:
            raise ValueError(f"unknown species {kind}. Species: {', '.join(SPECIES)}")
        s = dict(SPECIES[kind])
        self.d = design
        s["color"] = design.get("color", s["color"])
        s["belly2"] = design.get("bellyColor", s["belly2"] if "color" not in design else shade(design["color"], 1.35))
        s["accent"] = design.get("accent", s["accent"] if "color" not in design else shade(design["color"], 0.55))
        e = design.get("eyes") or {}
        s["eye"], s["eyes"] = e.get("color", s["eye"]), e.get("style", s["eyes"])
        self.eyeSize = e.get("size", 1)
        for k in ("ears", "spikes", "teeth", "pattern", "mane"):
            if k in design:
                s[k] = None if design[k] == "none" else design[k]
        fat = BUILD[design.get("build", "normal")]
        for k in ("chest", "belly", "hips"):
            if k in s:
                s[k] = tuple(v * fat for v in s[k])
        for k in ("leg", "neckR", "thick"):
            if k in s:
                s[k] *= fat ** 0.7
        if s.get("gap"):
            s["gap"] *= fat
        legs = design.get("legLength", 1)
        for k in ("front", "back"):
            if k in s:
                s[k] *= legs
        if s["plan"] == "walker" and "body" in s:
            s["radius"] *= legs
            s["pairs"] = design.get("legPairs", s["pairs"])
        for key, name in (("neckLength", "neck"), ("bodyLength", "length"), ("snoutLength", "snout")):
            if name in s:
                s[name] *= design.get(key, 1)
        h = design.get("headSize", 1)
        for k in ("head", "snout", "snoutR"):
            if k in s:
                s[k] *= h
        t = design.get("tail")
        if t and s.get("plan") == "walker":
            old = s.get("tail") or ("taper", 0.35)
            s["tail"] = None if t.get("style") == "none" else (t.get("style", old[0]), old[1] * t.get("length", 1))
        if "horns" in design:
            o, old = design["horns"], s.get("horns") or ("curved", "#e6d9b8", 1.0)
            s["horns"] = None if o.get("style") == "none" else (o.get("style", old[0]), o.get("color", old[1]), o.get("size", 1.0))
        if "wings" in design:
            o, old = design["wings"], s.get("wings") or ("bat", 0.8 if s.get("length", 0) > 0.3 else 0.5)
            s["wings"] = None if o.get("style") == "none" else (o.get("style", old[0]), old[1] * o.get("size", 1))
        self.wingColor = (design.get("wings") or {}).get("color")
        self.s, self.kind = s, kind
        self.cloth = materials.Cloth({"type": "hide", **{k: design[k] for k in ("material", "wear") if k in design}}, s["color"], s["accent"])
        self.cloth.coat = "scaly" if s.get("face") == "scaly" or kind in SCALY else "coat" if kind in FURRY else "hide"
        self.rng = random.Random(design.get("seed", 1))
        self.parts, self.chains, self.objects = [], {}, []
        self.B = {}  # bone -> (head, tail, parent)
        self.K = {}  # bone -> thickness, for binding and for touching the ground
        self.legs = []  # (name, parent, side)
        self.tails = []  # chains that wave
        self.wing = {}
        self.lift = s["flying"]
        self.top = 0.5

    def made_of(self, color):
        return self.cloth if color == self.s["color"] else None

    def bone(self, name, a, b, parent, k):
        self.B[name] = (V(a), V(b), parent)
        self.K[name] = k

    # Pattern paint -------------------------------------------------------------------------------

    def coat(self, under=None, extra=None):
        """Belly, stripes, spots. under(co) marks what is belly."""
        s, rng = self.s, random.Random(self.d.get("seed", 1))
        def paint(co):
            out = []
            belly = under(co) if under else np.zeros(len(co), bool)
            y, x = co[:, 1], co[:, 0]
            if s["pattern"] == "stripes":
                wob = np.sin(np.abs(x) * 40 + 1.3) * 0.5
                out.append(((np.sin(y * 75 + wob) > 0.45) & ~belly, s["accent"]))
            elif s["pattern"] == "bands":
                out.append(((np.sin(y * 52) > 0.35) & ~belly, s["accent"]))
            elif s["pattern"] == "rings":
                out.append((np.sin(y * 70) > 0.72, s["accent"]))
            elif s["pattern"] == "spots":
                upper = np.nonzero(~belly)[0]
                hit = np.zeros(len(co), bool)
                for _ in range(26):
                    if len(upper):
                        c = co[upper[rng.randrange(len(upper))]]
                        hit |= np.linalg.norm(co - c, axis=1) < rng.uniform(0.01, 0.018) * (1.6 if s["plan"] == "blob" else 1)
                out.append((hit & ~belly, s["accent"]))
            out.append((belly, s["belly2"]))
            return out + (extra(co) if extra else [])
        return paint

    # Eyes ----------------------------------------------------------------------------------------

    def eye(self, c, gaze, r, bone, lid=0.0, skin=None):
        """One eyeball that looks along gaze. lid: 0 open, positive = angry lid sloping to the nose."""
        s, c, gaze = self.s, V(c), V(gaze).normalized()
        r *= self.eyeSize
        style = s["eyes"]
        g = np.array(gaze)
        verts = ball(c, r, None, *((72, 54) if r > 0.06 else (32, 24)))
        def look(co):
            d = (co - np.array(c)) / r
            a = d @ g
            if style == "glow":
                return [(a > -2, s["eye"]), (a > 0.86, "#ffffff")]
            if style == "dot":
                up = d @ np.array((gaze + V((0, 0, 0.9)) + V((-0.35, 0, 0))).normalized())
                return [(a > -2, s["eye"]), (up > 0.94, "#ffffff")]
            up = d @ np.array((gaze + V((-0.3, 0, 0.45))).normalized())
            return [(a > -2, "#f6f2e8"), (a > 0.66, s["eye"]), (a > 0.86, "#15121a"), (up > 0.965, "#ffffff")]
        self.add("Eye", [verts], "#ffffff", bone, raw=True, paint=look)
        if style in ("angry", "tired") and skin:
            side = 1 if c.x > 0 else -1
            up = V((-side * lid * 0.5, -0.1, 1)).normalized() if style == "angry" else V((0, 0.1, 1))
            cut = 0.42 if style == "angry" else 0.1
            self.add("Lid", [ball(c, r * 1.13, None, 24, 18)], skin, bone, raw=True, cut=lambda p: (p - c).dot(up) < r * cut or (p - c).dot(gaze) < -r * 0.7)

    # Heads ---------------------------------------------------------------------------------------

    def beast_head(self, at, parent_dir=None):
        """Skull at `at`, muzzle along -Y. Bones Head and Jaw."""
        s, r, L, m = self.s, self.s["head"], self.s["snout"], self.s["snoutR"]
        c = V(at)
        face = s["face"]
        tip = c + V((0, -r * 0.72 - L, -r * 0.24))
        root = c + V((0, -r * 0.45, -r * 0.16))
        hinge = c + V((0, -r * 0.12, -r * 0.5))
        self.bone("Head", c, c + V((0, -r * 0.9, 0)), "Neck2", r)
        self.bone("Jaw", hinge, V((0, tip.y + L * 0.15, tip.z - m * 0.7)), "Head", m)
        self.top = max(self.top, c.z + r)
        P = [ball(c, (r * 0.92, r, r * 0.88))]
        if face == "maw":
            P = [ball(c, (r * 1.05, r, r * 1.05))]
        elif face == "beak":
            pass
        else:
            wide = {"scaly": 1.15, "long": 0.9, "snouted": 1.0}.get(face, 1.0)
            P += [capsule(root, tip, m * 1.35 * wide, m * (1.0 if face != "furry" else 0.82))]
            if face == "furry":
                for x in (-1, 1):
                    P.append(ball(c + V((x * r * 0.5, -r * 0.3, -r * 0.32)), r * 0.5))
            if face == "scaly":
                for x in (-1, 1):
                    P.append(capsule(c + V((x * r * 0.5, -r * 0.05, r * 0.42)), c + V((x * r * 0.34, -r * 0.95, r * 0.24)), r * 0.24, r * 0.16))
                    P.append(ball(tip + V((x * m * 0.5, m * 0.3, m * 0.62)), m * 0.4))
        zmid = c.z - r * 0.2
        def extra(co):
            f = []
            if face in ("furry", "long", "snouted") :
                pale = (co[:, 1] < c.y - r * 0.5) & (co[:, 2] < zmid - m * 0.1)
                f.append((pale, s["belly2"]))
            return f
        self.add("Skull", P, s["color"], "Head", 0.0062, 3, paint=self.coat(None, extra) if s["pattern"] in ("none", None, "stripes") else lambda co: extra(co))
        # Mouth: the lower jaw is its own part, dark inside
        if face == "beak":
            bk = s.get("beak", "#e8a030")
            a = c + V((0, -r * 0.7, -r * 0.05))
            t = a + V((0, -L - r * 0.25, -m * 0.7))
            self.add("Beak", [capsule(a, t, m * 1.15, m * 0.2)], bk, "Head", raw=True)
            self.add("BeakLow", [capsule(a + V((0, 0, -m * 0.8)), t + V((0, L * 0.3, -m * 0.35)), m * 0.75, m * 0.18)], shade(bk, 0.8), "Jaw", raw=True)
            if s.get("comb"):
                self.add("Comb", [ball(c + V((0, r * (0.55 - 0.42 * i), r * (0.95 + 0.12 * math.sin(i * 1.4)))), (r * 0.12, r * 0.26, r * 0.32)) for i in range(4)], "#d8382e", "Head", 0.005, 1)
                self.add("Wattle", [ball(a + V((0, r * 0.12, -r * 0.75)), (r * 0.14, r * 0.16, r * 0.32))], "#d8382e", "Jaw", raw=True)
        elif face == "maw":
            self.add("Maw", [ball(c + V((0, -r * 0.62, 0)), (r * 0.72, r * 0.42, r * 0.72))], "#4a1420", "Head", raw=True)
            T = []
            for i in range(12):
                a = 2 * math.pi * i / 12
                q = c + V((math.cos(a) * r * 0.76, -r * 0.82, math.sin(a) * r * 0.76))
                T.append(spike(q, c + V((math.cos(a) * r * 0.3, -r * 1.3, math.sin(a) * r * 0.3)), r * 0.12))
            self.add("Teeth", T, "#f2e8d0", "Head", raw=True)
        else:
            low = capsule(hinge + V((0, 0, r * 0.12)), V((0, tip.y + L * 0.2, tip.z - m * 0.75)), m * 1.1, m * 0.66)
            self.add("JawPart", [low], s["belly2"] if face != "scaly" else shade(s["color"], 0.92), "Jaw", 0.0055, 2)
            self.add("Mouth", [capsule(hinge + V((0, -r * 0.1, r * 0.22)), V((0, tip.y + L * 0.16, tip.z - m * 0.52)), m * 0.98, m * 0.66)], "#5a1624", "Jaw", raw=True)
            self.add("Tongue", [capsule(hinge + V((0, -r * 0.3, r * 0.28)), V((0, tip.y + L * 0.3, tip.z - m * 0.2)), m * 0.5, m * 0.4)], "#d8606a", "Jaw", raw=True)
            if face == "furry":
                self.add("Nose", [ball(tip + V((0, -m * 0.55, m * 0.42)), (m * 0.52, m * 0.4, m * 0.38))], "#1c181e", "Head", raw=True)
            elif face == "snouted":
                self.add("Snout", [capsule(tip + V((0, 0, 0)), tip + V((0, -m * 0.75, 0)), m * 1.08, m * 1.0)], shade("#d09080", 0.9), "Head", raw=True)
                self.add("Nostril", [ball(tip + V((x * m * 0.4, -m * 1.6, 0)), m * 0.24) for x in (-1, 1)], "#3a1c1c", "Head", raw=True)
            else:
                self.add("Nostril", [ball(tip + V((x * m * 0.5, -m * 0.62, m * 0.6)), m * 0.2) for x in (-1, 1)], "#1c181e", "Head", raw=True)
            if s["teeth"] == "tusks":
                for x in (-1, 1):
                    a = V((x * m * 1.0, tip.y + L * 0.32, tip.z - m * 0.5))
                    self.add("Tusk", chain([a, a + V((x * 0.9, -0.5, 0.3)) * m, a + V((x * 1.2, -0.9, 1.7)) * m], [m * 0.34, m * 0.27, m * 0.05]), "#f2e8d0", "Head", 0.005, 1)
            elif s["teeth"]:
                T = [spike(V((x * m * (0.62 - 0.12 * (i == 0)), tip.y + L * u, tip.z - m * 0.42)), V((x * m * 0.6, tip.y + L * u - m * 0.05, tip.z - m * (1.25 if i == 0 else 0.85))), m * 0.2) for x in (-1, 1) for i, u in enumerate((0.06, 0.4, 0.68))]
                self.add("Teeth", T, "#f6f0e0", "Head", raw=True)
        # Eyes high on the skull so they read from above
        if s["eyes"]:
            if face in ("long", "beak"):
                spot, gaze, er = V((0.72, -0.42, 0.26)), V((0.75, -0.7, 0.35)), 0.25
            else:
                spot, gaze, er = V((0.47, -0.74, 0.42)), V((0.3, -1, 0.42)), 0.31
            for x in (-1, 1):
                q = c + V((spot.x * x, spot.y, spot.z)) * r
                self.eye(q, V((gaze.x * x, gaze.y, gaze.z)), r * er, "Head", 1.0, shade(s["color"], 0.82))
        self.ears(c, r)
        self.horn(c, r)

    def ears(self, c, r):
        s, kind = self.s, self.s.get("ears")
        if not kind:
            return
        for x in (-1, 1):
            if kind in ("round", "big"):
                k = 0.34 if kind == "round" else 0.6
                q = c + V((x * (0.62 if kind == "round" else 0.72), 0.1, 0.72)) * r
                self.add("Ear", [ball(q, (r * k, r * k * 0.4, r * k))], s["color"], "Head", raw=True)
                self.add("EarIn", [ball(q + V((0, -r * k * 0.24, 0)), (r * k * 0.66, r * k * 0.26, r * k * 0.66))], "#d89a94" if kind == "big" else shade(s["color"], 0.62), "Head", raw=True)
                continue
            size = {"pointed": (0.62, 1.42, 0.3), "bat": (0.95, 1.95, 0.42), "leaf": (1.35, 0.95, 0.26)}[kind]
            a, b = c + V((x * 0.5, 0.12, 0.55)) * r, c + V((x * size[0], 0.2, size[1])) * r
            ax = V((0, 1, 0))
            self.add("Ear", [spike(a, b, r * size[2], 0.5, ax)], s["color"], "Head", raw=True)
            self.add("EarIn", [spike(a.lerp(b, 0.12) + V((0, -r * 0.12, 0)), a.lerp(b, 0.86) + V((0, -r * 0.05, 0)), r * size[2] * 0.62, 0.4, ax)], shade(s["accent"], 1.0), "Head", raw=True)

    def horn(self, c, r):
        if not self.s.get("horns"):
            return
        style, col, k = self.s["horns"]
        col = col or self.s["accent"]
        if style == "unicorn":
            self.add("Horn", [spike(c + V((0, -r * 0.6, r * 0.6)), c + V((0, -r * 1.3, r * (0.8 + 1.7 * k))), r * 0.17)], col, "Head", raw=True)
            return
        if style == "rhino":
            a = c + V((0, -r * 0.7, r * 0.3))
            self.add("Horn", chain([a, a + V((0, -0.7, 0.5)) * r * k, a + V((0, -1.0, 1.5)) * r * k], [r * 0.32, r * 0.22, r * 0.04]), col, "Head", 0.006, 1)
            return
        for x in (-1, 1):
            a = c + V((x * 0.46, 0.2, 0.66)) * r
            w = lambda *p: a + V((p[0] * x, p[1], p[2])) * r * k
            if style == "antlers":
                main = [a, w(0.45, 0.25, 0.7), w(0.95, 0.3, 1.35), w(1.0, 0.05, 2.1)]
                P = chain(main, [r * 0.13, r * 0.11, r * 0.09, r * 0.03])
                P += [spike(main[1], w(0.5, -0.5, 1.1), r * 0.085), spike(main[2], w(1.6, 0.2, 1.75), r * 0.08), spike(main[2], w(0.7, -0.35, 1.9), r * 0.08)]
            elif style == "small":
                P = [spike(a, w(0.15, 0.1, 0.75), r * 0.2)]
            elif style == "ram":
                pts = [a, w(0.45, 0.5, 0.2), w(0.8, 0.45, -0.45), w(0.95, -0.15, -0.75), w(1.05, -0.6, -0.35)]
                P = chain(pts, [r * 0.27, r * 0.26, r * 0.21, r * 0.13, r * 0.03])
            elif style == "swept":
                P = chain([a, w(0.25, 0.7, 0.35), w(0.35, 1.45, 0.85)], [r * 0.2, r * 0.15, r * 0.03])
            else:
                P = chain([a, w(0.45, 0.05, 0.4), w(0.6, -0.1, 1.15)], [r * 0.21, r * 0.17, r * 0.03])
            self.add("Horn", P, col, "Head", 0.006, 1)

    # Walkers -------------------------------------------------------------------------------------

    def leg_bones(self, name, parent, pts, r):
        ks = (r * 1.5, r * 1.1, r * 0.9, r)
        up = parent
        for i in range(4):
            self.bone(f"{name}_{i + 1}", pts[i], pts[i + 1], up, ks[i])
            up = f"{name}_{i + 1}"
        self.legs.append((name, parent, 1 if pts[0].x > 0 else -1))

    def build_beast(self):
        s = self.s
        L, zf, zb, o = s["length"], s["front"], s["back"], self.lift
        up = V((0, 0, o))
        yf, yb = -L * 0.5, L * 0.5
        single = s["pairs"] == 1
        zc, zh = zf + s["chest"][1] * 0.18, zb + s["hips"][1] * 0.12
        H, C = V((0, yb, zh)) + up, V((0, yf, zc)) + up
        M = (H + C) / 2
        self.mid = M
        self.bone("Hips", H, M, None, sum(s["hips"]) / 2)
        self.bone("Chest", M, C, "Hips", sum(s["chest"]) / 2)
        a = math.radians(s["neckUp"])
        d = V((0, -math.cos(a), math.sin(a)))
        n0 = C + V((0, -s["chest"][1] * 0.35, s["chest"][1] * 0.35))
        n1, n2 = n0 + d * s["neck"] * 0.5, n0 + d * s["neck"]
        n2 = n2 + V((0, -s["head"] * 0.25, 0))
        self.bone("Neck1", n0, n1, "Chest", s["neckR"] * 1.15)
        self.bone("Neck2", n1, n2, "Neck1", s["neckR"])
        P = [ball(C, (s["chest"][0], L * 0.3 + s["chest"][1] * 0.25, s["chest"][1])), ball(H, (s["hips"][0], L * 0.2 + s["hips"][1] * 0.45, s["hips"][1])),
             ball(M + V((0, 0, -0.004)), (s["belly"][0], L * 0.42, s["belly"][1])),
             capsule(H, C, min(s["hips"]) * 0.86, min(s["chest"]) * 0.86)]
        P += chain([C + V((0, -s["chest"][1] * 0.1, 0.01)), n1, n2], [min(s["chest"]) * 0.95, s["neckR"] * 1.12, s["neckR"]])
        r = s["leg"]
        feet = []
        for i in range(s["pairs"]):
            front = i == 0 and not single
            z = zf if front else zb
            for n, x in SIDES:
                gx = s["gap"] * x
                sp = s["sprawl"]
                y = yf + 0.01 if front else (0.02 if single else yb - 0.005)
                A = V((gx, y, z - (0.0 if front else 0.01)))
                if front:
                    pts = [A, V((gx * 1.05, y + z * 0.1, z * 0.56)), V((gx * 1.02, y - z * 0.02, z * 0.2)), V((gx * 1.02, y - z * 0.045, r * 0.55))]
                elif s["foot"] in ("paw", "hoof", "claw") or single:
                    k = 1.35 if single and s["foot"] == "claw" else 1.0
                    pts = [A, V((gx * 1.12, y - z * 0.17 * k, z * 0.56)), V((gx * 1.05, y + z * 0.15 * k, z * 0.27)), V((gx * 1.05, y + z * 0.02, r * 0.55))]
                if sp:  # reptile legs reach out to the side
                    pts[1] += V((x * sp * z * 0.62, 0, sp * z * 0.18))
                    pts[2] += V((x * sp * z * 0.62, (-0.12 if front else 0.05) * sp * z, 0))
                    pts[3] += V((x * sp * z * 0.7, (-0.2 if front else 0.0) * sp * z, 0))
                toe = pts[3] + V((0, -r * 1.9, 0))
                name = ("Front" if front else "Back") + n
                pts = [p + up for p in pts] + [toe + up]
                self.leg_bones(name, "Chest" if front else "Hips", pts, r)
                thin = 0.62 if s["foot"] in ("hoof", "talon") else 0.8
                P += chain(pts[:4], [r * 1.75, r * 1.25, r * thin, r * thin * 1.05])
                if s["foot"] != "talon":
                    q = pts[0].lerp(pts[1], 0.35)
                    P.append(ball(q - V((x * r * 0.2, 0, 0)), (r * 1.45, r * (1.9 if front else 2.4), r * 2.4)))
                feet.append((pts[3], toe + up, name, x))
        for f, toe, name, x in feet:
            if s["foot"] == "hoof":
                self.add("Hoof", [capsule(f + V((0, 0, r * 0.5)), f + V((0, -r * 0.35, -r * 0.18)), r * 0.82, r * 1.08)], shade(s["accent"], 0.75), name + "_4", raw=True, cut=lambda p: p.z < o + 0.001)
            elif s["foot"] == "talon":
                T = [capsule(f, f + V((math.sin(w) * 2.6, -math.cos(w) * 2.6, -0.25)) * r, r * 0.8, r * 0.4) for w in (-0.6, 0, 0.6, math.pi)]
                self.add("Talons", T + [capsule(self.B[name + "_3"][0], f, r * 0.8, r * 0.8)], "#e0a040" if s["face"] == "beak" and "beak" not in s else shade(s["accent"], 1.3), name + "_4", raw=True)
            else:
                P += [ball(f + V((0, -r * 0.55, r * 0.35)), (r * 1.35, r * 1.75, r * 0.95))] + [ball(f + V((w * r * 0.75, -r * 1.75, r * 0.12)), r * 0.58) for w in (-1, 0, 1)]
                self.add("Claws", [spike(f + V((w * r * 0.75, -r * 2.05, r * 0.15)), f + V((w * r * 0.85, -r * (3.1 if s["foot"] == "claw" else 2.65), -r * 0.35)), r * (0.32 if s["foot"] == "claw" else 0.22)) for w in (-1, 0, 1)], "#efe6d2" if s["foot"] == "claw" else "#2a2428", name + "_4", raw=True)
        tail_part = self.tail_shape(H + V((0, s["hips"][1] * 0.55 + L * 0.1, s["hips"][1] * 0.35)))
        P += tail_part
        if s.get("arms"):  # little raptor arms
            for x in (-1, 1):
                e = C + V((x * s["chest"][0] * 0.95, -0.03, -0.03))
                self.add("Arm", chain([e, e + V((x * 0.02, 0.02, -0.08)), e + V((x * 0.01, -0.07, -0.1))], [0.022, 0.018, 0.013]), s["color"], "Chest", 0.006, 2)
                self.add("ArmClaw", [spike(e + V((x * 0.01 + w * 0.01, -0.075, -0.1)), e + V((x * 0.01 + w * 0.018, -0.115, -0.125)), 0.008) for w in (-1, 1)], "#efe6d2", "Chest", raw=True)
        hang = lambda y: np.interp(-y, (-yb, 0, -yf), (H.z - s["hips"][1] * 0.45, M.z - s["belly"][1] * 0.4, C.z - s["chest"][1] * 0.35))
        front_edge = n0.y - s["neckR"] * 0.2
        def under(co):
            y, z = co[:, 1], co[:, 2]
            trunk = (z < hang(y)) & (z > o + (zf + zb) * 0.32) & (y < yb + 0.02) & (np.abs(co[:, 0]) < s["gap"] * 0.95)
            line = n0.z + (n0.y - y) * math.tan(min(a, 1.2)) - s["neckR"] * 0.45
            return np.where(y < front_edge, (z < line) & (z > o + zf * 0.62), trunk)
        socks = lambda co: [((co[:, 2] < o + zf * 0.24), shade(s["accent"], 1.0))] if s["foot"] == "hoof" or self.kind in ("wolf",) else []
        self.add("Body", P, s["color"], "body", max(0.0066, 0.0066 * L / 0.42), 4, paint=self.coat(under, socks))
        self.beast_head(n2)
        self.back_line([n2 + V((0, s["head"] * 0.75, s["head"] * 0.35)), n1 + V((0, 0, s["neckR"] * 0.8)), C + V((0, 0.03, s["chest"][1] * 0.92)), M + V((0, 0, s["belly"][1] * 0.95)), H + V((0, 0, s["hips"][1] * 0.92))])
        if s["wings"]:
            self.build_wings(C + V((0, 0.02, s["chest"][1] * 0.45)), s["chest"][0] * 0.7)
        self.unit = (zf + zb) / 2

    def back_line(self, line):
        s = self.s
        seg = lambda u: line[min(int(u * 4), 3)].lerp(line[min(int(u * 4), 3) + 1], u * 4 - min(int(u * 4), 3))
        owner = lambda u: "Neck2" if u < 0.12 else "Neck1" if u < 0.36 else "Chest" if u < 0.7 else "Hips"
        if s.get("spikes"):
            kind = s["spikes"]
            n = {"small": 13, "large": 12, "bristle": 20}.get(kind, 12)
            size = {"small": 0.028, "large": 0.062, "bristle": 0.05}.get(kind, 0.04) * (s["chest"][1] / 0.12) ** 0.5
            for i in range(n):
                u = (i + 0.5) / n * (0.7 if kind == "bristle" else 1)
                q = seg(u)
                h = size * (0.65 + 0.5 * math.sin(math.pi * min(1, u + 0.15)))
                self.add("Spike", [spike(q - V((0, 0, h * 0.3)), q + V((self.rng.uniform(-0.2, 0.2) * h * (kind == "bristle"), h * 0.75, h)), h * (0.42 if kind != "bristle" else 0.3), 0.6, V((1, 0, 0)))], s["accent"], owner(u), raw=True)
        m = s.get("mane")
        if m:
            col = s["accent"]
            c, r = self.B["Head"][0], s["head"]
            if m == "full":  # lion
                P = [ball(c + V((0, r * 0.62, -r * 0.1)), (r * 1.3, r * 0.72, r * 1.3)), ball(self.B["Neck1"][0] + V((0, -0.01, -0.02)), (r * 1.2, r * 0.95, r * 1.35))]
                for i in range(20):
                    a = 2 * math.pi * i / 20
                    for ring, w in ((0.35, 1.0), (0.95, 0.95)):
                        q = c + V((math.cos(a) * r * 1.05 * w, r * ring, math.sin(a) * r * 1.05 * w - r * 0.1))
                        P.append(spike(q, q + V((math.cos(a) * 0.62, 0.55, math.sin(a) * 0.62 - 0.12)) * r, r * 0.3))
                self.add("Mane", P, col, ("Neck1", "Neck2", "Head"), 0.008, 2)
            else:
                P = []
                crest = m == "crest"
                for i in range(12 if crest else 10):
                    u = i / 11 * (0.5 if crest else 0.62)
                    q = seg(u)
                    for x in ((0,) if crest else (-1, 0, 1)):
                        k = s["neckR"] * (0.95 if crest else 0.85)
                        P.append(spike(q + V((x * k * 0.7, 0, -k * (0.25 + 0.3 * abs(x)))), q + V((x * k * 1.2 + (k * 0.5 if crest else 0), k * 1.15, k * (0.35 if crest else 0.55) - abs(x) * k * 0.7)), k * 0.42))
                if crest:
                    P.append(spike(c + V((0, 0, r * 0.85)), c + V((r * 0.2, -r * 0.85, r * 0.55)), r * 0.25))
                self.add("Mane", P, col, ("Neck1", "Neck2", "Chest", "Head") if crest else ("Neck1", "Neck2", "Chest"), 0.0066, 1)

    def tail_shape(self, at, name="Tail"):
        """Adds the tail bones; returns shapes to melt into the body."""
        s = self.s
        if not s.get("tail"):
            return []
        style, L = s["tail"]
        n = 3 if style in ("stub", "fan") else 5
        drop = {"stub": (0.5, 0.3), "bushy": (-0.35, 0.1), "thin": (-0.6, 0.1), "tuft": (-0.75, 0.45), "thick": (-0.7, 0.45), "hair": (-0.95, -0.2), "taper": (-0.35, 0.1), "bare": (-0.5, 0.28), "spade": (-0.45, 0.32), "fan": (0.5, 0.2)}.get(style, (-0.3, 0.1))
        pts = [V(at)]
        for i in range(n):
            a = drop[0] + drop[1] * i / max(1, n - 1) * 2
            q = pts[-1] + V((0, math.cos(a), math.sin(a))) * L / n
            q.z = max(q.z, 0.03 + self.lift)
            pts.append(q)
        base = {"thin": 0.014, "bare": 0.018, "tuft": 0.016, "thick": 0.026, "bushy": 0.03, "stub": L * 0.42, "hair": 0.028}.get(style, s["hips"][1] * 0.52)
        up = "Hips"
        for i in range(n):
            self.bone(f"{name}{i + 1}", pts[i], pts[i + 1], up, base)
            up = f"{name}{i + 1}"
        self.tails.append([f"{name}{i + 1}" for i in range(n)])
        bones = tuple(self.tails[-1])
        root = V((0, -0.05, -0.02))
        if style == "bushy":
            rad = [0.028, 0.045, 0.056, 0.05, 0.032, 0.006]
            self.add("TailTip", chain(pts[3:], [0.051, 0.034, 0.006]), s["belly2"], bones, 0.0066, 1)
            return chain([at + root, *pts], [0.03, *rad])
        if style == "fan":
            F = [spike(pts[0], pts[0] + (pts[-1] - pts[0]) @ Matrix.Rotation(w * 0.32, 3, "Z") * (1.05 - abs(w) * 0.08), L * 0.16, 0.35, V((0, 0, 1))) for w in (-2, -1, 0, 1, 2)]
            self.add("TailFan", F, s["accent"], bones, 0.0062, 1)
            return []
        if style == "hair":
            self.add("TailHair", chain([at + root, *pts], [0.02, 0.03, 0.042, 0.046, 0.036, 0.02, 0.006]), s["accent"], bones, 0.0066, 1)
            return []
        if style == "bare":
            self.add("TailBare", chain([at + root, *pts], [0.022, 0.02, 0.016, 0.013, 0.01, 0.007, 0.004]), s["accent"], bones, 0.0052, 1)
            return []
        if style == "stub":
            return [ball(pts[1], L * 0.5)]
        if style in ("taper", "spade", "club"):
            rad = [base * (1 - i / n) ** 0.85 + 0.008 for i in range(n + 1)]
            if style == "spade":
                e, w = pts[-1], rad[2] * 1.5
                d = (pts[-1] - pts[-2]).normalized()
                self.add("TailSpade", [spike(e - d * w * 0.4, e + d * w * 2, w, 0.35, V((0, 0, 1)))], s["accent"], bones[-1], raw=True)
            if style == "club":
                self.add("TailClub", [ball(pts[-1], base * 0.95)] + [spike(pts[-1], pts[-1] + V((math.cos(t), 0.2, math.sin(t))) * base * 1.7, base * 0.34) for t in np.arange(6) * math.pi / 3], s["accent"], bones[-1], 0.0062, 1)
            for i in range(1, n) if s.get("spikes") in ("large", "small") else []:
                h = rad[i] * 1.0
                self.add("TailSpike", [spike(pts[i] + V((0, 0, rad[i] * 0.7)), pts[i] + V((0, h * 0.9, rad[i] + h)), h * 0.45, 0.6, V((1, 0, 0)))], s["accent"], bones[i - 1], raw=True)
            return chain([at + root * 1.5, *pts], [base * 1.15, *rad])
        rad = [base * (1 - 0.35 * i / n) for i in range(n + 1)]
        if style == "tuft":
            self.add("TailTuft", [ball(pts[-1], (0.03, 0.045, 0.034)), spike(pts[-1], pts[-1] + (pts[-1] - pts[-2]) * 0.9, 0.028)], s["accent"], bones[-1], 0.006, 1)
        return chain([at + root, *pts], [base, *rad])

    def build_wings(self, at, dx, parent="Chest"):
        """Arm, forearm and three fingers per side, spread flat in the rest pose."""
        s = self.s
        style, span = s["wings"]
        col = self.wingColor or (s["accent"] if style == "bat" else s["color"])
        for n, x in SIDES:
            a = V(at) + V((dx * x, 0, 0))
            w = lambda p, q, z=0: a + V((x * p, q, z)) * span
            elbow, wrist = w(0.26, 0.07, 0.03), w(0.5, -0.09, 0.05)
            tips = [w(1.0, 0.06, 0.03), w(0.86, 0.36, 0.0), w(0.58, 0.5, -0.02)]
            trail = w(0.02, 0.36, -0.03)
            N = "Wing" + n
            k = 0.028 * span
            self.bone(N + "1", a, elbow, parent, k)
            self.bone(N + "2", elbow, wrist, N + "1", k)
            for i, t in enumerate(tips):
                self.bone(f"{N}F{i + 1}", wrist, t, N + "2", k * 0.6)
            self.wing[n] = N
            src, wts = [], []
            def mark(p, **kw):
                src.append(tuple(p))
                wts.append(kw)
            if style == "feather":
                P, B = [], []
                def feather(b, t, r, **kw):
                    v = spike(b, t, r, 0.28, V((0, 0, 1)))
                    P.append(v)
                    for q in v[0]:
                        mark(q, **kw)
                for i in range(6):  # primaries
                    u = i / 5
                    t = tips[0].lerp(tips[1], u * 2) if u < 0.5 else tips[1].lerp(tips[2], u * 2 - 1)
                    f = {f"{N}F1": max(0, 1 - 2 * u), f"{N}F2": 1 - abs(2 * u - 1), f"{N}F3": max(0, 2 * u - 1)}
                    feather(wrist.lerp(elbow, 0.06 * i), wrist + (t - wrist) * (1.0 - 0.03 * (i % 2)), 0.075 * span, **f)
                for i in range(4):
                    b = wrist.lerp(elbow, 0.3 + 0.23 * i)
                    feather(b, b + V((x * (0.08 - 0.04 * i), 0.42 - 0.02 * i, -0.03)) * span, 0.08 * span, **{N + "2": 1})
                for i in range(3):
                    b = elbow.lerp(a, 0.15 + 0.3 * i)
                    feather(b, b + V((-x * 0.02, 0.36 - 0.03 * i, -0.03)) * span, 0.08 * span, **{N + "1": 1})
                self.add("Feathers", P, col, ("near", src, wts), raw=True, paint=lambda co, a=a, span=span: [(co[:, 1] > a.y + 0.3 * span, s["accent"])])
                C = chain([a, elbow, wrist, wrist.lerp(tips[0], 0.4)], [0.05 * span, 0.055 * span, 0.045 * span, 0.02 * span])
                self.add("WingArm", C, col, (N + "1", N + "2", N + "F1"), 0.0062, 1)
                continue
            verts, faces = [], []
            def sheet(e0, e1, w0, w1, dip):
                """Cloth between two edges (functions of u), hanging in at the free end."""
                nu, nv, base = 6, 6, len(verts)
                for i in range(nu + 1):
                    for j in range(nv + 1):
                        u, v = i / nu, j / nv
                        uu = u * (1 - dip * 4 * v * (1 - v) * u)
                        p = e0(uu).lerp(e1(uu), v)
                        verts.append(p)
                        mix = {}
                        for part, f in ((w0(uu), 1 - v), (w1(uu), v)):
                            for kk, val in part.items():
                                mix[kk] = mix.get(kk, 0) + val * f
                        mark(p, **mix)
                for i in range(nu):
                    for j in range(nv):
                        q = base + i * (nv + 1) + j
                        faces.append([q, q + 1, q + nv + 2, q + nv + 1])
            fing = [lambda u, t=t: wrist.lerp(t, u) for t in tips]
            fw = [lambda u, i=i: {f"{N}F{i + 1}": 1} for i in range(3)]
            sheet(fing[0], fing[1], fw[0], fw[1], 0.2)
            sheet(fing[1], fing[2], fw[1], fw[2], 0.2)
            inner = lambda u: elbow.lerp(trail, u)
            sheet(fing[2], inner, fw[2], lambda u: {N + "1": 1 - 0.6 * u, parent: 0.6 * u}, 0.2)
            sheet(inner, lambda u: a.lerp(trail, u), lambda u: {N + "1": 1 - 0.6 * u, parent: 0.6 * u}, lambda u: {N + "1": 0.5 * (1 - u), parent: 0.5 + 0.5 * u}, 0.0)
            self.add("WingSkin", [(verts, faces)], col, ("near", src, wts), raw=True, thick=0.006)
            arm = shade(s["color"], 0.9) if style == "bat" else s["color"]
            self.add("WingArm", chain([a, elbow, wrist], [0.042 * span, 0.032 * span, 0.026 * span]), arm, (N + "1", N + "2"), 0.0062, 1)
            for i, t in enumerate(tips):
                self.add("WingFinger", [spike(wrist, t, 0.019 * span)], arm, f"{N}F{i + 1}", raw=True)
            self.add("WingHook", [spike(wrist, wrist + V((x * 0.03, -0.09, 0.03)) * span, 0.018 * span)], "#efe6d2", N + "2", raw=True)

    # Insects and crabs ---------------------------------------------------------------------------

    def build_bug(self):
        s = self.s
        z = s["front"]
        sx, sy, sz = s["size3"]
        c = V((0, -0.02, z))
        rear = s.get("rear")
        kind = s["body"]
        back = c + V((0, sy * 0.7 + (rear[1] * 0.75 if rear else 0), (rear[2] * 0.35 if kind in ("spider", "beetle") else 0) if rear else 0))
        self.mid = V((0, 0, z))
        self.bone("Hips", c, c + V((0, -sy * 0.8, 0)), None, sz)
        body = [ball(c, (sx, sy, sz))]
        mark = lambda co: []
        if rear:
            self.bone("Chest", c + V((0, sy * 0.6, 0)), back, "Hips", rear[2])
            if s["pattern"] == "mark":
                mark = lambda co: [((np.abs(co[:, 0]) < rear[0] * 0.34 * np.abs(np.sin((co[:, 1] - back.y) / rear[1] * 2.6)) + 0.004) & (co[:, 2] > back.z + rear[2] * 0.35) & (np.abs(co[:, 1] - back.y) < rear[1] * 0.85), s["accent"])]
            if kind == "beetle":
                seam = lambda co: [((np.abs(co[:, 0]) < 0.007) & (co[:, 2] > back.z), s["accent"]), (co[:, 2] < back.z - rear[2] * 0.3, s["belly2"])]
                self.add("Shell", [ball(back, rear)], s["color"], "Chest", 0.0066, 2, paint=seam)
                self.add("Plate", [ball(c + V((0, sy * 0.1, sz * 0.12)), (sx * 1.06, sy * 1.05, sz * 1.02))], shade(s["color"], 0.8), "Hips", 0.0066, 2)
            else:
                parts = [ball(back, rear)]
                self.add("Rear", parts, s["color"], "Chest", 0.0066, 2, paint=self.coat(lambda co: co[:, 2] < back.z - rear[2] * 0.45, mark))
        if kind == "spider":  # stiff hairs
            H = []
            for _ in range(46):
                a, b = self.rng.uniform(0, 2 * math.pi), self.rng.uniform(0.05, 1.2)
                d = V((math.cos(a) * math.sin(b), math.sin(a) * math.sin(b), math.cos(b)))
                q = back + V((d.x * rear[0], d.y * rear[1], d.z * rear[2]))
                H.append(spike(q - d * 0.008, q + d * 0.022 + V((0, 0.014, 0)), 0.006))
            self.add("Hair", H, shade(s["color"], 0.75), "Chest", raw=True)
        # Head, eyes, jaws
        hc = c + V((0, -sy * 0.95, sz * 0.1))
        hr = sx * (0.62 if kind != "crab" else 0.3)
        self.s["head"] = hr
        self.bone("Head", c + V((0, -sy * 0.6, 0)), hc + V((0, -hr, 0)), "Hips", hr)
        self.bone("Jaw", hc + V((0, -hr * 0.5, -hr * 0.3)), hc + V((0, -hr * 1.5, -hr * 0.6)), "Head", hr * 0.3)
        if kind != "crab":
            self.add("BugHead", [ball(hc, (hr, hr * 0.95, hr * 0.85))], shade(s["color"], 1.08), "Head", 0.006, 2)
        if kind == "spider":
            for x, y, h, r in ((0.3, -0.8, 0.42, 0.24), (0.68, -0.5, 0.5, 0.17), (0.2, -0.55, 0.78, 0.15), (0.62, -0.74, 0.12, 0.13)):
                for m in (-1, 1):
                    self.eye(hc + V((x * m, y, h)) * hr, V((x * m, -1, 0.35)), hr * r, "Head")
        elif s["eyes"] == "stalk" or kind == "crab":
            for m in (-1, 1):
                a = c + V((m * sx * 0.34, -sy * 0.7, sz * 0.6))
                b = a + V((m * 0.01, -0.02, 0.075))
                self.add("Stalk", [capsule(a, b, 0.014, 0.013)], s["color"], "Head", raw=True)
                old, self.s["eyes"] = s["eyes"], "dot" if s["eyes"] == "stalk" else s["eyes"]
                self.eye(b + V((0, 0, 0.018)), V((m * 0.2, -1, 0.4)), 0.031, "Head")
                self.s["eyes"] = old
            self.add("Mouth", [ball(c + V((0, -sy * 0.93, -sz * 0.05)), (sx * 0.24, 0.02, sz * 0.2))], "#5a1a20", "Head", raw=True)
        else:
            for m in (-1, 1):
                self.eye(hc + V((0.52 * m, -0.6, 0.42)) * hr, V((0.4 * m, -1, 0.4)), hr * 0.27, "Head", 1.0, shade(s["color"], 0.8))
        if s["teeth"]:
            for m in (-1, 1):
                a = hc + V((m * hr * 0.4, -hr * 0.75, -hr * 0.3))
                pts = [a, a + V((m * 0.35, -0.55, -0.15)) * hr, a + V((-m * 0.1, -0.85, -0.65)) * hr]
                self.add("Mandible", chain(pts, [hr * 0.24, hr * 0.2, hr * 0.03]), s["accent"], "Jaw", 0.0056, 1)
        self.horn(hc, hr)
        # Legs around the body
        n, R, r = s["pairs"], s["radius"], s["leg"]
        for i in range(n):
            w = math.radians(-52 + 104 * (i / max(1, n - 1)) + (6 if kind == "crab" else 0))
            for m, x in SIDES:
                d = V((x * math.cos(w), math.sin(w), 0))
                A = c + V((d.x * sx * 0.82, d.y * sy * 0.82, -sz * 0.12))
                f = V((0, -0.01, 0)) + d * R
                knee = A.lerp(V((f.x, f.y, 0)), 0.4) + V((0, 0, z * (0.75 if kind == "spider" else 0.4)))
                ank = A.lerp(V((f.x, f.y, 0)), 0.8) + V((0, 0, z * (0.02 if kind == "spider" else -0.12)))
                ank.z = max(ank.z, 0.05)
                foot = V((f.x, f.y, 0.004))
                name = f"Leg{i}{m}"
                self.leg_bones(name, "Hips", [A, knee, ank, foot, foot + d * 0.02], r)
                shape = chain([A, knee, ank, foot], [r * 1.25, r * 1.15, r * 0.75, r * 0.25])
                self.add("Leg", shape, s["color"], tuple(f"{name}_{j}" for j in (1, 2, 3)), 0.0056, 1, paint=lambda co, k=knee, a=ank: [(np.linalg.norm(co - np.array(k), axis=1) < r * 1.7, s["accent"]), (co[:, 2] < a.z * 0.6, shade(s["accent"], 0.8))])
        # Pincers
        if s.get("claws"):
            q = s["claws"]
            for m, x in SIDES:
                A = c + V((x * sx * 0.72, -sy * 0.62, 0))
                E = A + V((x * 0.1, -0.09, 0.035))
                W = E + V((-x * 0.015, -0.1, 0.01))
                T = W + V((-x * 0.03, -0.1, 0)) * q
                name = "Claw" + m
                self.bone(name + "1", A, E, "Hips", r)
                self.bone(name + "2", E, W, name + "1", r)
                self.bone(name + "3", W, T, name + "2", 0.03 * q)
                self.bone(name + "4", W + V((-x * 0.02, -0.03, 0)) * q, T + V((-x * 0.02, 0, 0)), name + "3", 0.02 * q)
                self.add("ClawArm", chain([A, E, W], [r * 1.2, r * 1.1, r * 1.2]), s["color"], (name + "1", name + "2"), 0.0058, 1)
                palm = W + V((0, -0.035, 0)) * q
                self.add("Pincer", [ball(palm, V((0.042, 0.05, 0.03)) * q)] + chain([palm + V((x * 0.022, -0.02, 0)) * q, W + V((x * 0.03, -0.09, 0)) * q, W + V((-x * 0.002, -0.14, 0)) * q], [0.024 * q, 0.02 * q, 0.004 * q]), s["color"], name + "3", 0.006, 1, paint=lambda co, y=W.y - 0.1 * q: [(co[:, 1] < y, s["accent"])])
                self.add("Pincer2", chain([palm + V((-x * 0.026, -0.018, 0)) * q, W + V((-x * 0.042, -0.08, 0)) * q, W + V((-x * 0.014, -0.128, 0)) * q], [0.018 * q, 0.015 * q, 0.003 * q]), s["accent"], name + "4", 0.0056, 1)
        if s.get("tail"):
            L = s["tail"][1]
            pts = [back + V((0, rear[1] * 0.7, rear[2] * 0.2))]
            for i in range(6):
                a = 0.35 + i * 0.5
                pts.append(pts[-1] + V((0, math.cos(a), math.sin(a))) * L / 6)
            up = "Chest"
            for i in range(6):
                self.bone(f"Tail{i + 1}", pts[i], pts[i + 1], up, 0.03)
                up = f"Tail{i + 1}"
                k = 0.042 - 0.0035 * i
                if i < 5:
                    self.add("TailLink", [capsule(pts[i], pts[i + 1], k, k * 0.86)], s["color"] if i % 2 else shade(s["color"], 0.88), f"Tail{i + 1}", raw=True)
            self.tails.append([f"Tail{i + 1}" for i in range(6)])
            d = pts[6] - pts[5]
            self.add("Stinger", [ball(pts[5] + d * 0.2, 0.038)] + chain([pts[5] + d * 0.5, pts[6], pts[6] + V((0, -0.02, -0.045))], [0.022, 0.014, 0.002]), s["accent"], "Tail6", 0.0056, 1)
            self.top = max(self.top, max(p.z for p in pts) + 0.03)
        self.add("Body", body, s["color"], "Hips", 0.0066, 2, paint=self.coat(lambda co: co[:, 2] < c.z - sz * 0.5))
        if s["wings"]:
            self.build_wings(c + V((0, sy * 0.3, sz * 0.75)), sx * 0.3, "Hips")
        self.unit = z * 1.6
        self.top = max(self.top, z + 0.15)

    # Snakes and worms ----------------------------------------------------------------------------

    def build_serpent(self):
        s = self.s
        n, L, r = 16, s["length"], s["thick"]
        ys = [L * 0.5 - L * i / n for i in range(n + 1)]  # tail end first
        pts = [V((0, y, r)) for y in ys]
        up = None
        for i in range(n):
            name = "Hips" if i == 0 else f"Seg{i}"
            self.bone(name, pts[i], pts[i + 1], up, r)
            up = name
        self.segs = ["Hips"] + [f"Seg{i}" for i in range(1, n)]
        worm = s["face"] == "maw"
        rad = [r * (0.12 + 0.88 * min(1, (i / n) / (0.12 if worm else 0.42)) ** 0.7) * (1 if worm else 1 - 0.2 * max(0, i / n - 0.8) / 0.2) for i in range(n + 1)]
        if worm:
            rad = [q * (1.0 + 0.1 * (i % 2)) for i, q in enumerate(rad)]
        under = lambda co: co[:, 2] < r * 0.62
        self.add("Body", chain(pts, rad), s["color"], tuple(self.segs), 0.0068, 3, paint=self.coat(under))
        if s.get("hood"):
            y = ys[-1] + 0.1
            H = [ball((0, y, r * 0.9), (r * 2.5, 0.125, r * 0.62))]
            c = np.array((0, y + 0.01))
            mark = lambda co: [((np.abs(np.hypot((np.abs(co[:, 0]) - r * 0.95) / 0.026, (co[:, 1] - c[1]) / 0.034) - 1) < 0.35) & (co[:, 2] > r), s["accent"]), (co[:, 2] < r * 0.85, s["belly2"])]
            self.add("Hood", H, s["color"], tuple(self.segs[-3:]), 0.0062, 2, paint=mark)
        # The head uses the same builder as beasts; Neck2 stands for the last body bone.
        self.B["Neck2"] = (pts[-1], pts[-1] + V((0, -0.01, 0)), self.segs[-1])
        self.K["Neck2"] = r * 0.8
        self.beast_head(pts[-1] + V((0, -s["head"] * 0.5, 0)))
        if s.get("spikes"):
            for i in range(3, n):
                h = r * (1.3 if s["spikes"] == "large" else 0.8)
                q = pts[i] + V((0, 0, rad[i] * 0.8))
                self.add("Spike", [spike(q, q + V((0, h * 0.7, h)), h * 0.4, 0.6, V((1, 0, 0)))], s["accent"], self.segs[i - 1], raw=True)
        self.unit = 0.3
        self.top = 0.6
        self.mid = V((0, 0, r))

    # Slimes and mushrooms ------------------------------------------------------------------------

    def build_blob(self):
        s = self.s
        R, T = s["radius"], s["tall"]
        self.bone("Hips", (0, 0, 0), (0, 0, T * 0.5), None, R * 0.8)
        self.bone("Chest", (0, 0, T * 0.5), (0, 0, T), "Hips", R * 0.7)
        self.bone("Head", (0, 0, T * 0.9), (0, 0, T), "Chest", R * 0.4)
        self.mid = V((0, 0, 0))
        both = ("Hips", "Chest")
        if s.get("cap"):
            C = s["cap"]
            zc = T * 0.84
            P = [ball((0, 0, T * 0.45), (R, R * 0.95, T * 0.5)), ball((0, 0, R * 0.5), (R * 1.08, R * 1.05, R * 0.6))]
            self.add("Stem", P, s["color"], both, 0.0068, 3)
            self.add("Cap", [ball((0, 0, zc), (C, C, C * 0.72))], s["accent"], "Chest", 0.0068, 2, cut=lambda p: p.z < zc - 0.012, thick=0.012, paint=self.dots(V((0, 0, zc)), C))
            self.add("Gills", [ball((0, 0, zc), (C * 0.93, C * 0.93, 0.016))], shade(s["color"], 0.82), "Chest", raw=True)
            for x in (-1, 1):
                self.add("Foot", [ball((x * R * 0.55, -R * 0.3, 0.022), (0.05, 0.065, 0.034))], shade(s["color"], 0.8), "Hips", raw=True)
            y, z, er = -R * 0.86, T * 0.42, 0.034
            self.top = zc + C * 0.72
        else:
            P = [ball((0, 0, R * 0.62), (R, R, R * 0.66)), ball((0, 0, T * 0.55), (R * 0.74, R * 0.74, T * 0.45)), ball((0, 0, R * 0.22), (R * 1.12, R * 1.12, R * 0.26))]
            hi = V((-R * 0.42, -R * 0.42, T * 0.82))
            def shine(co):
                d = np.linalg.norm((co - np.array(hi)) / np.array((0.055, 0.055, 0.04)), axis=1)
                e = np.linalg.norm(co - np.array((-R * 0.68, -R * 0.42, T * 0.6)), axis=1)
                return [(co[:, 2] < R * 0.16, s["accent"]), (co[:, 2] > T * 0.8, blend(s["color"], s["belly2"], 0.45)), (d < 1, "#ffffff"), (e < 0.014, "#ffffff")]
            self.add("Body", P, s["color"], both, 0.0072, 6, paint=lambda co: [m for m in self.coat(None)(co) if m[0].any()] + shine(co), cut=lambda p: p.z < 0.001)
            y, z, er = -R * 0.82, T * 0.52, 0.04
            self.top = T
        for x in (-1, 1):
            self.eye((x * R * 0.36, y, z), V((x * 0.12, -1, 0.3)), er * 1.05, "Chest" if not s.get("cap") else "Hips", 1.0, shade(s["color"], 0.8))
        self.bone("Jaw", (0, y, z - 0.05), (0, y - 0.05, z - 0.06), "Hips", 0.02)
        self.add("Mouth", [ball((0, y - 0.012, z - er * 2.1), (R * 0.24, 0.022, 0.02))], "#3a1424", "Jaw", raw=True)
        if s["teeth"]:
            self.add("Teeth", [spike((x * R * 0.14, y - 0.034, z - er * 1.8), (x * R * 0.14, y - 0.04, z - er * 2.9), 0.011) for x in (-1, 1)], "#f6f0e0", "Jaw", raw=True)
        self.s["head"] = R * 0.62
        self.horn(V((0, 0, T * 0.72)) if not s.get("cap") else V((0, 0, T * 1.15)), R * 0.62)
        self.unit = T

    def dots(self, c, R):
        rng = random.Random(self.d.get("seed", 1))
        spots = [(0.0, 0.05, 0.3)] + [(2 * math.pi * i / 6 + rng.uniform(-0.2, 0.2), rng.uniform(0.75, 1.05), rng.uniform(0.18, 0.28)) for i in range(6)]
        pts = [(np.array((math.cos(a) * math.sin(b) * R, math.sin(a) * math.sin(b) * R, c.z + math.cos(b) * R * 0.72)), k * R) for a, b, k in spots]
        return lambda co: [(np.linalg.norm(co - p, axis=1) < k, "#fbf4e4") for p, k in pts] if self.s["pattern"] == "spots" else []

    # Floating things -----------------------------------------------------------------------------

    def build_floater(self):
        s = self.s
        R, o = s["radius"], self.lift
        if s.get("sheet"):  # ghost
            z = o + R * 2.1
            c = V((0, 0, z))
            self.mid = c
            self.bone("Hips", c + V((0, 0, -R * 0.6)), c, None, R)
            self.bone("Head", c, c + V((0, 0, R)), "Hips", R)
            pts = [c + V((0, R * 0.1 * i, -R * 0.55 * i - R * 0.4)) for i in range(5)]
            up = "Hips"
            for i in range(4):
                self.bone(f"Tail{i + 1}", pts[i], pts[i + 1], up, R * (0.9 - 0.18 * i))
                up = f"Tail{i + 1}"
            self.tails.append([f"Tail{i + 1}" for i in range(4)])
            P = [ball(c, (R, R * 0.92, R * 1.02))] + chain([c, *pts], [R * 0.96, R * 0.98, R * 0.95, R * 0.72, R * 0.42, R * 0.06])
            for n, x in SIDES:
                a = c + V((x * R * 0.85, -R * 0.1, -R * 0.45))
                b, t = a + V((x * R * 0.6, -R * 0.35, -0.02)), a + V((x * R * 0.8, -R * 1.0, 0.0))
                self.bone(f"Claw{n}1", a, b, "Hips", R * 0.25)
                self.bone(f"Claw{n}2", b, t, f"Claw{n}1", R * 0.2)
                self.add("Arm", chain([a - V((x * R * 0.2, 0, 0)), b, t], [R * 0.3, R * 0.24, R * 0.12]), s["color"], (f"Claw{n}1", f"Claw{n}2"), 0.0066, 2)
            self.add("Body", P, s["color"], ("Hips", *self.tails[-1]), 0.0072, 4, paint=lambda co: [(co[:, 2] < c.z - R * 1.5, s["belly2"]), (co[:, 2] < c.z - R * 2.1, s["accent"])])
            if s["eyes"] == "hollow":
                self.add("Hollow", [ball(c + V((x * R * 0.38, -R * 0.82, R * 0.2)), (R * 0.2, R * 0.12, R * 0.29)) for x in (-1, 1)], s["eye"], "Head", raw=True)
            else:
                for x in (-1, 1):
                    self.eye(c + V((x * R * 0.38, -R * 0.76, R * 0.2)), V((x * 0.15, -1, 0.3)), R * 0.22, "Head", 1, shade(s["color"], 0.8))
            self.bone("Jaw", c + V((0, -R * 0.7, -R * 0.2)), c + V((0, -R, -R * 0.35)), "Head", R * 0.2)
            self.add("Mouth", [ball(c + V((0, -R * 0.86, -R * 0.36)), (R * 0.17, R * 0.1, R * 0.2))], s["eye"], "Jaw", raw=True)
            self.s["head"] = R
            self.horn(c, R)
            self.top = z + R
            self.unit = R * 2
            return
        c = V((0, 0, o + R))
        self.mid = c
        self.bone("Hips", c, c + V((0, -R * 0.8, 0)), None, R)
        self.bone("Head", c, c + V((0, 0, R)), "Hips", R)
        eye = c + V((0, -R * 0.5, R * 0.24))
        er = R * 0.64
        g = V((0, -1, 0.35)).normalized()
        slit = c.z - R * 0.42
        self.add("Body", [ball(c, R)], s["color"], "Hips", 0.0072, 2, cut=lambda p: p.y < c.y - R * 0.35 and abs(p.z - slit) < R * 0.07 * (1 - (p.x / R) ** 2) + 0.002, paint=self.coat(lambda co: co[:, 2] < c.z - R * 0.62))
        old, self.s["eyes"] = s["eyes"], "normal" if s["eyes"] == "giant" else s["eyes"]
        self.eye(eye, g, er, "Head", 0.4, shade(s["color"], 0.8))
        self.s["eyes"] = old
        if old == "giant":  # heavy lids around the eye
            self.add("Lids", [ball(eye, er * 1.12, None, 30, 22)], shade(s["color"], 0.84), "Head", raw=True, cut=lambda p: abs((p - eye).normalized().dot(V((0, 0.35, 1)).normalized())) < 0.66 and (p - eye).dot(g) > 0, thick=0.004)
        self.bone("Jaw", c + V((0, -R * 0.1, -R * 0.4)), c + V((0, -R * 0.95, -R * 0.55)), "Hips", R * 0.3)
        self.add("Gum", [ball(c + V((0, -R * 0.06, 0)), R * 0.93)], "#4a1424", "Hips", raw=True)
        self.add("JawPart", [ball(c + V((0, -R * 0.12, -R * 0.12)), (R * 0.92, R * 0.96, R * 0.9))], s["color"], "Jaw", 0.0072, 2, cut=lambda p: p.z > slit - R * 0.06 or p.y > c.y + R * 0.1, thick=0.01, paint=lambda co: [(co[:, 2] < c.z - R * 0.62, s["belly2"])])
        if s["teeth"]:
            for who, a, b in (("Hips", R * 0.08, -R * 0.12), ("Jaw", -R * 0.08, R * 0.12)):
                T = []
                for i in range(7):
                    x = (i - 3) / 3 * R * 0.6 + (R * 0.09 if who == "Jaw" else 0)
                    y = c.y - math.sqrt(max(0.01, 0.84 - (x / R) ** 2)) * R * 1.0
                    T.append(spike((x, y, slit + a), (x, y - R * 0.05, slit + b), R * 0.065))
                self.add("Teeth", T, "#f6f0e0", who, raw=True)
        n = s.get("stalks", 0)
        for i in range(n):
            a = 2 * math.pi * (i + 0.5) / n
            d = V((math.cos(a) * 0.55, math.sin(a) * 0.45 + 0.12, 0.8)).normalized()
            pts = [c + d * R * 0.9]
            for k in range(3):
                d = (d + V((math.cos(a) * 0.12, 0, 0.12))).normalized()
                pts.append(pts[-1] + d * R * 0.3)
            up = "Hips"
            names = []
            for k in range(3):
                nm = f"Stalk{i}_{k + 1}"
                self.bone(nm, pts[k], pts[k + 1], up, 0.018)
                names.append(nm)
                up = nm
            self.tails.append(names)
            self.add("Stalk", chain(pts, [R * 0.12, R * 0.1, R * 0.09, R * 0.09]), s["accent"], tuple(names), 0.006, 1)
            self.s["eyes"] = "normal"
            self.eye(pts[-1] + V((0, 0, R * 0.08)), V((math.cos(a) * 0.5, -1, 0.3)), R * 0.17, names[-1])
            self.s["eyes"] = old
        self.top = c.z + R * 1.9
        self.unit = R * 2
        if s["wings"]:
            self.build_wings(c + V((0, R * 0.3, R * 0.3)), R * 0.85, "Hips")

    # Rig -----------------------------------------------------------------------------------------

    def build(self):
        s = self.s
        plan = s["plan"]
        if plan == "walker":
            self.build_bug() if "body" in s else self.build_beast()
        else:
            {"serpent": self.build_serpent, "blob": self.build_blob, "floater": self.build_floater}[plan]()
        if self.wing:
            self.top = max(self.top, 0.6)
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
            self.skin(obj, co, bind)
        size = self.d.get("size", 1)
        arm.scale = (size,) * 3
        self.objects = [arm] + [p[0] for p in self.parts]
        bpy.context.view_layer.update()
        return self.objects

    def skin(self, obj, co, bind):
        W = {}
        n = len(co)
        if isinstance(bind, tuple) and bind[0] == "near":
            src = np.array(bind[1], np.float32)
            idx = np.empty(n, np.int32)
            for i in range(0, n, 512):
                idx[i:i + 512] = np.linalg.norm(co[i:i + 512, None] - src[None], axis=2).argmin(1)
            for name in sorted({k for w in bind[2] for k in w}):
                W[name] = np.array([w.get(name, 0) for w in bind[2]])[idx]
        elif isinstance(bind, str) and bind != "body":
            W[bind] = np.ones(n)
        else:
            names = bind if isinstance(bind, tuple) else [k for k in self.B if not k.startswith(("Wing", "Head", "Jaw"))]
            for name in names:
                a, b, _ = self.B[name]
                a, b = np.array(a), np.array(b)
                w = np.clip(((co - a) @ (b - a)) / max(1e-9, (b - a) @ (b - a)), 0, 1)
                d = np.linalg.norm(co - (a + w[:, None] * (b - a)), axis=1)
                v = (self.K[name] / np.maximum(d, 0.005)) ** 5
                if bind == "body" and name[-3:-1] in ("R_", "L_"):
                    side = 1 if name[-3] == "L" else -1
                    v = v * smooth01(co[:, 0] * side / (self.s["gap"] * 0.6) * 0.5 + 0.5)
                W[name] = v
        names = list(W)
        w = np.stack([W[k] for k in names], 1).astype(np.float64)
        w /= np.maximum(w.sum(1, keepdims=True), 1e-12)
        w[w < 0.03] = 0
        w /= np.maximum(w.sum(1, keepdims=True), 1e-12)
        self.write_weights(obj, names, w)


def blend(a, b, t):
    return "#" + "".join(f"{round(int(a[i:i + 2], 16) * (1 - t) + int(b[i:i + 2], 16) * t):02x}" for i in (1, 3, 5))
