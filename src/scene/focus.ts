import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
} from "three";
import type { PerspectiveCamera, WebGLRenderer } from "three";

const vertex =
  "varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}";

export class MacroFocus {
  private source = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthTexture: new DepthTexture(1, 1),
  });
  private screen = new Scene();
  private eye = new OrthographicCamera();
  private composite = new ShaderMaterial({
    uniforms: {
      colorMap: { value: this.source.texture },
      depthMap: { value: this.source.depthTexture },
      distanceToTarget: { value: 1 },
      strength: { value: 0 },
      clip: { value: new Vector2() },
      texel: { value: new Vector2() },
    },
    vertexShader: vertex,
    depthTest: false,
    depthWrite: false,
    fragmentShader: `uniform sampler2D colorMap, depthMap;
    uniform float distanceToTarget, strength;
    uniform vec2 clip, texel;
    varying vec2 coord;
    void main() {
      vec4 sharp = texture2D(colorMap, coord);
      float z = texture2D(depthMap, coord).r;
      float depth = clip.x * clip.y / (clip.y - z * (clip.y - clip.x));
      float amount = strength * smoothstep(.04, .42, abs(depth - distanceToTarget));
      vec2 d = texel * 1.25;
      vec4 soft = .25 * (texture2D(colorMap, coord + d) + texture2D(colorMap, coord - d)
        + texture2D(colorMap, coord + vec2(d.x, -d.y)) + texture2D(colorMap, coord + vec2(-d.x, d.y)));
      gl_FragColor = mix(sharp, soft, amount);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  private quad = new Mesh(new PlaneGeometry(2, 2), this.composite);
  constructor(gl: WebGL2RenderingContext) {
    const colorSamples: Int32Array = gl.getInternalformatParameter(
      gl.RENDERBUFFER,
      gl.RGBA16F,
      gl.SAMPLES,
    );
    const depthSamples: Int32Array = gl.getInternalformatParameter(
      gl.RENDERBUFFER,
      gl.DEPTH_COMPONENT24,
      gl.SAMPLES,
    );
    this.source.samples = Math.max(
      0,
      ...colorSamples.filter((n) => n <= 4 && depthSamples.includes(n)),
    );
    this.quad.frustumCulled = false;
    this.screen.add(this.quad);
  }
  resize(width: number, height: number) {
    this.source.setSize(width, height);
    this.composite.uniforms.texel!.value.set(1 / width, 1 / height);
  }
  draw(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    focus: number,
    strength: number,
  ) {
    this.composite.uniforms.distanceToTarget!.value = focus;
    this.composite.uniforms.strength!.value = strength;
    this.composite.uniforms.clip!.value.set(camera.near, camera.far);
    renderer.setRenderTarget(this.source);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.screen, this.eye);
  }
  dispose() {
    this.source.depthTexture?.dispose();
    this.source.dispose();
    this.quad.geometry.dispose();
    this.composite.dispose();
  }
}
