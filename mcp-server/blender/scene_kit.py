"""Ready things for scenes, written in simple shapes (parts.py). Centimeters, [right, forward, up]; they stand on z = 0 and face the viewer."""
import math
import random


def P(shape, at, size=None, color="#888888", **k):
    return {"shape": shape, "at": list(at), **({"size": list(size)} if size is not None else {}), "color": color, **k}


def tint(c, f):
    return "#" + "".join(f"{max(0, min(255, round(int(c[i:i + 2], 16) * f))):02x}" for i in (1, 3, 5))


def pine(rng, color="#3f7a52", **_):
    tall = rng.uniform(420, 620)
    out = [P("cylinder", (0, 0, tall * 0.1), (26, 26, tall * 0.22), "#6b4a34", taper=0.7, sides=7)]
    n = rng.randint(4, 5)
    for i in range(n):
        t = i / n
        w = tall * 0.44 * (1 - t * 0.76)
        out.append(P("cylinder", (rng.uniform(-5, 5), rng.uniform(-5, 5), tall * (0.24 + 0.155 * i)), (w, w, tall * 0.27), tint(color, 0.8 + 0.3 * t + rng.uniform(-0.04, 0.04)),
                     taper=0.12, sides=9, rotate=[rng.uniform(-4, 4), rng.uniform(0, 60), rng.uniform(-4, 4)], bevel=0.02))
    return out


def tree(rng, color="#6ba34a", **_):
    out = [P("tube", (0, 0, 0), color="#7a563c", points=[[0, 0, 0], [6, 4, 90], [-4, 0, 190]], radius=[20, 13, 9])]
    for i in range(7):
        a = i * 2.4
        r = 0 if i == 0 else 78
        s = rng.uniform(120, 165)
        out.append(P("ball", (math.cos(a) * r, math.sin(a) * r, 250 + (60 if i == 0 else rng.uniform(-35, 35))), (s, s, s * 0.85), tint(color, rng.uniform(0.85, 1.12)), sides=12))
    return out


def apple_tree(rng, color="#6fa246", accent="#d9412f", **_):
    out = [P("tube", (0, 0, 0), color="#6f4b2e", points=[[0, 0, -10], [3, 0, 60], [-2, 2, 130]], radius=[8, 6, 4]), P("tube", (0, 0, 0), color="#6f4b2e", points=[[0, 0, 86], [26, 4, 132]], radius=[4, 2.4]), P("tube", (0, 0, 0), color="#6f4b2e", points=[[0, 0, 96], [-24, -4, 140]], radius=[4, 2.4])]
    balls = [((0, 0, 200), 104), ((44, 6, 162), 78), ((-46, -4, 166), 82), ((8, 32, 158), 74), ((-6, -30, 164), 78)]
    out += [P("ball", c, (d, d, d * 0.86), tint(color, rng.uniform(0.86, 1.14))) for c, d in balls]
    for c, d in balls:
        for i in range(8):
            a, e = i * 0.785 + rng.uniform(-0.3, 0.3), rng.uniform(-0.7, 0.5)
            out.append(P("ball", (c[0] + math.cos(a) * math.cos(e) * d * 0.49, c[1] + math.sin(a) * math.cos(e) * d * 0.49, c[2] + math.sin(e) * d * 0.42), (10, 10, 10), accent))
    return out


def bush(rng, color="#5d9447", **_):
    return [P("ball", (rng.uniform(-38, 38), rng.uniform(-22, 22), 24), (rng.uniform(55, 85), rng.uniform(50, 70), rng.uniform(48, 70)), tint(color, rng.uniform(0.82, 1.12)), sides=11) for _ in range(5)]


def grass(rng, color="#7fae54", **_):
    out = []
    for _ in range(rng.randint(15, 22)):
        a, lean, h = rng.uniform(0, 6.28), rng.uniform(4, 16), rng.uniform(12, 34)
        x, y = rng.gauss(0, 7), rng.gauss(0, 7)
        out.append(P("tube", (0, 0, 0), color=tint(color, rng.uniform(0.72, 1.18)), sides=4, points=[[x, y, -3], [x + math.cos(a) * lean * 0.35, y + math.sin(a) * lean * 0.35, h * 0.6], [x + math.cos(a) * lean, y + math.sin(a) * lean, h]],
                     radius=[1.0, 0.8, 0.1]))
    return out


def flower(rng, color="#e9c94d", **_):
    out = grass(rng)[:3]
    for _ in range(3):
        x, y, h = rng.uniform(-10, 10), rng.uniform(-10, 10), rng.uniform(16, 26)
        out += [P("tube", (0, 0, 0), color="#5d8a44", sides=4, points=[[x, y, 0], [x, y, h * 0.5], [x, y, h]], radius=[0.6, 0.5, 0.5]), P("ball", (x, y, h), (7, 7, 3.4), color, sides=8), P("ball", (x, y, h + 1.4), (3, 3, 2.4), "#7a5230", sides=8)]
    return out


