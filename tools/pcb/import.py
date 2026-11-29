"""Publish a replacement self-contained, Y-up PCB GLB through the same delivery pipeline."""
import argparse
from pathlib import Path
import subprocess
from build import CACHE, ROOT, TOOLS, executable

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("model", type=Path)
args = parser.parse_args()
source = args.model.resolve(strict=True)
if source.suffix.lower() != ".glb":
    parser.error("The replacement must be a self-contained .glb file.")
CACHE.mkdir(parents=True, exist_ok=True)
blender = executable("BLENDER", "blender", r"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe")
subprocess.run([blender, "--background", "--factory-startup", "--python-exit-code", "1",
                "--python", str(TOOLS / "normalize.py"), "--", str(source)], cwd=ROOT, check=True)
subprocess.run(["node", str(TOOLS / "optimize.mjs"), "--custom"], cwd=ROOT, check=True)
subprocess.run(["node", str(TOOLS / "studio.mjs")], cwd=ROOT, check=True)
subprocess.run(["node", str(TOOLS / "posters.mjs")], cwd=ROOT, check=True)
