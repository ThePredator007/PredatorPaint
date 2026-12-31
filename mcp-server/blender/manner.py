"""How a character carries itself. The same motion looks different on a proud knight and a tired old man.

A manner is a set of numbers, 0 = plain. It is laid over every written motion of the character, so
clips keep fitting together. Strikes keep their aim: there only the ends of the clip take it fully.
"""
import math

FIELDS = {  # lowest, highest
    "energy": (-1, 1), "tempo": (0.5, 1.6), "weight": (-1, 1), "posture": (-1, 1), "stance": (-1, 1), "arms": (-1, 1),
    "swagger": (0, 1), "sway": (0, 1), "breath": (0, 1), "restless": (0, 1), "unsteady": (0, 1), "limp": (-1, 1),
}
MANNERS = {
    "plain": {},
    "heavy": {"weight": 1, "tempo": 0.8, "stance": 0.8, "arms": 0.6, "energy": -0.1, "breath": 0.4},
    "light": {"weight": -0.8, "tempo": 1.15, "energy": 0.25, "stance": -0.3, "posture": 0.2},
    "proud": {"posture": 0.9, "tempo": 0.92, "swagger": 0.35, "arms": 0.35, "stance": 0.25, "face": {"browLift": 0.25, "lookUp": -0.2}},
    "swagger": {"swagger": 1, "posture": 0.4, "arms": 0.7, "stance": 0.5, "tempo": 0.9, "energy": 0.15, "face": {"like": "happy", "eyeOpen": 0.75}},
    "elegant": {"sway": 1, "posture": 0.55, "stance": -0.8, "arms": -0.15, "tempo": 0.95},
    "cheerful": {"energy": 0.6, "tempo": 1.1, "weight": -0.6, "posture": 0.35, "restless": 0.25, "face": "happy"},
    "menacing": {"posture": -0.45, "weight": 0.6, "stance": 0.7, "arms": 0.9, "tempo": 0.82, "breath": 0.7, "face": "angry"},
    "sneaky": {"posture": -0.6, "stance": 0.3, "arms": -0.5, "restless": 0.7, "energy": -0.2, "face": {"squint": 0.4, "smile": 0.2}},
    "nervous": {"posture": -0.3, "arms": -0.9, "restless": 1, "stance": -0.5, "energy": -0.3, "tempo": 1.15, "face": "afraid"},
    "tired": {"posture": -0.75, "energy": -0.5, "tempo": 0.72, "breath": 1, "weight": 0.5, "arms": -0.2, "face": "sleepy"},
    "old": {"posture": -1, "energy": -0.55, "tempo": 0.68, "unsteady": 0.2, "stance": 0.2, "limp": 0.25, "arms": -0.4},
    "drunk": {"unsteady": 1, "tempo": 0.8, "arms": 0.6, "stance": 0.5, "energy": 0.15, "face": "dizzy"},
    "limping": {"limp": 1, "tempo": 0.8, "posture": -0.25, "energy": -0.25, "face": {"browAngle": -0.4, "squint": 0.3}},
}
STEPS = ("walk", "sneak", "run", "sprint")  # right heel lands at 0, left heel at 0.5
TAU = 2 * math.pi


