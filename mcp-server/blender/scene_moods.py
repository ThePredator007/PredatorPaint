"""Times of day and weather: sky, light, haze. A scene names one and may change single values."""

# sky: (degrees above the horizon, color). key: sun or moon light (turn, height above the horizon, color, strength).
# air: light from everywhere. fog: color and how much of a thing 100 m away disappears (0 to 1).
MOODS = {
    "day": {"sky": [(-5, "#dff0f2"), (4, "#c4e4f4"), (30, "#7fc1ea"), (70, "#4c97d6")], "key": (-135, 48, "#fff0d2", 3.4), "air": ("#a9c4e0", 0.75),
            "fog": ("#cfe5ee", 0.4), "clouds": 0.45, "cloud": ("#c5d6e6", "#ffffff"), "body": {"turn": 40, "high": 40, "size": 3, "color": "#fff6d8"}},
    "golden": {"sky": [(-5, "#ffe2a4"), (5, "#ffd08a"), (22, "#f5b183"), (60, "#a89bbf")], "key": (-112, 24, "#ffc988", 3.6), "air": ("#c0a8c0", 0.85),
               "fog": ("#ffd296", 0.5), "clouds": 0.4, "cloud": ("#d99a8c", "#ffe9c4"), "body": {"turn": 18, "high": 9, "size": 3.2, "color": "#fff3c8"}},
    "sunset": {"sky": [(-5, "#ffb45e"), (4, "#fb8f56"), (16, "#c9617a"), (45, "#59407f")], "key": (-78, 13, "#ff9e5c", 3.4), "air": ("#8d7ab4", 0.75),
               "fog": ("#e88a66", 0.5), "clouds": 0.5, "cloud": ("#74426f", "#ffb27a"), "body": {"turn": 12, "high": 4, "size": 3.6, "color": "#ffe7a6"}},
    "dusk": {"sky": [(-5, "#e79a72"), (5, "#a8677f"), (20, "#4c4a80"), (60, "#1c2550")], "key": (-115, 28, "#b49ad0", 1.5), "air": ("#6a70ae", 0.8),
             "fog": ("#6f5a80", 0.5), "clouds": 0.4, "cloud": ("#3c3866", "#c47d84"), "stars": 0.3},
    "night": {"sky": [(-5, "#33507a"), (4, "#2a446e"), (20, "#182a50"), (60, "#0a1330")], "key": (-50, 42, "#8fb0f0", 1.0), "air": ("#40588f", 0.5),
              "fog": ("#2b4570", 0.55), "clouds": 0.22, "cloud": ("#1c2f56", "#4a6496"), "stars": 1,
              "body": {"turn": -20, "high": 15, "size": 2.4, "color": "#f1f3e4", "crescent": True, "glow": 0.55}},
    "storm": {"sky": [(-5, "#6d7f8c"), (5, "#5c6d7b"), (25, "#434f5e"), (60, "#2f3846")], "key": (-40, 60, "#b8c8d8", 0.9), "air": ("#7f90a4", 0.75),
              "fog": ("#66788a", 0.75), "clouds": 0.95, "cloud": ("#39444f", "#74828f")},
    "dawn": {"sky": [(-5, "#ffe0b8"), (5, "#f8c2b0"), (20, "#b7a9cf"), (60, "#6f8cc4")], "key": (105, 20, "#ffcfa0", 2.8), "air": ("#a2aad0", 0.8),
             "fog": ("#e6cfcf", 0.7), "clouds": 0.3, "cloud": ("#b795b4", "#ffe4cc"), "body": {"turn": 30, "high": 5, "size": 3, "color": "#fff1cf"}},
}


def read(name, changes):
    if name not in MOODS:
        raise ValueError(f"unknown time {name}. Use one of: {', '.join(MOODS)}")
    out = {**MOODS[name], "name": name}
    for k, v in (changes or {}).items():
        if k == "fog":
            out["fog"] = (out["fog"][0], v)
        elif k == "sun":
            t, h, c, e = out["key"]
            out["key"] = (v.get("turn", t), v.get("height", h), v.get("color", c), e * v.get("strength", 1))
        elif k == "moon":
            if out.get("body"):
                out["body"] = {**out["body"], **{"high" if a == "height" else a: b for a, b in v.items()}}
        elif k == "air":
            out["air"] = (out["air"][0], out["air"][1] * v)
        elif k == "sky":
            out["sky"] = [(p, c) for (p, _), c in zip(out["sky"], v)]
        else:
            out[k] = v
    return out
