import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const SURF_CINEMATIC_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uExposure: { value: 1.08 },
    uWetness: { value: 0 }, // 0..1 GoPro lens water droplets & spray mist
    uBarrel: { value: 0 }, // 0..1 deep barrel tunnel vignette & teal bounce
    uSpeedNorm: { value: 0 }, // 0..1 subtle edge chromatic speed warp
    uSunColor: { value: new THREE.Color('#fff4d6') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uExposure;
    uniform float uWetness;
    uniform float uBarrel;
    uniform float uSpeedNorm;
    uniform vec3 uSunColor;

    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec2 hash22(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.xx + p3.yz) * p3.zy);
    }

    // Subtle organic scattered refractive water droplets (only active on spray/barrel spit!)
    vec3 lensDropletLayer(vec2 uv, float scale, float timeScale, float aspect) {
      vec2 p = vec2(uv.x * aspect, uv.y) * scale;
      p.y += uTime * timeScale;
      vec2 id = floor(p);
      vec2 gv = fract(p) - 0.5;

      vec2 rnd = hash22(id);
      // Sparse irregular distribution (~18% of cells) so droplets never form a visible grid
      if (rnd.x > 0.18) return vec3(0.0);

      vec2 jitter = (hash22(id + 17.3) - 0.5) * 0.55;
      vec2 d = gv - jitter;
      d.y *= 0.72;
      float r = length(d);
      float radius = 0.06 + rnd.y * 0.11;

      float mask = smoothstep(radius, radius * 0.25, r);
      vec2 refractOffset = -d * mask * 0.075;
      // Tiny bright sunlit specular dot at lower edge (no circular ring outline!)
      float glint = exp(-pow(length(d - vec2(0.0, -radius * 0.35)) / max(radius * 0.28, 0.01), 2.0)) * mask;
      return vec3(refractOffset, glint * 0.85);
    }

    // ACES Filmic tone mapping (Stephen Hill / Narkowicz fitted curve)
    vec3 acesToneMap(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 linearToSRGB(vec3 col) {
      return mix(col * 12.92, 1.055 * pow(max(col, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), col));
    }

    void main() {
      vec2 uv = vUv;
      float aspect = uResolution.x / max(1.0, uResolution.y);
      vec2 centered = uv - 0.5;
      float edgeDist = length(centered * vec2(1.15, 1.0));

      vec2 dropOffset = vec2(0.0);
      float dropSpec = 0.0;
      if (uWetness > 0.08) {
        float edgeMask = smoothstep(0.28, 0.68, edgeDist) * smoothstep(0.08, 0.65, uWetness);
        vec3 d1 = lensDropletLayer(uv, 5.5, 0.18, aspect);
        vec3 d2 = lensDropletLayer(uv + vec2(0.41, 0.23), 9.2, 0.11, aspect);
        dropOffset = (d1.xy + d2.xy * 0.55) * edgeMask;
        dropSpec = (d1.z + d2.z * 0.6) * edgeMask;
      }

      float chroma = (0.0009 + uSpeedNorm * 0.0018 + uBarrel * 0.0022) * smoothstep(0.32, 0.82, edgeDist);
      vec2 sampleUv = clamp(uv + dropOffset, vec2(0.001), vec2(0.999));

      float r = texture2D(tDiffuse, clamp(sampleUv + centered * chroma, vec2(0.001), vec2(0.999))).r;
      float g = texture2D(tDiffuse, sampleUv).g;
      float b = texture2D(tDiffuse, clamp(sampleUv - centered * chroma, vec2(0.001), vec2(0.999))).b;
      vec3 hdr = vec3(r, g, b);

      hdr += uSunColor * dropSpec * 0.5;

      // Subtle barrel-tunnel depth vignette
      float vignette = 1.0 - smoothstep(0.44, 0.98, edgeDist) * (0.20 + uBarrel * 0.34);
      hdr *= vignette;
      hdr += vec3(0.01, 0.06, 0.07) * uBarrel * smoothstep(0.35, 0.88, edgeDist) * 0.42;

      // Exposure + ACES Filmic Tone Mapping + rich photographic contrast
      vec3 mapped = acesToneMap(hdr * uExposure);
      float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
      mapped = mix(vec3(luma), mapped, 1.12);
      mapped = pow(mapped, vec3(1.03));

      vec3 srgb = linearToSRGB(mapped);
      float dither = (hash12(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
      gl_FragColor = vec4(clamp(srgb + dither, 0.0, 1.0), 1.0);
    }
  `,
};

export class SurfPostProcessing {
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly cinematicPass: ShaderPass;
  private wetness = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number
  ) {
    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
    });

    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    // High-threshold tight HDR bloom (only sun disc & crisp specular diamonds bloom!)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
      0.18,
      0.45,
      1.12
    );
    this.composer.addPass(this.bloomPass);

    this.cinematicPass = new ShaderPass(SURF_CINEMATIC_SHADER);
    this.cinematicPass.uniforms.uResolution.value.set(width, height);
    this.composer.addPass(this.cinematicPass);
  }

  public setExposure(exposure: number, sunColor: string): void {
    this.cinematicPass.uniforms.uExposure.value = exposure;
    this.cinematicPass.uniforms.uSunColor.value.set(sunColor);
  }

  public addLensSplash(amount: number): void {
    this.wetness = Math.min(1, this.wetness + amount);
  }

  public resize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
    this.cinematicPass.uniforms.uResolution.value.set(width, height);
  }

  public render(params: {
    dt: number;
    time: number;
    isPovOrWater: boolean;
    barrelIntensity: number;
    speedNorm: number;
  }): void {
    if (params.isPovOrWater) {
      const targetFloor = params.barrelIntensity * 0.65;
      if (this.wetness < targetFloor) {
        this.wetness = THREE.MathUtils.lerp(this.wetness, targetFloor, Math.min(1, params.dt * 4));
      } else {
        this.wetness = Math.max(targetFloor, this.wetness - params.dt * 0.24);
      }
    } else {
      this.wetness = THREE.MathUtils.lerp(this.wetness, 0, Math.min(1, params.dt * 6));
    }

    const u = this.cinematicPass.uniforms;
    u.uTime.value = params.time;
    u.uWetness.value = this.wetness;
    u.uBarrel.value = params.barrelIntensity;
    u.uSpeedNorm.value = params.speedNorm;

    this.composer.render();
  }

  public dispose(): void {
    this.composer.dispose();
  }
}
