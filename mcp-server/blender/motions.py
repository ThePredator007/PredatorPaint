"""Body motions written as a few key poses, and the solver that plays them on any humanoid skeleton.

Directions are always [out, forward, up]: out is away from the body's middle on that side.
Hands are measured from their shoulder in arm lengths and turn with the chest; feet are measured
from where they stand at rest in leg lengths. Angles are degrees. See POSE for every field.
"""
import math

from mathutils import Matrix, Vector

import face
from manner import Manner

POSE = {
    "body": [0, 0, 0],  # hips moved [right, forward, up], in leg lengths
    "hips": [0, 0, 0],  # [lean forward, turn left, tilt right]
    "chest": [2, 0, 0],  # same, measured against the character, not the hips
    "head": [0, 0, 0],  # [nod down, turn left, tilt right]
    "rightHand": [0.24, 0.12, -0.93], "leftHand": [0.24, 0.12, -0.93],
    "rightWeapon": [0.05, 1, 0.3], "leftWeapon": [0.05, 1, 0.3],  # where a held item points
    "rightElbow": [0.4, -0.55, -0.7], "leftElbow": [0.4, -0.55, -0.7],  # where the elbow points
    "rightFoot": [0.06, 0, 0], "leftFoot": [0.06, 0, 0],
    "rightFootPitch": 0, "leftFootPitch": 0,  # + lifts the heel, - lifts the toes
    "rightFootTurn": 12, "leftFootTurn": 12,  # toes outward
    "spin": [0, 0, 0],  # whole body around the hips: [forward, left, right]
    "grounded": 0,  # 1 = drop the body until it touches the floor, for lying poses
    "twoHands": 0,  # 1 = the left hand also holds the right hand's weapon
    "gun": 0,  # 1 = held by a pistol grip: rightWeapon is where the barrel points; 2 = the left hand too
}
# Side, and how far usual weapons reach above and below the hand, in heights. Not read from the worn
# item: body and weapon are separate layers, so the pose must not change with the weapon.
REACH = {"one-hand": ("right", 0.56, 0.08), "two-hand": ("right", 0.86, 0.12), "staff": ("right", 0.6, 0.46), "bow": ("left", 0.36, 0.36), "pistol": ("right", 0.2, 0.06), "dual": ("both", 0.2, 0.06), "rifle": ("right", 0.42, 0.2)}
EASES = ("smooth", "linear", "in", "out", "in-out", "snap", "hold")


def ease(kind, t):
    return {
        "linear": t, "in": t * t, "out": 1 - (1 - t) ** 2, "in-out": t * t * (3 - 2 * t),
        "snap": 1 - (1 - t) ** 4, "hold": 0.0 if t < 1 else 1.0,
    }.get(kind, t)


# --- Built-in motions ----------------------------------------------------------------------------

GUARD_LEGS = {"body": [0, 0, -0.07], "rightFoot": [0.16, -0.2, 0], "leftFoot": [0.12, 0.2, 0], "rightFootTurn": 24, "leftFootTurn": 8}
HOLDS = {  # upper body while standing or moving, and while ready to fight
    "none": ({}, {**GUARD_LEGS, "hips": [0, -22, 0], "chest": [10, -24, 0], "rightHand": [0.0, 0.55, 0.14], "leftHand": [-0.05, 0.72, 0.16], "rightWeapon": [-0.2, 0.3, 1], "leftWeapon": [-0.2, 0.3, 1]}),
    "one-hand": (
        {"rightHand": [0.3, 0.2, -0.86], "rightWeapon": [0.15, 1, 0.35]},
        {**GUARD_LEGS, "hips": [0, -14, 0], "chest": [7, -20, 0], "rightHand": [0.3, 0.42, -0.42], "rightWeapon": [0.1, 0.7, 0.9], "leftHand": [0.05, 0.6, -0.32], "leftWeapon": [0, 0.4, 1]},
    ),
    "two-hand": (
        {"rightHand": [-0.02, 0.5, -0.52], "rightWeapon": [0.55, 0.35, 0.9], "twoHands": 1},
        {**GUARD_LEGS, "hips": [0, -18, 0], "chest": [8, -22, 0], "rightHand": [0.0, 0.52, -0.38], "rightWeapon": [0.6, 0.3, 1], "twoHands": 1},
    ),
    "staff": (
        {"rightHand": [0.62, 0.3, -0.45], "rightWeapon": [0.08, 0.05, 1]},
        {**GUARD_LEGS, "hips": [0, -14, 0], "chest": [6, -16, 0], "rightHand": [0.34, 0.5, -0.35], "rightWeapon": [0.1, 0.35, 1], "leftHand": [0.1, 0.6, -0.25]},
    ),
    "bow": (
        {"leftHand": [0.28, 0.25, -0.8], "leftWeapon": [0.1, 0.55, 0.85]},
        {**GUARD_LEGS, "hips": [0, -38, 0], "chest": [4, -48, 0], "leftHand": [0.42, 0.55, -0.4], "leftWeapon": [-0.1, 0.35, 1], "rightHand": [-0.1, 0.5, -0.4], "head": [2, 0, 0]},
    ),
    # The barrel looks down at ease and ahead, a little lowered, when ready.
    "pistol": (
        {"rightHand": [0.26, 0.16, -0.9], "rightWeapon": [0.06, 0.45, -1], "gun": 1},
        {**GUARD_LEGS, "hips": [0, 8, 0], "chest": [6, 12, 0], "rightHand": [0.1, 0.66, -0.3], "rightWeapon": [0.2, 1, -0.1], "leftHand": [0.1, 0.4, -0.62], "gun": 1},
    ),
    "dual": (
        {"rightHand": [0.28, 0.16, -0.88], "leftHand": [0.28, 0.16, -0.88], "rightWeapon": [0.08, 0.45, -1], "leftWeapon": [0.08, 0.45, -1], "gun": 2},
        {**GUARD_LEGS, "hips": [0, -6, 0], "chest": [7, -4, 0], "rightHand": [0.14, 0.62, -0.32], "leftHand": [0.14, 0.62, -0.3], "rightWeapon": [0.05, 1, -0.05], "leftWeapon": [0.05, 1, -0.05], "gun": 2},
    ),
    "rifle": (
        {"rightHand": [0.02, 0.42, -0.62], "rightWeapon": [-0.75, 0.55, -0.12], "rightElbow": [0.8, -0.5, -0.5], "twoHands": 1, "gun": 1},
        {**GUARD_LEGS, "hips": [0, -20, 0], "chest": [9, -28, 0], "rightHand": [-0.08, 0.46, -0.32], "rightWeapon": [-0.62, 0.9, -0.12], "rightElbow": [0.8, -0.4, -0.6], "twoHands": 1, "gun": 1},
    ),
}


def add(a, b):
    return [x + y for x, y in zip(a, b)]


def ahead(chest, up=0.0, side=0.0):
    """Direction straight ahead of the character, seen from a turned chest: [right, forward, up]."""
    f, l, r = (math.radians(x) for x in chest)
    turn = Matrix.Rotation(l, 3, "Z") @ Matrix.Rotation(-f, 3, "X") @ Matrix.Rotation(r, 3, "Y")
    return list(turn.transposed() @ Vector((side, 1, up)).normalized())


def aiming(hold):
    """Aimed at what is straight ahead, so that shots leave along the facing direction."""
    legs = {"body": [0, 0, -0.08], "rightFoot": [0.16, -0.26, 0], "leftFoot": [0.12, 0.22, 0], "rightFootTurn": 38, "leftFootTurn": 6}
    if hold == "rifle":
        chest = [7, -34, 0]
        return {**legs, "hips": [2, -24, 0], "chest": chest, "head": [5, 0, 7], "rightHand": [-0.2, 0.5, 0.12], "rightWeapon": ahead(chest), "rightElbow": [0.9, -0.2, -0.45], "twoHands": 1}
    if hold == "dual":
        chest = [4, 0, 0]
        both = ahead(chest)
        return {**legs, "hips": [0, -6, 0], "chest": chest, "head": [3, 0, 0], "rightHand": [0.04, 0.93, 0.02], "leftHand": [0.04, 0.93, 0.02], "rightWeapon": both, "leftWeapon": both}
    chest = [3, 26, 0]
    out = ahead(chest)
    return {**legs, "rightFoot": [0.14, 0.24, 0], "leftFoot": [0.14, -0.24, 0], "rightFootTurn": 6, "leftFootTurn": 36, "hips": [0, 18, 0], "chest": chest, "head": [3, 0, 0],
            "rightHand": [out[0] * 0.92 - 0.12, out[1] * 0.92, 0.06], "rightWeapon": out, "leftHand": [0.36, -0.05, -0.55], "twoHands": 0}


def keep_up(key):
    """Keys whose guns point to the head side, so that no muzzle digs into the floor in a roll."""
    def make(at, *base, **p):
        k = key(at, *base, **p)
        if 0 < at < 1:
            k.update(rightWeapon=[0.25, -0.35, 1], leftWeapon=[0.25, -0.35, 1], twoHands=0)
        return k
    return make


