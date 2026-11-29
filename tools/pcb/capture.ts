import { createBoard } from "../../src/scene/render";
import palette from "../../src/styles/palette.json";

declare global {
  interface Window {
    captureShot: (progress: number) => Promise<number>;
  }
}
const canvas = document.querySelector("canvas")!;
document.documentElement.style.backgroundColor = palette.paper;
const gl = canvas.getContext("webgl2", {
  alpha: true,
  antialias: true,
  powerPreference: "low-power",
});
if (!gl) throw new Error("Poster generation requires WebGL 2");
const board = createBoard(canvas, gl, new AbortController().signal);
window.captureShot = async (progress) => {
  const scene = await board;
  scene.resize(innerWidth, innerHeight);
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => {
      scene.render(progress);
      requestAnimationFrame(() => resolve());
    }),
  );
  return scene.calls;
};
