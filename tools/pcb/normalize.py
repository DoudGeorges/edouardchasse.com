"""Normalize an authored PCB assembly before quantization and texture compression in Blender."""
from pathlib import Path
import sys
import bpy
from mathutils import Matrix, Vector

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
from geometry import write_shadow

cache = TOOLS.parents[1] / ".cache/pcb"
source = Path(sys.argv[sys.argv.index("--") + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
bpy.context.view_layer.update()
meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
if not meshes:
    raise ValueError("The GLB contains no mesh geometry.")
boxes = [[obj.matrix_world @ Vector(point) for point in obj.bound_box] for obj in meshes]
points = [p for box in boxes for p in box]
low = Vector([min(p[i] for p in points) for i in range(3)])
high = Vector([max(p[i] for p in points) for i in range(3)])
span = max(high.x - low.x, high.y - low.y)
if span <= 0:
    raise ValueError("The assembly has no planar extent.")
# The widest horizontal solid normally identifies the laminate even on a two-sided PCB.
deck = max(boxes, key=lambda box: (max(p.x for p in box) - min(p.x for p in box)) *
                                  (max(p.y for p in box) - min(p.y for p in box)))
origin = Vector(((high.x + low.x) / 2, (high.y + low.y) / 2, max(p.z for p in deck)))
transform = Matrix.Scale(1 / span, 4) @ Matrix.Translation(-origin)
for obj in bpy.context.scene.objects:
    if obj.parent is None:
        obj.matrix_world = transform @ obj.matrix_world
write_shadow(cache / "shadow.json", [[transform @ p for p in box] for box in boxes])
bpy.ops.export_scene.gltf(filepath=str(cache / "studio.glb"), export_format="GLB", export_yup=True,
                          export_cameras=False, export_lights=False, export_animations=False,
                          export_normals=True, export_texcoords=True)