def library(name, hold):
    """(keys, info) of a built-in motion. info: loop, seconds, frames, hit time, travel in leg lengths per cycle."""
    calm, ready = ({**POSE, **p} for p in HOLDS[hold])
    armed = hold != "none"
    two = hold in ("two-hand", "rifle")
    guns = hold in ("pistol", "dual", "rifle")
    K = lambda at, base=ready, ease="smooth", **p: {"at": at, "ease": ease, **base, **p}
    grip = {"twoHands": 1} if two else {}
    free = {} if two else {"leftHand": [0.35, 0.05, -0.6]}

    def swing(at, amount, base=calm, **p):
        """Arms opposite to the legs, less for the hand that carries something."""
        r = {"none": 1, "one-hand": 0.55, "two-hand": 0.12, "staff": 0.12, "bow": 0.9, "pistol": 0.4, "dual": 0.4, "rifle": 0.08}[hold]
        l = {"none": 1, "one-hand": 1, "two-hand": 0, "staff": 1, "bow": 0.4, "pistol": 1, "dual": 0.4, "rifle": 0}[hold]
        q = {k: list(v) if isinstance(v, list) else v for k, v in base.items()}
        for side, k in (("right", -amount * r), ("left", amount * l)):
            h = q[side + "Hand"]
            q[side + "Hand"] = [h[0], h[1] + k, h[2] + abs(k) * 0.25]
            w = q[side + "Weapon"]
            q[side + "Weapon"] = [w[0], w[1], w[2] + k * 0.6]
        return {"at": at, "ease": "smooth", **q, **p}

    if hold == "rifle" and name in ("wave", "drink", "interact", "talk"):  # the left hand is needed for something else
        calm = {**calm, "twoHands": 0, "rightHand": [0.16, 0.36, -0.7], "rightWeapon": [0.35, 0.3, 0.9] if name == "interact" else [-0.35, 0.8, -0.55]}

    if name == "idle":
        keys = [
            K(0, calm), K(0.5, calm, body=[0, 0, -0.022], chest=add(calm["chest"], [2.5, 0, 0]), head=[2, 0, 0],
                          rightHand=add(calm["rightHand"], [0.025, 0.02, 0.035]), leftHand=add(calm["leftHand"], [0.025, 0.02, 0.035])),
        ]
        return keys, dict(loop=True, seconds=1.6, frames=8)
    if name == "combat-idle":
        return [
            K(0), K(0.5, body=[0.02, 0.02, -0.12], chest=add(ready["chest"], [3, 3, 0]), rightHand=add(ready["rightHand"], [0.02, 0, 0.05]), leftHand=add(ready["leftHand"], [0.02, 0, 0.05])),
        ], dict(loop=True, seconds=1.0, frames=8)
    if name in ("walk", "sneak"):
        low = name == "sneak"
        s, d, lean = (0.4, -0.2, 24) if low else (0.4, -0.025, 5)
        a = 0.2 if low else 0.36
        head = [-8 if low else 0, 0, 0]
        def step(at, right):
            k = 1 if right else -1  # right heel strikes
            f, b = ("right", "left") if right else ("left", "right")
            return [
                swing(at, k * a, body=[0, 0, d - 0.03], hips=[0, k * 9, 0], chest=[lean, -k * 9, 0], head=head,
                      **{f + "Foot": [0.02, s, 0.0], f + "FootPitch": -18, b + "Foot": [0.02, -s, 0.0], b + "FootPitch": 32, f + "FootTurn": 4, b + "FootTurn": 4}),
                swing(at + 0.125, k * a * 0.7, body=[k * 0.03, 0, d - 0.055], hips=[0, k * 5, k * 3], chest=[lean + 1, -k * 5, -k * 1.5], head=head,
                      **{f + "Foot": [0.02, s * 0.5, 0.0], f + "FootPitch": 0, b + "Foot": [0.02, -s * 0.72, 0.13], b + "FootPitch": 48, f + "FootTurn": 4, b + "FootTurn": 4}),
                swing(at + 0.25, 0, body=[k * 0.035, 0, d], hips=[0, 0, k * 4], chest=[lean, 0, -k * 2], head=head,
                      **{f + "Foot": [0.02, 0, 0.0], f + "FootPitch": 0, b + "Foot": [0.02, 0.08, 0.17], b + "FootPitch": 22, f + "FootTurn": 4, b + "FootTurn": 4}),
                swing(at + 0.375, -k * a * 0.7, body=[k * 0.02, 0, d + 0.005], hips=[0, -k * 5, k * 2], chest=[lean, k * 5, 0], head=head,
                      **{f + "Foot": [0.02, -s * 0.5, 0.0], f + "FootPitch": 8, b + "Foot": [0.02, s * 0.85, 0.09], b + "FootPitch": -12, f + "FootTurn": 4, b + "FootTurn": 4}),
            ]
        return step(0, True) + step(0.5, False), dict(loop=True, seconds=1.5 if low else 0.95, frames=8, travel=s * 4)
    if name in ("run", "sprint"):
        fast = name == "sprint"
        s, lean, a = (0.68, 26, 0.78) if fast else (0.56, 16, 0.6)
        base = {**calm}
        if hold in ("none", "one-hand", "bow", "pistol", "dual"):  # bent elbows
            base["leftHand"] = [0.2, 0.22, -0.55] if hold != "bow" else [0.3, 0.3, -0.6]
            base["rightHand"] = [0.24, 0.22, -0.55]
            if guns:
                base["rightWeapon"] = base["leftWeapon"] = [0.05, 1, -0.35]
        def step(at, right):
            k = 1 if right else -1
            f, b = ("right", "left") if right else ("left", "right")
            turn = {f + "FootTurn": 2, b + "FootTurn": 2, "head": [-lean * 0.3, 0, 0]}
            return [
                swing(at, k * a * 0.8, base, body=[0, 0, -0.08], hips=[lean * 0.4, k * 10, 0], chest=[lean, -k * 14, 0],
                      **{f + "Foot": [0, s * 0.65, 0.0], f + "FootPitch": -6, b + "Foot": [0, -s * 0.95, 0.38], b + "FootPitch": 72}, **turn),
                swing(at + 0.125, k * a * 0.25, base, body=[k * 0.02, 0, -0.14], hips=[lean * 0.4, k * 4, 0], chest=[lean + 2, -k * 5, 0],
                      **{f + "Foot": [0, 0, 0.0], f + "FootPitch": 0, b + "Foot": [0, -s * 0.2, 0.42], b + "FootPitch": 60}, **turn),
                swing(at + 0.25, -k * a * 0.7, base, body=[0, 0, -0.03], hips=[lean * 0.4, -k * 8, 0], chest=[lean, k * 10, 0],
                      **{f + "Foot": [0, -s * 0.65, 0.0], f + "FootPitch": 42, b + "Foot": [0, s * 0.75, 0.36], b + "FootPitch": 12}, **turn),
                swing(at + 0.375, -k * a, base, body=[0, 0, 0.09], hips=[lean * 0.4, -k * 12, 0], chest=[lean, k * 15, 0],
                      **{f + "Foot": [0, -s, 0.26], f + "FootPitch": 62, b + "Foot": [0, s * 0.95, 0.2], b + "FootPitch": -8}, **turn),
            ]
        return step(0, True) + step(0.5, False), dict(loop=True, seconds=0.5 if fast else 0.62, frames=8, travel=s * 5.2)

    lunge = {"body": [0, 0.22, -0.18], "leftFoot": [0.1, 0.52, 0], "rightFoot": [0.16, -0.22, 0], "rightFootPitch": 30}
    if name == "slash":  # right to left
        return [
            K(0),
            K(0.3, body=[0.05, -0.08, -0.12], hips=[0, -34, 0], chest=[2, -62, 4], rightHand=[0.62, 0.05, 0.28], rightWeapon=[0.7, -0.75, 0.75], leftHand=[-0.05, 0.65, -0.2], head=[0, 12, 0], **grip),
            K(0.44, ease="in", **lunge, hips=[4, 4, 0], chest=[14, 4, 0], rightHand=[0.22, 0.95, -0.08], rightWeapon=[0.5, 1, 0.05], **{"leftHand": [0.3, 0.2, -0.5], **grip}),
            K(0.56, ease="linear", **lunge, hips=[4, 28, 0], chest=[14, 48, -3], rightHand=[-0.55, 0.7, -0.22], rightWeapon=[-1, 0.35, -0.15], **{"leftHand": [0.45, -0.25, -0.5], **grip}),
            K(0.74, ease="out", **lunge, hips=[4, 32, 0], chest=[15, 56, -3], rightHand=[-0.62, 0.5, -0.38], rightWeapon=[-0.9, -0.3, -0.25], **{"leftHand": [0.45, -0.3, -0.5], **grip}),
            K(1),
        ], dict(loop=False, seconds=0.7, frames=9, hit=0.5)
    if name == "backslash":  # left to right, follows slash in a combo
        return [
            K(0, **lunge, hips=[4, 30, 0], chest=[12, 52, 0], rightHand=[-0.55, 0.5, 0.05], rightWeapon=[-0.75, -0.6, 0.6], **{"leftHand": [0.4, -0.2, -0.5], **grip}),
            K(0.2, body=[0, 0.16, -0.16], leftFoot=[0.1, 0.45, 0], hips=[4, 36, 0], chest=[8, 60, 0], rightHand=[-0.5, 0.52, 0.18], rightWeapon=[-0.5, -0.9, 0.6], **grip),
            K(0.4, ease="in", **lunge, hips=[4, 0, 0], chest=[12, 6, 0], rightHand=[0.0, 0.97, 0.0], rightWeapon=[-0.4, 1, 0.1], **{"leftHand": [0.3, 0.2, -0.5], **grip}),
            K(0.55, ease="linear", **lunge, hips=[2, -26, 0], chest=[6, -44, 0], rightHand=[0.75, 0.6, 0.02], rightWeapon=[1, 0.3, 0.05], **{"leftHand": [0.2, 0.4, -0.5], **grip}),
            K(0.72, ease="out", **lunge, hips=[2, -30, 0], chest=[4, -54, 0], rightHand=[0.85, 0.35, 0.1], rightWeapon=[0.8, -0.6, 0.3], **{"leftHand": [0.2, 0.4, -0.5], **grip}),
            K(1),
        ], dict(loop=False, seconds=0.65, frames=9, hit=0.47)
    if name == "heavy":  # overhead chop
        return [
            K(0),
            K(0.22, body=[0, -0.02, -0.16], chest=[16, -20, 0], **grip),
            K(0.46, body=[0, -0.1, 0.02], hips=[-6, -20, 0], chest=[-16, -26, 0], head=[8, 10, 0], rightHand=[0.05, 0.5, 0.85] if two else [0.12, 0.1, 0.95], rightWeapon=[0.6, -0.4, 1] if two else [0.1, -0.95, 0.35], rightElbow=[0.9, 0.2, 0.2], leftElbow=[0.9, 0.2, 0.2], **{"leftHand": [0.1, 0.5, 0.7], **grip}, leftFoot=[0.1, 0.3, 0.12], leftFootPitch=-10),
            K(0.58, ease="in", body=[0, 0.24, -0.2], leftFoot=[0.12, 0.55, 0], rightFoot=[0.16, -0.22, 0], rightFootPitch=34, hips=[10, 0, 0], chest=[30, 0, 0], rightHand=[-0.08, 0.95, 0.0], rightWeapon=[-0.05, 1, 0.3], **{"leftHand": [0.3, 0, -0.6], **grip}),
            K(0.66, ease="linear", body=[0, 0.26, -0.3], leftFoot=[0.12, 0.55, 0], rightFoot=[0.16, -0.22, 0], rightFootPitch=40, hips=[14, 4, 0], chest=[44, 6, 0], head=[-14, 0, 0], rightHand=[-0.12, 0.78, -0.5], rightWeapon=[0, 1, 0.5], **{"leftHand": [0.4, -0.3, -0.5], **grip}),
            K(0.84, ease="out", body=[0, 0.24, -0.29], leftFoot=[0.12, 0.55, 0], rightFoot=[0.16, -0.22, 0], rightFootPitch=38, hips=[13, 4, 0], chest=[42, 6, 0], head=[-14, 0, 0], rightHand=[-0.12, 0.76, -0.5], rightWeapon=[0, 1, 0.54], **{"leftHand": [0.4, -0.3, -0.5], **grip}),
            K(1),
        ], dict(loop=False, seconds=1.0, frames=11, hit=0.64)
    if name == "thrust":
        return [
            K(0),
            K(0.32, body=[0.02, -0.14, -0.14], hips=[0, -36, 0], chest=[4, -56, 0], head=[0, 8, 0], rightHand=[0.32, -0.3, -0.42], rightWeapon=[-0.1, 1, 0.12], leftHand=[0.0, 0.75, -0.15], rightElbow=[0.4, -1, 0], **grip),
            K(0.48, ease="in", **{**lunge, "body": [0, 0.34, -0.24], "leftFoot": [0.08, 0.7, 0]}, hips=[8, 18, 0], chest=[20, 30, 0], rightHand=[0.02, 1.0, 0.02], rightWeapon=[-0.12, 1, 0.02], **{"leftHand": [0.45, -0.4, -0.4], **grip}),
            K(0.66, ease="out", **{**lunge, "body": [0, 0.36, -0.25], "leftFoot": [0.08, 0.7, 0]}, hips=[8, 20, 0], chest=[21, 33, 0], rightHand=[0.02, 1.0, 0.02], rightWeapon=[-0.12, 1, 0.02], **{"leftHand": [0.45, -0.45, -0.4], **grip}),
            K(1),
        ], dict(loop=False, seconds=0.65, frames=8, hit=0.5)
    if name == "spin":
        wide = [0.5, 0.85, -0.1] if hold == "rifle" else [0.8, 0.5, -0.1]  # room for the stock
        return [
            K(0),
            K(0.2, body=[0, 0, -0.2], hips=[0, -40, 0], chest=[8, -65, 0], rightHand=[0.75, 0.3, -0.05] if hold == "rifle" else [0.7, 0.0, -0.05], rightWeapon=[1, -0.4, 0.1], **{**free, **grip}),
            K(0.36, ease="in", spin=[0, 90, 0], body=[0, 0, -0.16], chest=[10, 0, 0], rightHand=wide, rightWeapon=[1, 0.4, 0.0], leftFoot=[0.1, 0.1, 0.08], **{**free, **grip}),
            K(0.62, ease="linear", spin=[0, 290, 0], body=[0, 0, -0.16], chest=[10, 10, 0], rightHand=wide, rightWeapon=[1, 0.4, 0.0], rightFoot=[0.14, 0.05, 0.08], **{**free, **grip}),
            K(0.78, ease="out", spin=[0, 360, 0], body=[0, 0, -0.18], hips=[0, 10, 0], chest=[12, 40, 0], rightHand=[0.0, 0.9, -0.2], rightWeapon=[-0.7, 0.7, -0.1], **{**free, **grip}),
            K(1, spin=[0, 360, 0]),
        ], dict(loop=False, seconds=0.85, frames=11, hit=0.5)
    if name == "punch":
        return [
            K(0), K(0.28, hips=[0, -36, 0], chest=[6, -52, 0], rightHand=[0.2, -0.1, -0.15], leftHand=[-0.1, 0.6, 0.05], rightElbow=[0.5, -1, 0]),
            K(0.44, ease="in", **lunge, hips=[4, 24, 0], chest=[14, 38, 0], rightHand=[-0.1, 1, 0.06], leftHand=[0.0, 0.25, -0.1]),
            K(0.62, ease="out", **lunge, hips=[4, 26, 0], chest=[14, 40, 0], rightHand=[-0.1, 1, 0.06], leftHand=[0.0, 0.25, -0.1]), K(1),
        ], dict(loop=False, seconds=0.5, frames=7, hit=0.46)
    if name == "kick":
        return [
            K(0), K(0.28, body=[-0.06, 0, -0.04], chest=[4, -10, 0], rightFoot=[0.05, 0.25, 0.5], rightFootPitch=20),
            K(0.46, ease="in", body=[-0.08, -0.04, -0.02], hips=[-14, 10, 0], chest=[-16, 10, 0], head=[10, 0, 0], rightFoot=[-0.05, 0.98, 0.72], rightFootPitch=-30, leftHand=[0.5, 0.1, -0.3], leftFootTurn=30),
            K(0.62, ease="out", body=[-0.08, -0.04, -0.02], hips=[-14, 10, 0], chest=[-16, 10, 0], head=[10, 0, 0], rightFoot=[-0.05, 0.96, 0.7], rightFootPitch=-30, leftHand=[0.5, 0.1, -0.3], leftFootTurn=30),
            K(0.8, body=[-0.04, 0.05, -0.08], rightFoot=[0.08, 0.1, 0.16]), K(1),
        ], dict(loop=False, seconds=0.65, frames=8, hit=0.48)
    if name in ("aim", "shoot", "burst", "reload") and guns:
        aim = aiming(hold)
        long = hold == "rifle"
        push = lambda k: {  # the shot throws the barrel up and the shoulder back
            **aim, "body": [0, -0.05 * k, -0.08], "chest": add(aim["chest"], [-7 * k, -3 * k if long else 0, 0]), "head": add(aim["head"], [-3 * k, 0, 0]),
            "rightHand": add(aim["rightHand"], [0, -0.1 * k, 0.03 * k] if long else [0, -0.2 * k, 0.16 * k]), "rightWeapon": add(aim["rightWeapon"], [0, 0, (0.16 if long else 0.5) * k]),
            **({"leftHand": add(aim["leftHand"], [0, -0.2 * k, 0.16 * k]), "leftWeapon": add(aim["leftWeapon"], [0, 0, 0.5 * k])} if hold == "dual" else {}),
        }
        if name == "aim":
            return [K(0, **aim), K(0.5, **{**aim, "body": [0, 0, -0.1], "chest": add(aim["chest"], [1.5, 0, 0]), "rightHand": add(aim["rightHand"], [0, 0, 0.02])})], dict(loop=True, seconds=1.4, frames=6)
        if name == "shoot":
            return [K(0), K(0.28, ease="out", **aim), K(0.44, **aim), K(0.52, ease="snap", **push(1)), K(0.72, **aim), K(0.8, **aim), K(1)], dict(loop=False, seconds=0.75, frames=10, hit=0.46)
        if name == "burst":  # automatic fire, starts and ends in aim
            return [K(0, **push(0.7)), K(0.3, **push(0.1)), K(0.5, ease="snap", **push(0.55)), K(0.8, **push(0.05))], dict(loop=True, seconds=0.28, frames=4)
        low = {"hips": [0, -10, 0], "chest": [12, -14, 0], "head": [14, 0, 0], "rightHand": [-0.06, 0.52, -0.3], "rightWeapon": [-0.4, 0.8, 0.5], "rightElbow": [0.8, -0.3, -0.5], "twoHands": 0}
        well = [0.0, 0.62, -0.34] if long else [-0.12, 0.6, -0.42]  # where the magazine goes in
        belt = [0.2, 0.1, -0.86]
        tilt = {"leftWeapon": [-0.4, 0.8, 0.5]} if hold != "dual" else {"leftWeapon": [0.1, 0.8, 0.5]}
        return [
            K(0), K(0.16, **low, leftHand=well, **tilt), K(0.26, ease="out", **{**low, "rightWeapon": [-0.4, 0.75, 0.62]}, leftHand=add(well, [0.08, -0.06, -0.24]), **tilt),
            K(0.44, **{**low, "head": [10, 8, 0]}, leftHand=belt, leftElbow=[0.5, -0.9, 0], **tilt), K(0.62, **low, leftHand=add(well, [0.06, -0.04, -0.2]), **tilt),
            K(0.7, ease="in", **{**low, "rightHand": [-0.06, 0.52, -0.27]}, leftHand=well, **tilt), K(0.78, **low, leftHand=add(well, [0.02, 0.06, 0.1]), **tilt), K(1),
        ], dict(loop=False, seconds=1.4, frames=12)
    if name == "aim" or name == "burst" and hold != "bow":  # crossbow, wand or bow: held ready to shoot
        keys, _ = library("shoot", hold)
        held = {k: v for k, v in keys[2].items() if k not in ("at", "ease")}
        kick = {k: v for k, v in keys[3].items() if k not in ("at", "ease")}
        if name == "aim":
            return [K(0, held), K(0.5, held, chest=add(held["chest"], [1.5, 0, 0]))], dict(loop=True, seconds=1.4, frames=6)
        return [K(0, kick), K(0.5, held)], dict(loop=True, seconds=0.3, frames=4)
    if name == "burst":  # one arrow after the other
        keys, _ = library("shoot", hold)
        return [{**k, "at": at} for k, at in zip(keys[1:6], (0, 0.45, 0.6, 0.7, 0.85))], dict(loop=True, seconds=0.6, frames=8)
    if name == "reload":  # bend over the weapon and work on it with the free hand
        a, b = ("left", "right") if hold == "bow" else ("right", "left")
        p = {"chest": [20, 0, 0], "head": [16, 0, 0], a + "Hand": [-0.02, 0.55, -0.42], a + "Weapon": [-0.3, 0.7, 0.4], b + "Hand": [-0.12, 0.6, -0.2], "twoHands": 0}
        return [K(0), K(0.25, **p), K(0.5, **{**p, b + "Hand": [0.1, 0.3, -0.5]}), K(0.7, **p), K(1)], dict(loop=False, seconds=1.1, frames=9)
    if name == "shoot" and hold != "bow":  # crossbow, wand or pistol at arm's length
        aim = dict(hips=[0, 30, 0], chest=[2, 40, 0], head=[2, 0, 0], rightHand=[0.62, 0.74, 0.1], rightWeapon=[0.64, 0.77, 0.02], leftHand=[0.42, -0.1, -0.5], body=[0, 0, -0.06], rightFoot=[0.14, 0.26, 0], leftFoot=[0.14, -0.22, 0], twoHands=0)
        kick = {**aim, "rightHand": [0.5, 0.52, 0.28], "rightWeapon": [0.64, 0.77, 0.55], "chest": [-7, 44, 0], "body": [0, -0.05, -0.06], "head": [-4, 0, 0]}
        return [K(0), K(0.3, ease="out", **aim), K(0.5, **aim), K(0.58, ease="snap", **kick), K(0.78, **aim), K(1)], dict(loop=False, seconds=0.8, frames=10, hit=0.52)
    if name == "shoot":
        aim = dict(hips=[0, -60, 0], chest=[0, -82, 0], head=[0, 0, 0], leftHand=[0.98, 0.12, 0.06], leftWeapon=[0, 0.05, 1])
        return [
            K(0),
            K(0.2, **{**aim, "rightHand": [-0.55, 0.45, -0.05], "rightElbow": [0.6, -0.2, -0.4]}),
            K(0.52, **{**aim, "rightHand": [0.22, 0.32, 0.1], "rightElbow": [1, -0.2, 0.25], "chest": [-3, -84, 0]}),
            K(0.66, **{**aim, "rightHand": [0.24, 0.3, 0.1], "rightElbow": [1, -0.2, 0.25], "chest": [-3, -85, 0]}),
            K(0.72, ease="snap", **{**aim, "rightHand": [0.6, 0.0, 0.12], "rightElbow": [0.6, -0.8, 0.2], "chest": [2, -78, 0]}),
            K(0.84, **{**aim, "rightHand": [0.62, -0.05, 0.05], "rightElbow": [0.6, -0.8, 0.2]}),
            K(1),
        ], dict(loop=False, seconds=1.0, frames=11, hit=0.72)
    if name == "cast":  # push the spell forward with the free hand, or the staff
        hand = dict(rightHand=[0.02, 0.96, 0.12], rightWeapon=[0, 0.75, 0.9]) if hold == "staff" else dict(leftHand=[-0.1, 0.98, 0.12], leftWeapon=[0, 0.2, 1])
        pull = dict(rightHand=[0.45, -0.1, 0.0], rightWeapon=[0.3, -0.3, 1]) if hold == "staff" else dict(leftHand=[0.35, -0.12, -0.1])
        turn = -1 if hold == "staff" else 1
        return [
            K(0), K(0.34, body=[0, -0.1, -0.1], hips=[-2, turn * 20, 0], chest=[-6, turn * 38, 0], **pull),
            K(0.5, ease="in", **lunge, hips=[6, -turn * 10, 0], chest=[18, -turn * 24, 0], **hand),
            K(0.76, ease="out", **lunge, hips=[6, -turn * 10, 0], chest=[17, -turn * 25, 0], **hand), K(1),
        ], dict(loop=False, seconds=0.8, frames=9, hit=0.52)
    if name == "channel":  # arms up, holding a spell
        up = dict(leftHand=[0.42, 0.3, 0.72], leftElbow=[0.8, -0.2, -0.5], chest=[-8, 0, 0], head=[-14, 0, 0], body=[0, 0, -0.04])
        up.update(dict(rightHand=[0.62, 0.25, 0.5], rightWeapon=[0.1, 0.05, 1], rightElbow=[0.8, -0.2, -0.5], twoHands=0 if guns else calm["twoHands"]))
        lift = {**up, "leftHand": [0.46, 0.28, 0.82], "rightHand": [0.64, 0.23, 0.6], "chest": [-12, 0, 0], "body": [0, 0, 0.0], "rightFootPitch": 14, "leftFootPitch": 14}
        return [K(0, calm, **up), K(0.5, calm, **lift)], dict(loop=True, seconds=1.0, frames=8)
    if name == "block":
        if hold == "one-hand":
            p = dict(leftHand=[-0.3, 0.62, -0.05], leftWeapon=[0, 0.15, 1], leftElbow=[0.6, 0.2, -0.8], chest=[14, -34, 0], hips=[0, -26, 0], body=[0, -0.05, -0.2], rightHand=[0.42, -0.15, -0.45])
        else:
            p = dict(rightHand=[0.0, 0.6, 0.18], rightWeapon=[-1, 0.15, 0.35], leftHand=[-0.05, 0.62, 0.12], chest=[12, -10, 0], body=[0, -0.05, -0.2], **grip)
        return [K(0), K(0.35, ease="out", **p), K(0.5, ease="snap", **{**p, "body": [0, -0.12, -0.24], "chest": add(p["chest"], [6, 0, 0])}), K(0.75, **p), K(1, **p)], dict(loop=False, seconds=0.5, frames=6, hit=0.45)
    if name == "hurt":
        held = dict(rightHand=[0.65, 0.4, -0.1], rightWeapon=[0.35, 0.25, 1]) if hold == "staff" else dict(rightHand=[0.6, 0.25, -0.3], rightWeapon=[0.7, 0.6, 0.4])
        return [
            K(0), K(0.28, ease="snap", body=[0, -0.16, -0.12], hips=[-10, -10, 0], chest=[-26, 14, -8], head=[-18, -10, 8], **held, leftHand=[0.6, 0.35, -0.2], rightFoot=[0.18, -0.42, 0], twoHands=0),
            K(0.55, body=[0, -0.12, -0.16], chest=[20, -4, 4], head=[16, 0, 0], rightFoot=[0.18, -0.4, 0], **grip), K(1),
        ], dict(loop=False, seconds=0.45, frames=6)
    if name in ("death", "death-forward"):
        back = name == "death"
        d = -1 if back else 1
        flat = dict(grounded=1, twoHands=0, rightFoot=[0.2, 0.06, 0], leftFoot=[0.16, 0.2, 0.1], rightFootPitch=35, leftFootPitch=25, hips=[0, 0, 0], rightFootTurn=30, leftFootTurn=30)
        arms = dict(rightHand=[0.85, 0.05, -0.25], leftHand=[0.7, 0.05, 0.3], rightWeapon=[0.7, 0.05, 0.7]) if back else dict(rightHand=[0.6, 0.12, 0.65], leftHand=[0.65, 0.12, -0.4], rightWeapon=[0.2, 0.2, 1])
        if guns:  # the barrels lie on the floor
            arms.update(rightWeapon=[0.7, 0.1, 0.7], leftWeapon=[0.7, 0.1, 0.5]) if back else arms.update(rightWeapon=[0.2, -0.08, 1], leftWeapon=[0.6, -0.1, 0.8])
        return [
            K(0), K(0.16, ease="snap", body=[0, d * -0.1, -0.1], chest=[-22 if back else 28, 12, -6], head=[-20 if back else 24, 0, 8], rightHand=[0.6, 0.25, -0.2], leftHand=[0.55, 0.35, -0.1], twoHands=0),
            K(0.42, body=[0, d * 0.05, -0.42], chest=[14 if back else 34, -8, 6], head=[24, 0, 10], rightHand=[0.5, 0.2, -0.7], leftHand=[0.45, 0.3, -0.6], rightFoot=[0.2, -0.3, 0], rightFootPitch=45, leftFoot=[0.16, 0.12, 0], leftFootPitch=20, spin=[d * 12, 0, 0], twoHands=0),
            K(0.68, ease="in", spin=[d * 84, 0, 0], body=[0, d * 0.35, -0.04], chest=[0, 0, 0], head=[d * -14, 0, 0], **{**flat, **arms}),
            K(0.78, spin=[d * 78, 0, 0], body=[0, d * 0.35, -0.04], chest=[d * -4, 0, 0], head=[d * -6, 14, 0], **{**flat, **arms}),
            K(0.9, spin=[d * 90, 0, 0], body=[0, d * 0.35, -0.04], chest=[0, 0, 0], head=[0, 26, 0], **{**flat, **arms}),
            K(1, spin=[d * 90, 0, 0], body=[0, d * 0.35, -0.04], chest=[0, 0, 0], head=[0, 28, 0], **{**flat, **arms}),
        ], dict(loop=False, seconds=1.0, frames=10)
    if name == "roll":
        K = keep_up(K) if guns else K  # muzzles stay off the floor
        tuck = dict(chest=[62, 0, 0], hips=[20, 0, 0], head=[48, 0, 0], rightHand=[0.25, 0.7, -0.45], leftHand=[0.05, 0.75, -0.45], rightFoot=[0.1, 0.4, 0.55], leftFoot=[0.1, 0.4, 0.55], grounded=1)
        return [
            K(0), K(0.16, body=[0, 0.15, -0.42], chest=[56, 0, 0], head=[30, 0, 0], rightHand=[0.2, 0.7, -0.6], leftHand=[0.1, 0.8, -0.5], rightFootPitch=30, spin=[14, 0, 0]),
            K(0.36, ease="linear", spin=[130, 0, 0], body=[0, 0.1, -0.5], **tuck), K(0.6, ease="linear", spin=[285, 0, 0], body=[0, 0, -0.5], **tuck),
            K(0.78, ease="linear", spin=[352, 0, 0], body=[0, 0, -0.45], chest=[44, 0, 0], head=[14, 0, 0], rightFoot=[0.14, 0.02, 0], leftFoot=[0.12, 0.3, 0], leftHand=[0.2, 0.6, -0.5]),
            K(1, spin=[360, 0, 0]),
        ], dict(loop=False, seconds=0.65, frames=10, travel=2.6)
    if name == "dash":
        p = dict(body=[0, 0.1, -0.26], hips=[14, -20, 0], chest=[42, -28, 0], head=[-26, 0, 0], rightHand=[0.5, -0.55, -0.3], leftHand=[0.45, -0.5, -0.35], rightWeapon=[0.4, -1, 0.1], leftFoot=[0.06, 0.62, 0], rightFoot=[0.08, -0.72, 0.06], rightFootPitch=52, twoHands=0)
        return [K(0), K(0.3, ease="snap", **p), K(0.7, **p), K(1)], dict(loop=False, seconds=0.4, frames=6, travel=2.4)
    if name == "jump":
        return [
            K(0, calm), K(0.2, calm, body=[0, 0, -0.34], chest=[26, 0, 0], leftHand=[0.35, -0.4, -0.7], rightHand=[0.35, -0.4, -0.7]),
            K(0.34, calm, ease="in", body=[0, 0, 0.22], chest=[2, 0, 0], leftHand=[0.4, 0.4, 0.55], rightHand=[0.45, 0.35, 0.3], rightFoot=[0.05, -0.1, 0.16], leftFoot=[0.05, 0.02, 0.18], rightFootPitch=55, leftFootPitch=50),
            K(0.52, calm, body=[0, 0, 0.62], chest=[8, 0, 0], leftHand=[0.6, 0.3, 0.3], rightHand=[0.6, 0.3, 0.1], rightFoot=[0.1, -0.15, 0.95], leftFoot=[0.1, 0.25, 1.0], rightFootPitch=40, leftFootPitch=15),
            K(0.72, calm, body=[0, 0, 0.08], chest=[6, 0, 0], leftHand=[0.7, 0.2, 0.1], rightHand=[0.65, 0.2, 0.0], rightFoot=[0.08, -0.02, 0.05], leftFoot=[0.08, 0.08, 0.05], rightFootPitch=20, leftFootPitch=20),
            K(0.82, calm, body=[0, 0, -0.32], chest=[24, 0, 0], leftHand=[0.5, 0.2, -0.6], rightHand=[0.5, 0.2, -0.6]), K(1, calm),
        ], dict(loop=False, seconds=0.85, frames=10)
    if name == "victory":
        up = dict(chest=[-8, 0, 0], head=[-14, 0, 0], rightHand=[0.25, 0.25, 0.92], rightWeapon=[0, 0.1, 1], leftHand=[0.42, 0.1, -0.55], rightElbow=[0.9, 0, -0.3], twoHands=0)
        return [
            K(0, calm, **up, body=[0, 0, -0.1]), K(0.3, calm, **{**up, "rightHand": [0.2, 0.2, 0.98]}, body=[0, 0, 0.2], rightFoot=[0.08, 0, 0.2], leftFoot=[0.08, 0, 0.2], rightFootPitch=35, leftFootPitch=35),
            K(0.6, calm, **up, body=[0, 0, -0.14]), K(0.8, calm, **up, body=[0, 0, -0.03]),
        ], dict(loop=True, seconds=0.9, frames=8)
    if name == "wave":
        p = dict(leftHand=[0.55, 0.2, 0.75], leftElbow=[0.9, 0, -0.6], leftWeapon=[0.3, 1, 0], head=[0, 6, 4])
        return [K(0, calm, **p), K(0.5, calm, **{**p, "leftHand": [0.2, 0.25, 0.85], "chest": [2, 0, 3]})], dict(loop=True, seconds=0.7, frames=6)
    if name == "drink":
        p = dict(leftHand=[-0.32, 0.4, 0.3], leftElbow=[1, 0.1, 0.1], head=[-18, 0, 0], chest=[-6, 0, 0], leftWeapon=[-0.3, -0.2, 1])
        return [K(0, calm), K(0.3, calm, **p), K(0.55, calm, **{**p, "head": [-26, 0, 0], "chest": [-10, 0, 0]}), K(0.72, calm, **p), K(1, calm)], dict(loop=False, seconds=1.1, frames=9, hit=0.5)
    if name == "interact":  # reach down for a chest, lever or loot
        p = dict(body=[0, 0.08, -0.3], hips=[14, 0, 0], chest=[46, 10, 0], head=[8, 0, 0], leftHand=[-0.05, 0.85, -0.45], **({"leftWeapon": [0.3, 1, 0.35]} if hold == "dual" else {}), leftFoot=[0.1, 0.32, 0], rightFootPitch=24, rightFoot=[0.1, -0.12, 0])
        return [K(0, calm), K(0.4, calm, **p), K(0.65, calm, **p), K(1, calm)], dict(loop=False, seconds=0.9, frames=8, hit=0.45)
    if name == "throw":
        return [
            K(0, twoHands=0), K(0.34, body=[0, -0.1, -0.1], hips=[0, -34, 0], chest=[-8, -62, 0], rightHand=[0.5, -0.15, 0.55], rightElbow=[0.95, 0.05, 0.3], rightWeapon=[0.2, -0.6, 0.8], leftHand=[0.1, 0.85, 0.1], twoHands=0),
            K(0.5, ease="in", **lunge, hips=[8, 20, 0], chest=[26, 34, 0], rightHand=[-0.05, 0.98, 0.15], rightWeapon=[0, 1, 0.3], rightElbow=[0.9, 0.1, 0.3], leftHand=[0.45, -0.2, -0.5], twoHands=0),
            K(0.68, ease="out", **lunge, hips=[8, 26, 0], chest=[32, 44, 0], rightHand=[-0.4, 0.75, -0.45], leftHand=[0.45, -0.3, -0.5], twoHands=0), K(1),
        ], dict(loop=False, seconds=0.7, frames=8, hit=0.5)
    if name == "sit":
        p = dict(body=[0, -0.1, -0.55], rightFoot=[0.08, 0.42, 0], leftFoot=[0.08, 0.42, 0], chest=[4, 0, 0], rightHand=[0.25, 0.6, -0.5], rightWeapon=[0.9, 0.6, 0.45], leftHand=[0.05, 0.6, -0.6], twoHands=0)
        if hold == "dual":
            p.update(leftHand=[0.25, 0.6, -0.5], leftWeapon=[0.9, 0.6, 0.45])
        return [K(0, calm, **p), K(0.5, calm, **{**p, "chest": [7, 0, 0], "head": [3, 0, 0]})], dict(loop=True, seconds=2.0, frames=6)
    if name == "talk":
        return [
            K(0, calm, leftHand=[0.2, 0.55, -0.4], leftWeapon=[0.6, 0.6, 0.3]), K(0.3, calm, leftHand=[0.42, 0.65, -0.2], leftWeapon=[0.8, 0.5, 0.3], head=[4, 6, 0], chest=[4, 3, 0]),
            K(0.6, calm, leftHand=[0.12, 0.6, -0.28], head=[-3, -5, 3]), K(0.8, calm, leftHand=[0.3, 0.62, -0.34], head=[3, 0, 0]),
        ], dict(loop=True, seconds=1.5, frames=8)
    if name == "stunned":
        p = lambda k: dict(body=[k * 0.05, 0, -0.12], hips=[0, 0, k * 5], chest=[18, 0, k * 10], head=[20, 0, k * 16], rightHand=[0.2, 0.3, -0.85], leftHand=[0.2, 0.3, -0.85], twoHands=0)
        q = lambda k: {**p(0), "head": [28, k * 12, 0], "chest": [22, k * 6, 0]}
        return [K(0, calm, **p(1)), K(0.25, calm, **q(1)), K(0.5, calm, **p(-1)), K(0.75, calm, **q(-1))], dict(loop=True, seconds=1.4, frames=8)
    raise ValueError(f"Unknown motion '{name}'. Available: {', '.join(NAMES)}")


