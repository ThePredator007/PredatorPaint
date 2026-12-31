"""Ready machines, written in the same words as own ones: joints and parts in centimeters. See machine_builder.py."""

ACROSS, AHEAD = [0, 0, 90], [90, 0, 0]
RED = "#ff4030"


def p(shape, at, size=None, color="color", on=None, **k):
    return {"shape": shape, "at": list(at), **({"size": list(size)} if size is not None else {}), "color": color, **({"on": on} if on else {}), **k}


def j(name, type, at, on="body", **k):
    return {"name": name, "type": type, "at": list(at), "on": on, **k}


def rod(a, b, r, color="dark", **k):
    return {"shape": "tube", "points": [list(a), list(b)], "radius": r, "color": color, **k}


def lamps(x, y, z, r=9, back=None, low=None):
    """Two lights in front and two red ones behind."""
    out = [p("cylinder", (x, y, z), (r * 2, r * 2, 3), "accent", rotate=AHEAD, mirror=True, name="lights"), p("ball", (x, y + 1, z), (r * 1.6, r * 0.9, r * 1.6), "light", mirror=True, name="lights")]
    if back is not None:
        out.append(p("box", (x, back, low or z), (r * 1.7, 3, r), RED, material="glow", mirror=True, name="lights"))
    return out


def car():
    return dict(color="#d8433a", accent="#c6cad1", joints=[
        j("front-wheel", "wheel", (54, 90, 0), mirror=True, radius=26, width=20, steer=True), j("back-wheel", "wheel", (54, -88, 0), mirror=True, radius=26, width=20),
    ], parts=[
        p("plate", (0, 0, 0), None, points=[[-142, 22], [-146, 50], [-138, 66], [-70, 70], [60, 68], [128, 58], [146, 44], [144, 22]], thickness=122, bevel=0.12),
        p("box", (0, 0, 21), (112, 270, 8), "dark"),
        p("cylinder", (60.6, 90, 28), (64, 64, 3), "#14161a", rotate=ACROSS, mirror=True, material="cloth"), p("cylinder", (60.6, -88, 28), (64, 64, 3), "#14161a", rotate=ACROSS, mirror=True, material="cloth"),
        p("box", (0, -20, 86), (110, 150, 38), "glass", taper=[0.8, 0.62], bevel=0.25, name="cabin"), p("box", (0, -20, 106), (92, 98, 6), bevel=0.5, name="cabin"),
        rod((55, 52, 68), (43, 26, 106), 3.4, "color", mirror=True, name="cabin"), rod((55, -93, 68), (43, -66, 106), 4.4, "color", mirror=True, name="cabin"), rod((55.5, -18, 68), (44, -20, 106), 3.4, "color", mirror=True, name="cabin"),
        p("box", (0, 147, 30), (118, 10, 13), "accent", bevel=0.5, name="bumpers"), p("box", (0, -146, 30), (118, 10, 13), "accent", bevel=0.5, name="bumpers"),
        p("box", (0, 145, 45), (56, 4, 9), "dark"), p("box", (61.5, -4, 54), (2, 10, 3), "accent", mirror=True), p("box", (66, 44, 74), (12, 7, 9), mirror=True, bevel=0.5),
        p("box", (0, 0, 69.6), (22, 0.1, 0.1), "accent"), *lamps(46, 145, 43, 7, -149, 54),
    ])


