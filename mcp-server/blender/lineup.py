"""Puts preview pictures of a family side by side on one ground line, each with its number."""
import json
import sys

import bpy
import numpy as np

def digit(n):
    """3 x 5 dots."""
    rows = {0: "75557", 1: "26227", 2: "71747", 3: "71717", 4: "55711", 5: "74717", 6: "74757", 7: "71122", 8: "75757", 9: "75717"}[n]
    return np.array([[int(r) >> b & 1 for b in (2, 1, 0)] for r in rows], bool)


def load(path):
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    buf = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(buf)
    return buf.reshape(img.size[1], img.size[0], 4)  # first row = bottom


def main():
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as fh:
        job = json.load(fh)
    cells = []
    for c in job["cells"]:
        a = load(c["file"])[:, :c["width"]]
        back = a[0, 0, :3].copy()
        used = np.argwhere(np.abs(a[..., :3] - back).max(2) > 0.02)
        lo, hi = used.min(0), used.max(0) + 1
        mid, foot = a.shape[1] // 2, int(c["foot"])
        cells.append((a[lo[0]:hi[0], lo[1]:hi[1]], lo[1] - mid, lo[0] - foot))
    left, right = max(-x for _, x, _ in cells) + 6, max(x + a.shape[1] for a, x, _ in cells) + 6
    down, up = max(-y for _, _, y in cells) + 22, max(y + a.shape[0] for a, _, y in cells) + 6
    cols = min(job["perRow"], len(cells))
    rows = -(-len(cells) // cols)
    W, H = left + right, down + up
    sheet = np.ones((rows * H, cols * W, 4), np.float32)
    sheet[..., :3] = back
    for i, (a, x, y) in enumerate(cells):
        x0, y0 = i % cols * W + left, (rows - 1 - i // cols) * H + down
        sheet[y0 + y:y0 + y + a.shape[0], x0 + x:x0 + x + a.shape[1]] = a
        text = str(job["cells"][i]["number"])
        for k, ch in enumerate(text):
            dots = np.kron(digit(int(ch)), np.ones((2, 2), bool))[::-1]
            px = x0 - len(text) * 4 + k * 8
            sheet[y0 - down + 5:y0 - down + 15, px:px + 6][dots] = 1
    img = bpy.data.images.new("sheet", sheet.shape[1], sheet.shape[0], alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(sheet.ravel())
    img.filepath_raw = job["outDir"] + "/sheet.png"
    img.file_format = "PNG"
    img.save()
    with open(job["outDir"] + "/manifest.json", "w", encoding="utf-8") as fh:
        json.dump({"perRow": cols}, fh)
    print("SPRITE_DONE")


main()