NAMES = (
    "idle", "combat-idle", "walk", "sneak", "run", "sprint", "slash", "backslash", "heavy", "thrust", "spin", "punch", "kick", "shoot", "cast",
    "channel", "block", "hurt", "death", "death-forward", "roll", "dash", "jump", "victory", "wave", "drink", "interact", "throw", "sit", "talk", "stunned",
    "aim", "burst", "reload",
)


# What the face does meanwhile: (moment, expression). Every expression is reached at its moment, quickly.
STRIKE = lambda ready, hit: [(0, "determined"), (ready, "effort"), (hit, "shout"), (min(0.9, hit + 0.22), "effort"), (1, "determined")]
FACES = {
    "combat-idle": [(0, "determined")], "sneak": [(0, "determined")], "run": [(0, "determined")], "sprint": [(0, "effort")],
    "slash": STRIKE(0.3, 0.46), "backslash": STRIKE(0.2, 0.42), "heavy": STRIKE(0.42, 0.58), "thrust": STRIKE(0.32, 0.48), "spin": STRIKE(0.2, 0.4),
    "punch": STRIKE(0.28, 0.44), "kick": STRIKE(0.28, 0.46), "throw": STRIKE(0.34, 0.5), "cast": STRIKE(0.34, 0.5),
    "shoot": [(0, "determined"), (0.4, {"like": "determined", "squint": 0.35, "eyeOpen": 0.75}), (0.72, "effort"), (1, "determined")],
    "channel": [(0, "effort"), (0.5, "shout")], "block": [(0, "determined"), (0.35, "effort"), (0.5, "pain"), (0.75, "effort")],
    "hurt": [(0, "surprised"), (0.2, "pain"), (0.75, "pain"), (1, "determined")],
    "death": [(0, "pain"), (0.42, "dizzy"), (0.68, "dead")], "death-forward": [(0, "pain"), (0.42, "dizzy"), (0.68, "dead")],
    "roll": [(0, "determined"), (0.2, "effort"), (0.8, "determined")], "dash": [(0, "determined"), (0.3, "effort"), (1, "determined")],
    "jump": [(0, "neutral"), (0.2, "effort"), (0.5, "surprised"), (0.82, "effort"), (1, "neutral")],
    "victory": [(0, "happy"), (0.3, "laugh"), (0.75, "happy")], "wave": [(0, "happy")],
    "drink": [(0, "neutral"), (0.3, "closed"), (0.72, "closed"), (1, "happy")],
    "interact": [(0, "neutral"), (0.3, {"lookUp": -0.9}), (0.7, {"lookUp": -0.9}), (1, "neutral")],
    "talk": [(0, {"mouthOpen": 0.1, "smile": 0.2}), (0.13, {"mouthOpen": 0.55, "browLift": 0.4}), (0.25, {"mouthOpen": 0.1}), (0.38, {"mouthOpen": 0.4, "mouthWide": 0.4}), (0.5, {"mouthOpen": 0.05, "smile": 0.3}),
             (0.63, {"mouthOpen": 0.6, "mouthWide": -0.4, "browLift": 0.5}), (0.75, {"mouthOpen": 0.15}), (0.88, {"mouthOpen": 0.45, "smile": 0.4})],
    "stunned": [(0, "dizzy")],
    "aim": [(0, {"like": "determined", "squint": 0.35, "eyeOpen": 0.75})], "burst": [(0, "effort")], "reload": [(0, "determined")],
}
BLINKING = ("idle", "walk", "sit", "talk", "wave")