def truck():
    wheel = dict(mirror=True, radius=30, width=24)
    return dict(color="#3f74b8", accent="#c4beae", joints=[
        j("front-wheel", "wheel", (58, 128, 0), steer=True, **wheel), j("middle-wheel", "wheel", (58, -76, 0), **wheel), j("back-wheel", "wheel", (58, -142, 0), **wheel),
    ], parts=[
        p("box", (0, 0, 40), (70, 380, 14), "dark"), p("box", (0, 130, 62), (134, 104, 42), bevel=0.25), p("box", (0, 118, 106), (126, 78, 52), bevel=0.25, taper=[0.92, 0.86], name="cab"),
        p("box", (0, 148, 108), (104, 14, 34), "glass", rotate=[-10, 0, 0]), p("box", (58, 120, 110), (10, 46, 30), "glass", mirror=True),
        p("box", (0, 183, 58), (70, 5, 26), "dark", material="steel"), p("box", (0, 184.5, 52), (72, 4, 3), "accent", copies={"count": 3, "step": [0, 0, 7]}), p("box", (0, 184, 36), (138, 12, 14), "accent", bevel=0.4, name="bumpers"),
        p("box", (0, -78, 106), (140, 232, 116), "accent", bevel=0.06, name="cargo"), p("box", (71, -170, 106), (3, 6, 108), "dark", copies={"count": 5, "step": [0, 45, 0]}, mirror=True, name="cargo"),
        p("box", (0, -195, 106), (3, 3, 104), "dark", name="cargo"), p("cylinder", (62, 66, 118), (10, 10, 90), "dark", material="steel", mirror=True, name="exhaust"),
        p("cylinder", (54, 24, 40), (28, 28, 66), "dark", rotate=AHEAD, mirror=True, material="steel"), p("box", (74, 158, 104), (6, 8, 24), "dark", mirror=True), *lamps(52, 183, 60, 9, -195, 44),
    ])


def jeep():
    wheel = dict(mirror=True, radius=32, width=24, style="offroad")
    return dict(color="#6d7a48", accent="#3a3f30", material="steel", joints=[j("front-wheel", "wheel", (56, 84, 0), steer=True, **wheel), j("back-wheel", "wheel", (56, -80, 0), **wheel)], parts=[
        p("box", (0, 0, 42), (92, 262, 16), "dark"), p("box", (0, 88, 66), (88, 90, 32), bevel=0.2, taper=[0.94, 1]), p("box", (0, -44, 60), (100, 172, 22), bevel=0.15),
        p("box", (48, -86, 76), (8, 88, 22), mirror=True, bevel=0.2), p("box", (0, -130, 76), (100, 6, 24), bevel=0.2),
        p("plate", (57, 84, 72), None, points=[[-44, -14], [-34, 2], [34, 2], [46, -12], [40, -12], [30, -4], [-28, -4], [-38, -14]], thickness=30, mirror=True, color="accent"),
        p("plate", (57, -80, 72), None, points=[[-44, -14], [-34, 2], [34, 2], [44, -14], [38, -14], [30, -4], [-28, -4], [-38, -14]], thickness=30, mirror=True, color="accent"),
        p("box", (0, 40, 98), (86, 4, 34), "glass", rotate=[-14, 0, 0], name="windshield"), rod((45, 46, 80), (45, 36, 116), 3, mirror=True, name="windshield"), rod((-45, 36, 116), (45, 36, 116), 3, name="windshield"),
        p("box", (24, -14, 76), (32, 32, 12), "dark", mirror=True, bevel=0.4, name="seats"), p("box", (24, -32, 92), (32, 10, 38), "dark", mirror=True, rotate=[-10, 0, 0], bevel=0.5, name="seats"),
        p("ring", (24, 20, 90), (26, 26, 5), "dark", thickness=4, rotate=[-55, 0, 0]), rod((44, -52, 70), (42, -52, 126), 4, mirror=True, name="roll-bar"), rod((-42, -52, 126), (42, -52, 126), 4, name="roll-bar"), rod((43, -120, 74), (42, -52, 126), 4, mirror=True, name="roll-bar"),
        p("cylinder", (0, -140, 74), (56, 56, 18), "dark", rotate=AHEAD, name="spare-wheel"), p("cylinder", (0, -150, 74), (30, 30, 3), "accent", rotate=AHEAD, name="spare-wheel"),
        p("box", (-24, 134.5, 66), (5, 3, 20), "#15171a", copies={"count": 5, "step": [12, 0, 0]}), p("box", (0, 142, 42), (110, 10, 12), "dark", material="steel", name="bumpers"), *lamps(35, 133, 70, 8, -133, 62),
    ])


