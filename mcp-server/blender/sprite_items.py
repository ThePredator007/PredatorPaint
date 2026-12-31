"""3D items worn by a character: colors of the tiers, and any model file. Built-in items come from weapons.py.

Items are built with the grip at the origin, pointing up +Z, blade width along X, flat side along Y,
in units of the character's height.
"""
import bpy
from mathutils import Matrix, Vector

TIERS = {  # metal, accent, handle, gem
    "iron": ("#6f7780", "#4f565e", "#5a3a22", "#8a949e"),
    "steel": ("#93a6ba", "#c9962e", "#5a3a22", "#3f7fd0"),
    "gold": ("#d9a429", "#a8651a", "#6b2f1c", "#c8323a"),
    "fire": ("#d9571e", "#f0b02a", "#3c2320", "#ffd34a"),
    "ice": ("#62b4dc", "#d5eef8", "#2c4a7c", "#a6f0ff"),
    "poison": ("#5f9c3a", "#b7d43c", "#3b2f4c", "#c4ff4a"),
    "arcane": ("#8257c9", "#d8a93a", "#33265c", "#e08cff"),
    "shadow": ("#443f5c", "#8d2f4a", "#241d30", "#ff4a6b"),
}


def linear(hex_color):
    out = []
    for i in (1, 3, 5):
        c = int(hex_color[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1)


def prepare_model(objects, axis, grip_at, length, gun=False):
    """Joins an imported model and normalizes it to the item convention.

    gun: axis is the barrel and the model stands upright, as it is meant to be seen.
    """
    meshes = [o for o in objects if o.type == "MESH"]
    if not meshes:
        return None
    dg = bpy.context.evaluated_depsgraph_get()
    joined = []
    for o in meshes:
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
        me.transform(o.matrix_world)
        n = bpy.data.objects.new("item", me)
        bpy.context.scene.collection.objects.link(n)
        joined.append(n)
    for o in objects:
        bpy.data.objects.remove(o)
    if len(joined) > 1:
        with bpy.context.temp_override(active_object=joined[0], object=joined[0], selected_objects=joined, selected_editable_objects=joined):
            bpy.ops.object.join()
    obj = joined[0]
    pts = [v.co for v in obj.data.vertices]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    size = hi - lo
    order = sorted(range(3), key=lambda i: -size[i])
    sign = 1
    if axis:
        up = "xyz".index(axis[-1])
        sign = -1 if axis.startswith("-") else 1
        order = [up] + [i for i in order if i != up]
    z = Vector([sign if i == order[0] else 0 for i in range(3)])
    x = Vector([1 if i == order[1] else 0 for i in range(3)])
    if gun:  # barrel along +X, top along +Z
        x, z = z, Vector((0, 0, 1)) if order[0] != 2 else Vector((0, -1, 0))
    y = z.cross(x)
    rot = Matrix((x, y, z)).to_4x4()
    mid = (lo + hi) / 2
    long = x if gun else z
    start = mid - long * size[order[0]] / 2
    grip = start + long * size[order[0]] * grip_at
    if gun:  # the handle is the lower part
        grip -= z * size["xyz".index("z" if order[0] != 2 else "y")] * 0.25
    obj.data.transform(Matrix.Scale(length / size[order[0]], 4) @ rot @ Matrix.Translation(-grip))
    return obj
