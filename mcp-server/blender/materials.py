"""What clothes, armor and hides are made of: surface texture, shine, patterns and wear.

Everything is stored on the points of the mesh. "tint" holds the finished color, "surf" (metal,
gloss, tightness of the shine) and "surf2" (soft edge light, glow) steer the light in stylize().
"""
import numpy as np

# metal, gloss, tight, sheen, glow
MATERIALS = {
    "cloth": (0, 0, 0, 0, 0),
    "linen": (0, 0, 0, 0, 0),
    "wool": (0, 0, 0, 0.35, 0),
    "silk": (0, 0.5, 0.08, 0.15, 0),
    "velvet": (0, 0, 0, 1.6, 0),
    "leather": (0, 0.3, 0.25, 0, 0),
    "fur": (0, 0, 0, 0.6, 0),
    "steel": (1, 0.9, 0.7, 0, 0),
    "chain": (0.55, 0.4, 0.3, 0, 0),
    "scales": (0.15, 0.45, 0.35, 0, 0),
    "wood": (0, 0.1, 0.1, 0, 0),
    "bone": (0, 0.2, 0.2, 0, 0),
    "stone": (0, 0, 0, 0, 0),
    "crystal": (0.75, 1, 0.8, 0.6, 0),
    "glow": (0, 0, 0, 0, 1),
    "plastic": (0, 0.6, 0.35, 0, 0),
    "glass": (0.55, 1, 0.85, 0.3, 0),
}
PATTERNS = ("stripes", "vertical-stripes", "checks", "plaid", "diamonds", "dots", "zigzag", "camo")
DEFAULTS = {
    "chestplate": "steel", "greaves": "steel", "gauntlets": "steel", "helmet": "steel", "pauldrons": "steel", "crown": "steel", "necklace": "steel",
    "chainmail": "chain", "leather-armor": "leather", "boots": "leather", "shoes": "leather", "gloves": "leather", "belt": "leather",
    "bracers": "leather", "bandolier": "leather", "quiver": "leather", "backpack": "leather",
}
FIXED = {  # small parts that are always made of the same thing
    "Dark": "cloth", "Plume": "cloth", "HelmetHorn": "bone", "HelmetWing": "cloth", "Arrow": "cloth", "FurCollar": "fur", "Bedroll": "wool",
    "Buckle": "steel", "Clasp": "steel", "Spike": "steel", "Jewel": "crystal", "Pendant": "crystal",
}
HEMS = ("TunicSkirt", "RobeSkirt", "Skirt", "Cape", "Apron", "Loin", "ScarfEnd", "Tunic", "Shirt")
fine = False  # True: detail.py draws the texture for every pixel, so the points only carry the plain color
coarse = False  # True: low poly, so lines finer than a triangle are left out
DETAILED = ("linen", "wool", "fur", "chain", "scales", "wood", "stone")


def noise(p, size, seed=0):
    """Smooth random values from 0 to 1 that stay the same at the same place."""
    q = np.asarray(p, np.float64) / size + 100 + seed * 17.3
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = np.zeros(len(q))
    for c in range(8):
        o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1])
        n = (i + o) @ np.array([73856093, 19349663, 83492791])
        n = (n ^ (n >> 13)) * 1274126177 & 0x7FFFFFFF
        out += (n % 10007) / 10006 * np.prod(np.where(o, f, 1 - f), axis=1)
    return out


def mix(a, b, k):
    k = np.clip(k, 0, 1)[:, None]
    return a * (1 - k) + np.asarray(b, np.float32) * k


class Cloth:
    """The settings of one garment while its parts are being built."""
    coat = "hide"  # texture of a creature without a chosen material

    def __init__(self, o, color, accent):
        self.type = o.get("type")
        self.color, self.accent = color, accent
        own = "fur" if self.type == "pauldrons" and o.get("style") == "fur" else DEFAULTS.get(self.type, "cloth")
        self.material = o.get("material") or own
        self.chosen = bool(o.get("material")) or own == "fur"
        self.trim = o.get("accentMaterial")
        p = o.get("pattern")
        self.pattern = {"type": p} if isinstance(p, str) else p
        self.wear = o.get("wear", 0)

    def of(self, name, color):
        if color == self.accent and self.trim:
            return self.trim
        return FIXED.get(name, self.material)

    def patterned(self, name, color):
        return bool(self.pattern) and name not in FIXED and color != self.accent

    def detailed(self, name, color):
        return self.patterned(name, color) or self.wear > 0 or (self.chosen and self.of(name, color) in DETAILED)