def wheat(rng, color="#dda73c", **_):
    out = []
    for _ in range(6):
        x, y, h = rng.uniform(-14, 14), rng.uniform(-14, 14), rng.uniform(62, 86)
        dx = rng.uniform(-8, 8)
        out.append(P("tube", (0, 0, 0), color=tint(color, 0.85), sides=4, points=[[x, y, 0], [x + dx * 0.3, y, h * 0.6], [x + dx, y, h]], radius=0.8))
        out.append(P("ball", (x + dx * 1.15, y, h + 7), (5, 5, 19), tint(color, rng.uniform(0.95, 1.15)), sides=7))
    return out


def rock(rng, color="#8b8f94", **_):
    return [P("ball", (rng.uniform(-12, 12) * i, rng.uniform(-10, 10) * i, 14 - 4 * i), (rng.uniform(48, 74) / (1 + i * 0.6), rng.uniform(40, 60) / (1 + i * 0.6), rng.uniform(34, 50) / (1 + i * 0.6)), tint(color, rng.uniform(0.85, 1.1)),
              sides=7, rotate=[rng.uniform(-15, 15), rng.uniform(0, 90), rng.uniform(-15, 15)]) for i in range(3)]


def fence(rng, color="#8a6141", **_):
    """2 m long, runs to the right."""
    out = [P("box", (x, 0, 50), (11, 11, 104), tint(color, rng.uniform(0.85, 1.05)), rotate=[0, 0, rng.uniform(-2, 2)], bevel=0.2) for x in (-50, 50)]
    return out + [P("box", (0, 5, z), (204, 4, 11), tint(color, rng.uniform(0.95, 1.15)), rotate=[0, 0, rng.uniform(-1.2, 1.2)], bevel=0.2) for z in (40, 78)]


def well(rng, color="#8d929b", **_):
    out = []
    for row in range(4):
        for i in range(11):
            out.append(P("box", (0, 0, 0), (32, 17, 17), tint(color, rng.uniform(0.78, 1.12)), bevel=0.35, **{"_ring": (62, (i + 0.5 * (row % 2)) * 360 / 11, 10 + row * 18)}))
    out += [P("cylinder", (0, 0, 60), (112, 112, 3), "#141a26", sides=24), P("ring", (0, 0, 80), (152, 152, 12), tint(color, 1.05), thickness=26, sides=22)]
    out += [P("box", (66, 0, 128), (11, 11, 120), "#7a5438", mirror=True, bevel=0.2), P("cylinder", (0, 0, 158), (13, 13, 140), "#8d6443", rotate=[0, 0, 90], sides=12),
            P("cylinder", (0, 0, 158), (18, 18, 34), "#c7ab7c", rotate=[0, 0, 90], sides=14), P("tube", (0, 0, 0), color="#c7ab7c", points=[[0, 6, 156], [0, 6, 128], [0, 6, 104]], radius=1.3),
            P("cylinder", (0, 6, 92), (26, 26, 24), "#8a6242", taper=1.2, sides=12), P("ring", (0, 6, 98), (31, 31, 4), "#5d636d", thickness=2.4)]
    for s in (1, -1):
        out.append(P("box", (0, s * 39, 199), (178, 90, 6), "#a4483a", rotate=[s * 34, 0, 0], bevel=0.3))
        out += [P("box", (0, s * (14 + i * 22), 214 - i * 14.5), (182, 21, 4), tint("#b5503f", 1.08 - 0.1 * i), rotate=[s * 34, 0, 0], bevel=0.3) for i in range(3)]
    return out


def house(rng, color="#8a6a4e", accent="#c8643c", lit=0, **_):
    glass = {"color": "#ffd98a", "material": "glow"} if lit else {"color": "#8fb9cc"}
    out = [P("box", (0, 0, 14), (520, 420, 28), "#8b8a88", bevel=0.1), P("box", (0, -20, 140), (460, 320, 240), tint(color, 0.8), bevel=0.02)]
    out += [P("box", (0, 141, 40 + i * 24), (464, 8, 21), tint(color, rng.uniform(0.9, 1.1)), bevel=0.3) for i in range(9)]
    out += [P("box", (232, -20, 40 + i * 24), (8, 324, 21), tint(color, rng.uniform(0.85, 1.05)), bevel=0.3, mirror=True) for i in range(9)]
    out += [P("box", (0, 147, 112), (84, 8, 172), "#5b3d2a", bevel=0.1), P("box", (0, 151, 110), (70, 6, 158), "#7d5538", bevel=0.1), P("ball", (26, 156, 108), (7, 7, 7), "#d9b25c")]
    out += [P("box", (142, 147, 138), (102, 8, 92), "#e6d9bd", mirror=True, bevel=0.1), P("box", (142, 150, 138), (88, 7, 78), glass["color"], mirror=True, bevel=0.05, **({"material": "glow"} if lit else {})),
            P("box", (142, 154, 138), (6, 5, 80), "#e6d9bd", mirror=True), P("box", (142, 154, 138), (90, 5, 6), "#e6d9bd", mirror=True)]
    for s in (1, -1):
        out.append(P("box", (0, -20 + s * 104, 316), (540, 262, 10), tint(accent, 0.75), rotate=[s * 36, 0, 0], bevel=0.2))
        out += [P("box", (0, -20 + s * (22 + i * 36), 378 - i * 26), (546, 40, 7), tint(accent, 1.08 - 0.05 * i + rng.uniform(-0.03, 0.03)), rotate=[s * 36, 0, 0], bevel=0.35) for i in range(6)]
    out.append(P("plate", (225, -20, 0), color=tint(color, 0.95), points=[[-160, 255], [160, 255], [0, 372]], plane="side", thickness=12, mirror=True))
    out += [P("box", (150, -70, 390), (48, 48, 130), "#9a5846", bevel=0.1), P("box", (150, -70, 458), (60, 60, 14), "#7c4437", bevel=0.2)]
    out += [P("box", (0, 232 - 16 * i + 70, 25), (516, 15, 6), tint("#8b7358", rng.uniform(0.88, 1.08)), bevel=0.2) for i in range(10)] + [P("box", (0, 228, 11), (508, 150, 22), "#6b5743")]
    out += [P("box", (x, 292, 122), (13, 13, 200), "#7a5438", mirror=True, bevel=0.2) for x in (246, 92)] + [P("box", (169, 292, 72), (142, 7, 8), "#8b6243", mirror=True, bevel=0.2)]
    out += [P("box", (114 + i * 22, 292, 48), (5, 5, 44), "#8b6243", mirror=True) for i in range(6)]
    out += [P("box", (0, 226, 236), (540, 176, 9), tint(accent, 0.92), rotate=[12, 0, 0], bevel=0.3), P("box", (0, 326, 9), (150, 44, 14), "#7d6750", bevel=0.2)]
    return out


