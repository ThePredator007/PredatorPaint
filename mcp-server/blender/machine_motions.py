"""Motions for machines: key poses, wheels and tracks that roll as far as the machine drives, steps,
rotors, recoil and falling apart, and their solver.

Positions are [right, forward, up] in centimeters next to a person of 180 cm. Angles are degrees
[lean forward, turn left, tilt right]. Values of mirrored joints are written for the right one.
"""
import math

import numpy as np
from mathutils import Matrix, Vector

import creature_motions
import motions
from machine_builder import CM, belt_point

POSE = {
    "body": [0, 0, 0],  # body moved; wheels, tracks and feet stay on the floor
    "tilt": [0, 0, 0],  # body [nose down, turn left, roll right]
    "drive": [0, 0],  # how fast the left and right wheels, tracks or legs go forward: 1 = normal, -1 = backwards
    "steer": 0,  # front wheels, degrees to the left
    "gait": [0, 0, 1],  # steps: [length cm, height cm, times per clip]
    "rotor": 1,  # speed of propellers and other things that always turn
    "tool": 0,  # speed of drills, saws and gatling barrels
    "loose": 0,  # 1 = wheels, tracks and feet move with the body
    "spin": [0, 0, 0],  # everything around the middle [forward, left, right]
    "grounded": 0,  # 1 lets the machine drop until it touches the floor
    "blast": 0,  # 0 to 1: the parts fly off and fall down
}
FIXED = ("spin", "grounded", "loose", "drive", "rotor", "tool", "blast")
ARM = [4, 8, 24, 0.4]  # arms at rest: [raised forward, spread, elbow bent, claw open 0..1]
NAMES = ("idle", "drive", "boost", "reverse", "turn-left", "turn-right", "walk", "run", "fly", "hover", "takeoff", "landing", "jump", "aim", "shoot", "burst", "ram", "punch", "slam", "grab", "work",
         "scan", "hurt", "stunned", "start", "shutdown", "death", "explode")


def able(c):
    """Motions this machine can do."""
    kinds = {p.type for v in c.places.values() for p in v}
    rolls, legs, flies = bool(c.wheels or c.belts), bool(c.legs), c.fly > 0
    air = flies and not c.parks
    can = {"idle", "scan", "hurt", "stunned", "start", "shutdown", "death", "explode"}
    if (rolls or c.floats) and not air:
        can |= {"drive", "boost", "reverse", "turn-left", "turn-right", "ram"}
    if legs:
        can |= {"walk", "run", "turn-left", "turn-right", "jump", "ram"}
    if flies:
        can |= {"fly", "boost", "hover", "takeoff", "landing", "turn-left", "turn-right", "ram"}
    if rolls and not air:
        can.add("jump")
    if "gun" in kinds:
        can |= {"aim", "shoot", "burst"}
    if "arm" in kinds:
        can |= {"punch", "slam", "grab"}
    if c.rotors and any(r["when"] == "attack" for r in c.rotors) or "arm" in kinds:
        can.add("work")
    return [n for n in NAMES if n in can]


def meant(name, c):
    """move and attack mean what this machine does best."""
    can = able(c)
    if name == "move":
        name = next((n for n in (("fly",) if c.fly and not c.parks else ()) + ("walk", "drive", "fly") if n in can), None)
        if not name:
            raise ValueError("this machine has no wheels, tracks, legs or flight, so it cannot move. Add joints of type wheel, track or leg, or set fly.")
    if name == "attack":
        name = next(n for n in ("shoot", "punch", "ram", "scan") if n in can)
    if name not in can:
        raise ValueError(f"this machine has no motion '{name}'. Available: move, attack, {', '.join(can)}")
    return name


