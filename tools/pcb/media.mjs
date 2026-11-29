import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
export const cache = path.resolve(".cache/pcb");
export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
export async function publish(name, bytes) {
  const fingerprint = digest(bytes).slice(0, 12);
  const directory = path.join("public", "media", fingerprint);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, name), bytes);
  return `/media/${fingerprint}/${name}`;
}
export async function writeJson(file, data) {
  await writeFile(file, JSON.stringify(data, null, 2) + "\n");
}