def across(co, nor, arms, at=None):
    """Coordinates over the cloth: u around, v up. Sleeves follow the arm.

    at: the places that decide which way the cloth runs (one for a whole face, so that it never tears inside).
    """
    at = co if at is None else at
    u = np.where(np.abs(nor[:, 1]) >= np.abs(nor[:, 0]), co[:, 0], co[:, 1])
    v = co[:, 2].copy()
    for a, b in arms:
        a, b = np.array(a), np.array(b)
        d = (b - a) / np.linalg.norm(b - a)
        w = (co - a) @ d
        t = (at - a) @ d
        near = (t > 0.02) & (np.linalg.norm(at - a - t[:, None] * d, axis=1) < 0.085) & (np.sign(at[:, 0]) == np.sign(b[0])) & (np.abs(at[:, 0]) > abs(a[0]))
        u = np.where(near, np.where(np.abs(nor[:, 1]) > 0.7, (co - a) @ np.array([d[2], 0, -d[0]]), co[:, 1]), u)
        v = np.where(near, a[2] - w, v)
    return u, v


def pattern(kind, u, v, co, size):
    """How strongly the second color shows, 0 to 1."""
    s = 0.066 * size
    band = lambda x, share=0.5: (np.abs((x / s) % 1 - 0.5) < share / 2).astype(float)
    if kind == "stripes":
        return band(v)
    if kind == "vertical-stripes":
        return band(u)
    if kind == "checks":
        return np.abs(band(u / 1.4) - band(v / 1.4))
    if kind == "plaid":
        return np.clip(0.5 * band(u / 1.3, 0.45) + 0.5 * band(v / 1.3, 0.45), 0, 1)
    if kind == "diamonds":
        return (np.abs((u / s / 1.3) % 1 - 0.5) + np.abs((v / s / 1.8) % 1 - 0.5) < 0.42).astype(float)
    if kind == "dots":
        row = np.floor(v / s)
        return (np.hypot((u / s + row % 2 * 0.5) % 1 - 0.5, (v / s) % 1 - 0.5) < 0.3).astype(float)
    if kind == "zigzag":
        return band(v + s * 0.8 * np.abs((u / s / 1.2) % 1 - 0.5), 0.45)
    if kind == "camo":
        return (noise(co, s * 1.1, 3) > 0.54).astype(float)
    raise ValueError(f"Unknown pattern {kind}. Use one of: {', '.join(PATTERNS)}")


def texture(kind, u, v, co):
    """Brightness of the bare material."""
    one = np.ones(len(co))
    if fine:
        return one
    if kind == "linen":
        return 1 + 0.2 * (noise(co * [1, 1, 5], 0.03, 1) - 0.5) + 0.2 * (noise(co * [5, 5, 1], 0.03, 2) - 0.5)
    if kind == "wool":
        return 1 + 0.15 * np.sin(v * 330 + np.abs((u / 0.026) % 1 - 0.5) * 7)
    if kind == "velvet":
        return one * 0.72
    if kind == "leather":
        return 1 + 0.3 * (noise(co, 0.045, 4) - 0.5)
    if kind == "fur":
        return 0.98 + 0.75 * (noise(np.stack([u * 3.4, co[:, 1] * 0.6, v * 0.9], 1), 0.045, 5) - 0.5)
    if kind == "steel":
        return 1 + 0.12 * (noise(co, 0.06, 6) - 0.5)
    if kind == "chain":
        return np.where(np.sin(v * 420) * np.sin(u * 420) > 0.2, 1.2, 0.72)
    if kind == "scales":
        s = 0.046
        w = v / s
        row = np.floor(w)
        x = (u / s + row % 2 * 0.5) % 1 - 0.5
        deep = w - row - 0.55 * (2 * x) ** 2 * 0.8  # round lower edge of each plate
        return np.where(deep < 0.08, 0.42, 0.8 + 0.42 * np.clip(1 - deep, 0, 1))
    if kind == "wood":
        return 1 + 0.6 * (noise(np.stack([u * 4, co[:, 1], v * 0.5], 1), 0.04, 7) - 0.5)
    if kind == "bone":
        return 1 + 0.16 * (noise(co, 0.03, 8) - 0.5)
    if kind == "stone":
        n = noise(co, 0.05, 9)
        return np.where(np.abs(noise(co, 0.085, 10) - 0.5) < 0.025, 0.55, 0.85 + 0.35 * n)
    return one


