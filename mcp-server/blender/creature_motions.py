"""Motions for creatures: key poses, automatic steps, wing beats and body waves, and their solver.

Positions are [right, forward, up] in leg lengths, foot positions [out, forward, up].
Angles are degrees. See POSE for every field.
"""
import math

from mathutils import Matrix, Vector

import motions
from motions import frame

POSE = {
    "body": [0, 0, 0],  # whole body moved; feet stay planted
    "tilt": [0, 0, 0],  # whole body [nose down, turn left, roll right]; feet stay planted
    "chest": [0, 0, 0], "neck": [0, 0, 0], "head": [0, 0, 0],  # same angles, each on top of the part before it
    "jaw": 0,  # mouth opened
    "tail": [0, 0, 0],  # [up, left, curl up], spread along the tail
    "sway": [0, 1],  # tail and stalks wave: [degrees, times per clip]
    "wings": [0, 0, 0],  # [up, back, fold 0..1]
    "flap": [0, 1],  # wing beats: [degrees, times per clip]
    "wave": [0, 1],  # snakes: sideways waves [degrees, times per clip]
    "coil": 0,  # snakes: degrees the resting part of the body is rolled up
    "lift": [0, 0],  # snakes: [degrees the front rises, part of the body that rises 0..1]
    "squash": 1,  # height of slimes and mushrooms; the width follows
    "gait": [0, 0, 1],  # steps: [length, height, times per clip]
    "gallop": 0,  # 0 = legs step in turn, 1 = front pair and back pair together
    "frontRight": [0, 0, 0], "frontLeft": [0, 0, 0], "middleRight": [0, 0, 0], "middleLeft": [0, 0, 0], "backRight": [0, 0, 0], "backLeft": [0, 0, 0],
    "claws": [0, 0, 0],  # pincers or ghost arms [up, inward, open]
    "loose": 0,  # 1 = feet move with the body instead of staying on the floor
    "spin": [0, 0, 0],  # everything around the middle [forward, left, right]
    "grounded": 0,  # 1 lets the body drop until it touches the floor
}
NAMES = ("idle", "walk", "run", "bite", "claw", "pounce", "charge", "headbutt", "kick-back", "tail-swipe", "sting", "slam", "roar", "breath", "fly", "jump", "eat", "sleep", "hurt", "stunned", "death")


def able(c):
    """Motions this creature can do."""
    s = c.s
    no = set()
    legs = len(c.legs)
    if s["plan"] != "walker":
        no |= {"kick-back", "pounce", "eat"} | ({"claw"} if s["plan"] != "floater" or not s.get("sheet") else set())
    if legs < 4:
        no |= {"kick-back"}
        if not s.get("claws") and not s.get("sheet") and s["plan"] == "walker":
            no |= {"claw"}
    if "body" in s:
        no |= {"kick-back"}
    if not c.tails or s["plan"] == "blob" or s.get("stalks"):
        no |= {"tail-swipe"}
    if s["plan"] == "serpent":
        no |= {"jump", "slam", "headbutt", "charge"}
        no -= {"tail-swipe"}
    if s.get("body") != "scorpion":
        no |= {"sting"}
    if not c.wing and s["plan"] != "floater":
        no |= {"fly"}
    return [n for n in NAMES if n not in no]