def motorcycle():
    return dict(color="#e08a1e", accent="#bcc1c9", joints=[j("front-wheel", "wheel", (0, 70, 0), radius=31, width=13, steer=True), j("back-wheel", "wheel", (0, -66, 0), radius=31, width=17)], parts=[
        p("plate", (0, 0, 0), None, "dark", points=[[-30, 34], [-34, 58], [30, 62], [36, 40], [18, 26], [-18, 26]], thickness=20, material="steel"), p("cylinder", (0, 6, 52), (26, 22, 26), "accent", rotate=[-18, 0, 0], material="steel", copies={"count": 2, "step": [0, -20, 0]}),
        p("ball", (0, 22, 76), (32, 62, 28)), p("plate", (0, 0, 0), None, "dark", points=[[-6, 70], [-12, 78], [-44, 78], [-72, 88], [-76, 82], [-48, 66]], thickness=24, bevel=0.5), p("plate", (0, 0, 0), None, points=[[-58, 74], [-88, 82], [-92, 74], [-60, 62]], thickness=16),
        rod((9, 70, 31), (9, 44, 86), 3.2, "accent", mirror=True, material="steel"), p("plate", (0, 0, 0), None, points=[[46, 62], [74, 69], [96, 58], [92, 54], [74, 63], [50, 58]], thickness=15),
        rod((-32, 32, 100), (32, 32, 100), 2.4, "dark"), p("cylinder", (30, 31, 100), (7, 7, 16), "#14161a", rotate=ACROSS, mirror=True), p("ball", (0, 56, 84), (24, 18, 24), "dark"), p("ball", (0, 60, 84), (19, 15, 19), "light", name="lights"),
        p("plate", (0, 0, 0), None, "glass", points=[[42, 94], [54, 96], [36, 116], [33, 114]], thickness=26, name="windshield"), rod((9, -66, 31), (9, -16, 40), 3, "accent", mirror=True, material="steel"),
        p("cylinder", (14, -58, 38), (11, 11, 64), "accent", rotate=[82, 0, 0], material="steel", mirror=True, name="exhaust"), p("box", (0, -93, 76), (12, 4, 6), RED, material="glow", name="lights"), rod((10, -52, 34), (9, -46, 70), 2.2, "accent", mirror=True),
    ])


def tank():
    return dict(color="#6f7a45", accent="#4c5432", material="cloth", joints=[
        j("track", "track", (62, 0, 0), mirror=True, size=[36, 252, 56]), j("turret", "turret", (0, -12, 80)), j("cannon", "gun", (0, 44, 18), on="turret", style="cannon", length=136, caliber=13),
    ], parts=[
        p("plate", (0, 0, 0), None, points=[[-122, 34], [-126, 72], [-108, 80], [66, 80], [122, 58], [108, 32]], thickness=92), p("box", (62, -4, 65), (40, 250, 5), mirror=True, name="fenders"), p("box", (62, 120, 58), (40, 5, 16), mirror=True, rotate=[-40, 0, 0], name="fenders"),
        p("box", (62, -92, 75), (32, 48, 16), "accent", mirror=True, name="boxes"), p("box", (81.5, 0, 50), (3, 236, 18), mirror=True, name="skirts"), p("box", (0, -100, 82), (66, 40, 5), "accent"), p("box", (0, -114, 85), (56, 4, 3), "dark", copies={"count": 5, "step": [0, 7, 0]}),
        p("cylinder", (30, -128, 66), (13, 13, 26), "dark", rotate=AHEAD, mirror=True, material="steel", name="exhaust"), *lamps(40, 102, 72, 7, -126, 52),
        p("plate", (0, 0, 18), None, plane="top", points=[[-30, 52], [30, 52], [52, 14], [48, -48], [30, -62], [-30, -62], [-48, -48], [-52, 14]], thickness=34, on="turret", bevel=0.4), p("cylinder", (0, 0, 0), (84, 84, 8), "dark", on="turret"),
        p("cylinder", (17, -18, 38), (36, 36, 9), "accent", on="turret", name="hatch"), p("cylinder", (17, -18, 43), (28, 28, 4), on="turret", name="hatch"), p("box", (-24, 6, 38), (18, 14, 9), "accent", on="turret"), p("box", (-24, 13.5, 38), (13, 2, 5), "glass", on="turret"),
        p("box", (0, -70, 18), (72, 18, 22), "accent", on="turret", name="basket"), rod((-38, -48, 30), (-42, -60, 108), 1.3, "dark", on="turret", name="antenna"), p("cylinder", (48, 26, 26), (8, 8, 15), "dark", rotate=[70, 0, 0], on="turret", mirror=True, copies={"count": 3, "step": [1.5, -11, 0]}, name="launchers"),
    ])


