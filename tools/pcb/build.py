"""Rebuild manufacturing geometry, fabrication artwork, and optimized delivery assets."""
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
TOOLS = Path(__file__).resolve().parent
CACHE = ROOT / ".cache" / "pcb"
SOURCE = json.loads((TOOLS / "source.json").read_text(encoding="utf-8"))


def fetch_file(item):
    relative, expected = item
    target = CACHE / "source" / relative
    data = target.read_bytes() if target.exists() else None

    def digest(contents):
        return hashlib.sha1(f"blob {len(contents)}\0".encode() + contents).hexdigest()

    if data is None or digest(data) != expected:
        path = urllib.parse.quote(relative)
        url = f"https://raw.githubusercontent.com/{SOURCE['repository']}/{SOURCE['revision']}/{path}"
        with urllib.request.urlopen(url, timeout=45) as response:
            data = response.read()
        if digest(data) != expected:
            raise ValueError(f"Source checksum mismatch for {relative}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)


def executable(variable, name, windows_path):
    found = os.environ.get(variable) or shutil.which(name) or windows_path
    if not Path(found).is_file():
        raise FileNotFoundError(f"Set {variable} to the path of {name}.")
    return str(found)


def xt30_for_export(source):
    # These two directions in the pinned STEP file set the angular seam of the
    # pin elbows (toroidal surfaces #199 and #6347). With the seam on the trim,
    # Open CASCADE meshes the inward-facing 270-degree complement of each bend.
    # A half-turn moves only the parameter seam, preserving both 1 mm radii,
    # the trim edges shared with the cylinders, and the checksummed original.
    step, changes = re.subn(
        r"(?m)^#(6409|6015) = DIRECTION [^;]+;",
        r"#\1 = DIRECTION ( 'NONE', ( 0., 0., -1. ) ) ;",
        source.read_text(encoding="utf-8"),
    )
    if changes != 2:
        raise ValueError("Expected both XT30PW-M elbow reference directions.")
    target = CACHE / source.name
    target.write_text(step, encoding="utf-8")
    return target


def export_cad():
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(fetch_file, SOURCE["files"].items()))
    cli = executable("KICAD_CLI", "kicad-cli", r"C:\Program Files\KiCad\10.0\bin\kicad-cli.exe")
    stock = Path(os.environ.get("KICAD_MODEL_LIBRARY", Path(cli).parents[1] / "share/kicad/3dmodels"))
    board = CACHE / "source" / SOURCE["board"]
    board_text = board.read_text(encoding="utf-8")
    paths = re.findall(r'\(model "([^"]+)"', board_text)
    for model in set(paths):
        path = Path(model.replace("${KIPRJMOD}", str(board.parent)).replace(
            "${" + SOURCE["stockLibraryVariable"] + "}", str(stock)))
        solid = next((option for option in (path.with_suffix(".step"), path.with_suffix(".stp"), path)
                      if option.is_file()), None)
        if solid is None:
            raise FileNotFoundError(f"Unresolved source model: {model}")
        if solid == board.parent / "3d/XT30PW-M.step":
            solid = xt30_for_export(solid)
        board_text = board_text.replace(f'(model "{model}"', f'(model "{solid.as_posix()}"')
    # The solid exporter does not expand every historical KiCad library alias.
    # Materialize a working copy, keeping the checksummed upstream CAD intact.
    board = CACHE / "moteus_c1.kicad_pcb"
    board.write_text(board_text, encoding="utf-8")
    print(f"Resolved {len(paths)} placements using {len(set(paths))} package paths.", flush=True)
    x, y = SOURCE["originMm"]
    cmd = [cli, "pcb", "export", "glb", "--force", "--no-dnp", "--subst-models",
           "--user-origin", f"{x}x{y}mm", "-D", f"{SOURCE['stockLibraryVariable']}={stock}",
           "-o", str(CACHE / "assembly.glb"), str(board)]
    result = subprocess.run(cmd, check=True, capture_output=True, text=True)
    log = result.stdout + result.stderr
    if "Could not add 3D model" in log or "File not found" in log:
        raise RuntimeError(log)
    for side in ("F", "B"):
        for layer in ("Cu", "Mask", "SilkS"):
            name = f"{side}.{layer}"
            plot = [cli, "pcb", "export", "svg", "--mode-single", "--page-size-mode", "2",
                    "--black-and-white", "--exclude-drawing-sheet", "--layers", name,
                    "-o", str(CACHE / f"{name}.svg"), str(board)]
            subprocess.run(plot, check=True)
    license_dir = ROOT / "public/licenses"
    license_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(CACHE / "source/LICENSE", license_dir / "mjbots-Apache-2.0.txt")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cad-only", action="store_true")
    parser.add_argument("--reuse-cad", action="store_true")
    options = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    assembly = CACHE / "assembly.glb"
    connector = CACHE / "XT30PW-M.step"
    if (not options.reuse_cad or not connector.is_file() or not assembly.is_file()
            or assembly.stat().st_mtime_ns < connector.stat().st_mtime_ns):
        export_cad()
    if options.cad_only:
        return
    blender = executable("BLENDER", "blender", r"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe")
    subprocess.run(["node", str(TOOLS / "artwork.mjs")], cwd=ROOT, check=True)
    subprocess.run([blender, "--background", "--factory-startup", "--python-exit-code", "1",
                    "--python", str(TOOLS / "assembly.py")], cwd=ROOT, check=True)
    subprocess.run(["node", str(TOOLS / "optimize.mjs")], cwd=ROOT, check=True)
    subprocess.run(["node", str(TOOLS / "studio.mjs")], cwd=ROOT, check=True)
    subprocess.run(["node", str(TOOLS / "posters.mjs")], cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