def library(name, c):
    name = meant(name, c)
    sin, cos, tau = math.sin, math.cos, 2 * math.pi
    of = lambda *kinds: [k for k, v in c.places.items() if v[0].type in kinds]
    turrets, heads, guns, arms = of("turret"), of("head"), of("gun"), of("arm")
    legs, rolls = of("leg"), bool(c.wheels or c.belts)
    high, long = c.top / CM, c.wide / CM
    m = max(0.45, min(1.6, long / 280))  # big machines move farther
    air = c.fly > 0 and not c.parks
    up = c.fly if air else 0
    first = turrets[:1] or heads[:1]
    raised = [g for g in guns]

    def K(at, ease="smooth", turn=None, move=None, arm=None, **kw):
        k = {"at": at, "ease": ease, **kw}
        if air and "body" not in k:
            k["body"] = [0, 0, up]
        if air:
            k.setdefault("loose", 1)
        if arm is not None:
            k["arms"] = {a: arm for a in arms}
        if turn:
            k["turn"] = turn
        if move:
            k["move"] = move
        return k

    def look(v, names=None):
        return {n: v for n in (names if names is not None else first)}

    quarter = (0, 0.25, 0.5, 0.75)
    eighth = tuple(i / 8 for i in range(8))
    def bob(p, a=1.0, n=1):
        """Hanging in the air, or standing with a running engine."""
        if air:
            return dict(body=[0, 0, up + 5 * m * a * sin(tau * p * n)], tilt=[1.2 * a * cos(tau * p * n), 0, 1.6 * a * sin(tau * p)])
        if c.floats:
            return dict(body=[0, 0, 3 * a * sin(tau * p * n)], tilt=[2 * a * cos(tau * p * n), 0, 3 * a * sin(tau * p)])
        if legs:
            return dict(body=[0, 0, -2.4 * m * a * (1 - cos(tau * p * n))], tilt=[0.8 * a * sin(tau * p * n), 0, 0])
        return dict(body=[0, 0, 1.0 * a * m * sin(tau * p * 2)], tilt=[0.5 * a * sin(tau * p * 2 + 1), 0, 0.8 * a * sin(tau * p)])

    if name in ("idle", "hover"):
        if name == "hover" and c.parks:
            up = c.fly
            return [K(p, body=[0, 0, up + 4 * sin(tau * p)], tilt=[cos(tau * p), 0, 3 * sin(tau * p)], loose=1) for p in quarter], dict(loop=True, seconds=1.2, frames=12)
        return [K(p, turn=look([0, 7 * sin(tau * p), 0], heads[:1] or turrets[:1] if not rolls or heads else []), arm=[4 + 3 * sin(tau * p), 8, 24 + 4 * sin(tau * p + 1), 0.4], **bob(p)) for p in quarter], dict(loop=True, seconds=1.2, frames=12)
    if name in ("drive", "boost", "reverse", "turn-left", "turn-right", "walk", "run", "fly"):
        fast, back = name in ("boost", "run"), name == "reverse"
        side = {"turn-left": 1, "turn-right": -1}.get(name, 0)
        flying = name == "fly" or (c.fly and not c.parks) or (name == "boost" and c.parks)
        if flying:
            up = c.fly
            lean = 0 if c.parks else 16 if fast else 9 if not side else 2
            return [K(p, body=[0, 0, up + 4 * m * sin(tau * p)], tilt=[lean + 1.5 * cos(tau * p), 0, -13 * side + 2.5 * sin(tau * p)], loose=1, drive=[0.4 if side else 1.7 if fast else 1] * 2, rotor=1.15 if fast else 1,
                      turn=look([-lean * 0.5, 14 * side, 0], heads[:1]), arm=[-18 if not side else 0, 14, 20, 0.2]) for p in quarter], dict(loop=True, seconds=0.6 if fast else 0.8, frames=12)
        if legs:
            tall = max(p.line[0].z for k in legs for p in c.places[k]) / CM
            step = tall * (1.15 if fast else 0.68)
            g = [step, tall * (0.3 if fast else 0.2), 1]
            two = len(c.legs) == 2
            drive = [-0.5 * side, 0.5 * side] if side else [-0.8, -0.8] if back else [1, 1]
            swing = lambda p: {**look([0, 5 * sin(tau * p), 0], turrets[:1])}
            keys = [K(p, gait=g, drive=drive, body=[(tall * 0.05 * -cos(tau * p) if two else 0), 0, -tall * (0.09 if fast else 0.05) + tall * 0.03 * cos(2 * tau * p + 0.6)], tilt=[7 if fast else 2, (4 if two else 2) * sin(tau * p), (3 if two else 1.2) * cos(tau * p)],
                      turn=swing(p), arms={f"{a}-{s}": [x * (34 if fast else 22) * sin(tau * p + 0.6) + 4, 8, 60 if fast else 26, 0.3] for a in arms for s, x in (("right", 1), ("left", -1)) if len(c.places[a]) > 1}) for p in eighth]
            seconds = (0.42 if fast else 0.8) * max(0.6, min(1.35, math.sqrt(tall / 75)))
            return keys, dict(loop=True, seconds=round(seconds, 2), frames=8, stride=step / 0.6)
        speed = -0.8 if back else 1.35 if fast else 1
        drive = [speed, speed]
        if side:
            drive = [-0.7 * side, 0.7 * side] if c.belts else [0.7, 0.7]
        wave = c.floats
        lean = 13 * side if c.leans else 0
        return [K(p, drive=drive, steer=26 * side if not back else 0, body=[0, 0, (3 if wave else 1.3 * m) * sin(tau * p * (1 if wave else 2))],
                  tilt=[(-5 if fast else -3) if wave else (-2.2 if fast else 1.5 if back else -0.6) + 0.7 * sin(tau * p * 2 + 1), 0, -lean + (4 * sin(tau * p) if wave else (2.2 * side if not c.leans else 0) + 0.7 * sin(tau * p))],
                  turn=look([0, 10 * side, 0], heads[:1])) for p in eighth], dict(loop=True, seconds=0.4 if fast else 0.55, frames=12 if not legs else 8)
    if name in ("takeoff", "landing"):
        h = c.fly
        keys = [K(0, body=[0, 0, 0], loose=1, rotor=0.4), K(0.3, "in", body=[0, 0, 2], tilt=[-2, 0, 0], loose=1, rotor=1), K(0.7, body=[0, 0, h * 0.7], tilt=[5, 0, 3], loose=1), K(1, "out", body=[0, 0, h], loose=1)]
        if name == "landing":
            keys = [K(0, body=[0, 0, h], loose=1), K(0.5, body=[0, 0, h * 0.35], tilt=[-5, 0, 2], loose=1), K(0.8, "in", body=[0, 0, 0], loose=1, rotor=0.8), K(0.88, "out", body=[0, 0, -2 if legs or rolls else 0], tilt=[2, 0, 0], rotor=0.5, loose=1), K(1, body=[0, 0, 0], loose=1, rotor=0.25)]
        return keys, dict(loop=False, seconds=1.3, frames=14)
    if name == "jump":
        h = 60 * max(0.7, m)
        crouch = -max(p.line[0].z for k in legs for p in c.places[k]) / CM * 0.24 if legs else -1
        dive = 6 if legs else 1.6  # wheels must not come out through the hood
        return [K(0), K(0.22, "out", body=[0, 0, crouch], tilt=[4, 0, 0]), K(0.36, "in", body=[0, 0, h * 0.4], tilt=[-8, 0, 0], loose=1), K(0.55, "out", body=[0, 0, h], loose=1), K(0.76, "in", body=[0, 0, 0], tilt=[dive * 0.8, 0, 0], loose=1), K(0.84, "out", body=[0, 0, crouch], tilt=[dive, 0, 0]), K(1)], dict(loop=False, seconds=0.9, frames=12, hit=0.76)
    if name in ("aim", "shoot", "burst"):
        kick = {g: [0, -c.places[g][0].recoil, 0] for g in raised}
        soft = {g: [0, -c.places[g][0].recoil * 0.25, 0] for g in raised}
        heavy = max((c.places[g][0].recoil for g in raised), default=8)
        rock, back = min(5, heavy * (0.2 if not legs else 0.5)), heavy * (0.16 if c.belts or not legs else 0.55)
        b = [0, 0, up]
        aim = {**look([0, 0, 0]), **{g: [-2, 0, 0] for g in raised}}
        if name == "aim":
            return [K(p, **bob(p, 0.5), turn={**look([0, 5 * sin(tau * p), 0]), **{g: [-3 + 3 * cos(tau * p), 0, 0] for g in raised}}) for p in quarter], dict(loop=True, seconds=1.2, frames=10)
        if name == "shoot":
            return [K(0, body=b), K(0.18, "out", body=[0, back * 0.3, up], tilt=[1, 0, 0], turn=aim, tool=1), K(0.26, "snap", body=[0, -back, up], tilt=[-rock, 0, 0], turn=aim, move=kick, tool=1), K(0.5, "out", body=[0, -back * 0.4, up], tilt=[rock * 0.35, 0, 0], move=soft, tool=0.6), K(1, body=b)], dict(loop=False, seconds=0.6, frames=9, hit=0.26)
        keys, hits = [K(0, body=b)], []
        shots, gap = (3, 0.28) if heavy > 8 else (4, 0.18)  # big guns need time between shots, else they only tremble
        for i in range(shots):
            a = 0.14 + i * gap
            keys += [K(a, "snap", body=[0, -back * 0.5, up], tilt=[-rock * 0.5, 0, 0], turn=aim, move=kick, tool=1), K(a + gap * 0.5, "out", body=[0, -back * 0.2, up], turn=aim, move=soft, tool=1)]
            hits.append(a)
        return [*keys, K(1, body=b)], dict(loop=False, seconds=0.9, frames=15, hits=hits)
    if name == "ram":
        run = [1.5, 1.5]
        d = 34 * m
        return [K(0), K(0.3, "out", body=[0, -d * 0.7, up], tilt=[-5 if not air else -10, 0, 0], drive=[-0.6, -0.6]), K(0.5, "in", body=[0, d, up], tilt=[6 if not air else 14, 0, 0], drive=run, loose=1 if air or rolls else 0), K(0.6, "out", body=[0, d * 0.7, up + 4 * m], tilt=[9, 0, 0], loose=1 if air or rolls else 0), K(1)], dict(loop=False, seconds=0.75, frames=11, hit=0.5)
    if name in ("punch", "slam", "grab", "work"):
        one = {a: (f"{a}-right" if len(c.places[a]) > 1 else a) for a in arms}
        other = {f"{a}-left": [-16, 10, 118, 0] for a in arms if len(c.places[a]) > 1}
        do = lambda v: {**other, **{n: v for n in one.values()}}
        both = lambda v: {a: v for a in arms}
        tw = lambda v: look([0, v, 0], turrets[:1])
        b = lambda y=0, z=0: [0, y * m, up + z * m]
        if name == "punch":
            return [K(0), K(0.3, "out", body=b(-6), tilt=[-3, 0, 0], turn=tw(-26), arms=do([-38, 14, 105, 0]), tool=0.6), K(0.46, "in", body=b(12), tilt=[7, 0, 0], turn=tw(28), arms=do([88, 0, 4, 0]), tool=1), K(0.62, "out", body=b(9), tilt=[6, 0, 0], turn=tw(24), arms=do([82, 0, 14, 0]), tool=1), K(1)], dict(loop=False, seconds=0.6, frames=10, hit=0.46)
        if name == "slam":
            return [K(0), K(0.38, "out", body=b(-4, 5), tilt=[-9, 0, 0], arms=both([172, 6, 26, 0.1])), K(0.54, "in", body=b(10, -9), tilt=[16, 0, 0], arms=both([48, 2, 6, 0])), K(0.72, "out", body=b(9, -7), tilt=[13, 0, 0], arms=both([44, 3, 12, 0])), K(1)], dict(loop=False, seconds=0.8, frames=12, hit=0.54)
        if name == "grab":
            return [K(0), K(0.26, "out", tilt=[-2, 0, 0], arms=both([30, 22, 70, 1])), K(0.5, "in", body=b(8, -4), tilt=[12, 0, 0], arms=both([66, 10, 8, 1])), K(0.62, "out", body=b(8, -4), tilt=[12, 0, 0], arms=both([66, -4, 14, 0])), K(1, arms=both([44, -2, 76, 0]))], dict(loop=False, seconds=0.9, frames=12, hit=0.6)
        return [K(p, body=b(3 + 1.5 * sin(tau * p * 2)), tilt=[5 + sin(tau * p * 2), 0, 0], tool=1, turn=look([14, 6 * sin(tau * p), 0], heads[:1]), arms=both([54 + 9 * sin(tau * p * 2), 4, 40 - 9 * sin(tau * p * 2), 0.5 + 0.5 * sin(tau * p * 2)])) for p in eighth], dict(loop=True, seconds=0.9, frames=12)
    if name == "scan":
        who = heads[:1] or turrets[:1]
        return [K(at, "in-out", turn=look([4 if v else 0, v, 0], who), **({} if who else {"tilt": [0, v * 0.25, 0]})) for at, v in ((0, 0), (0.18, 46), (0.4, 46), (0.62, -46), (0.84, -46))], dict(loop=True, seconds=2.4, frames=16)
    b = [0, 0, up]
    stiff = 0.45 if c.belts and not legs else 1  # the hull must not dive into its tracks
    if name == "hurt":
        return [K(0, body=b), K(0.2, "snap", body=[0, -9 * m, up + 2], tilt=[(-9 if long < 200 else -6) * stiff, 3 * stiff, 4 * stiff], turn=look([-12, -14, 6]), arm=[-24, 28, 40, 1]), K(0.48, "out", body=[0, -5 * m, up], tilt=[4 * stiff, -2 * stiff, -3 * stiff], turn=look([6, 8, -3]), arm=[14, 12, 30, 0.6]), K(1, body=b)], dict(loop=False, seconds=0.42, frames=7, hit=0.2)
    if name == "stunned":
        jerk = (0, 5, -4, 2, 6, -5, 3, -2)
        return [K(p, body=[0, 0, up - (3 * m if not rolls else 1) + (2 * jerk[-i] * 0.3)], tilt=[4 + jerk[i] * 0.4, 0, jerk[i] * 0.7], turn=look([16, jerk[i] * 3, jerk[-i] * 1.4]), arm=[jerk[i] * 2, 10, 14 + jerk[-i] * 2, 0.8], rotor=0.5) for i, p in enumerate(eighth)], dict(loop=True, seconds=1.0, frames=12)
    # Switched off: everything that is held up by a motor sinks down.
    sag = {**look([22, 6, 4], heads[:1]), **{g: [16, 0, 0] for g in raised}, **(look([3, 8, 0], turrets[:1]) if not heads else {})}
    squat = -max((p.line[0].z for k in legs for p in c.places[k]), default=0) / CM * 0.4
    off = dict(body=[0, 0, squat if legs else 0], tilt=[3 if legs else 0.8, 0, 0], turn=sag, arm=[8, 2, 4, 0.7], rotor=0, loose=1 if air else 0, grounded=1 if air else 0)
    if name == "shutdown" and (rolls or c.floats) and not legs and not air:  # one last shudder, then it settles on its springs
        return [K(0, body=b), K(0.2, "snap", body=[0, 2 * m, 4 * m], tilt=[5 * stiff, 0, -4 * stiff]), K(0.36, "in-out", body=[0, -1 * m, 0], tilt=[-3.5 * stiff, 0, 3 * stiff], turn=look([6, 0, 0])), K(0.54, body=[0, 0, 1 * m], tilt=[1.5 * stiff, 0, -1.5 * stiff], turn=sag), K(0.75, "out", **off), K(1, **off)], dict(loop=False, seconds=1.3, frames=14)
    if name == "shutdown":
        return [K(0, body=b), K(0.4, "in-out", **{**off, "body": [0, 0, squat * 0.5 + up * 0.6], "grounded": 0, "rotor": 0.4, "turn": look([6, 0, 0])}), K(0.78, "in", **off), K(0.88, "out", **{**off, "tilt": [1, 0, 0]}), K(1, **off)], dict(loop=False, seconds=1.4, frames=14)
    if name == "start":
        if (rolls or c.floats) and not legs and not air:  # the engine catches at the third try, then the body rocks
            cough = lambda a, s: [K(a, "snap", body=[0, 0, 1.5 * m], tilt=[-1.6 * stiff, 0, 2.6 * s * stiff], turn=sag), K(a + 0.08, "out", **off)]
            return [K(0, **off), *cough(0.12, 1), *cough(0.32, -1), K(0.54, "snap", body=[0, -3 * m, 5 * m], tilt=[-6 * stiff, 0, 4 * stiff], turn=look([-6, 0, 0], heads[:1])), K(0.7, "in-out", body=[0, 0, 0], tilt=[2.5 * stiff, 0, -2.5 * stiff]), K(0.84, body=[0, 0, 1.5 * m], tilt=[-1 * stiff, 0, 1 * stiff]), K(1, body=b)], dict(loop=False, seconds=1.3, frames=16)
        return [K(0, **off), K(0.25, "snap", **{**off, "tilt": [2, 0, 3], "rotor": 0.2}), K(0.4, **{**off, "tilt": [1, 0, -2], "rotor": 0.5}), K(0.75, "in-out", body=[0, 0, up + 4 * m], tilt=[-3, 0, 0], turn=look([-6, 0, 0], heads[:1])), K(1, body=b)], dict(loop=False, seconds=1.3, frames=14)
    if name == "death":
        if air or c.fly and c.parks:
            return [K(0, body=[0, 0, up]), K(0.2, "out", body=[0, -8 * m, up + 6], tilt=[-10, 0, 10], arm=[30, 50, 30, 1], rotor=0.7), K(0.62, "in", body=[0, 0, 0], tilt=[16, 34, 24], loose=1, grounded=1, rotor=0.4, turn=sag), K(0.74, "out", body=[0, 6, 0], tilt=[9, 38, 15], loose=1, grounded=0.8, rotor=0.1, turn=sag), K(1, body=[0, 8, 0], tilt=[13, 40, 21], loose=1, grounded=1, rotor=0, turn=sag, arm=[20, 30, 20, 1])], dict(loop=False, seconds=1.2, frames=13)
        if legs:
            if len(c.legs) > 2:  # many legs fold under the body
                tuck = {l: [-(abs(c.places[l][0].spec.get("foot", (0, 0))[0]) * 0.45 + 3), 0, 3] for l in legs}
                return [K(0), K(0.18, "out", body=[0, -6 * m, 5], tilt=[-8, 0, 7], turn=look([-12, 16, 0])), K(0.36, "in-out", body=[3, 0, squat * 0.6], tilt=[5, 4, -9], turn=sag), K(0.6, "in", body=[0, 4, squat * 1.9], tilt=[5, 10, 13], grounded=1, move=tuck, turn=sag), K(0.7, "out", body=[0, 4, squat * 1.75], tilt=[3, 10, 8], grounded=0.9, move=tuck, turn=sag),
                        K(1, body=[0, 4, squat * 1.9], tilt=[4, 10, 12], grounded=1, move=tuck, turn=sag)], dict(loop=False, seconds=1.1, frames=12)
            return [K(0), K(0.18, "out", body=[0, -6 * m, 3], tilt=[-9, 0, 5], turn=look([-10, 12, 0]), arm=[-20, 40, 40, 1]), K(0.4, "in-out", body=[4, 0, squat * 0.7], tilt=[6, 4, 9], turn=sag, arm=[20, 20, 30, 1]), K(0.68, "in", body=[8 * m, 6, squat * 1.7], tilt=[16, 8, 24], grounded=0.4, turn=sag, arm=[12, 26, 10, 1]), K(0.78, "out", body=[8 * m, 6, squat * 1.6], tilt=[13, 8, 20], grounded=0.4, turn=sag, arm=[14, 26, 10, 1]), K(1, body=[8 * m, 6, squat * 1.75], tilt=[16, 9, 24], grounded=0.4, turn=sag, arm=[12, 28, 8, 1])], dict(loop=False, seconds=1.3, frames=13)
        side = 68 if c.leans else 0 if c.belts else 5
        low = 0 if c.belts else -3 * m
        broken = {**sag, **({w: [0, 14, -15] for w in of("wheel")} if not c.leans else {})}  # wheels stand crooked on their axles
        flat = dict(loose=1, grounded=1) if c.leans else {}
        return [K(0), K(0.16, "snap", body=[0, -5 * m, 8 * m], tilt=[-7 * stiff, 0, 6 * stiff], turn=look([-6, 14, 5])), K(0.36, "in", body=[0, -4 * m, 0], tilt=[1.5 * stiff, 0, -3 * stiff], turn=broken), K(0.52, "out", body=[0, -4 * m, 2 * m], tilt=[-1, 0, 5 * stiff], turn=broken), K(0.75, "in", body=[0, -4 * m, low], tilt=[2 * stiff, 0, side], turn=broken, rotor=0, **flat), K(1, "out", body=[0, -4 * m, low], tilt=[1.5 * stiff, 0, side * 0.86], turn=broken, rotor=0, **flat)], dict(loop=False, seconds=1.1, frames=12)
    if name == "explode":
        end = dict(loose=1, grounded=1 if not legs else 0.6, rotor=0, turn=sag)
        return [K(0, body=b), K(0.12, "out", body=[0, 0, up - 3 * m], tilt=[2, 0, 0]), K(0.22, "snap", body=[0, 0, up + 26 * m], tilt=[-9, 6, 9], blast=0.16, loose=1), K(0.45, "linear", body=[0, 0, up * 0.6 + 14 * m], tilt=[-4, 10, 14], blast=0.52, loose=1, rotor=0.4), K(0.66, "in", body=[0, 0, 0], tilt=[6, 12, 5], blast=0.86, **end), K(0.8, "out", body=[0, 0, 0], tilt=[3, 12, 9], blast=1, **end), K(1, body=[0, 0, 0], tilt=[5, 12, 7], blast=1, **end)], dict(loop=False, seconds=1.1, frames=14, hit=0.22)
    raise ValueError(f"unknown motion '{name}'")


