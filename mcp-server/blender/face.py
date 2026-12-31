"""Faces that can act: eyelids, brows, eyes, mouth and jaw as real parts on their own bones.

An expression is nine numbers (FIELDS). They become movements of the face bones, so expressions
also reach exported 3D files. Built for the characters of character_builder.
"""
import math

from mathutils import Matrix, Vector

FIELDS = ("browLift", "browAngle", "eyeOpen", "squint", "lookSide", "lookUp", "mouthOpen", "smile", "mouthWide")
NEUTRAL = [0, 0, 1, 0, 0, 0, 0, 0, 0]
LIMITS = [(-1, 1.2), (-1, 1), (0, 1.5), (0, 1), (-1, 1), (-1, 1), (0, 1), (-1, 1), (-1, 1)]


def _v(**k):
    return [k.get(f, n) for f, n in zip(FIELDS, NEUTRAL)]


EXPRESSIONS = {
    "neutral": _v(),
    "happy": _v(browLift=0.45, eyeOpen=0.95, squint=0.4, mouthOpen=0.3, smile=0.9, mouthWide=0.3),
    "laugh": _v(browLift=0.6, eyeOpen=0, squint=0.75, mouthOpen=0.85, smile=1, mouthWide=0.4),
    "angry": _v(browLift=-0.35, browAngle=0.9, eyeOpen=0.85, squint=0.2, smile=-0.8, mouthWide=0.1),
    "shout": _v(browLift=-0.2, browAngle=0.9, eyeOpen=1, mouthOpen=1, smile=-0.35, mouthWide=0.3),
    "effort": _v(browLift=-0.4, browAngle=0.75, eyeOpen=0.65, squint=0.35, mouthOpen=0.38, smile=-0.35, mouthWide=0.8),
    "determined": _v(browLift=-0.3, browAngle=0.55, eyeOpen=0.9, squint=0.1, smile=-0.15),
    "sad": _v(browLift=0.15, browAngle=-0.9, eyeOpen=0.75, smile=-0.8, mouthWide=-0.1, lookUp=-0.4),
    "surprised": _v(browLift=1.1, eyeOpen=1.5, mouthOpen=0.65, mouthWide=-0.6),
    "afraid": _v(browLift=0.7, browAngle=-0.9, eyeOpen=1.4, mouthOpen=0.4, smile=-0.6, mouthWide=0.4),
    "pain": _v(browLift=-0.35, browAngle=0.6, eyeOpen=0, squint=0.45, mouthOpen=0.55, smile=-0.6, mouthWide=0.6),
    "sleepy": _v(browLift=0.2, browAngle=-0.25, eyeOpen=0.35),
    "closed": _v(eyeOpen=0),
    "dizzy": _v(browLift=0.3, browAngle=-0.6, eyeOpen=0.65, lookUp=0.4, mouthOpen=0.45, mouthWide=-0.2, smile=-0.3),
    "dead": _v(browLift=0.15, browAngle=-0.2, eyeOpen=0, mouthOpen=0.25, smile=-0.2),
}
STYLES = {"angry": _v(browLift=-0.3, browAngle=0.75, eyeOpen=0.9), "tired": _v(browLift=0.1, browAngle=-0.45, eyeOpen=0.6)}
MOUTHS = {"smile": _v(smile=0.55, mouthWide=0.15), "grin": _v(smile=0.6, mouthOpen=0.32, mouthWide=0.5), "frown": _v(smile=-0.6)}
LID = 0.17  # part of the eye that the upper lid covers at rest


def read(value):
    """An expression name, or an object with FIELDS and optionally 'like', as nine numbers."""
    if isinstance(value, (list, tuple)):
        return list(value)
    if isinstance(value, str):
        value = {"like": value}
    name = value.get("like", "neutral")
    if name not in EXPRESSIONS:
        raise ValueError(f"face: unknown expression '{name}'. Available: {', '.join(EXPRESSIONS)}")
    wrong = set(value) - {"like"} - set(FIELDS)
    if wrong:
        raise ValueError(f"face: unknown field {', '.join(sorted(wrong))}. Fields: like, {', '.join(FIELDS)}")
    out = [float(value.get(f, n)) for f, n in zip(FIELDS, EXPRESSIONS[name])]
    return [min(max(x, lo), hi) for x, (lo, hi) in zip(out, LIMITS)]


def rest_of(design):
    """The look a character is born with, from its eyes and mouth settings."""
    out = list(NEUTRAL)
    for part in (STYLES.get((design.get("eyes") or {}).get("style")), MOUTHS.get(design.get("mouth"))):
        if part:
            out = join(out, part)
    return out


def join(rest, v):
    """An expression on top of the look at rest. Closed eyes stay closed, whatever the look."""
    out = [r + x for r, x in zip(rest, v)]
    out[2] = rest[2] * v[2]
    return [min(max(x, lo), hi) for x, (lo, hi) in zip(out, LIMITS)]


def moves(v, size):
    """Face values as {bone: movement}, for a face with these measures."""
    lift, angle, opened, squint, side, up, mouth, smile, wide = v
    rx, rz, a, b, slope = size["rx"], size["rz"], size["a"], size["b"], size["slope"]
    out = {}
    z = lambda d: Vector((0, -d * slope, d))  # along the face, which leans back below the mouth
    low = max(squint * 0.42, 0.17 * (1 - min(1, opened)))  # closing eyes meet a little above the lower edge
    cover = 1 - low if opened <= 0 else LID + (1 - low - LID) * (1 - opened) if opened < 1 else LID * (1 - (opened - 1) * 1.8)
    for n, s in (("Right", -1), ("Left", 1)):
        def put(name, shift, turn=0.0):
            p = size[name + n]
            out[f"Face{name}{n}"] = Matrix.Translation(Vector(p) + shift) @ Matrix.Rotation(turn, 4, "Y") @ Matrix.Translation(-Vector(p))
        rise = (lift * 0.13 - max(0, angle) * 0.045) * rz
        put("Brow", Vector((-s * max(0, angle) * 0.03 * rx, rise * 0.32 - abs(angle) * 0.035 * rx, rise)), -s * angle * 0.36)  # the forehead leans back
        put("Lid", Vector((0, -max(0, cover - LID) * b * 0.28, -(cover - LID) * 2 * b)), -s * angle * 0.3 * min(1, opened))
        put("LowLid", Vector((0, -low * b * 0.2, low * 2 * b)))
        put("Eye", Vector((-side * a * 0.26, -side * a * 0.26 * s * size["round"] + up * b * 0.2 * size["lean"], up * b * 0.2)))
        put("Mouth", Vector((s * (wide * 0.09 + max(0, smile) * 0.03) * rx, 0, 0)) + z((smile * 0.13 - mouth * 0.07) * rz))
    for name, d in (("MouthUp", mouth * 0.07 - max(0, smile) * 0.03), ("MouthLow", -mouth * 0.24 - max(0, smile) * 0.03), ("Jaw", -mouth * 0.13)):
        out["Face" + name] = Matrix.Translation(z(d * rz))
    return out


def basis(arm, value):
    """Pose of every face bone for an expression, or nothing on a skeleton without a face."""
    if "face" not in arm.data:
        return {}
    size = {k: list(v) if hasattr(v, "__len__") else v for k, v in arm.data["face"].items()}
    rest = size.pop("rest")
    a, b = moves(join(rest, read(value)), size), moves(rest, size)
    out = {}
    for name, m in a.items():
        bone = arm.data.bones.get(name)
        if bone:
            r = bone.matrix_local
            out[name] = r.inverted() @ m @ b[name].inverted() @ r
    return out
