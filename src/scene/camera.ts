import { MathUtils, Vector3 } from "three";
import type { Box3, PerspectiveCamera } from "three";
import shots from "./shots.json" with { type: "json" };

const radians = Math.PI / 180;
const fieldOfView = 32;
const safeExtent = 0.84;
const halfHeight = Math.tan((fieldOfView * radians) / 2) * safeExtent;

type ShotChannel =
  "azimuth" | "elevation" | "radius" | "light" | "ev" | "focus";

// Quintic Hermite segments share velocity and zero acceleration at every shot.
function curve(channel: ShotChannel) {
  const slopes = shots
    .slice(1)
    .map(
      (shot, i) =>
        (shot[channel] - shots[i]![channel]) /
        (shot.progress - shots[i]!.progress),
    );
  const tangents = shots.map((_, i) => {
    const before = slopes[i - 1] ?? 0,
      after = slopes[i] ?? 0;
    return before * after <= 0
      ? 0
      : Math.sign(before) * Math.min(Math.abs(before), Math.abs(after));
  });
  const segments = shots.slice(0, -1).map((shot, i) => {
    const next = shots[i + 1]!,
      span = next.progress - shot.progress;
    const change = next[channel] - shot[channel];
    const start = tangents[i]! * span,
      end = tangents[i + 1]! * span;
    return {
      value: shot[channel],
      linear: start,
      cubic: 10 * change - 6 * start - 4 * end,
      quartic: -15 * change + 8 * start + 7 * end,
      quintic: 6 * change - 3 * start - 3 * end,
    };
  });
  return (index: number, t: number) => {
    const segment = segments[index]!;
    return (
      segment.value +
      t *
        (segment.linear +
          t * t * (segment.cubic + t * (segment.quartic + t * segment.quintic)))
    );
  };
}

const azimuth = curve("azimuth"),
  elevation = curve("elevation"),
  radius = curve("radius");
const light = curve("light"),
  exposure = curve("ev"),
  focus = curve("focus");

// Keep both constraints satisfied as the limiting corner or axis changes.
// The correction and its first two derivatives vanish at the edge of the blend.
function fitDistance(a: number, b: number, width: number) {
  const overlap = Math.max(0, width - Math.abs(a - b));
  return Math.max(a, b) + (overlap * overlap * overlap) / (6 * width * width);
}

/** A fixed lens and target keep the assembly registered as the viewing angle changes. */
export class BoardCamera {
  private readonly center = new Vector3();
  private readonly corners: Vector3[] = [];
  private readonly outward = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly scale: number;
  lightRotation = 0;
  exposure = 1;
  focus = 0;

  constructor(bounds: Box3) {
    bounds.getCenter(this.center);
    const size = bounds.getSize(new Vector3());
    // The laminate carries most of the visual weight below the tops of the connectors.
    this.center.y = bounds.min.y + size.y * 0.32;
    this.scale = Math.max(size.x, size.y, size.z);
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          this.corners.push(new Vector3(x, y, z).sub(this.center));
        }
      }
    }
  }

  frame(camera: PerspectiveCamera, progress: number) {
    let index = 0;
    while (index < shots.length - 2 && progress >= shots[index + 1]!.progress)
      index++;
    const from = shots[index]!,
      to = shots[index + 1]!;
    const t = MathUtils.clamp(
      (progress - from.progress) / (to.progress - from.progress),
      0,
      1,
    );
    const yaw = azimuth(index, t) * radians;
    const pitch = elevation(index, t) * radians;
    const sinYaw = Math.sin(yaw),
      cosYaw = Math.cos(yaw),
      cosPitch = Math.cos(pitch);
    this.outward.set(sinYaw * cosPitch, Math.sin(pitch), cosYaw * cosPitch);
    this.right.set(cosYaw, 0, -sinYaw);
    this.up.crossVectors(this.outward, this.right);
    const halfWidth = halfHeight * camera.aspect;
    let distance = radius(index, t) * this.scale;
    const blend = 0.1 * this.scale;
    // In camera space a corner at depth z has (distance - z) times the tangent available.
    // Fitting the eight corners contains the entire assembly, including instanced packages.
    for (const corner of this.corners) {
      const spread = fitDistance(
        Math.abs(corner.dot(this.right)) / halfWidth,
        Math.abs(corner.dot(this.up)) / halfHeight,
        blend,
      );
      distance = fitDistance(
        distance,
        corner.dot(this.outward) + spread,
        blend,
      );
    }
    camera.position.copy(this.center).addScaledVector(this.outward, distance);
    camera.lookAt(this.center);
    camera.fov = fieldOfView;
    camera.near = this.scale * 0.025;
    camera.far = distance + this.scale * 3;
    camera.updateProjectionMatrix();
    this.lightRotation = light(index, t) * radians;
    this.exposure = 1.02 * 2 ** exposure(index, t);
    this.focus = focus(index, t);
    return distance;
  }
}