def helicopter():
    return dict(color="#4f6f8c", accent="#e8c040", fly=70, joints=[
        j("rotor", "rotor", (0, -4, 148), radius=138, blades=4), j("tail-rotor", "rotor", (9, -196, 112), axis="right", radius=32, blades=4), j("gun", "gun", (0, 72, 28), style="machine-gun", length=56, caliber=8),
    ], parts=[
        p("ball", (0, 8, 78), (98, 186, 92)), p("ball", (0, 44, 84), (88, 130, 74), "glass"), p("plate", (0, 0, 0), None, points=[[-40, 60], [-60, 106], [-190, 108], [-190, 94], [-80, 66]], thickness=24, bevel=0.6),
        p("plate", (0, 0, 0), None, points=[[-172, 104], [-196, 146], [-212, 146], [-200, 98]], thickness=7, color="accent"), p("box", (0, -176, 104), (84, 20, 4), "accent", name="tail-wing"), p("box", (0, -14, 124), (46, 92, 22), bevel=0.5), p("cylinder", (0, -4, 138), (12, 12, 26), "dark", material="steel"),
        p("cylinder", (26, -26, 126), (18, 18, 44), "dark", rotate=AHEAD, mirror=True, material="steel"), rod((44, -72, 5), (44, 84, 5), 3.6, "dark", mirror=True, name="skids"), rod((44, 40, 5), (28, 34, 44), 2.8, "dark", mirror=True, name="skids"), rod((44, -34, 5), (28, -30, 44), 2.8, "dark", mirror=True, name="skids"),
        p("box", (0, 26, 122), (5, 92, 3), "color"), p("box", (47, -28, 78), (3, 44, 50), "accent", mirror=True, bevel=0.3, name="doors"), p("ball", (0, 98, 52), (16, 12, 16), "light", name="lights"),
    ])


def plane():
    return dict(color="#d64a3c", accent="#cfc9ba", fly=110, parks=True, joints=[
        j("wheel", "wheel", (38, 34, 0), mirror=True, radius=17, width=10, style="disc"), j("propeller", "rotor", (0, 126, 82), axis="forward", radius=52, blades=3), j("gun", "gun", (58, 34, 78), mirror=True, style="machine-gun", length=44, caliber=6),
    ], parts=[
        p("cylinder", (0, 92, 82), (62, 62, 58), "accent", rotate=AHEAD, bevel=0.4), p("cylinder", (0, 122, 82), (40, 40, 3), "dark", rotate=AHEAD), p("cylinder", (0, -30, 82), (60, 60, 190), rotate=[-90, 0, 0], taper=0.34),
        p("plate", (0, 0, 70), None, plane="top", points=[[-152, 46], [-160, 34], [-152, 2], [-30, -8], [30, -8], [152, 2], [160, 34], [152, 46], [30, 58], [-30, 58]], thickness=9, bevel=0.7), p("box", (132, 24, 70), (22, 46, 10.4), "accent", mirror=True, name="stripes"),
        p("plate", (0, 0, 88), None, plane="top", points=[[-58, -104], [-62, -114], [-54, -130], [54, -130], [62, -114], [58, -104], [0, -88]], thickness=6, bevel=0.7), p("plate", (0, 0, 0), None, "accent", points=[[-92, 88], [-112, 136], [-132, 138], [-130, 84]], thickness=6),
        p("ball", (0, 16, 110), (38, 62, 38), "glass"), p("plate", (0, 0, 0), None, points=[[-6, 104], [-44, 108], [-90, 90], [0, 90]], thickness=26, bevel=0.6), rod((38, 34, 17), (24, 36, 66), 4, mirror=True, name="gear"), rod((-38, 34, 17), (38, 34, 17), 2.4), p("ball", (0, -122, 70), (12, 18, 18), "dark"), rod((0, -118, 78), (0, -128, 60), 3),
    ])


