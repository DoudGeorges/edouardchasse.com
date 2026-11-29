"""Batch the imported KiCad solids, preserving CAD normals, drilled holes, and placement."""
import json
import math
from pathlib import Path
import re
import sys

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from geometry import write_shadow
CACHE = ROOT / ".cache/pcb"
SOURCE = json.loads((Path(__file__).parent / "source.json").read_text(encoding="utf-8"))
WIDTH = SOURCE["widthMm"] / 1000
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(CACHE / "assembly.glb"))
originals = list(bpy.context.scene.objects)
bpy.context.view_layer.update()

def material(name, rgb, metallic, roughness):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat

tin = material("Tin plating", (.63, .65, .62), .93, .29)
gold = material("Contact plating", (.79, .54, .23), .92, .25)
mold = material("Mold compound", (.021, .023, .022), .015, .53)
ceramic = material("Ceramic", (.25, .145, .085), 0, .49)
ivory = material("Connector housing", (.73, .72, .64), 0, .39)
amber = material("XT30 nylon", (.86, .48, .085), 0, .34)
edge = material("Laminate edge", (.22, .18, .105), 0, .61)
diode = material("Indicator lens", (.27, .36, .20), .04, .33)
steel = material("Brushed steel", (.34, .36, .34), .87, .34)

