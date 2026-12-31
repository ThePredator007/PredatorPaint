"""Measures a picture of a character and compares it with a rendered one.

As a script (-- job.json) it studies a picture: cuts the figure out, marks heights, lists colors.
render_sprites.py calls compare() when a job has a "reference". Arrays here have the top row first.
"""
import json
import os
import sys

import bpy
import numpy as np

GREY = np.array([0.47, 0.5, 0.53], np.float32)
DIGITS = {c: [int(b) for b in bits] for c, bits in {
    "0": "111101101101111", "1": "010110010010111", "2": "111001111100111", "3": "111001111001111", "4": "101101111001001",
    "5": "111100111001111", "6": "111100111101111", "7": "111001010010010", "8": "111101111101111", "9": "111101111001111",
}.items()}


# --- Colors ---------------------------------------------------------------------------------------

def to_lin(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)


def lab(rgb):
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    t = to_lin(rgb) @ m.T / np.array([0.9505, 1.0, 1.089])
    f = np.where(t > 0.008856, np.cbrt(t), 7.787 * t + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def far(a, b):
    """Color distance that forgives different lighting: lightness counts less than hue."""
    d = np.asarray(a) - np.asarray(b)
    return np.sqrt((d[..., 0] * 0.6) ** 2 + d[..., 1] ** 2 + d[..., 2] ** 2)


def hexed(c):
    return "#" + "".join(f"{int(round(float(v) * 255)):02x}" for v in np.clip(c, 0, 1)[:3])


LIT = np.array([1.66, 1.57, 1.4])  # how much brighter the lights make a cloth color than it is written in a design


def paint(c):
    """The color to write in a design so that the lit character shows this one."""
    return hexed(to_srgb(to_lin(np.asarray(c)[:3]) / LIT))


def palette(rgb, height, k=14, merge=9):
    """Main colors: [(rgb, share, from, to)], heights 0 = top, 1 = bottom of the figure."""
    if len(rgb) > 20000:
        pick = np.linspace(0, len(rgb) - 1, 20000).astype(int)
        rgb, height = rgb[pick], height[pick]
    L = lab(rgb)
    mid = [L[np.argmin(np.linalg.norm(L - np.median(L, 0), axis=1))]]
    for _ in range(k - 1):  # far apart to start with, but not single odd pixels
        d = np.min([np.linalg.norm(L - m, axis=1) for m in mid], 0)
        mid.append(L[np.argsort(d)[int(len(d) * 0.985)]])
    mid = np.array(mid)
    for _ in range(12):
        near = np.argmin(((L[:, None] - mid[None]) ** 2).sum(-1), 1)
        mid = np.array([L[near == i].mean(0) if (near == i).any() else mid[i] for i in range(len(mid))])
    groups = [near == i for i in range(len(mid)) if (near == i).any()]
    while len(groups) > 1:
        c = np.array([np.median(L[g], 0) for g in groups])
        d = far(c[:, None] * [1.3, 1, 1], c[None] * [1.3, 1, 1]) + np.eye(len(c)) * 1e6
        i, j = np.unravel_index(np.argmin(d), d.shape)
        if d[i, j] > merge:
            break
        groups[i] = groups[i] | groups[j]
        groups.pop(j)
    out = []
    for g in groups:
        lo, hi = np.percentile(height[g], (8, 92))
        out.append((np.median(rgb[g], 0), g.mean(), float(lo), float(hi)))
    return sorted(out, key=lambda x: -x[1])


# --- Cutting the figure out -------------------------------------------------------------------------

def load(path, box=None, limit=640):
    img = bpy.data.images.load(path)
    w, h = img.size
    if not w or not h:
        raise ValueError(f"{path} is not a picture that can be read. Use PNG, JPG or WebP.")
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "STRAIGHT"
    buf = np.empty(w * h * img.channels, np.float32)
    img.pixels.foreach_get(buf)
    px = buf.reshape(h, w, img.channels)[::-1]
    if img.channels == 1:
        px = np.repeat(px, 3, 2)
    if px.shape[2] < 4:
        px = np.concatenate([px[..., :3], np.ones((h, w, 1), np.float32)], 2)
    if box:
        x0, y0, x1, y1 = box
        px = px[int(y0 * h):max(int(y0 * h) + 2, int(np.ceil(y1 * h))), int(x0 * w):max(int(x0 * w) + 2, int(np.ceil(x1 * w)))]
    return shrink(px, limit)


def resize(px, h, w):
    """Box average when shrinking, nearest when growing."""
    H, W = px.shape[:2]
    if h >= H or w >= W:
        return px[(np.arange(h) * H / h).astype(int)][:, (np.arange(w) * W / w).astype(int)]
    ys, xs = np.linspace(0, H, h + 1).astype(int), np.linspace(0, W, w + 1).astype(int)
    a = np.add.reduceat(np.add.reduceat(px.astype(np.float64), ys[:-1], 0), xs[:-1], 1)
    n = np.maximum(np.diff(ys), 1)[:, None] * np.maximum(np.diff(xs), 1)[None]
    return (a / (n[..., None] if px.ndim == 3 else n)).astype(np.float32)


def shrink(px, limit):
    k = limit / max(px.shape[:2])
    return resize(px, max(1, round(px.shape[0] * k)), max(1, round(px.shape[1] * k))) if k < 1 else px


def spread(seed, allowed):
    """All allowed cells connected with the seed."""
    cur = seed & allowed
    while True:
        old = cur.sum()
        for axis in (0, 1):
            for flip in (False, True):
                a, b = (np.flip(cur, axis), np.flip(allowed, axis)) if flip else (cur, allowed)
                a, b = (a.T, b.T) if axis == 0 else (a, b)
                n = b.shape[1]
                at = np.arange(n)[None]
                wall = np.maximum.accumulate(np.where(~b, at, -1), 1)  # last wall and last filled cell on the way
                fill = np.maximum.accumulate(np.where(a, at, -1), 1)
                r = b & (fill > wall)
                r = r.T if axis == 0 else r
                cur = np.flip(r, axis) if flip else r
        if cur.sum() == old:
            return cur


def pieces(mask, least=0.12):
    """Connected parts from left to right, without small scraps."""
    rest, out = mask.copy(), []
    for _ in range(400):
        if not rest.any():
            break
        seed = np.zeros_like(rest)
        seed.flat[np.argmax(rest)] = True
        p = spread(seed, rest)
        out.append(p)
        rest &= ~p
    big = max((p.sum() for p in out), default=0)
    return [p for p in out if p.sum() >= big * least], big


def grow(m, n=1):
    for _ in range(n):
        p = np.pad(m, 1)
        m = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return m


def cutout(px):
    """(mask of all figures, note)."""
    if (px[..., 3] < 0.5).mean() > 0.03:
        return px[..., 3] > 0.5, None
    L = lab(px[..., :3])
    m = max(1, min(px.shape[:2]) // 100)
    edge = np.zeros(px.shape[:2], bool)
    edge[:m], edge[:, :m], edge[:, -m:] = True, True, True  # not the bottom: feet and shadows may touch it
    rim = L[edge]
    back = [c for c in (np.median(rim[np.linalg.norm(rim - q, axis=1) < 12], 0) for q in np.percentile(rim, (10, 50, 90), axis=0)) if np.isfinite(c).all()] or [np.median(rim, 0)]
    d = np.min([np.linalg.norm(L - c, axis=-1) for c in back], 0)
    step = np.maximum(np.abs(np.diff(L, axis=0, prepend=L[:1])).sum(-1), np.abs(np.diff(L, axis=1, prepend=L[:, :1])).sum(-1))
    free = (d < 9) | ((d < 32) & (step < 2.2))
    start = edge.copy()
    start[-m:] = True
    figure = ~spread(start & (d < 32), free)
    figure = ~grow(~figure)  # drops the blended rim and thin noise
    share = figure.mean()
    note = None
    if share < 0.03 or share > 0.8 or (free & edge).sum() < edge.sum() * 0.5:
        note = "The background is not plain, so the figure could not be cut out well. Heights and colors below include background: use a picture with a plain or transparent background, or box to crop closely."
    return figure, note


def bounds(mask):
    ys, xs = np.nonzero(mask.sum(1) > 0)[0], np.nonzero(mask.sum(0) > 0)[0]
    return xs[0], ys[0], xs[-1] + 1, ys[-1] + 1


def figure(px, index=0):
    """One figure as (rgb, mask) cropped to its own size, plus all boxes and a note."""
    mask, note = cutout(px)
    parts, big = pieces(mask)
    if not big:
        raise ValueError("No figure found: the picture is one plain color.")
    # Parts above or below each other (a hat, a floating weapon) belong together; parts side by side are separate figures.
    groups = []
    for p in sorted(parts, key=lambda p: bounds(p)[0]):
        x0, _, x1, _ = bounds(p)
        for g in groups:
            gx0, _, gx1, _ = bounds(g)
            if min(x1, gx1) - max(x0, gx0) > 0.4 * min(x1 - x0, gx1 - gx0) and min(p.sum(), g.sum()) < 0.35 * max(p.sum(), g.sum()):
                g |= p
                break
        else:
            groups.append(p.copy())
    top = max(g.sum() for g in groups)
    groups = [g for g in groups if g.sum() > top * 0.3]
    if index >= len(groups):
        raise ValueError(f"The picture shows {len(groups)} figure(s); figure {index + 1} does not exist.")
    H, W = mask.shape
    boxes = [[round(float(v), 3) for v in (b[0] / W, b[1] / H, b[2] / W, b[3] / H)] for b in map(bounds, groups)]
    x0, y0, x1, y1 = bounds(groups[index])
    return px[y0:y1, x0:x1, :3], groups[index][y0:y1, x0:x1], boxes, note


# --- Measuring --------------------------------------------------------------------------------------

def core(mask):
    """Width of the part around the middle line for every row, so that arms and weapons held away do not count."""
    h, w = mask.shape
    mid = int(np.median(np.nonzero(mask[int(h * 0.1):int(h * 0.6)])[1])) if mask[int(h * 0.1):int(h * 0.6)].any() else w // 2
    out = np.zeros(h)
    for y in range(h):
        row = mask[y]
        xs = np.nonzero(row)[0]
        if not len(xs):
            continue
        x = xs[np.argmin(np.abs(xs - mid))]
        if abs(x - mid) > w * 0.2:
            continue
        gaps = np.nonzero(~row)[0]
        left, right = gaps[gaps < x], gaps[gaps > x]
        out[y] = (right[0] if len(right) else w) - (left[-1] if len(left) else -1) - 1
    return out / h, mid


def neck(width):
    """Height of the narrowest place under the widest part of the head, or None when nothing narrows."""
    h = len(width)
    s = np.convolve(width, np.ones(max(3, h // 60)) / max(3, h // 60), "same")
    best = None
    for y in range(int(h * 0.1), int(h * 0.5)):
        above, below = s[int(h * 0.03):y].max(), s[y:min(h, y + int(h * 0.15))].max()
        dip = min(above, below) - s[y]
        if s[y] > 0 and dip > 0.12 * min(above, below) and (best is None or dip > best[0]):
            best = (dip, y / h)
    return best and round(best[1], 3)


def digits(pic, text, x, y, color=(1, 1, 1), s=2):
    for ch in str(text):
        for i, on in enumerate(DIGITS.get(ch, ())):
            if on:
                a, b = y + i // 3 * s, x + i % 3 * s
                pic[a:a + s, b:b + s] = color
        x += 4 * s


def panel(rgb, mask, height, low=0.0, high=1.0, ticks=True, wide=None):
    """Figure on grey, scaled so that low..high fills the height, with a line at every 10 %."""
    h, w = mask.shape
    a, b = int(low * h), max(int(low * h) + 2, int(high * h))
    k = height / (b - a)
    W = max(2, round(w * k))
    m = resize(mask[a:b].astype(np.float32), height, W)
    c = resize(np.where(mask[a:b, :, None], rgb[a:b], GREY), height, W)
    pic = c * m[..., None] + GREY * (1 - m[..., None]) if W < w else c
    if wide:
        full = np.tile(GREY, (height, wide, 1))
        x = (wide - W) // 2
        if x >= 0:
            full[:, x:x + W] = pic
        else:
            full[:] = pic[:, -x:-x + wide]
        pic = full
    pic = np.concatenate([np.tile(GREY * 0.55, (height, 30, 1)), pic, np.tile(GREY, (height, 6, 1))], 1).astype(np.float32)
    if ticks:
        step = 0.1 if high - low > 0.5 else 0.05
        for i in range(int(np.ceil(low / step - 1e-6)), int(high / step + 1e-6) + 1):
            y = min(height - 1, int((i * step - low) / (high - low) * height))
            pic[y, 30:] = pic[y, 30:] * 0.65 + 0.35 * np.array([1, 1, 1])
            digits(pic, round(i * step * 100), 3, min(max(0, y - 5), height - 11))
    return pic


def save(pic, path):
    h, w = pic.shape[:2]
    img = bpy.data.images.new("out", w, h, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.concatenate([np.clip(pic, 0, 1), np.ones((h, w, 1), np.float32)], 2)[::-1].astype(np.float32).ravel())
    img.filepath_raw, img.file_format = path, "PNG"
    img.save()


def colors_of(rgb, mask):
    inner = ~grow(~mask, 1) if min(mask.shape) > 90 else mask
    ys = np.nonzero(inner)[0]
    return palette(rgb[inner], ys / mask.shape[0])


def listed(c, share, lo, hi):
    return {"color": hexed(c), "design": paint(c), "share": round(float(share), 3), "from": round(lo, 2), "to": round(hi, 2)}


def study(job):
    px = load(job["imagePath"], job.get("box"), 900)
    rgb, mask, boxes, note = figure(px, job.get("figure", 1) - 1)
    width, _ = core(mask)
    pal = [p for p in colors_of(rgb, mask) if p[1] > 0.012]
    pic = panel(rgb, mask, 640)
    chips = np.tile(GREY * 0.55, (640, 90, 1)).astype(np.float32)
    for i, p in enumerate(pal[:12]):
        chips[8 + i * 52:52 + i * 52, 8:60] = p[0]
        digits(chips, i + 1, 66, 22 + i * 52)
    save(np.concatenate([pic, chips], 1), os.path.join(job["outDir"], "study.png"))
    spots = []
    for x, y in job.get("points") or []:
        a, b = int(y * (px.shape[0] - 1)), int(x * (px.shape[1] - 1))
        c = np.median(px[max(0, a - 2):a + 3, max(0, b - 2):b + 3, :3].reshape(-1, 3), 0)
        spots.append({"at": [x, y], "color": hexed(c), "design": paint(c)})
    h = mask.shape[0]
    return {
        "figures": boxes, "note": note, "aspect": round(mask.shape[1] / h, 3), "neck": neck(width),
        "widths": [round(float(np.median(width[int(h * i / 10):int(h * (i + 1) / 10)])), 3) for i in range(10)],
        "colors": [listed(*p) for p in pal], "points": spots,
    }


def compare(job, frame, out_dir):
    """frame: rendered character, bottom row first, with alpha."""
    r_rgb, r_mask, boxes, note = figure(load(job["imagePath"], job.get("box"), 900), job.get("figure", 1) - 1)
    f = frame[::-1]
    c_mask = f[..., 3] > 0.5
    x0, y0, x1, y1 = bounds(c_mask)
    c_rgb, c_mask = f[y0:y1, x0:x1, :3], c_mask[y0:y1, x0:x1]
    low, high = job.get("zoom") or (0, 1)
    H = 400
    wide = min(560, int(max(m.shape[1] / m.shape[0] for m in (r_mask, c_mask)) * H / (high - low)) + 2)
    # Dark outlines are left out of the colors below. Same height, middle lines on top of each other
    (rw, rm), (cw, cm) = core(r_mask), core(c_mask)
    W = 2 * H
    layers = []
    for mask, mid in ((r_mask, rm), (c_mask, cm)):
        k = H / mask.shape[0]
        m = resize(mask.astype(np.float32), H, max(2, round(mask.shape[1] * k))) > 0.5
        full = np.zeros((H, W), bool)
        x = W // 2 - int(mid * k)
        a, b = max(0, x), min(W, x + m.shape[1])
        full[:, a:b] = m[:, a - x:b - x]
        layers.append(full)
    A, B = layers
    window = slice(int(low * H), max(int(low * H) + 2, int(high * H)))
    fit = (A & B)[window].sum() / max(1, (A | B)[window].sum())
    over = np.tile(GREY * 0.55, (H, W, 1)).astype(np.float32)
    over[A & B], over[A & ~B], over[B & ~A] = (0.8, 0.8, 0.8), (0.9, 0.25, 0.2), (0.25, 0.5, 0.95)
    xs = np.nonzero((A | B)[window].any(0))[0]
    over = over[window][:, max(0, xs[0] - 4):xs[-1] + 5]
    over = resize(over, H, max(2, round(over.shape[1] * H / over.shape[0])))[:, :560]
    save(np.concatenate([panel(r_rgb, r_mask, H, low, high, wide=wide), panel(c_rgb, c_mask, H, low, high, wide=wide), over], 1), os.path.join(out_dir, "compare.png"))

    def cells(rgb, mask):
        ys = np.nonzero(mask)[0] / mask.shape[0]
        keep = (ys >= low) & (ys <= high)
        return rgb[mask][keep], ys[keep]

    (ra, ry), (ca, cy) = cells(r_rgb, r_mask), cells(c_rgb, c_mask)
    rp, cp = (sorted((p for p in palette(a, y) if p[1] > 0.02 and lab(p[0])[0] > 13), key=lambda p: -p[1]) for a, y in ((ra, ry), (ca, cy)))
    cl, rl = lab(ca), lab(ra)
    missing, extra, covered = [], [], 0.0
    for c, share, lo, hi in rp:
        L = lab(c)
        near = far(cl, L) < 12
        here = near & (cy > lo - 0.08) & (cy < hi + 0.08)
        got = min(1.0, here.mean() / share)
        covered += share * got
        if got < 0.5:
            rivals = [p for p in cp if min(hi, p[3]) - max(lo, p[2]) > 0]
            best = min(rivals, key=lambda p: far(lab(p[0]), L)) if rivals else None
            missing.append({**listed(c, share, lo, hi), "have": round(float(here.mean()), 3), "nearest": best and hexed(best[0]), "off": best and round(float(far(lab(best[0]), L)))})
    for c, share, lo, hi in cp:
        if (far(rl, lab(c)) < 12).mean() < share * 0.25:
            extra.append(listed(c, share, lo, hi))
    total = sum(p[1] for p in rp) or 1
    bands = []
    for i in range(10):
        a, b = i / 10, (i + 1) / 10
        if b <= low or a >= high:
            continue
        w = [float(np.median(v[int(len(v) * a):int(len(v) * b)])) for v in (rw, cw)]
        if min(w) > 0.1 and abs(w[1] / w[0] - 1) > 0.18:
            bands.append({"from": a, "to": b, "reference": round(w[0], 3), "character": round(w[1], 3)})
    return {
        "shape": round(float(fit), 3), "colors": round(float(covered / total), 3), "note": note, "figures": len(boxes),
        "light": [round(float(np.median(v[:, 0]))) for v in (rl, cl)], "neck": [neck(rw), neck(cw)], "aspect": [round(m.shape[1] / m.shape[0], 3) for m in (r_mask, c_mask)],
        "widths": bands, "missing": missing[:6], "extra": extra[:4],
    }


if __name__ == "__main__":
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as fh:
        task = json.load(fh)
    try:
        result = study(task)
    except (ValueError, RuntimeError) as exc:
        print("SPRITE_ERROR " + str(exc).splitlines()[0])
        sys.exit(1)
    with open(os.path.join(task["outDir"], "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(result, fh)
    print("SPRITE_DONE")