# --- From key poses to a pose at any moment --------------------------------------------------------

def check_keys(keys, fields=POSE):
    if not keys:
        raise ValueError("A custom motion needs at least one key pose.")
    last = -1
    for i, k in enumerate(keys):
        extra = set(k) - set(fields) - {"at", "ease", "pose"} - ({"face"} if "twoHands" in fields else set())
        if extra:
            raise ValueError(f"Key pose {i + 1}: unknown field {', '.join(sorted(extra))}. Fields: {', '.join(fields)}")
        if not last < k["at"] <= 1:
            raise ValueError(f"Key pose {i + 1}: 'at' must rise from 0 to 1.")
        last = k["at"]
    return keys


class Motion:
    pose = POSE
    fixed = ("spin", "grounded", "twoHands", "gun")  # not exaggerated
    feet = ("rightFoot", "leftFoot")

    def start(self, spec, hold):
        if spec.get("base"):
            return {k: v for k, v in self.written(spec["base"], hold)[0][0].items() if k in self.pose}
        return {**POSE, **HOLDS[hold][1 if spec.get("stance") == "ready" else 0]}

    def written(self, name, hold):
        return library(name, hold)
    def __init__(self, spec):
        hold = spec.get("hold", "none")
        self.reach = REACH.get(hold)
        self.kind = "" if spec.get("keys") else spec["motion"]
        info = {"loop": True, "seconds": 1.0, "frames": 8}
        if spec.get("keys"):
            start = self.start(spec, hold)
            keys = []
            for k in check_keys(spec["keys"], self.pose):
                keys.append({**start, **k})
            self.faces = [(k["at"], face.read(k["face"])) for k in spec["keys"] if "face" in k]
        else:
            keys, info = self.written(spec["motion"], hold)
            self.faces = [(at, face.read(f)) for at, f in FACES.get(spec["motion"], [])] if self.pose is POSE else []
            for name, change in (spec.get("adjust") or {}).items():
                if name not in self.pose:
                    raise ValueError(f"adjust: unknown field {name}. Fields: {', '.join(self.pose)}")
                for k in keys:
                    k[name] = add(k[name], change) if isinstance(change, list) else k[name] + change
        if spec.get("face") is not None:
            self.faces = [(0, face.read(spec["face"]))]
        self.blink = spec.get("blink", self.kind in BLINKING)
        self.info = info
        self.loop = spec.get("loop", info["loop"])
        self.manner = Manner(spec["manner"]) if spec.get("manner") and self.pose is POSE else None
        if self.manner:
            self.info = self.manner.info({**info, "loop": self.loop}, self.kind)
            if self.manner.face and self.kind in BLINKING and self.kind not in ("talk", "wave") and spec.get("face") is None:
                self.faces = [(0, face.read(self.manner.face))]
        self.keys = keys
        self.gain = spec.get("exaggerate", 1)
        n = len(keys)
        self.mean = {f: [sum(self.vec(k, f)[i] for k in keys) / n for i in range(len(self.vec(keys[0], f)))] for f in self.pose}

    def face_at(self, t, count):
        """Expression at moment t; loops drawn with count frames blink in one of them."""
        track, out = self.faces, list(face.NEUTRAL)
        if track:
            i = max([j for j, (at, _) in enumerate(track) if at <= t + 1e-9], default=len(track) - 1 if self.loop else 0)
            now, (at, then) = track[i], track[(i + 1) % len(track)] if i + 1 < len(track) or self.loop else track[i]
            at += 1 if at <= t and self.loop else 0
            w = min(max(1 - (at - t) / 0.14, 0), 1) if at > t else 0
            out = [a + (b - a) * w for a, b in zip(now[1], then)]
        if self.blink and self.loop and count > 4 and round(t * count) == round(count * 0.62):
            out[2] = 0
        return out

    @staticmethod
    def vec(key, field):
        v = key[field]
        return list(v) if isinstance(v, (list, tuple)) else [v]

    def at(self, t):
        keys, n = self.keys, len(self.keys)
        if n == 1:
            out = {f: self.vec(keys[0], f) for f in self.pose}
            if self.manner:
                self.manner.lay(out, t, self)
            return {**out, **({"reach": self.reach} if self.reach else {})}
        if self.loop:
            t = t % 1.0
            i = max([j for j in range(n) if keys[j]["at"] <= t + 1e-9], default=n - 1)
            a, b = keys[i], keys[(i + 1) % n]
            ta, tb = a["at"], b["at"] + (1 if i == n - 1 else 0)
            if t < ta:
                ta, tb = ta - 1, tb - 1
            before, after = keys[i - 1], keys[(i + 2) % n]
            span0, span1 = (a["at"] - before["at"]) % 1 or 1, (after["at"] - b["at"]) % 1 or 1
        else:
            t = min(max(t, keys[0]["at"]), keys[-1]["at"])
            i = min(max([j for j in range(n) if keys[j]["at"] <= t + 1e-9], default=0), n - 2)
            a, b = keys[i], keys[i + 1]
            ta, tb = a["at"], b["at"]
            before, after = keys[max(0, i - 1)], keys[min(n - 1, i + 2)]
            span0, span1 = max(1e-6, ta - before["at"]), max(1e-6, after["at"] - tb)
        span = max(1e-6, tb - ta)
        u = min(max((t - ta) / span, 0), 1)
        kind = b.get("ease", "smooth")
        out = {}
        for f in self.pose:
            p0, p1, p2, p3 = (self.vec(k, f) for k in (before, a, b, after))
            if kind == "smooth":
                val = []
                for c0, c1, c2, c3 in zip(p0, p1, p2, p3):
                    d = (c2 - c1) / span
                    d0 = (c1 - c0) / span0 if before is not a else 0
                    d1 = (c3 - c2) / span1 if after is not b else 0
                    # Tangents flatten at turning points, so poses are never overshot.
                    m1 = 0 if d0 * d <= 0 else 2 * d0 * d / (d0 + d)
                    m2 = 0 if d1 * d <= 0 else 2 * d1 * d / (d1 + d)
                    h = u * u
                    val.append((2 * h * u - 3 * h + 1) * c1 + (h * u - 2 * h + u) * m1 * span + (3 * h - 2 * h * u) * c2 + (h * u - h) * m2 * span)
            else:
                w = ease(kind, u)
                val = [c1 + (c2 - c1) * w for c1, c2 in zip(p1, p2)]
            if f.endswith("Hand") or f.endswith("Weapon"):  # hands travel on arcs, not through the body
                la, lb, lv = (math.sqrt(sum(x * x for x in v)) for v in (p1, p2, val))
                want = la + (lb - la) * (ease(kind, u) if kind != "smooth" else u * u * (3 - 2 * u))
                if lv > 1e-4:
                    val = [x * (1 + (want / lv - 1) * 0.8) for x in val]
            if self.gain != 1 and f not in self.fixed:
                val = [m + (x - m) * self.gain for x, m in zip(val, self.mean[f])]
                if f.endswith("Foot"):
                    val[2] = max(0, val[2])
            if f in self.feet and not self.loop and p1[2] < 0.03 and p2[2] < 0.03 and not self.vec(a, "grounded")[0]:
                far = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
                if far > 0.1:  # a standing foot steps to its new place instead of sliding there
                    val[2] = max(val[2], min(0.14, 0.06 + far * 0.25) * math.sin(math.pi * u) ** 0.6)
            out[f] = val
        if self.manner:
            self.manner.lay(out, t, self)
        if self.reach:
            out["reach"] = self.reach
        return out