def boat():
    return dict(color="#cfc9bb", accent="#b83a34", floats=True, joints=[j("propeller", "rotor", (0, -148, 16), axis="forward", radius=15, blades=3, when="drive")], parts=[
        p("plate", (0, 0, 40), None, plane="top", points=[[-56, -132], [56, -132], [62, -60], [58, 40], [36, 104], [0, 146], [-36, 104], [-58, 40], [-62, -60]], thickness=38, bevel=0.3), p("plate", (0, 0, 14), None, "accent", plane="top", points=[[-46, -128], [46, -128], [52, -60], [46, 40], [28, 94], [0, 126], [-28, 94], [-46, 40], [-52, -60]], thickness=28, bevel=0.5),
        p("plate", (0, 0, 60), None, "accent", plane="top", points=[[-58, -134], [58, -134], [64, -60], [60, 41], [37, 106], [0, 149], [-37, 106], [-60, 41], [-64, -60]], thickness=5), p("plate", (0, 0, 62), None, "#a8794a", plane="top", points=[[-50, -126], [50, -126], [56, -60], [52, 38], [32, 98], [0, 136], [-32, 98], [-52, 38], [-56, -60]], thickness=4, material="wood"),
        p("box", (0, 0, 88), (74, 76, 50), bevel=0.2, name="cabin"), p("box", (0, 0, 100), (76, 62, 18), "glass", name="cabin"), p("box", (0, 39, 100), (60, 2, 18), "glass", name="cabin"), p("box", (0, 2, 116), (86, 92, 7), "accent", bevel=0.5, name="cabin"),
        p("cylinder", (0, -14, 134), (20, 20, 32), "accent", name="funnel"), p("cylinder", (0, -14, 148), (22, 22, 7), "dark", name="funnel"), rod((0, 22, 118), (0, 22, 170), 1.8, name="mast"), p("plate", (0, 0, 0), None, "accent", points=[[20, 168], [-8, 160], [20, 150]], thickness=2, name="mast"),
        p("ring", (39.5, -28, 80), (24, 24, 6), "#ff7a2a", rotate=ACROSS, thickness=6, mirror=True, name="lifebuoys"), p("box", (0, -82, 72), (52, 34, 18), "#7c5530", material="wood", name="cargo"), rod((0, -140, 56), (0, -148, 16), 4), p("box", (0, -142, 60), (20, 20, 26), "dark", bevel=0.4), p("ball", (0, 40, 124), (12, 10, 12), "light", name="lights"),
    ])


def spaceship():
    return dict(color="#bfc5cf", accent="#2f5fd0", light="#5ce1ff", fly=70, joints=[j("gun", "gun", (112, 20, 62), mirror=True, style="laser", length=78, caliber=9)], parts=[
        p("plate", (0, 0, 64), None, plane="top", points=[[-12, 150], [12, 150], [30, 60], [40, -40], [34, -108], [-34, -108], [-40, -40], [-30, 60]], thickness=32, bevel=0.6), p("ball", (0, 30, 80), (40, 88, 36), "glass", name="cockpit"), p("box", (0, -46, 86), (32, 88, 18), "accent", bevel=0.5),
        p("plate", (0, 0, 60), None, plane="top", points=[[28, 46], [116, -12], [128, -78], [104, -84], [30, -72]], thickness=9, mirror=True, bevel=0.5, name="wings"), p("plate", (0, 0, 65.2), None, "accent", plane="top", points=[[74, 6], [98, -9], [108, -76], [84, -76]], thickness=2, mirror=True, name="wings"),
        p("plate", (30, 0, 0), None, "accent", points=[[-56, 74], [-88, 118], [-112, 118], [-104, 72]], thickness=6, mirror=True, name="fins"), p("cylinder", (24, -106, 64), (34, 34, 36), "dark", rotate=AHEAD, mirror=True, material="steel"), p("cylinder", (24, -124, 64), (27, 27, 3), "light", rotate=AHEAD, mirror=True), p("cylinder", (24, -139, 64), (5, 5, 34), "light", rotate=AHEAD, taper=4.6, mirror=True, name="flames"),
        p("box", (0, 100, 82), (16, 50, 3), "accent"), p("box", (29, 66, 66), (3, 30, 5), "dark", mirror=True, rotate=[0, 10, 0]), p("cylinder", (112, 0, 62), (15, 15, 56), "dark", rotate=AHEAD, mirror=True, material="steel"),
    ])