def tatter(name, cloth, low, high):
    """Cut test that leaves a ragged hem, or nothing for a whole one."""
    if not cloth or cloth.wear < 0.45 or name not in HEMS or cloth.material in ("steel", "chain", "wood", "stone"):
        return None
    deep = min(0.09, (high - low) * 0.45) * (cloth.wear - 0.25) / 0.75

    def gone(c):  # face centers -> removed
        n = 0.65 * noise(np.stack([c[:, 0], c[:, 1], c[:, 2] * 0.15], 1), 0.026, 11) + 0.35 * noise(c * [1, 1, 0.15], 0.07, 12)
        return c[:, 2] < low + deep * np.clip(n * 2.2 - 0.6, 0, 1.3)
    return gone


def finish(name, color, cloth, rgb, co, nor, bend, arms, masks, linear, printed=None):
    """Colors the points of one part and says how they take the light.

    printed: 0 or 1 gives only the first or the second color of a pattern, instead of drawing it.
    """
    n = len(co)
    surf, surf2 = np.zeros((n, 3), np.float32), np.zeros((n, 3), np.float32)
    kind = detail.kind_of(name, color, cloth)
    surf2[:, 2] = detail.KINDS.index(kind)  # taken out again by detail.lay()
    if not cloth:
        for m, c in masks:
            rgb[m] = linear(c)[:3]
        return rgb, surf, surf2
    kind = cloth.of(name, color)
    u, v = across(co, nor, arms)
    if cloth.patterned(name, color):
        p = cloth.pattern
        rgb = mix(rgb, linear(p.get("color") or cloth.accent)[:3], pattern(p["type"], u, v, co, p.get("size", 1)) if printed is None else np.full(n, float(printed)))
    kinds = [(np.ones(n, bool), kind)]
    for m, c in masks:
        rgb[m] = linear(c)[:3]
        if c == cloth.accent and cloth.trim:
            kinds.append((m, cloth.trim))
    light = np.ones(n)
    for m, k in kinds:
        metal, gloss, tight, sheen, glow = MATERIALS[k]
        surf[m], surf2[m] = (metal, gloss, tight), (sheen, glow, detail.KINDS.index(cloth.coat if cloth.type == "hide" and not cloth.chosen else k))
        if cloth.chosen or k == cloth.trim or k in ("leather", "steel"):
            light[m] = texture(k, u, v, co)[m]
    rgb = rgb * light[:, None]
    if cloth.wear:
        w = cloth.wear
        spots = noise(co, 0.05, 13) * 0.6 + noise(co, 0.02, 14) * 0.4
        hard = surf[:, 0] > 0.3
        amount = np.clip((spots - (0.78 - 0.42 * w)) * 7, 0, 1)
        rust = mix(rgb, linear("#7a4424")[:3], amount * 0.85)
        stain = mix(rgb, rgb * 0.5 + np.array(linear("#4a3a28")[:3]) * 0.3, amount * 0.7)
        rgb = np.where(hard[:, None], rust, stain)
        surf *= (1 - amount * 0.85 - 0.15 * w)[:, None]
        rgb = mix(rgb, np.minimum(rgb * 1.9 + 0.05, 1), np.clip((bend - 1.07) * 11, 0, 1) * w * 0.7)  # rubbed edges
        rgb = mix(rgb, linear("#4a3a28")[:3], np.clip(1 - co[:, 2] / 0.22, 0, 1) * w * 0.65 * (0.5 + spots))  # mud
    return np.clip(rgb, 0, 1).astype(np.float32), surf, surf2


def ruffle(kind, co, nor):
    """Fur is not smooth: tufts stand out from the surface."""
    if kind != "fur":
        return None
    n = noise(co * [1, 1, 0.55], 0.021, 15)
    return co + nor * (0.016 * np.clip(n * 1.8 - 0.5, 0, 1))[:, None] - np.array([0, 0, 0.006]) * n[:, None]


import detail  # noqa: E402  (needs the lists above)