class Manner:
    def __init__(self, value):
        if isinstance(value, str):
            value = {"like": value}
        like = value.get("like", "plain")
        if like not in MANNERS:
            raise ValueError(f"manner: unknown '{like}'. Available: {', '.join(MANNERS)}")
        wrong = set(value) - {"like"} - set(FIELDS)
        if wrong:
            raise ValueError(f"manner: unknown field {', '.join(sorted(wrong))}. Fields: like, {', '.join(FIELDS)}")
        base = MANNERS[like]
        self.face = base.get("face")
        for name, (lo, hi) in FIELDS.items():
            setattr(self, name, min(max(float(value.get(name, base.get(name, 1 if name == "tempo" else 0))), lo), hi))

    def info(self, info, kind):
        """Length and ground speed of a motion done this way. Strikes stay closer to their own timing."""
        out = dict(info)
        out["seconds"] = info["seconds"] / (self.tempo if info["loop"] else self.tempo ** 0.5)
        if info.get("travel") and info["loop"]:
            out["travel"] = info["travel"] * self.stride
        return out

    @property
    def stride(self):
        return 1 + 0.28 * self.energy

    def lay(self, pose, t, m):
        """Changes a pose of motion m at moment t in place."""
        steps, loop = m.kind in STEPS, m.loop
        fast = m.kind in ("run", "sprint")
        strike = m.info.get("hit") is not None and not loop
        k = 1 - 0.65 * math.sin(math.pi * min(max(t, 0), 1)) if not loop and strike else 1
        # Nothing of this fits a body that lies or turns over.
        k *= 1 - min(1, max(pose["grounded"][0], abs(pose["spin"][0]) / 40))
        wave = lambda times=1, late=0.0: math.sin(TAU * (t * times + late))
        if not loop:  # one-shot motions begin and end where the loops around them are
            wave = lambda times=1, late=0.0: math.sin(TAU * late) + (math.sin(TAU * (t * times + late)) - math.sin(TAU * late)) * math.sin(math.pi * min(max(t, 0), 1))
        two = pose["twoHands"][0] > 0.5

        e = self.energy * (0.25 if strike else 0.75)
        for f in ("body", "hips", "chest", "head", "rightHand", "leftHand"):
            pose[f] = [a + (x - a) * (1 + e) for x, a in zip(pose[f], m.mean[f])]
        if steps:
            for f in ("rightFoot", "leftFoot"):
                pose[f][1] *= self.stride

        def push(field, *by):
            pose[field] = [x + d * k for x, d in zip(pose[field], by)]

        def turn_foot(side, deg):
            pose[side + "FootTurn"][0] += deg * k

        # Posture: hunched with the chin up, or chest out.
        p = self.posture
        if p < 0:
            q = -p * (0.55 if fast else 1)
            push("chest", 40 * q, 0, 0)
            push("hips", 12 * q, 0, 0)
            push("head", -12 * q, 0, 0)
            push("body", 0, -0.09 * q, -0.13 * q)
            if not strike:
                for side in ("right", "left"):
                    push(side + "Hand", 0.16 * q if m.reach else 0, 0.22 * q, 0.06 * q)
        elif p:
            push("chest", -15 * p, 0, 0)
            push("head", -5 * p, 0, 0)
            push("body", 0, 0.035 * p, 0)
            for side in ("right", "left"):
                push(side + "Hand", 0.08 * p, -0.14 * p, 0)

        # Stance and arms.
        s = self.stance * (0.1 if steps else 0.14)
        for side in ("right", "left"):
            push(side + "Foot", s, 0, 0)
            turn_foot(side, 7 * self.stance)
            a = self.arms
            if not two:
                if a > 0:
                    push(side + "Hand", 0.36 * a, 0, 0.13 * a)
                elif not strike:  # drawn up in front of the belly
                    tuck = -(0.2 if m.reach else 0.95) * a * k  # a sword or shield needs the room
                    pose[side + "Hand"] = [x + (y - x) * tuck for x, y in zip(pose[side + "Hand"], (-0.12, 0.58, -0.22))]
                push(side + "Elbow", 0.5 * a, 0, 0)

        # Weight: a body that sinks after every step and leans over the standing leg, or one that springs.
        w = self.weight
        if w > 0:
            push("body", 0, 0, -0.08 * w)
        if steps:
            after = 0.5 + 0.5 * math.cos(2 * TAU * (t - 0.11))  # 1 just after each heel
            push("body", 0.1 * max(w, 0) * wave(), 0, (-0.09 * after if w > 0 else 0.07 * (1 - after) - 0.03) * abs(w))
            push("chest", 5 * max(w, 0) * after, 0, 10 * max(w, 0) * wave())
            push("head", 0, 0, -5 * max(w, 0) * wave())
            # Swagger rolls the shoulders, sway the hips.
            push("chest", 0, -20 * self.swagger * wave(1, 0.25), 13 * self.swagger * wave())
            push("body", 0.06 * self.swagger * wave() + 0.08 * self.sway * wave(), 0, 0)
            push("hips", 0, 16 * self.sway * wave(1, 0.25), -15 * self.sway * wave())
            push("chest", 0, -9 * self.sway * wave(1, 0.25), 8 * self.sway * wave())
            push("head", 0, 0, -6 * self.swagger * wave())
        elif not strike:
            # Standing still: the weight rests on one leg.
            rest = max(self.sway, 0.6 * self.swagger)
            push("body", 0.11 * rest, 0, -0.02 * rest)
            push("hips", 0, 0, -13 * rest)
            push("chest", 0, 0, 10 * rest)
            push("head", 0, 0, -6 * rest)
        if loop and not steps:
            b = self.breath
            push("chest", 9 * b * wave(1, 0.75), 0, 0)
            push("body", 0, 0, 0.035 * b * wave(1, 0.75))
            for side in ("right", "left"):
                push(side + "Hand", 0.02 * b, 0, 0.09 * b * wave(1, 0.7))
        r = self.restless
        if r and loop and not fast:
            glance = wave() ** 3
            push("head", 3 * r * wave(2), 44 * r * glance, 0)
            if not steps:
                push("body", 0.045 * r * glance, 0, 0)
                push("chest", 0, 7 * r * glance, 0)

        u = self.unsteady * (0.6 if fast else 1)
        if u:
            push("body", 0.17 * u * wave(1, 0.12), 0.07 * u * wave(1, 0.4), -0.06 * u)
            push("chest", 10 * u * wave(1, 0.45), 10 * u * wave(1, 0.3), 17 * u * wave(1, 0.62))
            push("head", 9 * u * wave(1, 0.7) + 6 * u, 0, 17 * u * wave(1, 0.35))
            if not two:
                push("leftHand", 0.12 * u * wave(1, 0.2) + 0.08 * u, 0.1 * u * wave(1, 0.5), 0.22 * u * (1 + wave(1, 0.8)))
            if not two and not strike:
                push("rightHand", 0.1 * u * wave(1, 0.6), 0.08 * u * wave(1, 0.9), 0.06 * u * (1 + wave(1, 0.3)))
            if steps:
                push("rightFoot", 0.08 * u, 0, 0)

        # Limp: the body drops over the bad leg and hurries off it. Positive = right.
        n = abs(self.limp)
        if n:
            bad, good, out = ("right", "left", 1) if self.limp > 0 else ("left", "right", -1)
            if steps:
                on = max(0, math.sin(TAU * (t if self.limp > 0 else t - 0.5))) ** 0.7  # while the bad leg carries
                push("body", out * 0.09 * n * on, 0, -0.19 * n * on)
                push("chest", 16 * n * on, 0, out * 19 * n * on)
                push("head", -8 * n * on, 0, -out * 9 * n * on)
                push(good + "Hand", 0.3 * n * on, 0, 0.24 * n * on) if not two else None
                pose[bad + "Foot"][2] *= 1 - 0.3 * n * k
                pose[bad + "FootPitch"][0] *= 1 - 0.5 * n * k
            elif not strike:  # the good leg carries
                push("body", -out * 0.13 * n, 0, -0.05 * n)
                push("chest", 6 * n, 0, -out * 7 * n)
                push(bad + "Foot", 0.05 * n, 0.14 * n, 0)
                pose[bad + "FootPitch"][0] += 14 * n * k
            turn_foot(bad, 16 * n)
        for side in ("right", "left"):
            pose[side + "Foot"][2] = max(0, pose[side + "Foot"][2])
        return pose