def drone():
    return dict(color="#c6cad2", accent="#ff8a2a", light="#5ce1ff", fly=112, joints=[
        j("front-rotor", "rotor", (52, 46, 32), mirror=True, radius=32, blades=2), j("back-rotor", "rotor", (52, -46, 32), mirror=True, radius=32, blades=2), j("camera", "head", (0, 26, 10)),
    ], parts=[
        p("ball", (0, 0, 20), (54, 72, 28)), p("box", (0, -2, 32), (26, 40, 7), "accent", bevel=0.6), rod((14, 14, 20), (52, 46, 24), 4, "dark", mirror=True), rod((14, -14, 20), (52, -46, 24), 4, "dark", mirror=True),
        p("cylinder", (52, 46, 24), (13, 13, 16), "accent", mirror=True), p("cylinder", (52, -46, 24), (13, 13, 16), "accent", mirror=True), rod((18, 12, 10), (24, 16, 0), 2, "dark", mirror=True, name="feet"), rod((18, -14, 10), (24, -18, 0), 2, "dark", mirror=True, name="feet"),
        p("ball", (0, 4, 0), (24, 24, 22), "dark", on="camera"), p("cylinder", (0, 15, 0), (14, 14, 6), "light", rotate=AHEAD, on="camera"), p("box", (0, -36, 22), (10, 4, 4), RED, material="glow", name="lights"),
    ])


def turret():
    return dict(color="#8b95a3", accent="#d8a030", material="steel", joints=[j("turret", "turret", (0, 0, 58)), j("gun", "gun", (0, 26, 26), on="turret", style="machine-gun", count=2, length=74, caliber=11)], parts=[
        p("cylinder", (0, 0, 7), (118, 118, 14), "dark", sides=8), p("cylinder", (0, 0, 17), (92, 92, 8), "accent", sides=8), p("cylinder", (0, 0, 38), (44, 44, 40), "dark"), p("box", (0, 42, 24), (15, 34, 26), rotate=[-32, 0, 0], copies={"count": 4, "around": "up"}),
        p("cylinder", (0, 0, 0), (66, 66, 9), "accent", on="turret"), p("box", (0, -4, 26), (64, 62, 42), on="turret", bevel=0.25, taper=[0.84, 0.8]), p("box", (39, -4, 26), (18, 40, 32), "accent", on="turret", mirror=True, bevel=0.25, name="boxes"),
        p("ball", (0, 18, 48), (20, 18, 16), "dark", on="turret"), p("ball", (0, 24, 49), (11, 10, 9), RED, material="glow", on="turret"), rod((-22, -22, 44), (-24, -26, 84), 1.4, on="turret", name="antenna"),
    ])


def mech():
    return dict(color="#c8683a", accent="#c9c2b2", material="steel", joints=[
        j("leg", "leg", (34, 0, 112), mirror=True, foot=[8, 6], knee="back", thick=25, style="heavy"), j("cabin", "turret", (0, 0, 122)), j("gun", "gun", (72, 18, 42), on="cabin", mirror=True, style="gatling", length=80, caliber=21),
    ], parts=[
        p("box", (0, 0, 108), (54, 44, 26), "dark", bevel=0.3, material="steel"), p("cylinder", (0, 0, 120), (42, 42, 12), "accent"),
        p("plate", (0, 0, 0), None, on="cabin", points=[[-48, 10], [-54, 58], [-34, 84], [26, 84], [58, 50], [54, 16], [34, 2], [-34, 2]], thickness=86, bevel=0.16), p("box", (0, 45, 62), (66, 30, 30), "glass", on="cabin", rotate=[-42, 0, 0], bevel=0.2), p("box", (0, 58, 28), (54, 6, 14), "accent", on="cabin"),
        p("box", (56, 4, 44), (34, 40, 40), "accent", on="cabin", mirror=True, bevel=0.3, name="shoulders"), p("cylinder", (26, -50, 60), (20, 20, 46), "dark", on="cabin", mirror=True, name="exhaust"), p("box", (30, 6, 88), (22, 56, 12), "accent", on="cabin", mirror=True, bevel=0.3, name="roof"),
        p("ball", (34, 57, 34), (11, 7, 11), "light", on="cabin", mirror=True, name="lights"), rod((-30, -34, 84), (-32, -42, 132), 1.6, on="cabin", name="antenna"),
    ])