def board_material(side):
    mat = material(side + " solder mask", (.025, .031, .026), 1, .37)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    def texture(kind, srgb=False):
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(CACHE / f"{side}-{kind}.png"))
        if not srgb: tex.image.colorspace_settings.name = "Non-Color"
        return tex
    links.new(texture("color", True).outputs["Color"], bsdf.inputs["Base Color"])
    pack = nodes.new("ShaderNodeSeparateColor")
    links.new(texture("orm").outputs["Color"], pack.inputs["Color"])
    # artwork.mjs already packs roughness in G and metalness in B. Bind the
    # original image once so glTF samples both channels with the same sampler.
    links.new(pack.outputs["Green"], bsdf.inputs["Roughness"])
    norm = nodes.new("ShaderNodeNormalMap")
    links.new(texture("normal").outputs["Color"], norm.inputs["Color"])
    links.new(norm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat

front, back = board_material("F"), board_material("B")
marked = material("Laser-marked driver", (.021, .023, .022), .015, .52)
mark_node = marked.node_tree.nodes.new("ShaderNodeTexImage")
mark_node.image = bpy.data.images.load(str(CACHE / "driver-mark.png"))
marked.node_tree.links.new(mark_node.outputs["Color"], marked.node_tree.nodes.get("Principled BSDF").inputs["Base Color"])
palette = {0: tin, 1: tin, 2: mold, 3: ceramic, 4: amber, 5: tin, 6: gold, 7: mold,
           8: ivory, 9: ivory, 10: diode, 11: gold, 12: tin, 13: gold, 14: mold,
           15: steel, 16: mold, 17: tin, 18: mold, 19: tin, 20: steel, 21: mold, 22: steel, 23: mold}

def component(obj):
    while obj.parent and obj.parent.parent:
        obj = obj.parent
    return obj

def cad_material(obj, index):
    name = obj.material_slots[index].material.name
    return int(re.match(r"mat_(\d+)", name)[1])

meshes = [o for o in originals if o.type == "MESH"]
substrates = [o for o in meshes if any(s.material.name.split(".")[0] == "mat_24" for s in o.material_slots)]
if len(substrates) != 1: raise RuntimeError("Could not identify the board body.")
body = substrates[0]
surface_z = max((body.matrix_world @ v.co).z for v in body.data.vertices)
normalize = Matrix.Scale(1 / WIDTH, 4) @ Matrix.Translation((0, 0, -surface_z))

def bake_board_occlusion():
    vertices, triangles = [], []
    for obj in meshes:
        if obj == body:
            continue
        transform = normalize @ obj.matrix_world
        start = len(vertices)
        vertices.extend(transform @ v.co for v in obj.data.vertices)
        obj.data.calc_loop_triangles()
        triangles.extend(tuple(start + i for i in t.vertices) for t in obj.data.loop_triangles)
    tree = BVHTree.FromPolygons(vertices, triangles, all_triangles=True)
    underside = min((normalize @ body.matrix_world @ v.co).z for v in body.data.vertices)
    group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    size, samples, reach = 384, 18, .12
    for mat, sign, z in ((front, 1, .0002), (back, -1, underside - .0002)):
        directions = []
        for i in range(samples):
            height = math.sqrt((i + .5) / samples)
            radius = math.sqrt(1 - height * height)
            angle = i * 2.399963
            directions.append(Vector((radius * math.cos(angle), radius * math.sin(angle), sign * height)))
        pixels = np.ones((size, size, 4), dtype=np.float32)
        for y in range(size):
            for x in range(size):
                origin = Vector(((x + .5) / size - .5, (y + .5) / size - .5, z))
                blocked = 0
                for direction in directions:
                    distance = tree.ray_cast(origin, direction, reach)[3]
                    if distance is not None:
                        blocked += (1 - distance / reach) ** 2
                pixels[y, x, :3] = 1 - .86 * blocked / samples
        image = bpy.data.images.new(mat.name + " contact occlusion", width=size, height=size, alpha=False)
        image.colorspace_settings.name = "Non-Color"
        image.pixels.foreach_set(pixels.ravel())
        image.filepath_raw = str(CACHE / (mat.name + "-occlusion.png"))
        image.file_format = "PNG"
        image.save()
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        output = mat.node_tree.nodes.new("ShaderNodeGroup")
        output.node_tree = group
        mat.node_tree.links.new(tex.outputs["Color"], output.inputs["Occlusion"])

bake_board_occlusion()

class Batch:
    def __init__(self):
        self.vertices, self.normals, self.faces, self.uv = [], [], [], []
        self.slots, self.indices = [], []

    def add(self, obj, transform, ref, driver=False):
        mesh = obj.data
        mesh.calc_loop_triangles()
        nmat = transform.to_3x3().inverted().transposed()
        slot_cache = [cad_material(obj, i) for i in range(len(obj.material_slots))]
        if driver:
            # The package sides are at 45 degrees in the board coordinate system.
            def package_xy(p): return ((p.x - p.y) * .707107, (p.x + p.y) * .707107)
            coords = [package_xy(transform @ v.co) for v in mesh.vertices]
            xs, ys = zip(*coords)
            x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
        for tri in mesh.loop_triangles:
            cad = slot_cache[tri.material_index]
            normal_z = (nmat @ tri.normal).normalized().z
            if obj == body:
                surface = front if normal_z > .98 else back if normal_z < -.98 else edge
            elif driver and cad == 14 and normal_z > .98:
                surface = marked
            else:
                surface = tin if cad == 8 and ref.startswith("Q") else palette[cad]
            if surface not in self.slots: self.slots.append(surface)
            self.indices.append(self.slots.index(surface))
            first = len(self.vertices)
            for loop_id in tri.loops:
                vertex = mesh.vertices[mesh.loops[loop_id].vertex_index]
                pos = transform @ vertex.co
                norm = (nmat @ mesh.corner_normals[loop_id].vector).normalized()
                self.vertices.append(tuple(pos))
                self.normals.append(tuple(norm))
                if obj == body: self.uv.append((pos.x + .5, pos.y + .5))
                if driver:
                    x, y = package_xy(pos)
                    self.uv.append(((x - x0) / (x1 - x0), (y - y0) / (y1 - y0)))
            self.faces.append((first, first + 1, first + 2))

    def mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        for slot in self.slots: mesh.materials.append(slot)
        mesh.polygons.foreach_set("material_index", self.indices)
        mesh.polygons.foreach_set("use_smooth", [True] * len(self.faces))
        mesh.normals_split_custom_set_from_vertices(self.normals)
        if self.uv:
            uv = mesh.uv_layers.new(name="Fabrication artwork")
            uv.data.foreach_set("uv", [v for pair in self.uv for v in pair])
        mesh.update()
        return mesh

def link(name, data):
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    return obj

# Source footprint model names identify packages even when the solid importer duplicates mesh data.
text = (CACHE / "moteus_c1.kicad_pcb").read_text(encoding="utf-8")
packages = {}
for section in re.split(r'(?m)^  \(footprint ', text)[1:]:
    ref = re.search(r'\(fp_text reference "([^"]+)"', section)
    model = re.search(r'\(model "([^"]+)"', section)
    if ref and model: packages[ref[1]] = Path(model[1]).stem

stationary, substrate, driver = Batch(), Batch(), Batch()
shared, boxes = {}, []
for obj in meshes:
    root = component(obj)
    ref = root.name
    transform = normalize @ obj.matrix_world
    corners = [transform @ Vector(c) for c in obj.bound_box]
    boxes.append(corners)
    if obj == body:
        substrate.add(obj, transform, ref)
    elif ref == "U4" and any(cad_material(obj, i) == 14 for i in range(len(obj.material_slots))):
        driver.add(obj, transform, ref, driver=True)
    elif re.fullmatch(r"[RC]\d+", ref) and ref in packages:
        key = packages[ref]
        if key not in shared:
            batch = Batch()
            batch.add(obj, Matrix.Scale(1 / WIDTH, 4) @ root.matrix_world.inverted() @ obj.matrix_world, ref)
            shared[key] = batch.mesh(key)
        part = link(ref + " placement", shared[key])
        part.matrix_world = normalize @ root.matrix_world @ Matrix.Scale(WIDTH, 4)
    else:
        stationary.add(obj, transform, ref)
link("Board and drilled laminate", substrate.mesh("Fabrication"))
link("Connectors and semiconductors", stationary.mesh("Components"))
link("Gate driver package", driver.mesh("Laser-marked driver"))
for obj in originals: bpy.data.objects.remove(obj, do_unlink=True)
write_shadow(CACHE / "shadow.json", boxes)
bpy.ops.export_scene.gltf(filepath=str(CACHE / "studio.gltf"), export_format="GLTF_SEPARATE",
                          export_keep_originals=True,
                          export_yup=True, export_cameras=False, export_lights=False,
                          export_animations=False, export_texcoords=True, export_normals=True)