def library(name, c):
    s, plan = c.s, c.s["plan"]
    can = able(c)
    if name == "attack":
        name = s["attack"]
    if name not in can:
        raise ValueError(f"a {c.kind} has no motion '{name}'. Available: attack, {', '.join(can)}")
    air = plan == "walker" and s["flying"] > 0  # hovers all the time
    bug, blob, snake, ball = "body" in s, plan == "blob", plan == "serpent", plan == "floater"
    dragon = bool(c.wing) and not air
    small = (s.get("front") or 0.3) < 0.25

    def K(at, ease="smooth", **kw):
        k = {**POSE, "at": at, "ease": ease}
        if dragon:
            k["wings"] = [10, 0, 1]
        if snake:
            k.update(wave=[24, 1], lift=[84, 0.44] if s["face"] != "maw" else [70, 0.45], coil=430 if s["face"] != "maw" else 200)
        k.update(kw)
        return k

    # Beats per clip, so that air creatures keep flapping whatever they do.
    beat = (lambda n, deg=42: dict(flap=[deg, n])) if air else (lambda n, deg=0: {})
    hover = (lambda t: dict(body=[0, 0, 0.12 * math.sin(2 * math.pi * t)])) if air or ball else (lambda t: {})
    if name == "idle":
        if blob:
            return [K(0, squash=1), K(0.5, squash=0.88)], dict(loop=True, seconds=1.1, frames=6)
        if ball or air:
            n = 4 if air else 1
            return [K(t, **hover(t), **beat(n), sway=[9, 1], tilt=[4 * math.sin(2 * math.pi * t), 0, 0], claws=[10 * math.sin(2 * math.pi * t), 0, 0]) for t in (0, 0.25, 0.5, 0.75)], dict(loop=True, seconds=1.5 if ball else 1.2, frames=8 if ball else 12)
        if snake:
            up = 84 if s["face"] != "maw" else 70
            return [K(0, wave=[0, 1], lift=[up, 0.44]), K(0.5, wave=[0, 1], lift=[up - 7, 0.44], head=[4, 10, 0], neck=[0, 6, 0])], dict(loop=True, seconds=1.8, frames=8)
        rest = dict(sway=[7, 1])
        return [K(0, **rest), K(0.5, body=[0, 0, -0.035], neck=[3, 0, 0], head=[2, 4, 0], chest=[1, 0, 0], claws=[5, 4, 12], **rest)], dict(loop=True, seconds=1.7, frames=8)
    if name in ("walk", "run", "charge"):
        fast = name != "walk"
        low = dict(neck=[22, 0, 0], head=[10, 0, 0]) if name == "charge" else {}
        if blob:
            hop = 0.5 if fast else 0.3
            return [
                K(0, squash=0.72), K(0.2, squash=1.22, body=[0, 0, hop * 0.5], loose=1), K(0.45, squash=1.08, body=[0, 0, hop], loose=1),
                K(0.72, squash=1.18, body=[0, 0, hop * 0.3], loose=1), K(0.82, squash=0.64),
            ], dict(loop=True, seconds=0.5 if fast else 0.75, frames=8, travel=0.9 if fast else 0.5)
        if snake:
            a = 46 if s["face"] != "maw" else 24
            return [K(0, coil=0, wave=[a, 1], lift=[34 if not fast else 22, 0.24]), K(0.5, coil=0, wave=[a, 1], lift=[30 if not fast else 18, 0.24])], dict(loop=True, seconds=0.55 if fast else 0.95, frames=8, travel=2.1 if fast else 2.0)
        if ball or air:
            n = 3 if air else 1
            t = 14 if not fast else 26
            return [K(p, **hover(p), **{**beat(n, 48)}, sway=[14, 1], tilt=[t, 0, 0], tail=[20 if ball else 0, 0, 0], backRight=[0, -0.2, 0.1], backLeft=[0, -0.2, 0.1], loose=1, claws=[-15, 0, 0], **{"neck": [-t * 0.5, 0, 0], **low}) for p in (0, 0.25, 0.5, 0.75)], dict(loop=True, seconds=0.6 if fast else 0.9, frames=9 if air else 8, travel=3.0 if fast else 1.6)
        if bug:
            g = [0.62, 0.3, 1] if not fast else [0.8, 0.34, 1]
            return [K(p, gait=g, body=[0, 0, -0.05 + 0.03 * math.cos(4 * math.pi * p)], tilt=[0, 0, 2.5 * math.sin(2 * math.pi * p)], sway=[6, 1], claws=[8 * math.sin(2 * math.pi * p), 6, 14]) for p in (0, 0.25, 0.5, 0.75)], dict(loop=True, seconds=0.42 if fast else 0.7, frames=8, travel=g[0] / 0.6)
        two = len(c.legs) == 2
        if two:
            g = [0.95, 0.3, 1] if fast else [0.62, 0.2, 1]
            lean = 14 if fast else 4
            peck = 16 if s["face"] == "beak" else 5
            return [K(p, gait=g, tilt=[lean, 4 * math.sin(2 * math.pi * p), 0], body=[0, 0, -0.07 + 0.05 * math.cos(4 * math.pi * p)], sway=[9, 1], **{"neck": [-lean * 0.4 + peck * 0.5 * math.cos(4 * math.pi * p), -4 * math.sin(2 * math.pi * p), 0], "head": [-peck * 0.4 * math.cos(4 * math.pi * p), 0, 0], **low}) for p in (0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875)], dict(loop=True, seconds=0.45 if fast else 0.8, frames=8, travel=g[0] / (0.45 if fast else 0.62))
        if not fast:
            g = [0.6, 0.2, 1] if not small else [0.85, 0.3, 1]
            tw = 10 * s.get("sprawl", 0)
            return [K(p, gait=g, body=[0, 0, -0.05 + 0.025 * math.cos(4 * math.pi * p)], chest=[0, (3 + tw) * math.sin(2 * math.pi * p), 0], tilt=[0, -(2 + tw * 0.6) * math.sin(2 * math.pi * p), 2 * math.sin(2 * math.pi * p)],
                      neck=[4 * math.cos(4 * math.pi * p), -tw * 0.5 * math.sin(2 * math.pi * p), 0], sway=[8 + tw, 1], tail=[6, 0, 0]) for p in (0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875)], dict(loop=True, seconds=0.95 if not small else 0.55, frames=8, travel=g[0] / 0.62)
        n1 = low.get("neck", [0, 0, 0])[0]
        # Gallop: gather (feet under the body), stretch, land on the front feet.
        g = [1.15, 0.36, 1]
        return [
            K(0, gait=g, gallop=1, body=[0, 0, -0.1], tilt=[6, 0, 0], chest=[14, 0, 0], neck=[n1 - 8, 0, 0], head=[low.get("head", [0])[0], 0, 0], tail=[22, 0, -8], sway=[5, 1]),
            K(0.3, gait=g, gallop=1, body=[0, 0, 0.1], tilt=[-11, 0, 0], chest=[-8, 0, 0], neck=[n1 + 2, 0, 0], head=[low.get("head", [0])[0], 0, 0], tail=[4, 0, 6], sway=[5, 1]),
            K(0.62, gait=g, gallop=1, body=[0, 0, 0.02], tilt=[9, 0, 0], chest=[-4, 0, 0], neck=[n1 - 6, 0, 0], head=[low.get("head", [0])[0], 0, 0], tail=[26, 0, -4], sway=[5, 1]),
        ], dict(loop=True, seconds=0.5 if not small else 0.36, frames=8, travel=g[0] / 0.4)
    if name == "bite":
        if snake:
            return [
                K(0, wave=[0, 1]), K(0.32, "out", wave=[0, 1], lift=[100, 0.46], neck=[-14, 0, 0], head=[8, 0, 0], jaw=16), K(0.44, "in", wave=[0, 1], lift=[14, 0.52], coil=250, neck=[6, 0, 0], head=[-14, 0, 0], jaw=58, body=[0, 0.35, 0]),
                K(0.54, "snap", wave=[0, 1], lift=[12, 0.52], coil=250, neck=[8, 0, 0], head=[4, 0, 0], jaw=0, body=[0, 0.4, 0]), K(1, wave=[0, 1]),
            ], dict(loop=False, seconds=0.65, frames=9, hit=0.47)
        if blob:
            return [K(0), K(0.3, "out", squash=0.66, chest=[-12, 0, 0]), K(0.48, "in", squash=1.12, body=[0, 0.55, 0.12], tilt=[24, 0, 0], jaw=30, loose=1), K(0.66, squash=0.8, body=[0, 0.3, 0]), K(1)], dict(loop=False, seconds=0.6, frames=8, hit=0.5)
        if ball or air:
            return [K(0, **beat(2)), K(0.32, "out", body=[0, -0.3, 0.2], tilt=[-20, 0, 0], jaw=14, claws=[30, 0, 0], **beat(2)), K(0.48, "in", body=[0, 0.7, -0.25], tilt=[24, 0, 0], jaw=46, claws=[10, 40, 0], tail=[30, 0, 0], **beat(2)), K(0.58, "snap", body=[0, 0.7, -0.22], tilt=[20, 0, 0], jaw=0, **beat(2)), K(1, **beat(2))], dict(loop=False, seconds=0.6, frames=8, hit=0.5)
        return [
            K(0), K(0.32, "out", body=[0, -0.2, -0.14], chest=[-4, 0, 0], neck=[-22, 0, 0], head=[14, 0, 0], jaw=14, tail=[14, 0, 0], claws=[25, -10, 30]),
            K(0.47, "in", body=[0, 0.34, -0.1], tilt=[6, 0, 0], neck=[22, 0, 0], head=[-14, 0, 0], jaw=44, tail=[24, 0, 0], claws=[-5, 20, 30]), K(0.57, "snap", body=[0, 0.34, -0.12], tilt=[7, 0, 0], neck=[28, 0, 0], head=[2, 0, 6], jaw=0, tail=[14, 0, 0], claws=[-10, 30, 0]), K(1),
        ], dict(loop=False, seconds=0.55, frames=8, hit=0.52)
    if name == "claw":
        if s.get("claws") or ball:
            return [K(0), K(0.34, "out", body=[0, -0.15, 0.08], tilt=[-10, 0, 0], claws=[48, -26, 34]), K(0.5, "in", body=[0, 0.34, -0.06], tilt=[9, 0, 0], claws=[-12, 34, 34]), K(0.6, "snap", body=[0, 0.36, -0.06], tilt=[9, 0, 0], claws=[-14, 40, 0]), K(1)], dict(loop=False, seconds=0.6, frames=8, hit=0.53)
        return [
            K(0), K(0.34, "out", body=[0.1, -0.16, 0.12], tilt=[-17, -9, 0], neck=[6, 8, 0], jaw=16, frontRight=[0.32, 0.12, 0.72], loose=0),
            K(0.5, "in", body=[0, 0.24, -0.08], tilt=[7, 12, 0], neck=[8, 6, 0], jaw=34, frontRight=[-0.4, 0.62, 0.16]), K(0.64, body=[0, 0.22, -0.1], tilt=[8, 13, 0], neck=[8, 4, 0], jaw=20, frontRight=[-0.5, 0.3, 0]), K(1),
        ], dict(loop=False, seconds=0.62, frames=9, hit=0.5)
    if name == "pounce":
        leap = 0.62
        arms = dict(frontRight=[0.05, 0.35, 0.18], frontLeft=[0.05, 0.35, 0.18], middleRight=[0, 0.1, 0.1], middleLeft=[0, 0.1, 0.1], backRight=[0, -0.5, 0.05], backLeft=[0, -0.5, 0.05])
        return [
            K(0, **beat(2)), K(0.28, "out", body=[0, -0.22, -0.34], tilt=[3, 0, 0], neck=[-8, 0, 0], tail=[18, 0, 0], **beat(2)), K(0.48, "out", body=[0, 0.5, leap], tilt=[-15, 0, 0], neck=[10, 0, 0], jaw=30, tail=[6, 0, 0], loose=1, claws=[30, 0, 30], **arms, **beat(2)),
            K(0.64, "in", body=[0, 0.8, 0.02], tilt=[13, 0, 0], neck=[12, 0, 0], jaw=42, tail=[30, 0, 0], loose=1, claws=[0, 20, 30], **{**arms, "frontRight": [0, 0.3, 0.1], "frontLeft": [0, 0.3, 0.1], "backRight": [0, -0.1, 0.1], "backLeft": [0, -0.1, 0.1]}, **beat(2)),
            K(0.76, "out", body=[0, 0.7, -0.26], tilt=[5, 0, 0], neck=[16, 0, 0], loose=1, **beat(2)), K(1, **beat(2)),
        ], dict(loop=False, seconds=0.8, frames=10, hit=0.66)
    if name == "headbutt":
        if blob or ball or air:
            return [K(0, **beat(2)), K(0.34, "out", body=[0, -0.35, 0], tilt=[-16, 0, 0], squash=0.86, **beat(2)), K(0.5, "in", body=[0, 0.7, 0], tilt=[34, 0, 0], squash=1.05, loose=1, **beat(2)), K(0.66, body=[0, 0.5, 0], tilt=[18, 0, 0], loose=1, **beat(2)), K(1, **beat(2))], dict(loop=False, seconds=0.6, frames=8, hit=0.5)
        return [K(0), K(0.34, "out", body=[0, -0.26, -0.1], tilt=[2, 0, 0], neck=[24, 0, 0], head=[26, 0, 0]), K(0.5, "in", body=[0, 0.36, -0.08], tilt=[5, 0, 0], neck=[34, 0, 0], head=[16, 0, 0]), K(0.62, "out", body=[0, 0.34, 0], tilt=[-6, 0, 0], neck=[-4, 0, 0], head=[-4, 0, 0]), K(1)], dict(loop=False, seconds=0.62, frames=8, hit=0.52)
    if name == "kick-back":
        k = lambda y, z: dict(backRight=[0, y, z], backLeft=[0, y, z])
        return [K(0), K(0.3, "out", body=[0, 0.1, -0.12], tilt=[6, 0, 0], neck=[16, 0, 0], **k(0.18, 0)), K(0.5, "in", body=[0, 0.16, 0.12], tilt=[24, 0, 0], neck=[-2, 0, 0], tail=[30, 0, 0], **k(-0.78, 0.72)), K(0.72, body=[0, 0.05, 0], tilt=[12, 0, 0], neck=[4, 0, 0], **k(-0.1, 0.22)), K(1)], dict(loop=False, seconds=0.7, frames=9, hit=0.5)
    if name == "tail-swipe":
        if snake:
            return [K(0, wave=[0, 1]), K(0.3, "out", wave=[0, 1], spin=[0, -50, 0], lift=[50, 0.3]), K(0.75, wave=[0, 1], spin=[0, 300, 0], coil=60, lift=[30, 0.3]), K(1, wave=[0, 1], spin=[0, 360, 0])], dict(loop=False, seconds=0.8, frames=10, hit=0.5)
        return [
            K(0), K(0.24, "out", body=[0, 0, -0.12], spin=[0, -38, 0], tail=[8, -34, 0], neck=[6, 20, 0]), K(0.5, "in", body=[0, 0, -0.14], spin=[0, 170, 0], tail=[4, -46, 0], neck=[6, 26, 0], gait=[0.4, 0.2, 2]),
            K(0.76, "out", body=[0, 0, -0.1], spin=[0, 345, 0], tail=[4, 30, 0], neck=[4, 0, 0], gait=[0.3, 0.15, 2]), K(1, spin=[0, 360, 0]),
        ], dict(loop=False, seconds=0.85, frames=10, hit=0.5)
    if name == "sting":
        return [K(0), K(0.34, "out", body=[0, -0.2, -0.08], tilt=[-4, 0, 0], tail=[-6, 0, -5], claws=[30, -20, 34]), K(0.5, "in", body=[0, 0.28, 0.02], tilt=[14, 0, 0], tail=[12, 0, 14], claws=[-6, 10, 20]), K(0.64, body=[0, 0.24, 0], tilt=[12, 0, 0], tail=[11, 0, 13], claws=[-6, 10, 10]), K(1)], dict(loop=False, seconds=0.65, frames=9, hit=0.5)
    if name == "slam":
        if blob:
            return [K(0), K(0.22, "out", squash=0.58), K(0.46, "out", squash=1.24, body=[0, 0.35, 1.0], loose=1), K(0.62, "in", squash=1.3, body=[0, 0.6, 0.15], loose=1), K(0.68, "snap", squash=0.46, body=[0, 0.6, 0]), K(0.84, squash=1.1, body=[0, 0.35, 0]), K(1)], dict(loop=False, seconds=0.85, frames=11, hit=0.68)
        if ball or air:
            return [K(0, **beat(2)), K(0.4, "out", body=[0, 0, 0.6], tilt=[-24, 0, 0], jaw=20, claws=[70, -10, 0], **beat(2)), K(0.56, "in", body=[0, 0.4, -0.55], tilt=[26, 0, 0], jaw=40, claws=[-30, 10, 0], tail=[30, 0, 0], **beat(2)), K(0.7, body=[0, 0.4, -0.5], tilt=[18, 0, 0], claws=[-30, 10, 0], **beat(2)), K(1, **beat(2))], dict(loop=False, seconds=0.8, frames=9, hit=0.57)
        up = dict(frontRight=[0.1, 0.5, 1.2], frontLeft=[0.1, 0.42, 1.05])
        tall = 0.45 if not bug else 0.3
        return [
            K(0), K(0.2, "out", body=[0, -0.1, -0.16], neck=[8, 0, 0]), K(0.44, "out", body=[0, -0.25, tall], tilt=[-38 if not bug else -26, 0, 0], neck=[18, 0, 0], jaw=30, wings=[34, 0, 0.1] if dragon else [0, 0, 0], claws=[50, -20, 30], **up),
            K(0.58, "in", body=[0, 0.14, -0.2], tilt=[8, 0, 0], neck=[10, 0, 0], jaw=40, wings=[-14, 0, 0.2] if dragon else [0, 0, 0], claws=[-20, 20, 30]), K(0.72, "out", body=[0, 0.12, -0.16], tilt=[6, 0, 0], neck=[12, 0, 0], jaw=16, wings=[0, 0, 0.5] if dragon else [0, 0, 0]), K(1),
        ], dict(loop=False, seconds=0.95, frames=11, hit=0.58)
    if name in ("roar", "breath"):
        blow = name == "breath"
        w = dict(wings=[38, 0, 0]) if dragon else {}
        if blob:
            return [K(0), K(0.34, "out", squash=1.22, chest=[-10, 0, 0]), K(0.48, "in", squash=0.78, chest=[16, 0, 0], jaw=40), K(0.8, squash=0.84, chest=[14, 0, 0], jaw=40), K(1)], dict(loop=False, seconds=0.9, frames=10, hit=0.48)
        if snake:
            return [K(0, wave=[0, 1]), K(0.34, "out", wave=[0, 1], lift=[88, 0.44], neck=[-12, 0, 0], jaw=10), K(0.48, "in", wave=[0, 1], lift=[58, 0.44], neck=[10, 0, 0], head=[-10 if blow else -24, 0, 0], jaw=56), K(0.8, wave=[0, 1], lift=[56, 0.44], neck=[10, 0, 0], head=[-8 if blow else -26, 0, 0], jaw=52), K(1, wave=[0, 1])], dict(loop=False, seconds=1.0, frames=10, hit=0.48)
        if ball or air:
            return [K(0, **beat(3)), K(0.34, "out", body=[0, -0.25, 0.1], tilt=[-22, 0, 0], jaw=6, claws=[30, -20, 0], **beat(3)), K(0.48, "in", body=[0, 0.15, 0], tilt=[10 if blow else -8, 0, 0], jaw=46, claws=[50, -30, 0], sway=[16, 3], **beat(3)), K(0.8, body=[0, 0.1, 0], tilt=[8 if blow else -10, 0, 0], jaw=44, claws=[50, -30, 0], sway=[16, 3], **beat(3)), K(1, **beat(3))], dict(loop=False, seconds=1.0, frames=12 if air else 10, hit=0.48)
        if blow:
            return [
                K(0), K(0.34, "out", body=[0, -0.18, 0.02], tilt=[-6, 0, 0], neck=[-24, 0, 0], head=[22, 0, 0], jaw=8, **({"wings": [26, 0, 0.35]} if dragon else {})), K(0.47, "in", body=[0, 0.16, -0.08], tilt=[4, 0, 0], neck=[20, 0, 0], head=[-8, 0, 0], jaw=42, tail=[14, 0, 0], **w),
                K(0.64, body=[0, 0.16, -0.08], tilt=[4, 0, 0], neck=[20, 10, 0], head=[-6, 6, 0], jaw=44, tail=[14, 0, 0], **w), K(0.82, body=[0, 0.14, -0.08], tilt=[4, 0, 0], neck=[20, -10, 0], head=[-6, -6, 0], jaw=42, tail=[14, 0, 0], **w), K(1),
            ], dict(loop=False, seconds=1.25, frames=12, hit=0.47)
        return [
            K(0), K(0.26, "out", body=[0, -0.1, -0.12], neck=[18, 0, 0], head=[14, 0, 0]), K(0.44, "in", body=[0, 0.06, 0.04], tilt=[-9, 0, 0], neck=[-20, 0, 0], head=[-14, 0, 0], jaw=52, tail=[10, 0, 8], claws=[46, -24, 34], **w),
            K(0.62, body=[0, 0.06, 0.03], tilt=[-9, 0, 0], neck=[-18, 7, 0], head=[-14, 5, 5], jaw=48, tail=[10, 0, 8], claws=[40, -24, 34], **w), K(0.8, body=[0, 0.05, 0.02], tilt=[-8, 0, 0], neck=[-18, -7, 0], head=[-14, -5, -5], jaw=48, tail=[10, 0, 8], claws=[46, -24, 34], **w), K(1),
        ], dict(loop=False, seconds=1.2, frames=11, hit=0.44)
    if name == "fly":
        if ball:
            return library("walk", c)
        up = 0 if air else 1.0
        tuck = dict(frontRight=[0, -0.12, 0.28], frontLeft=[0, -0.12, 0.28], backRight=[0, -0.42, 0.16], backLeft=[0, -0.42, 0.16], loose=1)
        n = 1
        return [K(p, body=[0, 0, up - 0.13 * math.sin(2 * math.pi * p)], tilt=[-4, 0, 0], neck=[12, 0, 0], tail=[-4, 0, 4], sway=[5, 1], wings=[6, 0, 0], flap=[40, n], **tuck) for p in (0, 0.25, 0.5, 0.75)], dict(loop=True, seconds=0.4 if air else 0.8, frames=8, travel=2.6)
    if name == "jump":
        if blob:
            return [K(0), K(0.2, "out", squash=0.6), K(0.48, "out", squash=1.2, body=[0, 0, 0.9], loose=1), K(0.72, "in", squash=1.2, body=[0, 0, 0.05], loose=1), K(0.78, "snap", squash=0.62), K(1)], dict(loop=False, seconds=0.75, frames=9)
        if ball or air:
            return [K(0, **beat(3, 50)), K(0.5, body=[0, 0, 0.8], **beat(3, 50)), K(1, **beat(3, 50))], dict(loop=False, seconds=0.8, frames=9)
        air_legs = dict(frontRight=[0, 0.05, 0.25], frontLeft=[0, 0.05, 0.25], middleRight=[0, 0, 0.12], middleLeft=[0, 0, 0.12], backRight=[0, -0.25, 0.1], backLeft=[0, -0.25, 0.1], loose=1)
        return [K(0), K(0.22, "out", body=[0, -0.04, -0.32], neck=[8, 0, 0]), K(0.5, "out", body=[0, 0, 0.75], tilt=[-9, 0, 0], neck=[4, 0, 0], tail=[-10, 0, 0], **air_legs), K(0.74, "in", body=[0, 0, 0.02], tilt=[6, 0, 0], tail=[24, 0, 0], loose=1), K(0.82, "out", body=[0, 0, -0.3], neck=[14, 0, 0]), K(1)], dict(loop=False, seconds=0.85, frames=10)
    if name == "eat":
        long = s.get("neck", 0) / max(0.05, s.get("front", 0.3))
        n = min(110, 62 + 26 * long) if s.get("neck") else 0
        d = dict(body=[0, 0.06, -0.12 if n else -0.05], tilt=[8 if n else 12, 0, 0], neck=[n * 0.62, 0, 0], head=[-n * 0.12, 0, 0], sway=[8, 1], claws=[-20, 40, 0])
        return [K(0, **{**d, "jaw": 0}), K(0.25, **{**d, "jaw": 20, "neck": [n * 0.56, 0, 0]}), K(0.5, **{**d, "jaw": 0, "claws": [20, 44, 0]}), K(0.75, **{**d, "jaw": 20, "neck": [n * 0.56, 3, 0]})], dict(loop=True, seconds=1.1, frames=8)
    if name == "sleep":
        if blob:
            return [K(0, squash=0.72, chest=[8, 0, 0]), K(0.5, squash=0.62, chest=[10, 0, 0])], dict(loop=True, seconds=2.2, frames=6)
        if ball or air:
            d = dict(body=[0, 0, -1.2], wings=[-20, 0, 0.9], tilt=[14, 0, 0], loose=1, grounded=1)
            return [K(0, **d), K(0.5, **{**d, "tilt": [17, 0, 0]})], dict(loop=True, seconds=2.2, frames=6)
        if snake:
            return [K(0, wave=[0, 1], coil=640, lift=[0, 0.2]), K(0.5, wave=[0, 1], coil=640, lift=[4, 0.2])], dict(loop=True, seconds=2.4, frames=6)
        n = s.get("neckUp", 0) if s.get("neck") else 0
        fold = dict(frontRight=[0.1, 0.42, 0], frontLeft=[0.1, 0.42, 0], backRight=[0.2, 0.3, 0], backLeft=[0.2, 0.3, 0]) if not bug else {}
        d = dict(body=[0, 0, -0.62 if not bug else -0.45], neck=[n * 0.62 + 14, 16, 0], head=[-8, 14, 0], tail=[-6, 26, 0], claws=[-20, 20, 0], **fold)
        return [K(0, **d), K(0.5, **{**d, "body": [0, 0, d["body"][2] + 0.03], "chest": [-1.5, 0, 0]})], dict(loop=True, seconds=2.4, frames=6)
    if name == "hurt":
        if blob:
            return [K(0), K(0.25, "out", squash=0.7, body=[0, -0.4, 0.16], tilt=[-20, 0, 0], loose=1), K(0.55, squash=1.15, body=[0, -0.25, 0]), K(1)], dict(loop=False, seconds=0.4, frames=6)
        if snake:
            return [K(0, wave=[0, 1]), K(0.28, "out", wave=[0, 1], lift=[104, 0.44], body=[0, -0.25, 0], neck=[-14, 0, 14], head=[-12, 0, 10], jaw=34), K(1, wave=[0, 1])], dict(loop=False, seconds=0.4, frames=6)
        return [K(0, **beat(1)), K(0.28, "out", body=[0, -0.3, -0.12], tilt=[-10, 6, 6], neck=[-12, 14, 8], head=[-6, 8, 10], jaw=32, tail=[-14, 10, 0], claws=[40, -20, 20], wings=[24, 0, 0.5] if dragon else [0, 0, 0], **beat(1)), K(1, **beat(1))], dict(loop=False, seconds=0.4, frames=6)
    if name == "stunned":
        out = []
        for p in (0, 0.25, 0.5, 0.75):
            a, b = math.cos(2 * math.pi * p), math.sin(2 * math.pi * p)
            d = dict(tilt=[3 * b, 0, 5 * a], neck=[12 + 5 * b, 10 * a, 0], head=[8, 6 * a, 12 * b], jaw=12, body=[0.05 * a, 0, -0.12 if not (air or ball) else -0.3], **beat(2, 24))
            if blob:
                d.update(squash=0.85, chest=[8 * b, 0, 10 * a])
            if snake:
                d.update(wave=[0, 1], lift=[74 + 6 * b, 0.44])
            out.append(K(p, **d))
        return out, dict(loop=True, seconds=1.4, frames=8)
    if name == "death":
        if blob:
            if s.get("cap"):
                return [K(0), K(0.25, "out", squash=1.12, tilt=[-10, 0, 0]), K(0.7, "in", tilt=[-86, 0, 12], loose=1, grounded=1), K(0.8, "out", tilt=[-80, 0, 12], loose=1, grounded=1), K(1, tilt=[-88, 0, 12], loose=1, grounded=1)], dict(loop=False, seconds=0.9, frames=9)
            return [K(0), K(0.2, "out", squash=1.3), K(0.55, "in", squash=0.4), K(0.72, squash=0.46), K(1, squash=0.16)], dict(loop=False, seconds=0.9, frames=9)
        if snake:
            return [K(0, wave=[0, 1]), K(0.24, "out", wave=[0, 1], lift=[96, 0.4], neck=[-16, 0, 0], jaw=40), K(0.66, "in", wave=[34, 0], coil=60, lift=[0, 0.3], jaw=18, head=[0, 0, 60]), K(1, wave=[34, 0], coil=60, lift=[0, 0.3], jaw=18, head=[0, 0, 100])], dict(loop=False, seconds=1.0, frames=10)
        if bug:  # rolls on its back and curls up its legs
            curl = {k: [-0.95, 0, 0.4] for k in ("frontRight", "frontLeft", "middleRight", "middleLeft", "backRight", "backLeft")}
            return [K(0), K(0.22, "out", body=[0, -0.1, 0.35], tilt=[-10, 0, 20], loose=1), K(0.58, "in", body=[0, -0.1, 0.3], spin=[0, 0, 180], loose=1, grounded=1, tail=[-6, 0, -9], **{k: [0.1, 0, 0.1] for k in curl}), K(1, body=[0, -0.1, 0.3], spin=[0, 0, 180], loose=1, grounded=1, tail=[-6, 0, -9], claws=[0, 40, 0], **curl)], dict(loop=False, seconds=0.95, frames=10)
        if ball or air:
            return [K(0, **beat(1)), K(0.22, "out", body=[0, -0.2, 0.25], tilt=[-24, 0, 0], jaw=40, claws=[60, -20, 0], **beat(1)), K(0.66, "in", body=[0, -0.2, -1.4], tilt=[-30, 0, 62], jaw=20, wings=[20, 0, 0.3], loose=1, grounded=1), K(0.78, "out", body=[0, -0.2, -1.2], tilt=[-26, 0, 70], jaw=24, wings=[10, 0, 0.35], loose=1, grounded=1), K(1, body=[0, -0.2, -1.4], tilt=[-30, 0, 76], jaw=20, wings=[0, 0, 0.35], loose=1, grounded=1)], dict(loop=False, seconds=1.0, frames=10)
        limp = dict(frontRight=[0.06, 0.12, 0.06], frontLeft=[0.05, 0.24, 0], backRight=[0.06, -0.1, 0.06], backLeft=[0.05, -0.22, 0])
        w = dict(wings=[-8, 0, 0.55]) if dragon else {}
        return [
            K(0), K(0.2, "out", body=[0, -0.16, 0.02], tilt=[-10, 0, -8], neck=[-16, 0, 0], jaw=36), K(0.42, "in", body=[0.1, -0.1, -0.4], tilt=[4, 0, 18], neck=[10, 0, 0], jaw=20, **w),
            K(0.68, "in", body=[0.3, -0.1, -0.5], tilt=[0, 0, 84], neck=[24, 0, -10], head=[0, 0, 0], jaw=16, tail=[-8, 0, 0], loose=1, grounded=1, **limp, **w), K(0.78, "out", body=[0.3, -0.1, -0.5], tilt=[0, 0, 78], neck=[16, 0, -16], jaw=16, tail=[-8, 0, 0], loose=1, grounded=1, **limp, **w),
            K(1, body=[0.3, -0.1, -0.5], tilt=[0, 0, 86], neck=[26, 0, -8], head=[4, 0, 0], jaw=14, tail=[-8, 0, 0], loose=1, grounded=1, **limp, **w),
        ], dict(loop=False, seconds=1.1, frames=11)
    raise ValueError(f"unknown motion '{name}'")