class Motion(creature_motions.Motion):
    feet = ()

    def __init__(self, spec, machine):
        c = self.creature = machine
        self.pose = dict(POSE)
        self.fixed = FIXED
        self.joints = {}  # name in a pose -> fields it stands for
        for base, group in c.places.items():
            names = [p.name for p in group] if base != "body" else []
            for n in {base, *names} if names else ():
                self.joints[n] = names if n == base else [n]
            for p in group if names else ():
                self.pose["move:" + p.name] = [0, 0, 0]
                self.pose["arm:" + p.name if p.type == "arm" else "turn:" + p.name] = list(ARM) if p.type == "arm" else [0, 0, 0]
        spec = dict(spec)
        if spec.get("keys"):
            spec["keys"] = [self.flat(k, f"Key pose {i + 1}") for i, k in enumerate(spec["keys"])]
        if spec.get("adjust"):
            spec["adjust"] = {**self.flat(spec["adjust"], "adjust")}
        self.stride, self.shots = None, ()
        super().__init__(spec, machine)
        if spec.get("motion") and not spec.get("keys"):
            self.kind = meant(spec["motion"], c)
        self.count = int(spec.get("frames") or self.info["frames"])
        self.stride = self.info.get("stride")
        if self.info.get("hits"):
            self.hits = list(self.info["hits"])
        self.measure()

    def flat(self, key, where):
        """turn, move and arms by joint name become one field for each joint."""
        out = {k: v for k, v in key.items() if k not in ("turn", "move", "arms")}
        for word, field in (("turn", "turn:"), ("move", "move:"), ("arms", "arm:")):
            values = key.get(word) or {}
            for name in sorted(values, key=lambda n: n not in self.creature.places):  # a pair first, then its single sides
                v = values[name]
                for n in self.joints.get(name, ["?"]):
                    if field + n not in self.pose:
                        fits = sorted(k for k, ns in self.joints.items() if all(field + x in self.pose for x in ns))
                        raise ValueError(f"{where}: {word} has no joint {name}. " + (f"Joints: {', '.join(fits)}" if fits else "This machine has none for it."))
                    if len(v) != len(self.pose[field + n]):
                        raise ValueError(f"{where}: {word} of {name} needs {len(self.pose[field + n])} numbers.")
                    out[field + n] = list(v)
        return out

    def written(self, name, hold):
        keys, info = library(name, self.creature)
        return [{**{k: list(v) if isinstance(v, list) else v for k, v in self.pose.items()}, **self.flat(k, name)} for k in keys], info

    def start(self, spec, hold):
        return {k: v for k, v in self.written(spec.get("base") or "idle", hold)[0][0].items() if k in self.pose}

    def at(self, t):
        out = motions.Motion.at(self, t)
        i = min(range(len(self.keys)), key=lambda k: abs(self.keys[k]["at"] - t))
        out["gait"][-1] = self.keys[i]["gait"][-1]
        u = t % 1 if self.loop else t
        out["time"] = u
        if hasattr(self, "flow"):
            out["flow"] = {k: float(np.interp(u, self.times, v)) for k, v in self.flow.items()}
            out["whole"], out["total"] = self.whole, self.total
        return out

    # How far everything turned -------------------------------------------------------------------

    def measure(self):
        """Adds up speeds over time, so that wheels turn exactly as far as the machine drives."""
        c = self.creature
        n = 120
        self.times = np.linspace(0, 1, n + 1)
        raw = {"left": [], "right": [], "rotor": [], "tool": []}
        for t in self.times:
            p = self.at(min(t, 0.99999) if self.loop else t)
            for k, v in zip(raw, (p["drive"][0], p["drive"][1], p["rotor"][0], p["tool"][0])):
                raw[k].append(v)
        flow = {k: np.concatenate([[0], np.cumsum((np.array(v)[1:] + np.array(v)[:-1]) / 2)]) / n for k, v in raw.items()}
        self.whole = self.loop
        seconds = self.info["seconds"]
        # As far as eyes can follow: a wheel must turn less than half the way to its next spoke in one frame.
        ways = [p.pitch * max(1, round(0.36 * self.count)) for p in c.belts] or [2 * math.pi * p.r / p.spokes * max(1, round(0.36 * self.count)) for p in c.wheels]
        way = min([*ways, max(620 * seconds, *(x / max(1, round(0.36 * self.count)) for x in ways))]) if ways else 330 * seconds
        if self.stride:
            way = self.stride
        elif c.fly and not c.parks or not ways or self.kind in ("fly",):
            way = 330 * seconds
        self.flow = {"left": flow["left"] * way, "right": flow["right"] * way, "rotor": flow["rotor"] * 0.36 * self.count, "tool": flow["tool"] * 0.36 * self.count}
        self.total = {k: float(v[-1]) for k, v in self.flow.items()}
        gone = self.total["mid"] = (self.total["left"] + self.total["right"]) / 2
        self.info = {k: v for k, v in self.info.items() if k != "hits"}
        if self.loop and abs(gone) > 1:
            p = self.at(0)
            if c.legs and not self.stride and p["gait"][0]:
                gone = p["gait"][0] * p["gait"][2] / 0.6 * self.at(0)["drive"][0]
            self.info["travel"] = gone