def robot_dog():
    leg = dict(mirror=True, knee="back", thick=12)
    return dict(color="#e8c02c", accent="#30343c", joints=[j("front-leg", "leg", (22, 36, 58), foot=[3, 3], **leg), j("back-leg", "leg", (22, -36, 58), foot=[3, 3], **leg), j("head", "head", (0, 50, 72))], parts=[
        p("box", (0, 0, 64), (36, 104, 26), bevel=0.35), p("box", (0, 0, 78), (24, 66, 7), "accent", bevel=0.5), p("box", (19, 0, 66), (3, 44, 12), "accent", mirror=True), p("cylinder", (20, 36, 60), (24, 24, 14), "accent", rotate=ACROSS, mirror=True), p("cylinder", (20, -36, 60), (24, 24, 14), "accent", rotate=ACROSS, mirror=True),
        rod((0, -4, -4), (0, 12, 10), 7, "dark", on="head"), p("box", (0, 22, 14), (30, 38, 24), on="head", bevel=0.35), p("box", (0, 41, 14), (25, 3, 15), "#14161a", on="head", material="glass"), p("ball", (7, 42.5, 15), (7, 4, 7), "#4fe3ff", on="head", material="glow", mirror=True),
        rod((9, 12, 25), (12, 8, 40), 1.4, on="head", mirror=True, name="antenna"), p("ball", (12, 8, 41), (4.5, 4.5, 4.5), "light", on="head", mirror=True, name="antenna"), p("tube", (0, 0, 0), None, "accent", points=[[0, -52, 68], [0, -66, 74], [0, -76, 90]], radius=[3, 2.4, 1.6], name="tail"),
    ])


def spider_bot():
    leg = dict(mirror=True, knee="out", thick=13, style="thin")
    return dict(color="#5b6476", accent="#d8432e", light="#ff4030", material="steel", joints=[
        j("front-leg", "leg", (24, 22, 44), foot=[52, 40], **leg), j("middle-leg", "leg", (28, -2, 44), foot=[62, 0], **leg), j("back-leg", "leg", (24, -26, 44), foot=[52, -40], **leg), j("head", "head", (0, 30, 48)), j("gun", "gun", (0, -8, 76), style="laser", length=56, caliber=9),
    ], parts=[
        p("ball", (0, -8, 48), (66, 82, 38)), p("cylinder", (0, -8, 44), (72, 86, 7), "accent"), p("dome", (0, -10, 66), (42, 48, 14), "accent"),
        p("ball", (0, 12, 0), (42, 34, 28), on="head"), p("ball", (0, 26, 2), (17, 9, 15), "light", on="head"), p("ball", (13, 22, 6), (8, 7, 8), "light", on="head", mirror=True), rod((10, 24, -9), (6, 38, -15), 2.4, "dark", on="head", mirror=True, name="jaws"),
    ])


def crawler_bot():
    return dict(color="#e0a030", accent="#6a7078", joints=[j("track", "track", (34, 0, 0), mirror=True, size=[24, 92, 36], wheels=3), j("body-turn", "turret", (0, -6, 44)), j("arm", "arm", (37, 8, 36), on="body-turn", mirror=True, length=50, thick=10, hand="claw"), j("head", "head", (0, 4, 58), on="body-turn")], parts=[
        p("box", (0, 0, 30), (46, 72, 22), "dark", material="steel"), p("cylinder", (0, -6, 42), (34, 34, 10), "accent"),
        p("box", (0, 0, 24), (56, 48, 44), on="body-turn", bevel=0.2), p("box", (0, 25, 28), (38, 3, 22), "accent", on="body-turn"), p("box", (-9, 27, 32), (12, 2, 5), "light", on="body-turn"), p("box", (9, 27, 32), (12, 2, 5), RED, material="glow", on="body-turn"), p("box", (0, 27, 22), (30, 2, 3), "dark", on="body-turn", copies={"count": 2, "step": [0, 0, -6]}), p("box", (0, -28, 26), (38, 12, 32), "accent", on="body-turn", bevel=0.4, name="backpack"),
        rod((0, 0, -14), (0, 4, 8), 4.5, on="head"), p("cylinder", (12, 8, 16), (23, 23, 30), on="head", rotate=AHEAD, mirror=True), p("cylinder", (12, 23.5, 16), (19, 19, 3), "#14161a", on="head", rotate=AHEAD, mirror=True, material="glass"), p("ball", (12, 24, 16), (9, 5, 9), "#6fd8ff", on="head", material="glow", mirror=True), p("box", (12, 10, 29), (24, 22, 3), "accent", on="head", mirror=True, rotate=[6, 0, 8]),
    ])


