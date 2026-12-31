"""Motions made out of other motions: a passage from one to the next, a chain of attacks, and legs
from one motion with the upper body of another. Same interface as motions.Motion."""
import math

UPPER = ("rightHand", "leftHand", "rightWeapon", "leftWeapon", "rightElbow", "leftElbow", "twoHands", "gun")


def smooth(u):
    u = min(max(u, 0), 1)
    return u * u * (3 - 2 * u)


def mix(a, b, w, fields=None):
    """Pose between two poses. Hands stay as far from the shoulder as they should, full turns are not undone."""
    out = dict(b if w >= 0.5 else a)
    for f in fields or b:
        p, q = a.get(f), b[f]
        if not isinstance(q, list) or p is None:
            continue
        if f == "spin":
            p = [x - 360 * round((x - y) / 360) for x, y in zip(p, q)]
        v = [x + (y - x) * w for x, y in zip(p, q)]
        if f.endswith("Hand") or f.endswith("Weapon"):
            la, lb, lv = (math.sqrt(sum(x * x for x in k)) for k in (p, q, v))
            if lv > 1e-4:
                v = [x * (1 + ((la + (lb - la) * w) / lv - 1) * 0.8) for x in v]
        if f.endswith("Foot") and max(p[2], q[2]) < 0.03:
            far = math.hypot(q[0] - p[0], q[1] - p[1])
            if far > 0.1:  # a standing foot steps over instead of sliding
                v[2] = max(v[2], min(0.14, 0.06 + far * 0.25) * math.sin(math.pi * w))
        out[f] = v
    return out


class Part:
    def __init__(self, motion, seconds):
        self.m, self.seconds, self.loop = motion, seconds, motion.loop
        hit = motion.info.get("hit")
        self.hits = list(getattr(motion, "hits", ())) or ([hit] if hit else [])  # a combo has several
        self.flow = motion.info.get("travel", 0) / seconds  # leg lengths per second

    def when(self, t):
        return t % 1.0 if self.loop else min(max(t, 0), 1)


class Blend:
    """parts(t) gives the motions that act at moment t as (part, its time, its share); shares add up to 1."""
    loop, hits, lead = False, (), None

    def at(self, t):
        parts = self.parts(t)
        pose = parts[0][0].m.at(parts[0][1])
        for part, when, share in parts[1:]:
            pose = mix(pose, part.m.at(when), share)
        return pose

    def face_at(self, t, count):
        parts = self.parts(t)
        out = parts[0][0].m.face_at(parts[0][1], 0)
        for part, when, share in parts[1:]:
            out = [a + (b - a) * share for a, b in zip(out, part.m.face_at(when, 0))]
        return out

    def flow(self, t):
        parts = self.parts(t)
        out = parts[0][0].flow
        for part, _, share in parts[1:]:
            out += (part.flow - out) * share
        return out


class Passage(Blend):
    kind = "passage"

    def __init__(self, spec, get):
        self.a, self.b = get(spec["from"]), get(spec["to"])
        self.start = spec.get("fromAt", 0 if self.a.loop else 1)
        self.end = spec.get("toAt", 0)
        self.seconds = (spec.get("seconds") or 0.25) / spec.get("speed", 1)
        self.info = {"seconds": self.seconds, "frames": 4}
        self.lead = self.a if self.a.loop else None

    def parts(self, t):
        # Both go on moving while one fades into the other, so nothing stops dead in between.
        return [(self.a, self.a.when(self.start + t * self.seconds / self.a.seconds), 1),
                (self.b, self.b.when(self.end - (1 - t) * self.seconds / self.b.seconds), smooth(t))]

    def before(self, seconds):
        return self.a.m.at(self.a.when(self.start - seconds / self.a.seconds))


class Chain(Blend):
    kind = "chain"

    def __init__(self, spec, get):
        self.links = []
        t = 0
        parts = [get(n) for n in spec["chain"]]
        for i, p in enumerate(parts):
            fade = 0 if not i else min(0.22, p.seconds * p.hits[0] * 0.6) if p.hits else 0.15
            self.links.append((t, fade, p))
            # After a hit only a little follow-through stays; the next wind-up grows out of it.
            t += p.seconds if i == len(parts) - 1 or not p.hits else p.seconds * p.hits[-1] + min(0.16, p.seconds * (1 - p.hits[-1]) * 0.5)
        self.total = t
        self.hits = [(at + h * p.seconds) / t for at, _, p in self.links for h in p.hits]
        self.info = {"seconds": t, "frames": min(24, max(6, round(t * 13)))}

    def parts(self, t):
        s = t * self.total
        i = max(k for k, (at, _, _) in enumerate(self.links) if at <= s + 1e-9)
        at, fade, p = self.links[i]
        now = p.when((s - at) / p.seconds) if s < self.total - 1e-9 or not p.loop else 1
        if i and s < at + fade:
            prev_at, _, prev = self.links[i - 1]
            return [(prev, prev.when((s - prev_at) / prev.seconds), 1), (p, now, smooth((s - at) / fade))]
        return [(p, now, 1)]


class Layers(Blend):
    kind = "layers"

    def __init__(self, spec, get):
        self.legs, self.up = get(spec["legs"]), get(spec["upper"])
        a, b = self.legs, self.up
        self.loop = a.loop and b.loop
        self.rounds = max(1, round(b.seconds / a.seconds)) if a.loop else 1
        self.up_rounds = max(1, round(a.seconds / b.seconds)) if self.loop else 1
        # Both give way a little, so that the steps come out even.
        seconds = a.seconds * self.rounds if self.loop else math.sqrt(a.seconds * self.rounds * b.seconds)
        self.hits = [] if self.loop else b.hits
        self.info = {"seconds": seconds, "frames": min(24, max(a.m.info["frames"] * self.rounds, b.m.info["frames"])),
                     "travel": a.m.info.get("travel", 0) * self.rounds}
        self.seconds = seconds
        self.lead = a if a.loop else None

    def share(self, t):
        return 1 if self.loop else smooth(min(t / 0.18, (1 - t) / 0.22))

    def at(self, t):
        a, b, w = self.legs.m.at(self.legs.when(t * self.rounds)), self.up.m.at(self.up.when(t * self.up_rounds)), self.share(t)
        out = {**a, **{f: v for f, v in mix(a, b, w, UPPER).items() if f in UPPER}}
        lean = a["chest"]
        chest = [b["chest"][0] * 0.7 + lean[0] * 0.8, b["chest"][1], b["chest"][2]]
        out["chest"] = [x + (y - x) * w for x, y in zip(lean, chest)]
        out["head"] = [x + (y - x) * w for x, y in zip(a["head"], b["head"])]
        out["hips"] = [x + y * k * w for x, y, k in zip(a["hips"], b["hips"], (0, 0.4, 0))]
        if "reach" in b:
            out["reach"] = b["reach"]
        return out

    def face_at(self, t, count):
        w = self.share(t)
        return [x + (y - x) * w for x, y in zip(self.legs.m.face_at(self.legs.when(t * self.rounds), 0), self.up.m.face_at(self.up.when(t * self.up_rounds), 0))]

    def flow(self, t):
        return self.legs.flow

    def before(self, seconds):
        return self.legs.m.at(self.legs.when(-seconds * self.rounds / self.seconds))


def make(spec, get):
    """The blended motion a clip asks for, or None. get(name) gives a Part."""
    if spec.get("from") or spec.get("to"):
        return Passage(spec, get)
    if spec.get("chain"):
        return Chain(spec, get)
    if spec.get("legs") or spec.get("upper"):
        return Layers(spec, get)
    return None
