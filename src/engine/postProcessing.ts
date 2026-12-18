import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export function isSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const std = String(gl.getParameter(gl.RENDERER) || '').toLowerCase();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const unmasked = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '').toLowerCase() : '';
    const combined = `${std} ${unmasked}`;
    return (
      combined.includes('swiftshader') ||
      combined.includes('subzero') ||
      combined.includes('(google') ||
      combined.includes('llvmpipe') ||
      combined.includes('software') ||
      combined.includes('mesa') ||
      combined.includes('basic render')
    );
  } catch {
    return false;
  }
}

const SURF_CINEMATIC_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uExposure: { value: 1.06 },
    uWetness: { value: 0 },
    uBarrel: { value: 0 },
    uSpeedNorm: { value: 0 },
    uSunColor: { value: new THREE.Color('#ffcf8f') },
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

    vec3 lensDropletLayer(vec2 uv, float scale, float timeScale, float aspect) {
      vec2 p = vec2(uv.x * aspect, uv.y) * scale;
      p.y += uTime * timeScale;
      vec2 id = floor(p);
      vec2 gv = fract(p) - 0.5;

      vec2 rnd = hash22(id);
      if (rnd.x > 0.16) return vec3(0.0);

      vec2 jitter = (hash22(id + 17.3) - 0.5) * 0.55;
      vec2 d = gv - jitter;
      d.y *= 0.72;
      float r = length(d);
      float radius = 0.055 + rnd.y * 0.10;

      float mask = smoothstep(radius, radius * 0.25, r);
      vec2 refractOffset = -d * mask * 0.07;
      float glint = exp(-pow(length(d - vec2(0.0, -radius * 0.35)) / max(radius * 0.28, 0.01), 2.0)) * mask;
      return vec3(refractOffset, glint * 0.85);
    }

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
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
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

      vec2 sampleUv = clamp(uv + dropOffset, vec2(0.001), vec2(0.999));

      // Subtle peripheral chromatic dispersion only at extreme speed/barrel edges
      float chroma = (0.0005 + uSpeedNorm * 0.0014 + uBarrel * 0.0018) * smoothstep(0.38, 0.85, edgeDist);
      vec3 cCenter = vec3(
        texture2D(tDiffuse, clamp(sampleUv + centered * chroma, vec2(0.001), vec2(0.999))).r,
        texture2D(tDiffuse, sampleUv).g,
        texture2D(tDiffuse, clamp(sampleUv - centered * chroma, vec2(0.001), vec2(0.999))).b
      );

      // Contrast-Adaptive Micro-Sharpening (CAS-style) for razor-sharp water facets, seafoam & cliffs!
      vec3 cN = texture2D(tDiffuse, clamp(sampleUv + vec2(0.0, texel.y), vec2(0.001), vec2(0.999))).rgb;
      vec3 cS = texture2D(tDiffuse, clamp(sampleUv - vec2(0.0, texel.y), vec2(0.001), vec2(0.999))).rgb;
      vec3 cE = texture2D(tDiffuse, clamp(sampleUv + vec2(texel.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
      vec3 cW = texture2D(tDiffuse, clamp(sampleUv - vec2(texel.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
      vec3 blur = (cN + cS + cE + cW) * 0.25;
      vec3 detail = cCenter - blur;
      // Clamp sharpening delta to prevent ringing on high-contrast specular edges
      vec3 hdr = cCenter + clamp(detail * 0.42, vec3(-0.18), vec3(0.18));

      hdr += uSunColor * dropSpec * 0.5;

      // Subtle barrel-tunnel depth vignette
      float vignette = 1.0 - smoothstep(0.46, 0.98, edgeDist) * (0.18 + uBarrel * 0.30);
      hdr *= vignette;
      hdr += vec3(0.01, 0.05, 0.06) * uBarrel * smoothstep(0.36, 0.88, edgeDist) * 0.36;

      // Exposure + ACES Filmic Tone Mapping + rich photographic contrast
      vec3 mapped = acesToneMap(hdr * uExposure);
      float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
      mapped = mix(vec3(luma), mapped, 1.10);
      mapped = pow(mapped, vec3(1.02));

      vec3 srgb = linearToSRGB(mapped);
      float dither = (hash12(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
      gl_FragColor = vec4(clamp(srgb + dither, 0.0, 1.0), 1.0);
    }
  `,
};

export class SurfPostProcessing {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly cinematicPass: ShaderPass;
  private readonly isSoftware: boolean;
  private readonly maxDpr: number;
  private currentDpr: number;
  private avgDt = 0.016;
  private adaptTimer = 0;
  private width: number;
  private height: number;
  private wetness = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number
  ) {
    this.renderer = renderer;
    this.width = width;
    this.height = height;
    this.isSoftware = isSoftwareRenderer(renderer);

    // Real hardware GPUs get FULL Retina DPR (up to 2.0) + hardware 4x MSAA on HalfFloat RT!
    // Software WebGL (SwiftShader) gracefully uses 1x DPR & 0 MSAA so smoke tests stay responsive.
    this.maxDpr = this.isSoftware ? 1.0 : Math.min(window.devicePixelRatio || 1, 2.0);
    this.currentDpr = this.maxDpr;

    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: this.isSoftware ? 0 : 4,
    });

    this.renderer.setPixelRatio(this.currentDpr);
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(this.currentDpr);
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    // Ultra-tight HDR bloom: ONLY solar corona & pin-sharp specular water diamonds bloom (zero blur!)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
      0.16,
      0.38,
      1.22
    );
    this.composer.addPass(this.bloomPass);

    this.cinematicPass = new ShaderPass(SURF_CINEMATIC_SHADER);
    this.cinematicPass.uniforms.uResolution.value.set(width * this.currentDpr, height * this.currentDpr);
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
    this.width = width;
    this.height = height;
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
    this.cinematicPass.uniforms.uResolution.value.set(width * this.currentDpr, height * this.currentDpr);
  }

  public render(params: {
    dt: number;
    time: number;
    isPovOrWater: boolean;
    barrelIntensity: number;
    speedNorm: number;
  }): void {
    // Adaptive resolution scaler on real hardware (inspired by NekDenis/Astra):
    // Keeps native 2x Retina sharpness whenever FPS is smooth, gently steps down only under heavy load!
    if (!this.isSoftware) {
      this.avgDt = THREE.MathUtils.lerp(this.avgDt, params.dt, 0.06);
      this.adaptTimer += params.dt;
      if (this.adaptTimer > 2.0) {
        this.adaptTimer = 0;
        let nextDpr = this.currentDpr;
        if (this.avgDt > 0.036 && this.currentDpr > 1.25) {
          nextDpr = Math.max(1.25, this.currentDpr - 0.25);
        } else if (this.avgDt < 0.020 && this.currentDpr < this.maxDpr) {
          nextDpr = Math.min(this.maxDpr, this.currentDpr + 0.25);
        }
        if (Math.abs(nextDpr - this.currentDpr) > 0.05) {
          this.currentDpr = nextDpr;
          this.renderer.setPixelRatio(this.currentDpr);
          this.composer.setPixelRatio(this.currentDpr);
          this.resize(this.width, this.height);
        }
      }
    }

    if (params.isPovOrWater) {
      const targetFloor = params.barrelIntensity * 0.62;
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
