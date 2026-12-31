"""Pictures as numpy arrays (rows from the bottom, premultiplied RGBA): sky, brush look, glows. No Blender objects."""
import math

import bpy
import numpy as np


def linear(c):
    c = np.asarray([int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)] if isinstance(c, str) else c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def screen(c):
    c = np.clip(c, 0, None)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4, where=c > 0, out=np.zeros_like(c)) - 0.055)


def hexed(c):
    return np.asarray([int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


def blur(a, sigma):
    """Soft picture. Large radii work on a smaller copy, which looks the same and is quick."""
    if sigma < 0.3:
        return a
    if sigma > 6:
        k = int(sigma // 3)
        h, w = a.shape[:2]
        ph, pw = -h % k, -w % k
        p = np.pad(a, ((0, ph), (0, pw)) + ((0, 0),) * (a.ndim - 2), "edge")
        small = p.reshape(p.shape[0] // k, k, p.shape[1] // k, k, *a.shape[2:]).mean((1, 3))
        return enlarge(blur(small, sigma / k), k)[:h, :w]
    r = max(1, int(math.ceil(sigma * 2.5)))
    g = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    g = (g / g.sum()).astype(np.float32)
    for axis in (0, 1):
        p = np.pad(a, [(r, r) if i == axis else (0, 0) for i in range(a.ndim)], "edge")
        n = a.shape[axis]
        out = np.zeros_like(a)
        for i, w in enumerate(g):
            out += w * (p[i:i + n] if axis == 0 else p[:, i:i + n])
        a = out
    return a


def enlarge(a, k):
    for axis in (0, 1):
        n = a.shape[axis]
        x = np.clip((np.arange(n * k) + 0.5) / k - 0.5, 0, n - 1)
        i = np.minimum(x.astype(int), max(0, n - 2))
        f = (x - i).astype(np.float32).reshape([-1 if j == axis else 1 for j in range(a.ndim)])
        a = np.take(a, i, axis) * (1 - f) + np.take(a, np.minimum(i + 1, n - 1), axis) * f
    return a


def noise(x, y, seed=0, octaves=4):
    """Smooth random hills between 0 and 1."""
    rng = np.random.default_rng(seed)
    out, total, amp = np.zeros(np.broadcast(x, y).shape, np.float32), 0, 1.0
    for _ in range(octaves):
        grid = rng.random((256, 256), np.float32)
        xi, yi = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        fx, fy = (x - xi).astype(np.float32), (y - yi).astype(np.float32)
        fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        g = lambda a, b: grid[a & 255, b & 255]
        out += amp * ((g(xi, yi) * (1 - fx) + g(xi + 1, yi) * fx) * (1 - fy) + (g(xi, yi + 1) * (1 - fx) + g(xi + 1, yi + 1) * fx) * fy)
        total += amp
        amp *= 0.5
        x, y = x * 2.03 + 17.1, y * 2.03 + 9.7
    return out / total


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def brushed(a, radius, amount=1.0):
    """Paint: every point takes the color of the calmest patch next to it, so flats melt together and edges stay crisp."""
    if radius < 0.6 or amount <= 0:
        return a
    s = radius * 0.55
    edge = int(radius + 2)
    a = np.pad(a, ((edge, edge), (edge, edge), (0, 0)), "edge")
    mean = blur(a, s)
    light = a[..., :3].sum(-1) + a[..., 3]
    var = np.clip(blur(light * light, s) - blur(light, s) ** 2, 0, None)
    out, total = np.zeros_like(a), np.zeros(a.shape[:2], np.float32)
    for k in range(8):
        dx, dy = round(math.cos(k * math.pi / 4) * radius), round(math.sin(k * math.pi / 4) * radius)
        w = 1 / (1e-4 + np.roll(var, (dy, dx), (0, 1))) ** 2.5
        out += np.roll(mean, (dy, dx), (0, 1)) * w[..., None]
        total += w
    return (a + (out / total[..., None] - a) * amount)[edge:-edge, edge:-edge]


def strokes(shape, seed, scale):
    """Uneven paint: long flat dabs, a little lighter or darker."""
    h, w = shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    # Dabs lean two ways; where one way fades, the other takes over.
    lean = step(0.4, 0.6, noise(x / (300 * scale), y / (300 * scale), seed, 2))
    wave = (noise(x / (120 * scale), y / (120 * scale), seed + 3, 2) - 0.5) * 40 * scale
    dabs = [noise((x * c + y * s) / (60 * scale), (y * c - x * s + wave) / (11 * scale), seed + i, 3) for i, (c, s) in enumerate(((0.97, 0.26), (0.9, -0.44)))]
    return dabs[0] * (1 - lean) + dabs[1] * lean - 0.5


def over(top, below):
    return top + below * (1 - top[..., 3:4])


def save(a, path):
    """Premultiplied to straight alpha, as PNG expects."""
    a = np.clip(a, 0, 1)
    if a.shape[2] == 3:
        a = np.dstack([a, np.ones(a.shape[:2], np.float32)])
    else:
        a = np.dstack([np.clip(a[..., :3] / np.maximum(a[..., 3:4], 1e-4), 0, 1), a[..., 3]])
    img = bpy.data.images.new("out", a.shape[1], a.shape[0], alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(a.astype(np.float32).ravel())
    img.filepath_raw, img.file_format = path, "PNG"
    img.save()
    bpy.data.images.remove(img)


def load(path):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "CHANNEL_PACKED"
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(img.size[1], img.size[0], 4)
    bpy.data.images.remove(img)
    a[..., :3] *= a[..., 3:4]
    return a


def toward(turn, high):
    """Direction in the sky: turn 0 = straight ahead (north), 90 = right (east); high in degrees."""
    a, e = math.radians(turn), math.radians(high)
    return np.array([math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)], np.float32)


def sky(rays, mood, seed, scale):
    """rays: view direction of every pixel. mood: entry of scene_moods.MOODS with the scene's changes."""
    z = rays[..., 2]
    high = np.degrees(np.arcsin(np.clip(z, -1, 1)))
    stops = mood["sky"]
    at = [s[0] for s in stops]
    cols = np.array([hexed(s[1]) for s in stops])
    out = np.stack([np.interp(high, at, cols[:, i]) for i in range(3)], -1).astype(np.float32)
    body = mood.get("body")
    if mood.get("stars"):
        rng = np.random.default_rng(seed + 5)
        h, w = z.shape
        spark = np.zeros((h, w), np.float32)
        n = int(520 * mood["stars"])
        ys, xs = rng.integers(2, h - 2, n), rng.integers(2, w - 2, n)
        for x, y, b in zip(xs, ys, rng.random(n) ** 3):
            r = 1 if b < 0.45 else 2
            spark[y - r + 1:y + r, x - r + 1:x + r] = 0.3 + 0.7 * b
        spark = blur(spark, 0.75 * scale) * 1.5 + blur(spark, 3.2 * scale) * 1.2
        out += (spark * step(4, 22, high))[..., None] * np.array([0.92, 0.95, 1.0], np.float32)
    lit = None
    if body:
        d = toward(body["turn"], body["high"])
        c = np.clip(rays @ d, -1, 1)
        off = np.degrees(np.arccos(c))
        col, r = hexed(body["color"]), body["size"]
        halo = np.exp(-off / (r * 2.2)) * 0.5 + np.exp(-off / (r * 8)) * 0.3
        out += (halo * body.get("glow", 1))[..., None] * col
        disc = step(r * 1.04, r * 0.96, off)
        if body.get("crescent"):
            side = np.cross(d, [0, 0, 1])
            side /= np.linalg.norm(side)
            d2 = d + (side * 0.62 + np.cross(side, d) * 0.3) * math.radians(r)
            disc = disc * step(r * 0.86, r * 0.95, np.degrees(np.arccos(np.clip(rays @ (d2 / np.linalg.norm(d2)), -1, 1))))
        out = out * (1 - disc[..., None]) + col * disc[..., None]
        lit = d
    cover = mood.get("clouds", 0)
    if cover > 0:
        k = 1 / np.maximum(z + 0.16, 0.05)
        x, y = rays[..., 0] * k * 1.5, rays[..., 1] * k * 2.6
        puff = noise(x, y, seed + 9, 5)
        lo = 0.72 - 0.4 * cover
        dens = step(lo, lo + 0.1, puff) * step(0.5, 9, high)
        towards = (lit[0] * 0.13, lit[1] * 0.2) if lit is not None else (0, 0.2)
        shade = np.clip((puff - noise(x + towards[0], y + towards[1], seed + 9, 5)) * 5 + 0.5, 0, 1)
        a, b = hexed(mood["cloud"][0]), hexed(mood["cloud"][1])
        col = a + (b - a) * shade[..., None]
        out = out * (1 - dens[..., None] * 0.9) + col * dens[..., None] * 0.9
    return np.dstack([np.clip(out, 0, 1), np.ones(z.shape, np.float32)])


# --- Weather ----------------------------------------------------------------------------------

# kind: how many per picture, speed (pictures high per second), slant (shift to the side for one picture height), sizes of 2 depths
WEATHER = {
    "rain": [(260, 2.6, 0.16, 1.0, 34, 0.34), (110, 3.6, 0.16, 1.6, 62, 0.4)],
    "snow": [(240, 0.10, 0.10, 2.0, 0, 0.8), (90, 0.17, 0.16, 4.2, 0, 0.9)],
    "leaves": [(26, 0.22, -0.5, 6.0, 0, 0.95)],
    "dust": [(90, -0.02, 0.06, 1.8, 0, 0.5)],
    "fireflies": [(16, -0.03, 0.05, 3.2, 0, 1.0), (14, -0.022, -0.06, 2.6, 0, 1.0)],
}
SHADES = {"rain": ["#c9dcf2"], "snow": ["#ffffff"], "leaves": ["#c8792e", "#d9a03c", "#a8512c", "#8d9a45"], "dust": ["#fff0c4"], "fireflies": ["#e8ff9a"]}


def weather(kind, w, h, seed):
    """Pictures that repeat when shifted by their drift. One for every depth: (picture, shift [right, down], seconds for one shift)."""
    out = []
    k = h / 1080
    for d, (count, speed, slant, size, long, strong) in enumerate(WEATHER[kind]):
        rng = np.random.default_rng(seed * 10 + d)
        dx, dy = int(round(abs(slant) * h)) * (1 if slant * speed > 0 else -1), h if speed > 0 else -h
        wide, high = w + abs(dx), 2 * h
        a = np.zeros((high, wide, 4), np.float32)
        colors = [hexed(c) for c in SHADES[kind]]
        px, py = rng.uniform(-2 * abs(dx), wide + 2 * abs(dx), count * 2), rng.uniform(0, h, count * 2)
        for i in range(count * 2):
            c, s, turn = colors[i % len(colors)], size * k * rng.uniform(0.7, 1.35), rng.uniform(0, math.pi)
            light = strong * rng.uniform(0.5, 1)
            for rep in range(-1, 3):  # the same again one shift further
                x, y = px[i] + rep * dx * (1 if dy > 0 else -1), py[i] + rep * h
                r = int(max(s * 4, long * k * 0.6) + 2) if kind != "fireflies" else int(s * 9)
                x0, x1, y0, y1 = max(0, int(x) - r), min(wide, int(x) + r), max(0, int(y) - r), min(high, int(y) + r)
                if x1 <= x0 or y1 <= y0:
                    continue
                gy, gx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
                gx, gy = gx - x, gy - y
                if long:
                    n = math.hypot(dx, dy)
                    along, across = (gx * dx + gy * dy) / n, (gx * dy - gy * dx) / n
                    m = np.exp(-(across / (0.6 * s)) ** 2) * step(long * k / 2, long * k * 0.1, np.abs(along))
                elif kind == "leaves":
                    u, v = gx * math.cos(turn) + gy * math.sin(turn), gy * math.cos(turn) - gx * math.sin(turn)
                    m = step(1.15, 0.9, np.hypot(u / (1.7 * s), v / (0.75 * s)))
                elif kind == "fireflies":
                    q = np.hypot(gx, gy)
                    m = np.clip(np.exp(-(q / s) ** 2) + 0.4 * np.exp(-(q / (s * 3.6)) ** 1.6), 0, 1)
                else:
                    m = np.exp(-(np.hypot(gx, gy) / s) ** 2.4)
                m = (m * light)[..., None]
                at = a[y0:y1, x0:x1]
                at[:] = np.concatenate([c * m, m], -1) + at * (1 - m)
        out.append((a[::-1], (dx, dy), 1 / abs(speed)))
    return out