class Body(creature_motions.Body):
    """Poses the skeleton of a built machine. Same interface as motions.Body."""

    def __init__(self, machine, arm, front):
        super().__init__(machine, arm, front)
        c = machine
        self.names = {"hips": "Body"}
        self.place = {p.name: p for v in c.places.values() for p in v if p.name != "Body"}
        rows = sorted({round(self.head_pos[n + "_1"].dot(self.front) / self.size, 3) for n, _, _ in c.legs}, reverse=True)
        for l in self.legs:
            row = rows.index(round(self.head_pos[l["name"] + "_1"].dot(self.front) / self.size, 3))
            l["key"] = l["name"]
            l["phase"] = l["gallop"] = ((row + (l["side"] > 0)) % 2) * 0.5
        self.rotor = {r["bone"]: r for r in c.rotors}
        self.link = {b: (p, i) for p in c.belts for i, b in enumerate(b for b in p.bones if "_l" in b)}
        self.small = {b: p for p in c.belts for b in p.small}
        self.stands = {p.name for p in [*c.wheels, *c.belts] if p.parent.base == "body"} if not c.leans else set()
        self.hull = {b: [Vector(q) * self.size for q in v] for b, v in c.hull.items()}
        self.pieces = self.break_up()

    def break_up(self):
        """What flies off in an explosion: everything that sits on the body, with all that hangs from it."""
        out = []
        for p in self.place.values():
            root = p.bones[0]
            if p.parent.name != "Body":
                continue
            bones = [root]
            for b in self.order:
                if self.parent[b.name] in bones:
                    bones.append(b.name)
            bones += [b for b in p.bones if b not in bones]
            at = self.head_pos[root]
            away = Vector((at.x, at.y, 0))
            k = len(out)
            if away.length < 12 * self.leg:
                away = Matrix.Rotation(2.4 * k + 0.7, 3, "Z") @ self.right
            out.append((bones, away.normalized(), k))
        return out

    def marks(self):
        """For motion_check: the point of every joint that shows best how it moves, seen from its bone."""
        out = {}
        for b in self.order:
            n = b.name
            if n in self.link or n in self.small:
                continue
            still = n in self.rotor or n in self.place and self.place[n].type == "wheel"
            far = max(self.hull.get(n, ()), key=lambda q: (q - self.head_pos[n]).length, default=None)
            out[n] = self.rest[n].inverted() @ (self.head_pos[n] if still or far is None else far)
        return out

    def around(self, axis, deg):
        return Matrix.Rotation(math.radians(deg), 3, {"up": self.up, "forward": self.front, "right": self.right}[axis])

    def solve(self, p):
        c, cm, t = self.c, self.leg, p["time"]
        flow, whole = p["flow"], p["whole"]
        D, P = {}, {}
        moved = self.axes @ Vector(p["body"]) * cm
        tilt = self.turn(p["tilt"])
        loose = min(1, max(0, p["loose"][0]))
        yaw = self.turn([0, p["tilt"][1], 0])
        flat = Vector((moved.x, moved.y, 0))
        D["Body"] = tilt
        P["Body"] = self.mid + moved - tilt @ self.mid
        ground = (yaw.to_quaternion().slerp(tilt.to_quaternion(), loose).to_matrix(), flat.lerp(P["Body"], loose))
        legbones = {f"{l['name']}_{i}" for l in self.legs for i in (1, 2, 3, 4)}
        rolled = lambda name: flow["left" if self.head_pos[name].dot(self.right) < 0 else "right"] if abs(self.head_pos[name].dot(self.right)) > 6 * cm else (flow["left"] + flow["right"]) / 2

        def cycles(name, distance, step):
            """Rolled distance in steps of a repeating pattern; loops end on a whole number of them."""
            if not whole:
                return distance / step
            side = "mid" if abs(self.head_pos[name].dot(self.right)) <= 6 * cm else "left" if self.head_pos[name].dot(self.right) < 0 else "right"
            all_ = p["total"][side]
            if abs(all_) < 1e-6:
                return distance / step
            goal = round(all_ / step) or math.copysign(1, all_)
            return distance / all_ * goal

        for b in self.order:
            n = b.name
            if n == "Body" or n in legbones:
                continue
            host = self.parent[n]
            hold, base = (ground[0], ground[1]) if n in self.stands else (D[host], P[host])
            at = base + hold @ (self.head_pos[n] - (Vector((0, 0, 0)) if n in self.stands else self.head_pos[host]))
            turn = hold
            j = self.place.get(n)
            if j:
                s = 1 if j.side >= 0 else -1
                m = p["move:" + n]
                at = at + hold @ (self.axes @ Vector((m[0] * s, m[1], m[2]))) * cm
                if j.type == "arm":
                    up, out, bend, _ = p["arm:" + n]
                    turn = hold @ Matrix.Rotation(math.radians(-out * s), 3, self.front) @ self.turn([-up, 0, 0])
                else:
                    f, l, r = p["turn:" + n]
                    turn = hold @ self.turn([f, l * s, r * s])
                if j.type == "wheel":
                    if j.spec.get("steer"):
                        turn = turn @ self.around("up", p["steer"][0])
                    turn = turn @ self.turn([cycles(n, rolled(n), 2 * math.pi * j.r / j.spokes) * 360 / j.spokes, 0, 0])
            elif n.endswith("_fore") and n[:-5] in self.place:
                turn = hold @ self.turn([-p["arm:" + n[:-5]][2], 0, 0])
            elif n[-3:-1] == "_f" and n[:-3] in self.place:
                turn = hold @ self.around("forward", (1 if n[-1] == "0" else -1) * (p["arm:" + n[:-3]][3] * 34 - 8))
            elif n in self.link:
                belt, i = self.link[n]
                q, angle = belt_point(belt, i * belt.pitch + cycles(belt.name, rolled(belt.name), belt.pitch) * belt.pitch)
                q0, angle0 = belt_point(belt, i * belt.pitch)
                at = P[host] + hold @ (self.axes @ Vector((0, -q.y, q.z))) * cm
                turn = hold @ self.turn([angle - angle0, 0, 0])
            elif n in self.small:
                belt = self.small[n]
                turn = hold @ self.turn([cycles(belt.name, rolled(belt.name), 2 * math.pi * belt.r / 5) * 72, 0, 0])
            r = self.rotor.get(n)
            if r:
                k = flow["rotor"] if r["when"] == "always" else flow["tool"] if r["when"] == "attack" else (flow["left"] + flow["right"]) / 2 / 40
                all_ = p["total"]["rotor"] if r["when"] == "always" else p["total"]["tool"] if r["when"] == "attack" else p["total"]["mid"] / 40
                k, all_ = k * r["speed"], all_ * r["speed"]
                if whole and abs(all_) > 1e-6:
                    k = k / all_ * (round(all_) or 1)
                turn = turn @ self.around(r["axis"], k * 360 / r["blades"] * (-1 if r["side"] < 0 else 1))
            P[n], D[n] = at, turn
        for l in self.legs:
            f, u = p["gait"][0], p["gait"][1]
            speed = p["drive"][0 if l["side"] > 0 else 1]
            q = {**p, l["key"]: p["move:" + l["name"]], "gait": [f * speed, u if speed else 0, p["gait"][2]], "gallop": [0]}
            self.step_leg(l, q, t, P, D)
        if p["blast"][0] > 0:
            self.blow(p["blast"][0], P, D)
        self.finish(p, P, D)
        out = {}
        for n in P:
            m = (D[n] @ self.turn0[n] * self.size).to_4x4()
            m.translation = P[n]
            out[n] = m
        return out, {}

    def lowest(self, bones, P, D):
        return min((float((P[n] + D[n] @ (q - self.head_pos[n])).z) for n in bones for q in self.hull.get(n, ())), default=0.0)

    def blow(self, k, P, D):
        """Every piece flies on its own arc, tumbles and comes to lie on the floor."""
        cm = self.leg
        reach = (45 + 0.22 * self.c.wide / CM) * cm
        for bones, away, i in self.pieces:
            pivot = P[bones[0]].copy()
            far = reach * (0.8 + 0.35 * math.sin(i * 1.9 + 1))
            shift = away * far * (1 - (1 - k) ** 1.6) + self.up * (4 * 0.62 * reach * k * (1 - k))
            spin = Matrix.Rotation(math.radians((150 + 47 * i % 120) * k), 3, self.up.cross(away)) @ Matrix.Rotation(math.radians((35 * (i % 5) - 70) * k), 3, self.up)
            for n in bones:
                if n in P:
                    P[n], D[n] = pivot + spin @ (P[n] - pivot) + shift, spin @ D[n]
            low = self.lowest(bones, P, D)
            drop = -low if low < 0 else -low * max(0, (k - 0.75) / 0.25) if k > 0.75 else 0
            for n in bones:
                if n in P:
                    P[n] = P[n] + self.up * drop

    def finish(self, p, P, D):
        """Whole-body spin, then contact with the floor, measured on the real shapes."""
        if any(abs(v) > 1e-6 for v in p["spin"]):
            spin = self.turn(p["spin"])
            pivot = P["Body"] + D["Body"] @ self.mid
            for n in P:
                P[n] = pivot + spin @ (P[n] - pivot)
                D[n] = spin @ D[n]
        gone = {b for bones, _, _ in self.pieces for b in bones} if p["blast"][0] > 0 else set()
        bones = [n for n in P if n not in gone]
        low = self.lowest(bones, P, D)
        g = min(1, max(0, p["grounded"][0]))
        shift = -low * g if g else 0
        if low + shift < -1.5 * self.leg:
            shift = -low
        if shift:
            for n in bones:
                P[n] = P[n] + self.up * shift