# --- The solver ------------------------------------------------------------------------------------

def frame(primary, secondary):
    p = primary.normalized()
    s = secondary - p * secondary.dot(p)
    if s.length < 1e-5:
        s = Vector((0, 0, 1)) - p * p.z if abs(p.z) < 0.9 else Vector((0, 1, 0)) - p * p.y
    s.normalize()
    return Matrix((p, s, p.cross(s))).transposed()


class Body:
    """Finds arms, legs and spine on a skeleton by its structure, then poses them."""

    def __init__(self, arm, bones, front, height, finger_axis):
        self.arm = arm
        data = arm.data.bones
        for k in ("hips", "leftHand", "rightHand", "leftFoot", "rightFoot"):
            if k not in bones:
                raise ValueError(f"Written motions need a humanoid skeleton, but no {k} bone was found; pass boneMap. Bones: {', '.join(b.name for b in data)}")
        self.front, self.up = front.normalized(), Vector((0, 0, 1))
        self.right = self.front.cross(self.up)
        self.base = Matrix((self.right, self.front, self.up)).transposed()  # [right, forward, up] to world
        mw = arm.matrix_world
        self.rest = {b.name: mw @ b.matrix_local for b in data}
        self.inv = mw.inverted()
        head = lambda n: self.rest[n].translation.copy()
        up_chain = lambda n: [p.name for p in data[n].parent_recursive]
        self.keys = {}
        self.names = {"hips": bones["hips"], "head": bones.get("head"), "neck": bones.get("neck")}
        if not self.names["neck"] and self.names["head"] and data[self.names["head"]].parent:
            self.names["neck"] = data[self.names["head"]].parent.name
        for side in ("right", "left"):
            hand, foot = bones[side + "Hand"], bones[side + "Foot"]
            a, l = [n for n in up_chain(hand) if "twist" not in n.lower()], [n for n in up_chain(foot) if "twist" not in n.lower()]
            if len(a) < 3 or len(l) < 3:
                raise ValueError(f"The {side} arm or leg has too few bones for written motions.")
            self.names.update({side + "Hand": hand, side + "ForeArm": bones.get(side + "ForeArm", a[0]), side + "Arm": bones.get(side + "Arm", a[1]),
                               side + "Foot": foot, side + "Leg": bones.get(side + "Leg", l[0]), side + "UpLeg": bones.get(side + "UpLeg", l[1])})
            toes = [c.name for c in data[foot].children]
            self.names[side + "Toe"] = toes[0] if toes else None
        chest_line = up_chain(self.names["rightArm"])
        other = up_chain(self.names["leftArm"])
        shared = [n for n in chest_line if n in other]
        hips = self.names["hips"]
        self.spine = []
        for n in shared:  # from the chest down to the hips
            if n == hips:
                break
            self.spine.insert(0, n)
        for side in ("right", "left"):
            line = up_chain(self.names[side + "Arm"])
            self.names[side + "Shoulder"] = line[0] if line[0] not in shared else None
        for k, n in self.names.items():
            if n:
                self.keys[n] = k
        self.head_pos = {n: head(n) for n in self.rest}
        P = lambda k: self.head_pos[self.names[k]]
        self.armL = {s: ((P(s + "ForeArm") - P(s + "Arm")).length, (P(s + "Hand") - P(s + "ForeArm")).length) for s in ("right", "left")}
        self.legL = {s: ((P(s + "Leg") - P(s + "UpLeg")).length, (P(s + "Foot") - P(s + "Leg")).length) for s in ("right", "left")}
        self.leg = sum(self.legL["right"])
        self.height = height
        self.wide = abs((P("rightArm") - P("leftArm")).dot(self.right)) / 2
        self.fingers = {s: finger_axis(s) for s in ("right", "left")}  # (along the hand, held item axis)
        self.floor = min(P("rightFoot").z, P("leftFoot").z)
        toe = self.names["rightToe"]
        self.sole = max(0.3 * self.floor, (self.head_pos[toe] - P("rightFoot")).dot(self.front) if toe else self.height * 0.06)
        # Parent first, right arm before left so the left hand can reach for the weapon.
        self.order = []
        def walk(b):
            self.order.append(b)
            under = lambda c: self.names["rightHand"] in [c.name] + [x.name for x in c.children_recursive]
            for c in sorted(b.children, key=lambda c: not under(c)):
                walk(c)
        for b in data:
            if not b.parent:
                walk(b)
        self.curl = {}
        for side in ("right", "left"):
            for c in data[self.names[side + "Hand"]].children_recursive:
                if any(f in c.name.lower() for f in ("index", "middle", "ring", "pinky")):
                    self.curl[c.name] = side
        self.springs = {}
        for b in self.order:
            if b.get("spring"):
                self.springs.setdefault(b["spring"], []).append(b.name)

    def turn(self, v):
        """[forward, left, right] degrees to a world rotation in the character's own axes."""
        f, l, r = (math.radians(x) for x in v)
        return (Matrix.Rotation(l, 3, self.up) @ Matrix.Rotation(-f, 3, self.right) @ Matrix.Rotation(r, 3, self.front))

    def out(self, side, v):
        s = 1 if side == "right" else -1
        return self.right * (v[0] * s) + self.front * v[1] + self.up * v[2]

    def solve(self, p):
        root = self.turn(p["spin"])
        hips_rot, chest_rot = root @ self.turn(p["hips"]), root @ self.turn(p["chest"])
        # Seen from above, a level head hides the face, so it looks up a little.
        head_rot = root @ self.turn([p["head"][0] - 12, p["head"][1], p["head"][2]])
        rest_hips = self.head_pos[self.names["hips"]]
        lean = (self.turn(p["chest"]) @ self.up).dot(self.front)
        offset = self.right * p["body"][0] + self.front * (p["body"][1] - lean * 0.12) + self.up * p["body"][2]
        hip = rest_hips + offset * self.leg
        feet = {}
        for side in ("right", "left"):
            f, pitch = p[side + "Foot"], p[side + "FootPitch"][0]
            a = math.radians(pitch)
            ankle = self.head_pos[self.names[side + "Foot"]] + self.out(side, f) * self.leg
            if pitch > 0:  # up on the ball of the foot
                ankle += self.front * self.sole * (1 - math.cos(a)) + self.up * self.sole * math.sin(a)
            else:
                ankle += self.up * self.floor * 0.5 * math.sin(-a)
            feet[side] = [ankle, pitch, f[2]]
        spinning = any(abs(x) > 1e-3 for x in (p["spin"][0], p["spin"][2]))
        # Lower the hips until the standing feet reach the floor.
        for _ in range(3):
            for side in ("right", "left"):
                ankle, _, lift = feet[side]
                if lift > 0.03:
                    continue
                joint = hip + self.turn(p["hips"]) @ (self.head_pos[self.names[side + "UpLeg"]] - rest_hips)
                reach = sum(self.legL[side]) * 0.998
                flat = (ankle - joint) - self.up * (ankle - joint).dot(self.up)
                drop = (joint - ankle).dot(self.up)
                most = math.sqrt(max(0, reach * reach - flat.length_squared))
                if drop > most:
                    hip -= self.up * (drop - most)
        for side in feet:
            feet[side][0] = hip + root @ (feet[side][0] - hip)

        pose, state = {}, {}

        def place(n, rot, pos=None):
            """World matrix from a rotation away from the rest pose."""
            m = (rot @ self.rest[n].to_3x3()).to_4x4()
            m.translation = pos if pos is not None else natural(n).translation
            pose[n] = m

        def natural(n):
            b = self.arm.data.bones[n]
            return pose[b.parent.name] @ self.rest[b.parent.name].inverted() @ self.rest[n] if b.parent else self.rest[n].copy()

        def limb(side, kind, start, target, pole):
            """Two-bone reach; returns directions of both bones and the bending direction."""
            la, lb = (self.armL if kind == "arm" else self.legL)[side]
            d = target - start
            dist = min(max(d.length, abs(la - lb) * 1.05 + 1e-5, (la + lb) * 0.2), (la + lb) * 0.9995)
            d = d.normalized() if d.length > 1e-6 else -self.up
            q = pole - d * pole.dot(d)
            if q.length < 0.05:
                q = self.front - d * self.front.dot(d)
            q.normalize()
            c = (la * la + dist * dist - lb * lb) / (2 * la * dist)
            mid = start + d * la * c + q * la * math.sqrt(max(0, 1 - c * c))
            end = start + d * dist
            return (mid - start).normalized(), (end - mid).normalized(), q, end

        for b in self.order:
            n, key = b.name, self.keys.get(b.name)
            if n in self.spine:
                w = (self.spine.index(n) + 1) / len(self.spine)
                q = hips_rot.to_quaternion().slerp(chest_rot.to_quaternion(), w)
                place(n, q.to_matrix())
            elif key == "hips":
                place(n, hips_rot, hip)
            elif key == "neck":
                place(n, chest_rot.to_quaternion().slerp(head_rot.to_quaternion(), 0.5).to_matrix())
            elif key == "head":
                place(n, head_rot)
            elif key in ("rightShoulder", "leftShoulder"):
                side = key[:-8]
                lift = max(-0.1, min(0.35, p[side + "Hand"][2] * 0.35 + 0.05))
                s = 1 if side == "right" else -1
                place(n, chest_rot @ Matrix.Rotation(-lift * s, 3, self.front))
            elif key in ("rightArm", "leftArm"):
                side = key[:-3]
                start = natural(n).translation
                target = start + chest_rot @ self.out(side, p[side + "Hand"]) * sum(self.armL[side])
                mid = hip + (chest_rot @ self.up) * (start - hip).dot(chest_rot @ self.up) * 0.5
                tall = abs((start - mid).dot(chest_rot @ self.up)) * 1.05

                top = self.spine[-1] if self.spine else self.names["hips"]
                carried = lambda v: pose[top] @ self.rest[top].inverted() @ v

                def outside(q):
                    """Keeps a wrist outside the chest, belly and head."""
                    if self.names["head"]:
                        skull = self.head_pos[self.names["head"]]
                        size = max(0.05 * self.height, self.top - skull.z)
                        away = q - carried(skull + self.up * size * 0.5)
                        near = size * 0.5 + 0.03 * self.height
                        if away.length < near:
                            q = q + away * (near / max(1e-6, away.length) - 1)
                    rel = chest_rot.transposed() @ (q - mid)
                    x, y, z = rel.dot(self.right), rel.dot(self.front), rel.dot(self.up)
                    e = math.sqrt((x / (self.wide * 1.02)) ** 2 + (y / (self.wide * 0.92)) ** 2)
                    if e >= 1 or abs(z) >= tall:
                        return q
                    k = 1 + (1 / max(e, 0.25) - 1) * min(1, (tall - abs(z)) / (tall * 0.3))
                    return mid + chest_rot @ (self.right * x * k + self.front * y * k + self.up * z)

                target = outside(target)
                two, gun = p["twoHands"][0], p["gun"][0] > 0.5
                far_hand = 0.17 if gun else -0.075  # under the barrel, or below the right hand
                if side == "right" and two > 0.01:  # bring the weapon to where the left hand can hold it too
                    other = carried(self.head_pos[self.names["leftArm"]])
                    item = (chest_rot @ self.out(side, p["rightWeapon"])).normalized()
                    far, most = sum(self.armL["right"]) * 0.97, sum(self.armL["left"]) * 0.95
                    for _ in range(4):
                        d = target - start
                        aim = start + d * min(1, far / max(1e-6, d.length))
                        along = d.normalized() - chest_rot @ self.up * 0.3
                        along = item if gun else (along - item * along.dot(item)).normalized()
                        hold = self.second_hand(aim + along * self.height * 0.05, item, other, far_hand)[0]
                        want = outside(hold) - other
                        want = other + want * min(1, most / max(1e-6, want.length))
                        target = target.lerp(aim + want - hold, min(1, two))
                if side == "left" and two > 0.01:
                    hold, state["leftAlong"] = self.second_hand(state["palm"], state["item"], start, far_hand)
                    target = target.lerp(hold, min(1, two))
                pole = (chest_rot @ self.out(side, p[side + "Elbow"])).normalized()
                # An arm that reaches where its elbow should point bends upward instead of to a random side.
                along = min(1, max(0, ((target - start).normalized().dot(pole) - 0.5) / 0.35))
                pole += chest_rot @ self.up * 1.5 * along * along * (3 - 2 * along)
                u, f, q, end = limb(side, "arm", start, target, pole)
                state[side] = (u, f, q)
                r = self.head_pos
                ru = r[self.names[side + "ForeArm"]] - r[n]
                place(n, frame(u, q) @ frame(ru, -self.front).transposed())
            elif key in ("rightForeArm", "leftForeArm"):
                side = key[:-7]
                u, f, q = state[side]
                rf = self.head_pos[self.names[side + "Hand"]] - self.head_pos[n]
                fore = frame(f, q) @ frame(rf, -self.front).transposed()
                item = chest_rot @ self.out(side, p[side + "Weapon"])
                if side == "left" and p["twoHands"][0] > 0.01:
                    item = item.lerp(state["item"], min(1, p["twoHands"][0]))
                item.normalize()
                # The hand keeps the item's direction exactly and follows the forearm as far as it can.
                along = f + chest_rot @ (-self.up) * 0.3
                if side == "left" and "leftAlong" in state:
                    along = along.lerp(state["leftAlong"], min(1, p["twoHands"][0]))
                along = along - item * along.dot(item)
                points = item
                if p["gun"][0] > (0.5 if side == "right" else 1.5):  # the fist stays upright behind the barrel
                    along = points
                    item = chest_rot @ self.up - points * points.dot(chest_rot @ self.up)
                    if item.length < 0.35:  # pointing up or down: the top of the gun looks ahead or back
                        item = item + chest_rot @ self.front * (0.35 if points.dot(self.up) < 0 else -0.35)
                    item = (item - points * item.dot(points)).normalized()
                hand = frame(item, along) @ frame(self.fingers[side][1], self.fingers[side][0]).transposed()
                state[side + "HandRot"] = hand
                if side == "right":
                    state["item"], state["fingers"] = points, along.normalized()
                    state["palm"] = natural(n).translation + f * self.armL[side][1] + along.normalized() * self.height * 0.05
                state[side + "Item"], state[side + "Points"] = item, points
                # Half of the wrist's turn is taken by the forearm, so the wrist never looks wrung.
                rel = (hand @ fore.transposed()).to_quaternion()
                twist = 2 * math.atan2(Vector((rel.x, rel.y, rel.z)).dot(f), rel.w)
                twist = (twist + math.pi) % (2 * math.pi) - math.pi
                place(n, Matrix.Rotation(twist * 0.5, 3, f) @ fore)
            elif key in ("rightHand", "leftHand"):
                place(n, state[key + "Rot"])
            elif key in ("rightUpLeg", "leftUpLeg"):
                side = key[:-5]
                yaw = p[side + "FootTurn"][0] * (1 if side == "left" else -1)
                fwd = root @ Matrix.Rotation(math.radians(yaw), 3, self.up) @ self.front
                pole = fwd + (hips_rot @ self.out(side, [0.12, 0.35, 0]))
                u, f, q, _ = limb(side, "leg", natural(n).translation, feet[side][0], pole)
                state[side + "Low"] = (f, q)
                rest = self.head_pos[self.names[side + "Leg"]] - self.head_pos[n]
                place(n, frame(u, q) @ frame(rest, self.front).transposed())
            elif key in ("rightLeg", "leftLeg"):
                side = key[:-3]
                f, q = state[side + "Low"]
                rest = self.head_pos[self.names[side + "Foot"]] - self.head_pos[n]
                place(n, frame(f, q) @ frame(rest, self.front).transposed())
            elif key in ("rightFoot", "leftFoot"):
                side = key[:-4]
                yaw = p[side + "FootTurn"][0] * (1 if side == "left" else -1)
                place(n, root @ self.turn([feet[side][1], yaw, 0]))
            elif key in ("rightToe", "leftToe"):
                side = key[:-3]
                yaw = p[side + "FootTurn"][0] * (1 if side == "left" else -1)
                bend = max(0, feet[side][1]) * (0.9 if feet[side][2] < 0.03 else 0.35)
                place(n, root @ self.turn([feet[side][1] - bend, yaw, 0]))
            else:
                m = natural(n)
                if n in self.curl:  # close the fingers around the grip
                    side = self.curl[n]
                    z, f = state[side + "Item"], state[side + "HandRot"] @ self.fingers[side][0].normalized()
                    inner = z.cross(f) if side == "right" else f.cross(z)
                    turned = Matrix.Rotation(math.radians(62), 3, f.cross(inner)) @ m.to_3x3()
                    pos = m.translation.copy()
                    m = turned.to_4x4()
                    m.translation = pos
                pose[n] = m
        g = p["grounded"][0]
        if g > 0 or spinning:
            pads = [("head", 0.075), ("hips", 0.075), ("rightHand", 0.03), ("leftHand", 0.03), ("rightArm", 0.045), ("leftArm", 0.045), ("rightLeg", 0.04), ("leftLeg", 0.04), ("rightFoot", 0.035), ("leftFoot", 0.035)]
            low = min(pose[self.names[k]].translation.z - r * self.height for k, r in pads if self.names[k])
            if self.names["head"]:  # top of the head too
                m = pose[self.names["head"]]
                up = head_rot @ self.up
                size = self.top - self.head_pos[self.names["head"]].z
                low = min(low, (m.translation + up * size * 0.5).z - size * 0.5)
            push = -low * g if low > 0 else -low
            for m in pose.values():
                m.translation.z += push
        self.above_floor(p, pose, state)
        return pose, {"right": state["rightItem"], "left": state["leftItem"]}

    def second_hand(self, palm, item, shoulder, far=-0.075):
        """Where the left wrist goes to hold the weapon at this distance from the right hand, and how its fingers lie."""
        grip = palm + item * self.height * far
        if far > 0:  # the hand lies below the barrel
            grip = grip + (self.up - item * item.dot(self.up)) * self.height * 0.03
        along = grip - shoulder
        along = (along - item * along.dot(item)).normalized()
        return grip - along * self.height * 0.05, along

    def above_floor(self, p, pose, state):
        """Turns the wrist when the held item would stick into the floor."""
        if not p.get("reach"):
            return
        which, tip, end = p["reach"]
        for side in ("right", "left") if which == "both" else (which,):
            self.lift(side, tip, end, pose, state)

    def lift(self, side, tip, end, pose, state):
        item, hand = state[side + "Points"], self.names[side + "Hand"]  # blade or barrel
        wrist = pose[hand].translation.copy()
        palm = wrist + (state[side + "HandRot"] @ self.fingers[side][0].normalized()) * self.height * 0.05
        length = (tip if item.z < 0 else end) * self.height
        steep = max(0.0, palm.z - 0.02 * self.height) / length
        if abs(item.z) <= steep or steep >= 1:
            return
        flat = Vector((item.x, item.y, 0))
        flat = flat.normalized() if flat.length > 0.05 else self.front.copy()
        wish = flat * math.sqrt(1 - steep * steep) + self.up * math.copysign(steep, item.z)
        about = item.rotation_difference(wish)
        turn = Matrix.Translation(wrist) @ about.to_matrix().to_4x4() @ Matrix.Translation(-wrist)
        for n in [hand] + [b.name for b in self.arm.data.bones[hand].children_recursive]:
            pose[n] = turn @ pose[n]
        state[side + "Item"], state[side + "Points"] = about @ state[side + "Item"], wish

    top = 0.0  # height of the top of the head, set by the caller

    def basis(self, pose):
        """What each pose bone needs, relative to its parent."""
        out = {}
        for b in self.order:
            m, r = self.inv @ pose[b.name], self.inv @ self.rest[b.name]
            if b.parent:
                pm, pr = self.inv @ pose[b.parent.name], self.inv @ self.rest[b.parent.name]
                out[b.name] = (pr.inverted() @ r).inverted() @ (pm.inverted() @ m)
            else:
                out[b.name] = r.inverted() @ m
        return out

    # Capes, tails and hair -------------------------------------------------------------------------

    STIFF = {"Cape": 0.2, "ScarfEnd": 0.16, "Pony": 0.3, "Tail": 0.34, "WingLeft": 0.8, "WingRight": 0.8}

    def swing(self, poses, loop, seconds, travel):
        """Lets loose parts lag behind the body. Edits the poses in place."""
        if not self.springs or not poses:
            return
        n = len(poses)
        dt = seconds / max(1, n)
        steps = 4
        flow = travel if isinstance(travel, list) else [travel / seconds] * n  # leg lengths per second
        for name, bones in self.springs.items():
            stiff = self.STIFF.get(name, 0.3)
            parent = self.arm.data.bones[bones[0]].parent.name
            tail = lambda b: self.arm.matrix_world @ self.arm.data.bones[b].tail_local
            rest = [self.head_pos[b] for b in bones] + [tail(bones[-1])]
            lens = [(b - a).length for a, b in zip(rest, rest[1:])]
            rel = [self.rest[parent].inverted() @ q for q in rest]
            goal = lambda i, k: poses[i][parent] @ rel[k]
            pts = [goal(0, k) for k in range(len(rest))]
            self.cut = (rest[0] - self.head_pos[self.names["hips"]]).dot(-self.front)
            vel = [Vector((0, 0, 0)) for _ in rest]
            rounds = 5 if loop else 1
            for turn_no in range(rounds):
                for i in range(n):
                    j = i - 1 if i or loop else 0
                    wind = -self.front * min(1.4, flow[i] * self.leg / self.height) * self.height
                    for s in range(steps):
                        w = (s + 1) / steps
                        anchor = goal(j, 0).lerp(goal(i, 0), w)
                        pts[0] = anchor
                        for k in range(1, len(rest)):
                            want = goal(j, k).lerp(goal(i, k), w)
                            hang = pts[k - 1] - self.up * lens[k - 1]
                            want = want.lerp(hang, 0 if stiff > 0.7 or name == "Tail" else 0.45)
                            h = dt / steps
                            force = (want - pts[k]) * (stiff * 900) + wind * (18 * (1 - stiff))
                            vel[k] = (vel[k] + force * h) * math.exp(-13 * h)
                            q = pts[k] + vel[k] * h
                            if name == "Cape":
                                q = self.drape(self.behind(q, poses[i], rest[k]), pts[k - 1], lens[k - 1], poses[i])
                            d = (q - pts[k - 1]).normalized()
                            pts[k] = pts[k - 1] + d * lens[k - 1]
                            floor = 0.012 * self.height
                            if pts[k].z < floor:
                                pts[k].z = floor
                    if turn_no == rounds - 1:
                        for k, b in enumerate(bones):
                            r0 = (rest[k + 1] - rest[k]).normalized()
                            base = (poses[i][parent] @ self.rest[parent].inverted()).to_quaternion().to_matrix()
                            d = (pts[k + 1] - pts[k]).normalized()
                            rot = (base @ r0).rotation_difference(d).to_matrix() @ base
                            m = (rot @ self.rest[b].to_3x3()).to_4x4()
                            m.translation = pts[k]
                            poses[i][b] = m

    def drape(self, q, above, length, pose):
        """Cloth falls from its outermost point: it does not tuck in under the hips."""
        hips = self.names["hips"]
        turn = (pose[hips] @ self.rest[hips].inverted()).to_quaternion()
        if (turn @ self.up).dot(self.up) < 0.6:  # falling or rolling
            return q
        back = turn @ -self.front
        back = (back - self.up * back.dot(self.up)).normalized()
        short = (above - q).dot(back) - 0.04 * length
        return q + back * short if short > 0 else q

    def behind(self, q, pose, rest):
        """Pushes cape points out of the back and the legs."""
        hips, top = pose[self.names["hips"]], pose[self.spine[-1] if self.spine else self.names["hips"]]
        turns = [(m @ self.rest[n].inverted()).to_quaternion() for m, n in ((hips, self.names["hips"]), (top, self.spine[-1] if self.spine else self.names["hips"]))]
        shoulder = pose[self.names["neck"]].translation if self.names["neck"] else top.translation
        axis = shoulder - hips.translation
        w = min(1, max(0, (q - hips.translation).dot(axis) / max(1e-9, axis.length_squared)))
        back = (turns[0].slerp(turns[1], w) @ -self.front).normalized()
        if back.z < -0.5:  # lying on it
            return q
        gap = self.wide * 0.6
        if rest.z > self.head_pos[self.names["hips"]].z:  # as far from the spine as it was cut
            gap = max(gap, (rest - self.head_pos[self.names["hips"]]).dot(-self.front) * 0.97)
        else:
            gap = max(gap, self.cut * 0.9)
        need = hips.translation.lerp(shoulder, w).dot(back) + gap
        for side in ("right", "left"):
            joints = [pose[self.names[side + k]].translation for k in ("UpLeg", "Leg", "Foot")]
            for a, b in zip(joints, joints[1:]):
                d = b - a
                w = (q - a).dot(d) / max(1e-9, d.length_squared)
                if -0.05 < w < 1.05:
                    need = max(need, a.lerp(b, min(1, max(0, w))).dot(back) + self.height * 0.055)
        short = need - q.dot(back)
        return q + back * short if short > 0 else q