class Motion(motions.Motion):
    pose = POSE
    fixed = ("spin", "grounded", "loose", "gallop", "squash", "coil")
    feet = ("frontRight", "frontLeft", "middleRight", "middleLeft", "backRight", "backLeft")

    def __init__(self, spec, creature):
        self.creature = creature
        super().__init__(spec)

    def start(self, spec, hold):
        return {k: v for k, v in self.written(spec.get("base") or "idle", hold)[0][0].items() if k in POSE}

    def written(self, name, hold):
        return library(name, self.creature)

    def at(self, t):
        out = super().at(t)
        for f in ("sway", "flap", "wave", "gait"):  # how often stays whole, so loops close
            i = min(range(len(self.keys)), key=lambda k: abs(self.keys[k]["at"] - t))
            src = self.keys[i][f]
            out[f][-1] = src[-1]
        out["time"] = t
        return out


class Body:
    """Poses the skeleton of a built creature. Same interface as motions.Body."""

    basis = motions.Body.basis

    def __init__(self, creature, arm, front):
        c = self.c = creature
        self.arm, self.front, self.up = arm, front.normalized(), Vector((0, 0, 1))
        self.right = self.front.cross(self.up)
        self.axes = Matrix((self.right, self.front, self.up)).transposed()
        mw = arm.matrix_world
        self.size = mw.to_scale().x
        self.inv = mw.inverted()
        self.rest = {b.name: mw @ b.matrix_local for b in arm.data.bones}
        self.turn0 = {n: m.to_quaternion().to_matrix() for n, m in self.rest.items()}
        self.head_pos = {n: m.translation.copy() for n, m in self.rest.items()}
        self.tail_pos = {b.name: mw @ b.tail_local for b in arm.data.bones}
        self.parent = {b.name: b.parent.name if b.parent else None for b in arm.data.bones}
        self.order = []
        def walk(b):
            self.order.append(b)
            for k in b.children:
                walk(k)
        for b in arm.data.bones:
            if not b.parent:
                walk(b)
        self.names = {"hips": "Hips"}
        self.leg = c.unit * self.size
        self.top = c.top * self.size
        self.mid = Vector(c.mid) * self.size
        self.center = Vector((0, 0, 0))
        self.thick = {n: k * self.size for n, k in c.K.items()}
        n = len(c.legs)
        self.legs = []
        for i, (name, parent, side) in enumerate(c.legs):
            pair, pairs = i // 2, n // 2
            row = "back" if pairs == 1 else "front" if pair == 0 else "back" if pair == pairs - 1 else "middle"
            if "body" in c.s:
                phase = ((pair + (side > 0)) % 2) * 0.5
            elif pairs == 1:
                phase = 0.5 * (side > 0)
            else:
                phase = {("back", 1): 0.0, ("front", 1): 0.25, ("back", -1): 0.5, ("front", -1): 0.75}[(row, side)]
            late = 0.1 if side > 0 else 0.0
            self.legs.append(dict(name=name, parent=parent, side=side, row=row, key=row + ("Left" if side > 0 else "Right"), phase=phase, gallop=(0.05 if row == "back" else 0.55) + late))

    def turn(self, v):
        f, l, r = (math.radians(x) for x in v)
        return Matrix.Rotation(l, 3, self.up) @ Matrix.Rotation(-f, 3, self.right) @ Matrix.Rotation(r, 3, self.front)

    def swing(self, poses, loop, seconds, travel):
        """Tails and stalks already wave by themselves."""

    def step(self, phase, length, height, duty):
        """Foot [forward, up] and pitch at a moment of its own cycle: on the ground first, then through the air."""
        phase %= 1
        if phase < duty:
            return length * (0.5 - phase / duty), 0.0, 0.0
        u = (phase - duty) / (1 - duty)
        e = u * u * (3 - 2 * u)
        return length * (e - 0.5), height * math.sin(math.pi * u) ** 0.8, 38 * math.sin(math.pi * min(1, u * 1.35)) if u < 0.74 else 0.0

    def solve(self, p):
        c, s, leg = self.c, self.c.s, self.leg
        t = p["time"]
        D, P = {}, {}  # world turn and place of every bone
        body = self.axes @ Vector(p["body"]) * leg
        tilt = self.turn(p["tilt"])
        snake = s["plan"] == "serpent"
        extra = {"Chest": self.turn(p["chest"]), "Neck1": self.turn([x * 0.5 for x in p["neck"]]), "Neck2": self.turn([x * 0.5 for x in p["neck"]]), "Head": self.turn(p["head"]), "Jaw": self.turn([p["jaw"][0], 0, 0])}
        if s["plan"] == "blob" and s.get("cap"):
            extra["Jaw"] = Matrix.Identity(3)
        self.tails(p, t, extra)
        self.wings(p, t, extra)
        up, inward, opened = p["claws"]
        for n, x in (("R", -1), ("L", 1)):
            if f"Claw{n}1" in self.rest:
                base = Matrix.Rotation(math.radians(up), 3, self.right) @ Matrix.Rotation(math.radians(-inward * x), 3, self.up)
                extra[f"Claw{n}1"] = base
                extra[f"Claw{n}2"] = Matrix.Rotation(math.radians(up * 0.35), 3, self.right) @ Matrix.Rotation(math.radians(-inward * 0.5 * x), 3, self.up)
                if f"Claw{n}4" in self.rest:
                    extra[f"Claw{n}4"] = Matrix.Rotation(math.radians(-opened * x), 3, self.up)
        squash = p["squash"][0]
        legbones = {f"{l['name']}_{i}" for l in self.legs for i in (1, 2, 3, 4)}
        line = self.crawl(p, t) if snake else {}
        for b in self.order:
            n = b.name
            if n in legbones:
                continue
            up_ = self.parent[n]
            if n in line:
                P[n], D[n] = line[n]
            elif not up_:
                pivot = self.mid
                D[n] = tilt
                P[n] = pivot + body + tilt @ (self.head_pos[n] - pivot)
                if squash != 1:
                    w = 1 / math.sqrt(max(0.34, squash))
                    D[n] = tilt @ Matrix.Diagonal((w, w, squash))
            else:
                P[n] = P[up_] + D[up_] @ (self.head_pos[n] - self.head_pos[up_])
                D[n] = D[up_] @ extra[n] if n in extra else D[up_]
        for l in self.legs:
            self.step_leg(l, p, t, P, D)
        self.finish(p, P, D)
        out = {}
        for n in P:
            m = (D[n] @ self.turn0[n] * self.size).to_4x4()
            m.translation = P[n]
            out[n] = m
        return out, {}

    def tails(self, p, t, extra):
        up, left, curl = p["tail"]
        amount, times = p["sway"]
        for j, names in enumerate(self.c.tails):
            n = len(names)
            stalk = bool(self.c.s.get("stalks"))
            for i, b in enumerate(names):
                w = amount * math.sin(2 * math.pi * (t * times - 0.16 * i - 0.21 * j))
                side = w if not stalk else w * 0.5
                lift = up * (0.5 if i == 0 else 0.5 / max(1, n - 1)) + curl * (i / max(1, n - 1)) + (w * 0.5 if stalk or self.c.s.get("sheet") else 0)
                if self.c.s.get("body") == "scorpion":
                    lift, side = -up - curl * i / n, side * 0.3
                    extra[b] = self.turn([-lift, side + left / n, 0])
                    continue
                extra[b] = self.turn([lift, side + left * (1.6 / n) * (1 - 0.1 * i), 0])

    def wings(self, p, t, extra):
        raise_, back, fold = p["wings"]
        amount, times = p["flap"]
        a = 2 * math.pi * t * times
        beat, late = amount * math.sin(a + 0.6), amount * math.sin(a - 0.7)
        for n, name in self.c.wing.items():
            x = 1 if n == "L" else -1
            lift = lambda deg: Matrix.Rotation(math.radians(-deg * x), 3, self.front * -1)
            sweep = lambda deg: Matrix.Rotation(math.radians(deg * x), 3, self.up)
            feather = self.c.s["wings"][0] == "feather"
            extra[name + "1"] = lift(raise_ + beat + fold * (36 if not feather else -16)) @ sweep(back + fold * (52 if not feather else 72))
            extra[name + "2"] = lift((late - beat) * 0.35) @ sweep(-fold * (96 if not feather else 100))
            for i in range(3):
                extra[f"{name}F{i + 1}"] = lift((late - beat) * 0.35) @ sweep(fold * ((128, 98, 58) if not feather else (112, 84, 50))[i])

    def step_leg(self, l, p, t, P, D):
        """Two-bone reach from the hip to the ankle; the foot stays where it is planted."""
        n = [f"{l['name']}_{i}" for i in (1, 2, 3, 4)]
        up = l["parent"]
        A = P[up] + D[up] @ (self.head_pos[n[0]] - self.head_pos[up])
        rest = [self.head_pos[k] for k in n]
        out, fwd, high = p[l["key"]]
        length, height, times = p["gait"]
        run = p["gallop"][0]
        pitch = 0.0
        if length:
            duty = 0.4 if run > 0.5 else 0.6 if "body" in self.c.s else 0.62 if length < 0.7 or len(self.legs) == 4 else 0.45
            y, z, pitch = self.step(t * times + (l["gallop"] if run > 0.5 else l["phase"]), length, height, duty)
            fwd, high = fwd + y, high + z
        move = self.axes @ Vector((out * l["side"] * -1 * -1, fwd, high)) * self.leg
        if l["side"] > 0:
            move -= self.right * 2 * move.dot(self.right)
        planted = rest[3] + move
        free = P[up] + D[up] @ (rest[3] + move - self.head_pos[up])
        loose = min(1, max(0, p["loose"][0]))
        F = planted.lerp(free, loose)
        hold = Matrix.Identity(3).to_quaternion().slerp(D[up].to_quaternion(), loose).to_matrix()
        if high > 0.05 and not length:
            pitch = min(50, high * 60)
        foot = hold @ self.turn([pitch, 0, 0])
        N = F + foot @ (rest[2] - rest[3])
        l1, l2 = (rest[1] - rest[0]).length, (rest[2] - rest[1]).length
        d = N - A
        far = (l1 + l2) * 0.995
        if d.length > far:  # out of reach: the foot comes along
            shift = d - d.normalized() * far
            N -= shift
            F -= shift
            d = N - A
        q = max(d.length, abs(l1 - l2) * 1.02 + 1e-5)
        cos = max(-1, min(1, (l1 * l1 + q * q - l2 * l2) / (2 * l1 * q)))
        straight = (rest[2] - rest[0]).normalized()
        pole = rest[1] - rest[0]
        pole -= straight * pole.dot(straight)
        pole = D[up] @ pole
        axis = d.normalized()
        pole = (pole - axis * pole.dot(axis)).normalized()
        K = A + axis * (l1 * cos) + pole * (l1 * math.sqrt(max(0, 1 - cos * cos)))
        for name, a, b, r0, r1 in ((n[0], A, K, rest[0], rest[1]), (n[1], K, N, rest[1], rest[2]), (n[2], N, F, rest[2], rest[3])):
            old, new = D[up] @ (r1 - r0).normalized(), (b - a).normalized()
            D[name] = old.rotation_difference(new).to_matrix() @ D[up]
            P[name] = a
        P[n[3]], D[n[3]] = F, hold @ self.turn([pitch * 0.4, 0, 0])

    def crawl(self, p, t):
        """Snakes: the middle line of the body, from the tail to the head, with waves, coils and a raised front."""
        names = self.c.segs
        n = len(names)
        L = sum((self.tail_pos[k] - self.head_pos[k]).length for k in names)
        step = L / n
        r = self.c.s["thick"] * self.size
        amount, times = p["wave"]
        coil, (high, part) = p["coil"][0], p["lift"]
        part = max(0.05, part)
        yaw, pitch, line = [], [], []
        for i in range(n):
            u = (i + 0.5) / n
            rest = min(1, u / (1 - part))
            raised = max(0, (u - (1 - part)) / part)
            w = amount * math.sin(2 * math.pi * (u * 1.5 + t * times)) * (0.45 + 0.55 * (1 - u)) * (1 - raised * 0.6)
            yaw.append(w - coil * (1 - rest) ** 1.0)
            # The neck rises, then levels out so that the head looks forward.
            pitch.append(high * math.sin(math.pi * min(1, raised * 1.25)) if raised > 0 else 0)
        nod = p["neck"]
        pos = Vector((0, 0, 0))
        out, pts = [], [pos.copy()]
        for i in range(n):
            u = (i + 0.5) / n
            k = max(0, (u - 0.75) / 0.25)
            m = self.turn([nod[0] * k - pitch[i], yaw[i] + nod[1] * k, nod[2] * k])
            out.append(m)
            pos = pos + m @ self.front * step
            pts.append(pos.copy())
        base = pts[min(n, round(n * (1 - part)))]
        rolls = abs(coil) / 360
        spin = self.turn(p["spin"])
        for i in range(n + 1):
            u = min(1, (i / n) / (1 - part))
            turns = rolls * (1 - u)
            pts[i] = pts[i] - Vector((base.x, base.y, 0))
            pts[i].z += r + max(0, rolls - 0.75 - turns) * r * 1.5
        if rolls > 0.8:  # the raised part stands over the middle of the coil
            ring = pts[:round(n * (1 - part))]
            mid = sum(ring, Vector((0, 0, 0))) / len(ring)
            for q in pts:
                q -= Vector((mid.x, mid.y, 0))
        else:
            mid = sum(pts, Vector((0, 0, 0))) / len(pts)
            for q in pts:
                q -= Vector((mid.x, mid.y, 0)) * 0.75
        move = self.axes @ Vector(p["body"]) * self.leg
        tilt = self.turn(p["tilt"])
        res = {}
        for i, k in enumerate(names):
            d = pts[i + 1] - pts[i]
            old = out[i] @ self.front
            m = old.rotation_difference(d).to_matrix() @ out[i]
            ahead = min(1, (i + 1) / n / (1 - part)) if part < 1 else 0
            res[k] = (tilt @ pts[i] + move * ahead, tilt @ m)
        # Gaps from moving parts by different amounts are closed by laying the pieces end to end.
        return res

    def finish(self, p, P, D):
        """Whole-body spin, then contact with the floor."""
        if any(abs(v) > 1e-6 for v in p["spin"]):
            spin = self.turn(p["spin"])
            pivot = self.mid + self.axes @ Vector(p["body"]) * self.leg
            for n in P:
                P[n] = pivot + spin @ (P[n] - pivot)
                D[n] = spin @ D[n]
        low = 1e9
        for n in P:
            if n.startswith(("Wing", "Jaw")):
                continue
            k = self.thick.get(n, 0) * (0.35 if n[-2:-1] == "_" and n[-1] in "34" else 0.85)
            if self.c.s["plan"] == "blob":
                k = 0 if n == "Hips" and abs(D[n].col[2].normalized().z) > 0.7 else k
            tail = P[n] + D[n] @ (self.tail_pos[n] - self.head_pos[n])
            low = min(low, P[n].z - k, tail.z - k)
        g = min(1, max(0, p["grounded"][0]))
        shift = -low * g if low > 0 or g else 0
        if low + shift < -0.012 * self.size and not self.legs_only_low(P, low):
            shift = -low
        if shift:
            for n in P:
                P[n] = P[n] + self.up * shift

    def legs_only_low(self, P, low):
        """Standing creatures keep their feet on the floor even when a toe points down a little."""
        return low > -0.05 * self.size
