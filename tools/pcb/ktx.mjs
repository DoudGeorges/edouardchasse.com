import { spawnSync } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { digest } from "./media.mjs";

export function run(program, args, env = process.env) {
  const result = spawnSync(program, args, { stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${program} exited with ${result.status}`);
}

export async function ktxEnv() {
  if (process.platform !== "win32" || process.env.KTX_BIN) {
    return {
      ...process.env,
      PATH: [process.env.KTX_BIN, process.env.PATH]
        .filter(Boolean)
        .join(path.delimiter),
    };
  }
  const dir = path.resolve(".cache/ktx"),
    unpacked = path.join(dir, "unpacked"),
    bin = path.join(unpacked, "bin");
  try {
    await access(path.join(bin, "toktx.exe"));
  } catch {
    await mkdir(dir, { recursive: true });
    const name = "KTX-Software-4.4.2-Windows-x64.exe";
    const response = await fetch(
      `https://github.com/KhronosGroup/KTX-Software/releases/download/v4.4.2/${name}`,
    );
    if (!response.ok)
      throw new Error(`KTX download returned ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (
      digest(bytes) !==
      "1f323b0fec19794f5e6c0425a61d4b1da396872a10be862d105f4f4b2d2957fe"
    )
      throw new Error("KTX download checksum mismatch");
    const installer = path.join(dir, name);
    await writeFile(installer, bytes);
    run("7z", ["x", "-y", "-o" + unpacked, installer]);
  }
  return { ...process.env, PATH: bin + path.delimiter + process.env.PATH };
}