def retarget(src, dst, pose):
    """Copies one pose of another skeleton (world matrices by bone name) onto dst, limb by limb."""
    face = dst.base @ src.base.transposed()
    delta = lambda key: face @ (pose[src.names[key]] @ src.rest[src.names[key]].inverted()).to_quaternion().to_matrix() @ face.transposed()

    def line(body, a, b, pole):
        return frame(body.head_pos[body.names[b]] - body.head_pos[body.names[a]], pole)

    def fit(key, a, b, forward):
        """How far dst's rest limb is from src's rest limb."""
        return face @ line(src, a, b, src.front * forward) @ line(dst, a, b, dst.front * forward).transposed()

    hips, chest = delta("hips"), face @ (pose[src.spine[-1]] @ src.rest[src.spine[-1]].inverted()).to_quaternion().to_matrix() @ face.transposed() if src.spine else delta("hips")
    move = face @ (pose[src.names["hips"]].translation - src.head_pos[src.names["hips"]]) * (dst.leg / src.leg)
    out = {}
    for b in dst.order:
        n, key = b.name, dst.keys.get(b.name)
        rot, pos = None, None
        if n in dst.spine:
            rot = hips.to_quaternion().slerp(chest.to_quaternion(), (dst.spine.index(n) + 1) / len(dst.spine)).to_matrix()
        elif key == "hips":
            rot, pos = hips, dst.head_pos[n] + move
        elif key and src.names.get(key):
            rot = delta(key)
            side = "right" if key.startswith("right") else "left"
            part = key[len(side):]
            if part in ("Arm", "ForeArm"):
                rot = rot @ fit(key, side + part, side + {"Arm": "ForeArm", "ForeArm": "Hand"}[part], -1)
            elif part in ("UpLeg", "Leg"):
                rot = rot @ fit(key, side + part, side + {"UpLeg": "Leg", "Leg": "Foot"}[part], 1)
            elif part == "Hand":
                s, d = src.fingers[side], dst.fingers[side]
                rot = rot @ face @ frame(s[1], s[0]) @ frame(d[1], d[0]).transposed()
        if rot is None:
            out[n] = out[b.parent.name] @ dst.rest[b.parent.name].inverted() @ dst.rest[n] if b.parent else dst.rest[n].copy()
            continue
        m = (rot @ dst.rest[n].to_3x3()).to_4x4()
        if pos is None:
            pos = (out[b.parent.name] @ dst.rest[b.parent.name].inverted() @ dst.rest[n]).translation if b.parent else dst.rest[n].translation
        m.translation = pos
        out[n] = m
    return out