def hover_bot():
    return dict(color="#c9cdd6", accent="#3aa0a8", light="#5ce1ff", fly=62, joints=[j("arm", "arm", (33, 2, 62), mirror=True, length=46, thick=8, hand="claw"), j("head", "head", (0, 0, 86))], parts=[
        p("ball", (0, 0, 54), (62, 58, 62)), p("ring", (0, 0, 52), (65, 61, 8), "accent", thickness=5), p("cylinder", (0, 0, 18), (30, 30, 14), "dark", taper=1.4, material="steel"), p("cylinder", (0, 0, 7), (18, 18, 10), "light", taper=1.6, name="jet"), p("cylinder", (0, 28, 58), (18, 18, 5), "light", rotate=[82, 0, 0]),
        p("ball", (0, 0, 14), (50, 46, 38), on="head"), p("ball", (0, 9, 14), (43, 34, 25), "#15181d", on="head", material="glass"), p("ball", (9, 25, 15), (8, 4, 11), "light", on="head", mirror=True), p("cylinder", (25, 0, 14), (15, 15, 6), "accent", on="head", rotate=ACROSS, mirror=True), rod((0, -4, 32), (0, -4, 46), 1.4, on="head", name="antenna"), p("ball", (0, -4, 47), (6, 6, 6), "accent", on="head", name="antenna"),
    ])


def robot():
    return dict(color="#7f93a8", accent="#e07a30", light="#ffd040", material="steel", joints=[
        j("leg", "leg", (17, 0, 72), mirror=True, foot=[3, 0], knee="forward", thick=16), j("torso", "turret", (0, 0, 80)), j("arm", "arm", (39, 0, 44), on="torso", mirror=True, length=66, thick=14, hand="fist"), j("head", "head", (0, 0, 64), on="torso"),
    ], parts=[
        p("box", (0, 0, 74), (44, 30, 18), "dark", bevel=0.3), p("cylinder", (0, 0, 2), (26, 26, 14), "dark", on="torso"), p("box", (0, 0, 32), (60, 42, 50), on="torso", bevel=0.25, taper=1.12), p("box", (0, 22, 38), (38, 4, 24), "accent", on="torso", bevel=0.3), p("cylinder", (0, 25, 38), (16, 16, 3), "light", on="torso", rotate=AHEAD), p("box", (0, 22, 15), (30, 3, 3), "dark", on="torso", copies={"count": 2, "step": [0, 0, 5]}),
        p("box", (0, -26, 34), (40, 14, 36), "accent", on="torso", bevel=0.3, name="backpack"), p("cylinder", (12, -30, 60), (9, 9, 20), "dark", on="torso", mirror=True, name="exhaust"), p("dome", (41, 0, 50), (30, 34, 18), "accent", on="torso", mirror=True, name="shoulders"),
        p("cylinder", (0, 0, -3), (16, 16, 10), "dark", on="head"), p("box", (0, 1, 16), (38, 34, 30), on="head", bevel=0.3, taper=0.9), p("box", (0, 17, 19), (30, 4, 10), "#14161a", on="head"), p("ball", (7.5, 19, 19), (8, 4, 7), "light", on="head", mirror=True), p("box", (0, 18, 7), (18, 3, 4), "dark", on="head"), p("cylinder", (20, 0, 16), (13, 13, 5), "accent", on="head", rotate=ACROSS, mirror=True), rod((14, 0, 30), (15, -2, 46), 1.4, on="head", name="antenna"), p("ball", (15, -2, 47), (5.5, 5.5, 5.5), "light", on="head", name="antenna"),
    ])


MACHINES = {
    "car": car, "truck": truck, "jeep": jeep, "motorcycle": motorcycle, "tank": tank, "helicopter": helicopter, "plane": plane, "boat": boat, "spaceship": spaceship, "drone": drone,
    "turret": turret, "mech": mech, "robot": robot, "robot-dog": robot_dog, "spider-bot": spider_bot, "crawler-bot": crawler_bot, "hover-bot": hover_bot,
}
