import {
  ACESFilmicToneMapping,
  BasicShadowMap,
  Box3,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  LoadingManager,
  type Material,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  VSMShadowMap,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import model from "./model.json";
import studio from "./studio.json";
import { BoardCamera } from "./camera";
import { MacroFocus } from "./focus";

function disposeMeshes(scene: Scene) {
  const textures = new Set<Texture>(),
    materials = new Set<Material>();
  const geometries = new Set<Mesh["geometry"]>();
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    geometries.add(object.geometry);
    if (object instanceof InstancedMesh) object.dispose();
    const slots: Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material];
    for (const material of slots) materials.add(material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) {
    for (const value of Object.values(material))
      if (value instanceof Texture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}

export interface BoardRenderer {
  resize(width: number, height: number): void;
  render(progress: number): void;
  reduceQuality(): boolean;
  dispose(): void;
  readonly calls: number;
}

export async function createBoard(
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  signal: AbortSignal,
): Promise<BoardRenderer> {
  const renderer = new WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = true;
  const floatingTargets = renderer.extensions.has("EXT_color_buffer_float");
  renderer.shadowMap.type = floatingTargets ? VSMShadowMap : BasicShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new Scene(),
    camera = new PerspectiveCamera(32, 4 / 3, 0.035, 12);
  const manager = new LoadingManager();
  const abortLoads = () => manager.abort();
  signal.addEventListener("abort", abortLoads, { once: true });
  const ktx = new KTX2Loader(manager).setWorkerLimit(1).detectSupport(renderer);
  // Vite prebundles dependencies in development. Its production asset graph fingerprints these URLs.
  if (import.meta.env.DEV)
    ktx.setTranscoderPath("/node_modules/three/examples/jsm/libs/basis/");
  const loader = new GLTFLoader(manager)
    .setKTX2Loader(ktx)
    .setMeshoptDecoder(MeshoptDecoder);
  let env: Texture | undefined;
  const key = new DirectionalLight(0xfffaf0, 1.8);
  let effect: MacroFocus | undefined;
  let width = 1,
    height = 1,
    bufferW = 0,
    bufferH = 0,
    dprCap = 1.5,
    disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    effect?.dispose();
    key.shadow.dispose();
    env?.dispose();
    disposeMeshes(scene);
    renderer.dispose();
  }
  function resize(w: number, h: number) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    const scale = Math.min(
      devicePixelRatio || 1,
      dprCap,
      Math.sqrt(1200000 / (width * height)),
    );
    const nextW = Math.max(1, Math.round(width * scale)),
      nextH = Math.max(1, Math.round(height * scale));
    camera.aspect = width / height;
    if (nextW === bufferW && nextH === bufferH) return;
    bufferW = nextW;
    bufferH = nextH;
    renderer.setSize(bufferW, bufferH, false);
    effect?.resize(bufferW, bufferH);
  }
  try {
    const bounds = new Box3();
    const modelTask = async () => {
      const response = await fetch(model.board, { signal });
      if (!response.ok)
        throw new Error(`Board download returned ${response.status}`);
      const gltf = await loader.parseAsync(await response.arrayBuffer(), "/");
      gltf.scene.traverse((object) => {
        if (object instanceof Mesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      // The loader already computed primitive and instance bounds. Their union also fits replacement boards.
      bounds.setFromObject(gltf.scene);
      if (bounds.isEmpty())
        throw new Error("The assembly contains no renderable geometry");
      scene.add(gltf.scene);
    };
    const shadowTask = async () => {
      const map = await new TextureLoader(manager).loadAsync(model.shadow);
      map.colorSpace = SRGBColorSpace;
      const shadow = new Mesh(
        new PlaneGeometry(2, 2),
        new MeshBasicMaterial({
          map,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = model.ground;
      scene.add(shadow);
    };
    const lightTask = async () => {
      env = await ktx.loadAsync(studio.url);
      env.isPMREMTexture = true;
      scene.environment = env;
      scene.environmentIntensity = 0.7 * studio.range;
    };
    const results = await Promise.allSettled([
      modelTask(),
      shadowTask(),
      lightTask(),
    ]).finally(() => {
      signal.removeEventListener("abort", abortLoads);
      ktx.dispose();
    });
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
    signal.throwIfAborted();
    key.position.set(-2.5, 3.5, 1.7);
    key.castShadow = true;
    Object.assign(key.shadow.camera, {
      left: -0.85,
      right: 0.85,
      top: 0.85,
      bottom: -0.85,
      near: 2,
      far: 7,
    });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.mapSize.set(1024, 1024);
    // About 0.05 mm in board space keeps the lit pin surfaces out of their own shadow.
    key.shadow.bias = -0.00025;
    key.shadow.normalBias = 0.0008;
    key.shadow.radius = 2;
    key.shadow.blurSamples = 5;
    renderer.shadowMap.needsUpdate = true;
    scene.add(key, new HemisphereLight(0xe4eef2, 0x8d8173, 0.26));
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const slots = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const mat of slots)
        if (mat.map)
          mat.map.anisotropy = Math.min(
            4,
            renderer.capabilities.getMaxAnisotropy(),
          );
    });
    const rig = new BoardCamera(bounds);
    if (floatingTargets) effect = new MacroFocus(context);
    // Allocate at the actual canvas size while the opening poster still covers it.
    resize(canvas.clientWidth, canvas.clientHeight);
    const openingDistance = rig.frame(camera, 0);
    if (renderer.extensions.has("KHR_parallel_shader_compile"))
      await renderer.compileAsync(scene, camera);
    else renderer.compile(scene, camera);
    if (effect) effect.draw(renderer, scene, camera, openingDistance, 0);
    signal.throwIfAborted();
    return {
      resize,
      render(progress) {
        const distance = rig.frame(camera, progress);
        scene.environmentRotation.y = rig.lightRotation;
        renderer.toneMappingExposure = rig.exposure;
        renderer.info.reset();
        if (effect) effect.draw(renderer, scene, camera, distance, rig.focus);
        else renderer.render(scene, camera);
      },
      reduceQuality() {
        if (effect) {
          effect.dispose();
          effect = undefined;
          return true;
        }
        if (dprCap > 0.8) {
          dprCap = dprCap > 1 ? 1 : 0.8;
          resize(width, height);
          return true;
        }
        return false;
      },
      dispose,
      get calls() {
        return renderer.info.render.calls;
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