def barn(rng, color="#a93a30", **_):
    out = [P("box", (0, 0, 170), (560, 460, 340), color, bevel=0.01), P("plate", (0, 0, 0), color=color, plane="front", thickness=458, points=[[-280, 338], [280, 338], [205, 455], [0, 540], [-205, 455]])]
    out += [P("box", (-262 + i * 37.4, 231, 170), (33, 6, 338), tint(color, rng.uniform(0.88, 1.12)), bevel=0.2) for i in range(15)]
    for a, b in (((288, 330), (206, 462)), ((206, 462), (0, 548))):
        d = math.hypot(a[0] - b[0], a[1] - b[1])
        out.append(P("box", ((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2 + 6), (d + 14, 500, 12), "#5e4a48", rotate=[0, 0, math.degrees(math.atan2(b[1] - a[1], a[0] - b[0]))], mirror=True, bevel=0.2))
    w = "#eadfca"
    out += [P("box", (0, 238, 110), (210, 6, 212), tint(color, 0.8)), P("box", (105, 242, 110), (13, 6, 224), w, mirror=True), P("box", (0, 242, 216), (222, 6, 13), w), P("box", (0, 242, 6), (222, 6, 13), w),
            P("box", (0, 242, 110), (13, 5, 288), w, rotate=[0, 0, 44]), P("box", (0, 242, 110), (13, 5, 288), w, rotate=[0, 0, -44]), P("box", (0, 240, 385), (84, 6, 84), w), P("box", (0, 243, 385), (64, 6, 64), "#39282a")]
    return out


def ambulance(rng, color="#e9ecee", accent="#2f8f7d", lit=1, **_):
    glow = {"material": "glow"} if lit else {}
    out = [P("box", (0, -45, 128), (196, 340, 176), color, bevel=0.14), P("box", (0, 178, 88), (190, 120, 96), color, bevel=0.3), P("box", (0, 146, 158), (178, 96, 82), color, bevel=0.22, taper=[0.9, 0.62]),
           P("box", (0, 186, 160), (150, 10, 58), "#2a4358", rotate=[-24, 0, 0], bevel=0.3), P("box", (89, 148, 158), (8, 60, 48), "#2a4358", mirror=True, taper=[1, 0.7], bevel=0.3),
           P("box", (0, -20, 34), (184, 400, 22), "#3a3f49"), P("box", (99, -45, 104), (3, 336, 22), accent, mirror=True), P("box", (97, 178, 88), (3, 104, 18), accent, mirror=True), P("box", (99, -45, 86), (3, 336, 6), "#c8433a", mirror=True)]
    out += [P("box", (99.5, -70, 166), (4, 22, 66), accent, mirror=True), P("box", (99.5, -70, 166), (4, 66, 22), accent, mirror=True)]
    out += [P("cylinder", (88, y, 36), (72, 72, 28), "#23262d", rotate=[0, 0, 90], mirror=True, sides=22, bevel=0.3) for y in (150, -140)]
    out += [P("cylinder", (101, y, 36), (38, 38, 6), "#b9bfc6", rotate=[0, 0, 90], mirror=True, sides=14) for y in (150, -140)]
    out += [P("cylinder", (66, 238, 84), (30, 30, 6), "#fff0bf", rotate=[90, 0, 0], mirror=True, **glow), P("box", (0, 240, 82), (76, 6, 26), "#4a505a"), P("box", (0, 240, 50), (194, 14, 22), "#59606b", bevel=0.4),
            P("box", (78, -216, 90), (22, 4, 36), "#d8382f", mirror=True, **glow)]
    out += [P("box", (0, 96, 220), (156, 34, 8), "#3a3f49", bevel=0.3), P("box", (44, 96, 234), (62, 28, 22), "#ff3b2f", bevel=0.4, **glow), P("box", (-44, 96, 234), (62, 28, 22), "#3f86ff", bevel=0.4, **glow)]
    out += [P("box", (0, -216, 134), (3, 3, 150), "#aab1b8"), P("box", (12, -217, 128), (4, 4, 20), "#6b727b", mirror=True), P("box", (40, -216, 172), (52, 4, 40), "#2a4358", mirror=True)]
    return out


def straw_hat(rng, color="#d8b063", accent="#5a3a28", **_):
    out = [P("cylinder", (0, 0, 2.4), (44, 48, 2.2), color, sides=28, bevel=0.6), P("ring", (0, 0, 2.6), (47, 51, 3), tint(color, 0.88), thickness=3, sides=28),
           P("cylinder", (0, 0, 9), (22, 25, 13), tint(color, 1.06), taper=0.86, sides=20, bevel=0.5), P("box", (0, 0, 15.4), (5, 15, 1.6), tint(color, 0.72), bevel=0.8), P("cylinder", (0, 0, 5.8), (23, 26, 4.6), accent, sides=20, bevel=0.3)]
    out += [P("ring", (0, 0, 3.7), (w, w * 1.09, 0.8), tint(color, 0.84), thickness=0.8, sides=28) for w in (30, 36, 42)]
    out += [P("tube", (0, 0, 0), color=tint(color, 1.1), sides=4, points=[[math.cos(a) * 21, math.sin(a) * 23, 2.5], [math.cos(a) * 25, math.sin(a) * 27, 3], [math.cos(a + 0.05) * 28, math.sin(a + 0.05) * 30, rng.uniform(1.5, 5)]], radius=[0.5, 0.4, 0.15])
            for a in (rng.uniform(0, 6.28) for _ in range(9))]
    return out


def lantern(rng, color="#4a4038", lit=1, **_):
    return [P("cylinder", (0, 0, 3), (18, 18, 6), color), P("cylinder", (0, 0, 16), (13, 13, 20), "#ffcf7a", **({"material": "glow"} if lit else {})), P("cylinder", (0, 0, 29), (18, 18, 7), color, taper=0.5),
            P("box", (8, 0, 16), (1.6, 1.6, 22), color, copies={"count": 4, "around": "up"}), P("ring", (0, 0, 38), (16, 16, 2), color, thickness=1.5, rotate=[90, 0, 0])]


def street_lamp(rng, color="#33383f", lit=1, **_):
    return [P("cylinder", (0, 0, 12), (34, 34, 24), color, taper=0.6), P("cylinder", (0, 0, 170), (10, 10, 320), color), P("tube", (0, 0, 0), color=color, points=[[0, 0, 328], [0, 24, 350], [0, 60, 348]], radius=4),
            P("cylinder", (0, 62, 338), (40, 40, 16), color, taper=0.4), P("ball", (0, 62, 328), (24, 24, 16), "#ffe2a0", **({"material": "glow"} if lit else {}))]


def bench(rng, color="#8a6141", **_):
    out = [P("box", (0, -14 + i * 14, 46), (170, 12, 5), tint(color, rng.uniform(0.9, 1.1)), bevel=0.3) for i in range(3)] + [P("box", (0, -26, 66 + i * 15), (170, 5, 12), tint(color, rng.uniform(0.9, 1.1)), rotate=[-10, 0, 0], bevel=0.3) for i in range(2)]
    return out + [P("box", (68, 0, 22), (8, 38, 44), "#454a52", mirror=True)]


def crate(rng, color="#9a6d45", **_):
    s = 60
    out = [P("box", (0, 0, 30), (s - 5, s - 5, s - 4), tint(color, 0.8))]
    for z in (6, 54):
        out += [P("box", (0, 0, z), (s, s, 9), color, bevel=0.2)]
    return out + [P("box", (x, y, 30), (9, 9, s), tint(color, 1.08), bevel=0.2) for x in (-26, 26) for y in (-26, 26)]


def table(rng, color="#8a6141", **_):
    return [P("box", (0, 0, 74), (120, 70, 6), color, bevel=0.3)] + [P("box", (x, y, 36), (8, 8, 72), tint(color, 0.85), bevel=0.2) for x in (-52, 52) for y in (-27, 27)]


def chair(rng, color="#8a6141", **_):
    return [P("box", (0, 0, 45), (44, 42, 5), color, bevel=0.3), P("box", (0, -20, 88), (44, 4, 12), color, bevel=0.3), P("box", (0, -20, 70), (44, 4, 8), color, bevel=0.3)] + [P("box", (x, 18, 22), (5, 5, 44), tint(color, 0.85)) for x in (-19, 19)] + [P("box", (x, -20, 48), (5, 5, 94), tint(color, 0.85)) for x in (-19, 19)]


def rocking_chair(rng, color="#8a5a38", accent="#b8463c", **_):
    out = [P("tube", (0, 0, 0), color=tint(color, 0.85), mirror=True, points=[[24, -46, 12], [24, -22, 4], [24, 4, 2.5], [24, 26, 5], [24, 44, 12]], radius=2.6)]
    out += [P("tube", (0, 0, 0), color=color, mirror=True, points=[[23, 20, 5], [23, 20, 40], [23, 19, 62]], radius=2.2), P("tube", (0, 0, 0), color=color, mirror=True, points=[[22, -16, 4], [22, -20, 46], [21, -36, 122]], radius=2.4)]
    out += [P("box", (0, 1, 42), (50, 44, 4), color, rotate=[-5, 0, 0], bevel=0.4), P("box", (0, 1, 45.5), (43, 38, 5), accent, rotate=[-5, 0, 0], bevel=0.8), P("tube", (0, 0, 0), color=tint(color, 1.1), mirror=True, points=[[24, -25, 66], [26, 0, 65], [25, 24, 62]], radius=2.8)]
    out += [P("tube", (0, 0, 0), color=tint(color, 1.08), points=[[-14 + i * 7, -20, 48], [-14 + i * 7, -28, 84], [-14 + i * 7, -36, 118]], radius=1.3) for i in range(5)]
    return out + [P("box", (0, -36.5, 121), (50, 5, 13), color, rotate=[-12, 0, 0], bevel=0.6), P("box", (0, -22, 50), (44, 4, 5), color, bevel=0.3)]


def room(rng, width=5, depth=4, height=2.6, wall="#cbb894", floor="#8a6242", trim="#6d4a33", window=None, door=None, planks=False, **_):
    """Inside of a house, open towards the viewer. In the middle of the floor is [0, 0]. window and door: { x, width... } in the back wall."""
    w, d, h = width * 100, depth * 100, height * 100
    out = [P("box", (0, d / 2 - (i + 0.5) * d / 14, -4), (w, d / 14 - 0.8, 8), tint(floor, rng.uniform(0.88, 1.08)), bevel=0.1) for i in range(14)]
    out += [P("box", (0, 0, -6), (w, d, 6), tint(floor, 0.55)), P("box", (0, 0, h + 5), (w + 20, d, 10), tint(wall, 0.9))]
    out += [P("box", (s * (w / 2 + 5), 0, h / 2), (10, d + 20, h), tint(wall, 0.94)) for s in (1, -1)]
    out += [P("box", (s * (w / 2 - 1), 0, 6), (3, d, 12), trim) for s in (1, -1)]
    x0, x1, z0, z1 = 0, 0, 0, 0
    if window:
        x, ww, hh, z = (window.get(k, v) * 100 for k, v in (("x", 0), ("width", 1.3), ("height", 1.2), ("from", 0.95)))
        x0, x1, z0, z1 = -x - ww / 2, -x + ww / 2, z, z + hh
    back = -(d / 2 + 5)
    if window:  # the wall around the opening; right of the viewer is -x in parts
        out += [P("box", ((x1 + w / 2) / 2, back, h / 2), (w / 2 - x1, 10, h), wall), P("box", ((x0 - w / 2) / 2, back, h / 2), (x0 + w / 2, 10, h), wall)]
        out += [P("box", ((x0 + x1) / 2, back, z0 / 2), (x1 - x0, 10, z0), wall), P("box", ((x0 + x1) / 2, back, (z1 + h) / 2), (x1 - x0, 10, h - z1), wall)]
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        out += [P("box", (mx, back + 6, z), (x1 - x0 + 16, 6, 8), trim, bevel=0.3) for z in (z0 - 3, z1 + 3)] + [P("box", (x, back + 6, mz), (8, 6, z1 - z0 + 8), trim, bevel=0.3) for x in (x0 - 3, x1 + 3)]
        out += [P("box", (mx, back, mz), (4, 4, z1 - z0), trim), P("box", (mx, back, mz), (x1 - x0, 4, 4), trim)]
        if window.get("curtains"):
            c = window["curtains"]
            out += [P("tube", (0, 0, 0), color=trim, points=[[x0 - 22, back + 14, z1 + 12], [x1 + 22, back + 14, z1 + 12]], radius=1.6)]
            out += [P("pill", (s + e * i * 6, back + 14, (z0 + z1) / 2 - 2), (8, 7, z1 - z0 + 30), tint(c, 1.06 if i % 2 else 0.92)) for s, e in ((x0 - 16, 1), (x1 + 16, -1)) for i in range(5)]
    else:
        out.append(P("box", (0, back, h / 2), (w, 10, h), wall))
    out.append(P("box", (0, back + 6, 6), (w, 3, 12), trim))
    if planks:
        for i in range(1, int(h / 24) + 1):
            z = i * 24
            c = tint(wall, 0.62)
            runs = [(-w / 2, x0 - 6), (x1 + 6, w / 2)] if window and z0 - 8 < z < z1 + 8 else [(-w / 2, w / 2)]
            out += [P("box", ((a + b) / 2, back + 5.4, z), (b - a, 0.8, 1.6), c) for a, b in runs] + [P("box", (s * (w / 2 - 0.2), 0, z), (0.8, d, 1.6), c) for s in (1, -1)]
    if door:
        x = -door.get("x", 0) * 100
        c = door.get("color", "#7a5236")
        out += [P("box", (x, back + 6, 102), (92, 5, 204), c, bevel=0.2), P("box", (x, back + 9, 150), (66, 3, 76), tint(c, 0.86), bevel=0.4), P("box", (x, back + 9, 56), (66, 3, 76), tint(c, 0.86), bevel=0.4), P("ball", (x + 36, back + 12, 100), (6, 6, 6), "#d8b45a")]
        out += [P("box", (x + s * 51, back + 7, 104), (10, 8, 212), trim) for s in (1, -1)] + [P("box", (x, back + 7, 210), (112, 8, 10), trim)]
    return out


def hospital_bed(rng, color="#e8edf0", accent="#8fc4cf", **_):
    out = [P("tube", (0, 0, 0), color="#aeb8bf", mirror=True, points=[[44, y, 6], [44, y, 100 if y < 0 else 78]], radius=2.4) for y in (-100, 100)]
    out += [P("box", (0, y, z), (88, 5, 30), "#c9d3d8", bevel=0.4) for y, z in ((-100, 84), (100, 64))] + [P("ball", (44, y, 5), (10, 10, 10), "#3f474d", mirror=True) for y in (-100, 100)]
    out += [P("box", (0, 0, 44), (86, 200, 8), "#9aa7ae"), P("box", (0, 0, 56), (84, 194, 18), color, bevel=0.8), P("box", (0, -72, 70), (62, 36, 14), "#ffffff", rotate=[-14, 0, 0], bevel=1.0)]
    return out + [P("box", (0, 26, 66), (90, 134, 10), accent, bevel=0.8), P("box", (0, -36, 68), (90, 16, 10), "#ffffff", bevel=0.8)] + [P("tube", (0, 0, 0), color="#aeb8bf", mirror=True, points=[[48, -50, 66], [48, -46, 88], [48, 36, 88], [48, 40, 66]], radius=1.6)]


def telephone(rng, color="#2c2a2e", accent="#efe6d2", **_):
    out = [P("box", (0, 0, 4), (22, 18, 7), color, bevel=0.8), P("box", (0, -1, 9), (17, 13, 5), color, bevel=0.8), P("cylinder", (0, 5, 9.4), (11, 11, 1.6), accent, rotate=[-24, 0, 0]), P("cylinder", (0, 5.5, 10.4), (4, 4, 1.4), color, rotate=[-24, 0, 0])]
    return out + [P("box", (0, -3, 15.5), (22, 4, 3.4), color, bevel=0.9), P("ball", (11, -3, 14), (6.4, 6.4, 6), color, mirror=True), P("box", (6, -3, 12.4), (2, 5, 4), color, mirror=True)]


def floor_lamp(rng, color="#5a4636", accent="#ffe0a0", lit=1, **_):
    return [P("cylinder", (0, 0, 1.5), (30, 30, 3), color), P("tube", (0, 0, 0), color=color, points=[[0, 0, 2], [0, 0, 150]], radius=1.4), P("cylinder", (0, 0, 156), (40, 40, 30), accent, taper=0.62, **({"material": "glow"} if lit else {}))]


def wall_calendar(rng, color="#f3ead6", accent="#c2473d", **_):
    """Hangs on a wall: put it at the height of its lower edge."""
    out = [P("box", (0, 0, 27), (42, 1.5, 54), color, bevel=0.1), P("box", (0, 0.8, 47), (42, 1.6, 14), accent, bevel=0.1)]
    return out + [P("box", (-15 + c * 7.5, 1.0, 33 - r * 7.5), (5.6, 0.8, 5.6), "#cfc2a6" if (r * 5 + c) > 10 else tint(accent, 1.15)) for r in range(4) for c in range(5)]


def gravestone(rng, color="#9aa0a2", accent="#6f7678", **_):
    out = [P("box", (0, 0, 6), (74, 30, 12), accent, bevel=0.5), P("box", (0, 0, 40), (54, 14, 60), color, bevel=0.4), P("cylinder", (0, 0, 70), (54, 54, 14), color, rotate=[90, 0, 0])]
    return out + [P("box", (0, 7.4, 66), (5, 1.4, 26), accent), P("box", (0, 7.4, 70), (17, 1.4, 5), accent)] + [P("box", (0, 7.2, 44 - i * 8), (34 - i * 6, 1.2, 2.6), accent) for i in range(3)]


def banner(rng, color="#f4e3b8", accent="#c8553d", **_):
    """A cloth between two posts, 3 m wide."""
    out = [P("tube", (0, 0, 0), color="#7a5438", mirror=True, points=[[152, 0, 0], [152, 0, 240]], radius=4)]
    out += [P("box", (-135 + i * 30, 0, 196 - 13 * math.sin(math.pi * (i + 0.5) / 10)), (31, 2, 46), color, rotate=[0, 0, 0]) for i in range(10)]
    return out + [P("box", (-135 + i * 30, 0, (218 if e else 174) - 13 * math.sin(math.pi * (i + 0.5) / 10)), (31, 3, 5), accent) for i in range(10) for e in (0, 1)]


def mailbox(rng, color="#b23a30", accent="#e5b748", **_):
    return [P("box", (0, 0, 52), (9, 9, 104), "#7a5438", bevel=0.2), P("box", (0, 4, 113), (24, 44, 18), color, bevel=0.1), P("cylinder", (0, 4, 122), (24, 24, 44), color, rotate=[90, 0, 0], sides=20),
            P("box", (0, 26.6, 116), (19, 1.5, 20), tint(color, 0.8), bevel=0.3), P("box", (0, 28, 122), (5, 2, 3), "#d9d4c6"), P("box", (-13, 6, 128), (2, 4, 22), accent), P("box", (-13, 11, 136), (2, 12, 8), accent)]


def wall_phone(rng, color="#9c6a3f", accent="#d7a23f", **_):
    """Hangs on a wall: put it at the height of its lower edge."""
    out = [P("box", (0, 5, 32), (32, 10, 62), tint(color, 0.84), bevel=0.2), P("box", (0, 10.5, 32), (27, 3, 57), color, bevel=0.3), P("box", (0, 14, 11), (22, 9, 3), tint(color, 0.8), rotate=[16, 0, 0], bevel=0.3)]
    out += [P("dome", (6.6, 12, 53), (11, 11, 8), accent, rotate=[90, 0, 0], mirror=True), P("ball", (6.6, 15.8, 53), (2.2, 1.6, 2.2), tint(accent, 0.8), mirror=True), P("box", (0, 12.5, 58.6), (20, 1.6, 1.4), tint(color, 0.7))]
    out += [P("cylinder", (0, 12.8, 31), (21, 21, 2), "#2b2622", rotate=[90, 0, 0], sides=28), P("cylinder", (0, 14, 31), (8, 8, 2), "#e9dfc8", rotate=[90, 0, 0], sides=20)]
    out += [P("cylinder", (math.cos(a) * 7.3, 13.9, 31 + math.sin(a) * 7.3), (3, 3, 0.8), "#e9dfc8", rotate=[90, 0, 0], sides=12) for a in (0.9 + i * 0.52 for i in range(10))]
    out += [P("tube", (0, 0, 0), color=accent, points=[[15, 5, 46], [21, 6, 46], [23, 9, 47]], radius=1.2)]
    out += [P("tube", (0, 0, 0), color="#26221f", points=[[23, 8, 24], [24.5, 9, 36], [23, 8, 50]], radius=2.1), P("cylinder", (22.4, 10, 51), (7.5, 7.5, 6), "#26221f", rotate=[80, 0, 0], bevel=0.4), P("cylinder", (22.4, 10, 23), (8, 8, 7), "#26221f", rotate=[80, 0, 0], bevel=0.4)]
    return out + [P("tube", (0, 0, 0), color="#26221f", points=[[22, 7, 20], [23, 6, 2], [16, 5, -9], [8, 5, -4], [6, 6, 2]], radius=0.7)]


def cake(rng, color="#b5723f", accent="#d9412f", **_):
    out = [P("cylinder", (0, 0, 1), (38, 38, 2), "#e9e2d0", sides=32, bevel=0.5), P("cylinder", (0, 0, 8), (29, 29, 12), color, sides=32, bevel=0.1), P("cylinder", (0, 0, 8), (29.6, 29.6, 2), "#f6e7cb", sides=32), P("cylinder", (0, 0, 14.6), (31, 31, 4), "#fbf3e2", sides=32, bevel=0.7)]
    out += [P("pill", (math.cos(a) * 14.6, math.sin(a) * 14.6, 12.4 - d), (4.4, 3.4, 5 + 2 * d), "#fbf3e2") for a, d in ((i * 0.393, rng.uniform(0, 2.2)) for i in range(16))]
    return out + [P("ball", (math.cos(a) * 10.5, math.sin(a) * 10.5, 18), (4, 4, 4), accent) for a in (i * 0.785 for i in range(8))]


def envelope(rng, color="#fdfbf2", accent="#2f8f7d", **_):
    """A letter of a hospital, standing; tilt it to lay it down."""
    return [P("box", (0, 0, 7.5), (23, 0.7, 15), color, bevel=0.1), P("box", (0, 0.35, 14), (23, 0.5, 2), accent), P("box", (7, 0.45, 8), (4.8, 0.4, 1.6), accent), P("box", (7, 0.45, 8), (1.6, 0.4, 4.8), accent)] + [P("box", (-4.5, 0.45, 8.6 - i * 2.2), (9 - i * 2, 0.4, 0.7), "#8fa39b") for i in range(3)]


def mug(rng, color="#c9d3d8", **_):
    return [P("cylinder", (0, 0, 5), (8, 8, 10), color, bevel=0.15), P("cylinder", (0, 0, 9.7), (6.8, 6.8, 0.8), "#4a2f1e"), P("tube", (0, 0, 0), color=color, points=[[-3.8, 0, 8], [-7, 0, 7.4], [-7, 0, 3.6], [-3.8, 0, 2.6]], radius=0.8)]


def bouquet(rng, color="#f0c541", accent="#e06a5a", **_):
    """Flowers lying on their side, 40 cm long, blossoms to the right of the viewer."""
    out = []
    for i in range(9):
        y, z, x = rng.uniform(-7, 7), rng.uniform(2, 7), -rng.uniform(14, 24)
        c = (color, accent, "#f4ede0", "#c58ad0")[i % 4]
        out += [P("tube", (0, 0, 0), color="#5f8a45", points=[[18, y * 0.2, 2.5], [0, y * 0.3, 3], [x, y, z]], radius=0.5), P("ball", (x, y, z), (3, 3, 3), "#8a5a26")]
        out += [P("ball", (x + math.cos(a) * 2.9, y + math.sin(a) * 1.4, z + math.sin(a) * 2.6), (3.4, 2.4, 3.4), c) for a in (k * 1.05 for k in range(6))]
    return out + [P("cylinder", (4, 0, 3), (7, 7, 9), "#e9dcc2", rotate=[0, 0, 90], bevel=0.3), P("tube", (0, 0, 0), color="#5f8a45", points=[[4, 1, 4], [-8, 7, 5], [-15, 9, 3]], radius=[1.2, 1.8, 0.3])]


def nightstand(rng, color="#a9b5b6", accent="#6b7779", **_):
    out = [P("box", (0, 0, 32), (48, 42, 60), color, bevel=0.1), P("box", (0, 0, 63), (52, 46, 3), tint(color, 1.1), bevel=0.3)]
    return out + [P("box", (0, 21.5, z), (42, 2, 25), tint(color, 1.12), bevel=0.3) for z in (18, 47)] + [P("box", (0, 23.6, z), (13, 2, 2.4), accent, bevel=0.4) for z in (22, 51)]


def puddle(rng, color="#93a6b8", **_):
    """Flat water, about 1 m wide."""
    return [P("cylinder", (rng.uniform(-24, 24), rng.uniform(-12, 12), 0.6), (rng.uniform(54, 90), rng.uniform(36, 54), 1.2 + i * 0.05), color, sides=32, bevel=0.0) for i in range(3)]


def hoe(rng, color="#8a6141", accent="#8d969c", **_):
    return [P("tube", (0, 0, 0), color=color, points=[[0, 0, 0], [0.5, 0, 80], [0, 0, 158]], radius=1.7), P("tube", (0, 0, 0), color=accent, points=[[0, 0, 150], [0, 3, 160], [0, 12, 160]], radius=1.4), P("box", (0, 17, 154), (18, 2, 15), accent, rotate=[24, 0, 0], bevel=0.1)]


def farm_gate(rng, color="#b5824e", accent="#fdf6e3", **_):
    """Two posts with a beam, 3.6 m wide inside, and bunting. Hang a banner between them with label."""
    out = [P("box", (188, 0, 160), (18, 18, 324), tint(color, 0.9), mirror=True, bevel=0.15), P("box", (0, 0, 322), (430, 20, 17), color, bevel=0.2), P("box", (150, 0, 292), (8, 9, 62), tint(color, 0.82), mirror=True, rotate=[0, 0, 45])]
    flags = ("#e86a5a", "#f2c14e", "#4c8fb0", "#6fb43f")
    if accent:
        sag = lambda x: 306 - 20 * (1 - (x / 178) ** 2)
        out += [P("tube", (0, 0, 0), color="#e9dfc8", points=[[x, 9, sag(x)] for x in range(-178, 179, 44)], radius=0.7)]
        out += [P("plate", (0, 9.5, 0), color=flags[i % 4], plane="front", thickness=0.6, points=[[x - 8, sag(x)], [x + 8, sag(x)], [x, sag(x) - 19]]) for i, x in enumerate(range(-165, 166, 22))]
    return out


KIT = {"apple-tree": apple_tree, "mailbox": mailbox, "wall-phone": wall_phone, "cake": cake, "envelope": envelope, "mug": mug, "bouquet": bouquet, "nightstand": nightstand, "puddle": puddle, "hoe": hoe, "farm-gate": farm_gate, "hospital-bed": hospital_bed, "telephone": telephone, "floor-lamp": floor_lamp, "wall-calendar": wall_calendar, "gravestone": gravestone, "banner": banner, "rocking-chair": rocking_chair, "pine": pine, "tree": tree, "bush": bush, "grass": grass, "flower": flower, "wheat": wheat, "rock": rock, "fence": fence, "well": well, "house": house, "barn": barn, "ambulance": ambulance,
       "straw-hat": straw_hat, "lantern": lantern, "street-lamp": street_lamp, "bench": bench, "crate": crate, "table": table, "chair": chair}


def make(name, seed=0, **look):
    if name not in KIT:
        raise ValueError(f"unknown prop {name}. Props: {', '.join(KIT)}")
    return KIT[name](random.Random(seed), **{k: v for k, v in look.items() if v is not None})
