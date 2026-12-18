import * as THREE from 'three';

const WAKE_POINTS = 52;

export interface SurferAnimState {
  railLean: number; // -1..+1
  crouch: number; // 0 (upright) .. 1 (deep barrel crouch / bottom turn compression)
  turnRate: number; // rad/s
  speedNorm: number; // 0..1
  inBarrel: boolean;
  airborne: boolean;
  grabbing: boolean;
  wipeoutSpin: number;
}

/**
 * Generates high-resolution procedural PBR CanvasTextures for a pro shortboard:
 * - Crisp resin deck artwork (warm cream fiberglass, cedar wood stringer, carbon tail weave, coral/teal rail accents)
 * - Authentic bumped surf wax bead pattern + roughness map so sunlight glints off waxed deck in GoPro POV!
 */
function createSurfboardTextures(): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const ctx = albedoCanvas.getContext('2d')!;

  // Warm translucent fiberglass resin base
  const baseGrad = ctx.createLinearGradient(0, 0, w, 0);
  baseGrad.addColorStop(0, '#eef1f0');
  baseGrad.addColorStop(0.5, '#fbf9f3');
  baseGrad.addColorStop(1, '#f4f0e6');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal nose & rail tropical Teahupo'o color-block resin tint
  ctx.save();
  ctx.fillStyle = '#0d6f7a';
  ctx.beginPath();
  ctx.moveTo(w * 0.64, 0);
  ctx.lineTo(w * 0.78, 0);
  ctx.lineTo(w * 0.70, h);
  ctx.lineTo(w * 0.56, h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#eb5e34';
  ctx.beginPath();
  ctx.moveTo(w * 0.78, 0);
  ctx.lineTo(w * 0.83, 0);
  ctx.lineTo(w * 0.75, h);
  ctx.lineTo(w * 0.70, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Carbon-fiber diagonal tail reinforcement patches
  ctx.fillStyle = '#1b2228';
  ctx.fillRect(0, 0, w * 0.24, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 2;
  for (let i = -h; i < w * 0.28; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + h * 0.5, h);
    ctx.stroke();
  }

  // Classic cedar wood center stringer
  ctx.fillStyle = '#8b572a';
  ctx.fillRect(0, h * 0.486, w, h * 0.028);
  ctx.fillStyle = '#c48a4e';
  ctx.fillRect(0, h * 0.493, w, h * 0.014);

  // Subtle SWELL shaper emblem near front deck
  ctx.fillStyle = 'rgba(12, 24, 32, 0.72)';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SWELL · TAHITI', w * 0.62, h * 0.43);

  // Roughness & Wax Bump maps
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#1e1e1e'; // Very glossy polished fiberglass resin everywhere
  rCtx.fillRect(0, 0, w, h);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Procedural surf wax bumps across the stance & forward deck (w * 0.25 .. w * 0.85)
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 3600; i++) {
    const ux = 0.24 + rand() * 0.62;
    const uy = 0.14 + rand() * 0.72;
    const cx = ux * w;
    const cy = uy * h;
    const distCenter = Math.abs(uy - 0.5) * 2;
    if (distCenter > 0.85 - (ux - 0.5) * (ux - 0.5) * 1.4) continue;
    const rad = 2.5 + rand() * 5.5;

    // Slight matte white wax smear on albedo
    ctx.fillStyle = `rgba(255, 255, 250, ${0.08 + rand() * 0.14})`;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();

    // Matte roughness on wax beads
    rCtx.fillStyle = `rgba(195, 195, 195, ${0.25 + rand() * 0.35})`;
    rCtx.beginPath();
    rCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    rCtx.fill();

    // Raised wax bumps on bump map
    const bVal = Math.floor(155 + rand() * 90);
    bCtx.fillStyle = `rgba(${bVal}, ${bVal}, ${bVal}, 0.55)`;
    bCtx.beginPath();
    bCtx.arc(cx, cy, rad * 0.85, 0, Math.PI * 2);
    bCtx.fill();
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 8;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.anisotropy = 8;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.anisotropy = 8;

  return { albedo, roughness, bump };
}

/**
 * High-craft articulated 3D surfer, sculpted PBR thruster shortboard,
 * first-person barrel-trailing hand/arm for GoPro POV, and cellular lacy wake ribbon!
 * Local axes:
 *   +X = surfboard nose (forward)
 *   +Y = normal out of deck (up)
 *   +Z = starboard / wave-wall side (right)
 */
export class SurferModel {
  public readonly root = new THREE.Group();
  public readonly boardGroup = new THREE.Group();
  public readonly riderGroup = new THREE.Group();
  public readonly povHandGroup = new THREE.Group();
  public readonly wakeMesh: THREE.Mesh;

  private readonly hips = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly leftShoulder = new THREE.Group();
  private readonly leftElbow = new THREE.Group();
  private readonly rightShoulder = new THREE.Group();
  private readonly rightElbow = new THREE.Group();
  private readonly backHip = new THREE.Group();
  private readonly backKnee = new THREE.Group();
  private readonly frontHip = new THREE.Group();
  private readonly frontKnee = new THREE.Group();
  private readonly povAnchor = new THREE.Object3D();

  private readonly wakeHistory: THREE.Vector3[] = [];
  private readonly wakeNormals: THREE.Vector3[] = [];
  private readonly wakeGeometry: THREE.BufferGeometry;
  private readonly wakePositions: Float32Array;
  private readonly wakeMat: THREE.ShaderMaterial;
  private povHandReach = 0;

  constructor() {
    this.root.add(this.boardGroup);
    this.boardGroup.add(this.riderGroup);
    this.boardGroup.add(this.povHandGroup);

    this.buildSurfboard();
    this.buildSurfer();
    this.buildPovArm();

    // GoPro mouth-mount anchor framing the waxed coral-and-teal surfboard nose & forward rails cleanly!
    this.povAnchor.position.set(-0.50, 0.78, -0.02);
    this.torso.add(this.povAnchor);
    this.povHandGroup.visible = false;

    // Cellular lacy carved wake foam ribbon trailing behind surfboard tail
    for (let i = 0; i < WAKE_POINTS; i++) {
      this.wakeHistory.push(new THREE.Vector3(0, -10, 0));
      this.wakeNormals.push(new THREE.Vector3(0, 1, 0));
    }

    this.wakePositions = new Float32Array(WAKE_POINTS * 2 * 3);
    const wakeUvs = new Float32Array(WAKE_POINTS * 2 * 2);
    const wakeIndices: number[] = [];
    for (let i = 0; i < WAKE_POINTS; i++) {
      const t = i / (WAKE_POINTS - 1);
      wakeUvs[i * 4] = 0;
      wakeUvs[i * 4 + 1] = t;
      wakeUvs[i * 4 + 2] = 1;
      wakeUvs[i * 4 + 3] = t;
      if (i < WAKE_POINTS - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        wakeIndices.push(a, b, d, a, d, c);
      }
    }

    this.wakeGeometry = new THREE.BufferGeometry();
    this.wakeGeometry.setAttribute('position', new THREE.BufferAttribute(this.wakePositions, 3));
    this.wakeGeometry.setAttribute('uv', new THREE.BufferAttribute(wakeUvs, 2));
    this.wakeGeometry.setIndex(wakeIndices);

    this.wakeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          float edge = sin(vUv.x * 3.14159265);
          float tailFade = pow(1.0 - vUv.y, 1.4) * smoothstep(0.0, 0.05, vUv.y);
          // Crisp aerated twin rail foam ribbons + lacy bubble dissolve!
          float rails = smoothstep(0.15, 0.45, abs(vUv.x - 0.5) * 2.0) * 0.5 + 0.5;
          float n1 = vnoise(vec2(vUv.x * 9.0, vUv.y * 28.0 - uTime * 3.5));
          float n2 = vnoise(vec2(vUv.x * 22.0, vUv.y * 64.0 - uTime * 6.0));
          float foamLace = smoothstep(0.28, 0.74, n1 * 0.65 + n2 * 0.35 + (1.0 - vUv.y) * 0.32);
          float alpha = pow(edge, 1.25) * tailFade * foamLace * rails * 0.72;
          if (alpha < 0.01) discard;
          vec3 col = mix(vec3(0.68, 0.94, 0.96), vec3(0.99, 1.0, 1.0), smoothstep(0.25, 0.8, foamLace));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.wakeMesh = new THREE.Mesh(this.wakeGeometry, this.wakeMat);
    this.wakeMesh.frustumCulled = false;
  }

  private buildSurfboard(): void {
    // High-performance 6'4" Teahupo'o step-up shortboard (2.02m long, 0.52m wide)
    const shape = new THREE.Shape();
    shape.moveTo(1.02, 0); // sleek pointed pin/step-up nose (+X)
    shape.bezierCurveTo(0.72, 0.21, 0.16, 0.27, -0.44, 0.22);
    shape.bezierCurveTo(-0.76, 0.18, -0.94, 0.11, -1.0, 0.045);
    shape.lineTo(-1.0, -0.045); // rounded pin tail for heavy barrels
    shape.bezierCurveTo(-0.94, -0.11, -0.76, -0.18, -0.44, -0.22);
    shape.bezierCurveTo(0.16, -0.27, 0.72, -0.21, 1.02, 0);

    const boardGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.046,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.022,
      bevelSegments: 5,
      curveSegments: 28,
    });
    boardGeo.rotateX(Math.PI / 2);

    // Sculpt authentic nose rocker, tail rocker, and thin tapered rails + proper planar UVs!
    const pos = boardGeo.attributes.position;
    const uvAttr = boardGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);

      // Taper thickness smoothly toward nose & tail foil
      const foil = Math.max(0.45, 1 - Math.pow(vx / 1.08, 2) * 0.52);
      const noseRocker = vx > 0.15 ? Math.pow((vx - 0.15) / 0.87, 2.25) * 0.155 : 0;
      const tailRocker = vx < -0.38 ? Math.pow((-0.38 - vx) / 0.62, 2.1) * 0.055 : 0;
      pos.setXYZ(i, vx, vy * foil + noseRocker + tailRocker + 0.045, vz);

      // Clean planar top-down UVs mapped to [0..1] along length & width
      uvAttr.setXY(i, (vx + 1.02) / 2.04, (vz + 0.28) / 0.56);
    }
    boardGeo.computeVertexNormals();

    const textures = createSurfboardTextures();
    const deckMat = new THREE.MeshPhysicalMaterial({
      map: textures.albedo,
      roughnessMap: textures.roughness,
      bumpMap: textures.bump,
      bumpScale: 0.008,
      roughness: 0.25,
      metalness: 0.02,
      clearcoat: 0.95,
      clearcoatRoughness: 0.08,
      reflectivity: 0.9,
    });
    const boardMesh = new THREE.Mesh(boardGeo, deckMat);
    this.boardGroup.add(boardMesh);

    // Sculpted black EVA traction pad with raised tail kick wedge!
    const padShape = new THREE.Shape();
    padShape.moveTo(-0.46, 0.14);
    padShape.lineTo(-0.88, 0.09);
    padShape.lineTo(-0.88, -0.09);
    padShape.lineTo(-0.46, -0.14);
    padShape.closePath();
    const padGeo = new THREE.ExtrudeGeometry(padShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
    });
    padGeo.rotateX(Math.PI / 2);
    const padPos = padGeo.attributes.position;
    for (let i = 0; i < padPos.count; i++) {
      const vx = padPos.getX(i);
      const vy = padPos.getY(i);
      const kick = vx < -0.80 ? ((-0.80 - vx) / 0.08) * 0.028 : 0;
      const tailRocker = vx < -0.38 ? Math.pow((-0.38 - vx) / 0.62, 2.1) * 0.055 : 0;
      padPos.setY(i, vy + tailRocker + kick + 0.072);
    }
    padGeo.computeVertexNormals();
    const padMat = new THREE.MeshStandardMaterial({ color: '#14181c', roughness: 0.92, metalness: 0.05 });
    this.boardGroup.add(new THREE.Mesh(padGeo, padMat));

    // Curved fiberglass thruster fins underneath tail
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.quadraticCurveTo(0.06, -0.04, 0.11, -0.13);
    finShape.quadraticCurveTo(0.03, -0.11, -0.04, 0);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.008, bevelEnabled: false });
    finGeo.translate(0, 0, -0.004);
    const finMat = new THREE.MeshPhysicalMaterial({
      color: '#12181f',
      roughness: 0.25,
      clearcoat: 0.8,
    });
    const finSpecs: [number, number, number, number][] = [
      [-0.84, 0.015, 0, 0],
      [-0.69, 0.015, 0.115, 0.14],
      [-0.69, 0.015, -0.115, -0.14],
    ];
    for (const [fx, fy, fz, cant] of finSpecs) {
      const fin = new THREE.Mesh(finGeo, finMat);
      fin.position.set(fx, fy, fz);
      fin.rotation.x = cant;
      this.boardGroup.add(fin);
    }
  }

  /**
   * First-person peripheral trailing hand/forearm visible in GoPro Barrel POV
   * when tucking deep into the Teahupo'o tube to feel the glassy concave wave wall!
   */
  private buildPovArm(): void {
    const wetSkin = new THREE.MeshPhysicalMaterial({
      color: '#c98a62',
      roughness: 0.34,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });
    const rashSleeve = new THREE.MeshPhysicalMaterial({
      color: '#17232c',
      roughness: 0.45,
      clearcoat: 0.35,
    });

    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.24, 8, 12), rashSleeve);
    sleeve.rotation.z = -Math.PI * 0.45;
    sleeve.position.set(-0.08, 0, 0);
    this.povHandGroup.add(sleeve);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.30, 8, 12), wetSkin);
    forearm.rotation.z = -Math.PI * 0.48;
    forearm.position.set(0.18, -0.01, 0.04);
    this.povHandGroup.add(forearm);

    // Relaxed open hand trailing water droplets along the wall
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.085), wetSkin);
    palm.position.set(0.38, -0.015, 0.07);
    palm.rotation.set(0.22, -0.15, -0.08);
    this.povHandGroup.add(palm);

    const fingerGeo = new THREE.CapsuleGeometry(0.011, 0.055, 4, 8);
    for (let f = 0; f < 4; f++) {
      const finger = new THREE.Mesh(fingerGeo, wetSkin);
      finger.rotation.z = -Math.PI * 0.48;
      finger.position.set(0.46, -0.018, 0.04 + f * 0.021);
      this.povHandGroup.add(finger);
    }

    this.povHandGroup.position.set(0.18, 0.72, 0.34);
  }

  private buildSurfer(): void {
    // Wet glossy skin & neoprene PBR materials that catch tropical sky PMREM reflections!
    const wetSkin = new THREE.MeshPhysicalMaterial({
      color: '#cf8e66',
      roughness: 0.36,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
    });
    const shortsMat = new THREE.MeshPhysicalMaterial({
      color: '#131d26',
      roughness: 0.55,
      clearcoat: 0.25,
    });
    const jerseyMat = new THREE.MeshPhysicalMaterial({
      color: '#f0522b',
      roughness: 0.42,
      clearcoat: 0.35,
      clearcoatRoughness: 0.28,
    });
    const jerseyStripe = new THREE.MeshStandardMaterial({ color: '#111920', roughness: 0.5 });
    const hairMat = new THREE.MeshPhysicalMaterial({
      color: '#221912',
      roughness: 0.45,
      clearcoat: 0.4,
    });

    this.riderGroup.position.set(-0.14, 0.08, 0);

    // Pelvis / Hips root
    this.hips.position.set(0, 0.74, 0);
    this.riderGroup.add(this.hips);

    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.14, 8, 12), shortsMat);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.scale.set(1.0, 0.95, 1.15);
    this.hips.add(pelvis);

    const thighGeo = new THREE.CapsuleGeometry(0.068, 0.27, 8, 12);
    const calfGeo = new THREE.CapsuleGeometry(0.052, 0.29, 8, 12);
    const footGeo = new THREE.BoxGeometry(0.19, 0.048, 0.088);

    // Back leg (-X over traction pad)
    this.backHip.position.set(-0.18, -0.04, 0.04);
    const bThigh = new THREE.Mesh(thighGeo, shortsMat);
    bThigh.position.set(-0.06, -0.17, 0);
    bThigh.rotation.z = -0.32;
    this.backHip.add(bThigh);

    this.backKnee.position.set(-0.13, -0.34, 0);
    const bCalf = new THREE.Mesh(calfGeo, wetSkin);
    bCalf.position.set(-0.04, -0.18, 0);
    bCalf.rotation.z = 0.22;
    const bFoot = new THREE.Mesh(footGeo, wetSkin);
    bFoot.position.set(-0.04, -0.37, 0);
    bFoot.rotation.y = Math.PI * 0.42;
    this.backKnee.add(bCalf, bFoot);
    this.backHip.add(this.backKnee);
    this.hips.add(this.backHip);

    // Front leg (+X forward on waxed deck)
    this.frontHip.position.set(0.18, -0.04, -0.03);
    const fThigh = new THREE.Mesh(thighGeo, shortsMat);
    fThigh.position.set(0.07, -0.17, 0);
    fThigh.rotation.z = 0.34;
    this.frontHip.add(fThigh);

    this.frontKnee.position.set(0.14, -0.34, 0);
    const fCalf = new THREE.Mesh(calfGeo, wetSkin);
    fCalf.position.set(0.03, -0.18, 0);
    fCalf.rotation.z = -0.18;
    const fFoot = new THREE.Mesh(footGeo, wetSkin);
    fFoot.position.set(0.05, -0.37, 0);
    fFoot.rotation.y = Math.PI * 0.32;
    this.frontKnee.add(fCalf, fFoot);
    this.frontHip.add(this.frontKnee);
    this.hips.add(this.frontHip);

    // Athletic tapered torso (WSL competition lycra jersey)
    this.torso.position.set(0, 0.1, 0);
    this.hips.add(this.torso);

    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.27, 10, 14), jerseyMat);
    chest.scale.set(0.84, 1.02, 1.18);
    chest.position.set(0, 0.24, 0);
    this.torso.add(chest);

    const sideBand = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.122, 0.22, 12), jerseyStripe);
    sideBand.scale.set(0.88, 1.0, 1.16);
    sideBand.position.set(0, 0.18, 0);
    this.torso.add(sideBand);

    // Neck + sculpted head & wet hair
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.1, 10), wetSkin);
    neck.position.set(0.01, 0.44, 0);
    this.torso.add(neck);

    this.head.position.set(0.02, 0.54, 0);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.108, 16, 14), wetSkin);
    skull.scale.set(1.04, 1.12, 0.95);
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.114, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat
    );
    hair.position.set(-0.015, 0.025, 0);
    this.head.add(skull, hair);
    this.torso.add(this.head);

    // Articulated upper arms + forearms + hands
    const upperArmGeo = new THREE.CapsuleGeometry(0.046, 0.21, 8, 10);
    const forearmGeo = new THREE.CapsuleGeometry(0.038, 0.21, 8, 10);
    const handGeo = new THREE.SphereGeometry(0.038, 8, 8);

    this.leftShoulder.position.set(-0.04, 0.38, -0.19);
    const lUpper = new THREE.Mesh(upperArmGeo, jerseyMat);
    lUpper.position.set(0, -0.12, 0);
    this.leftShoulder.add(lUpper);
    this.leftElbow.position.set(0, -0.25, 0);
    const lFore = new THREE.Mesh(forearmGeo, wetSkin);
    lFore.position.set(0, -0.12, 0);
    const lHand = new THREE.Mesh(handGeo, wetSkin);
    lHand.position.set(0, -0.25, 0);
    this.leftElbow.add(lFore, lHand);
    this.leftShoulder.add(this.leftElbow);
    this.torso.add(this.leftShoulder);

    this.rightShoulder.position.set(0.06, 0.38, 0.19);
    const rUpper = new THREE.Mesh(upperArmGeo, jerseyMat);
    rUpper.position.set(0, -0.12, 0);
    this.rightShoulder.add(rUpper);
    this.rightElbow.position.set(0, -0.25, 0);
    const rFore = new THREE.Mesh(forearmGeo, wetSkin);
    rFore.position.set(0, -0.12, 0);
    const rHand = new THREE.Mesh(handGeo, wetSkin);
    rHand.position.set(0, -0.25, 0);
    this.rightElbow.add(rFore, rHand);
    this.rightShoulder.add(this.rightElbow);
    this.torso.add(this.rightShoulder);
  }

  public setPovMode(isPov: boolean): void {
    this.riderGroup.visible = !isPov;
    this.povHandGroup.visible = false;
  }

  public updatePose(anim: SurferAnimState, dt: number): void {
    const k = Math.min(1, dt * 12);

    // Deep athletic knee compression during barrels, pumps, and high-G bottom turns
    const targetHipY = 0.74 - anim.crouch * 0.26;
    this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, targetHipY, k);

    const kneeFlex = anim.crouch * 0.65;
    this.backHip.rotation.z = THREE.MathUtils.lerp(this.backHip.rotation.z, -kneeFlex * 0.55, k);
    this.backKnee.rotation.z = THREE.MathUtils.lerp(this.backKnee.rotation.z, kneeFlex * 0.95, k);
    this.frontHip.rotation.z = THREE.MathUtils.lerp(this.frontHip.rotation.z, kneeFlex * 0.5, k);
    this.frontKnee.rotation.z = THREE.MathUtils.lerp(this.frontKnee.rotation.z, -kneeFlex * 0.85, k);

    // Lean torso dynamically into the turn & crouch low into the Teahupo'o barrel
    const targetTorsoPitch = anim.crouch * 0.44 + (anim.inBarrel ? 0.28 : 0);
    const targetTorsoRoll = -anim.railLean * 0.52;
    const targetTorsoYaw = THREE.MathUtils.clamp(-anim.turnRate * 0.28, -0.58, 0.58);

    this.torso.rotation.z = THREE.MathUtils.lerp(this.torso.rotation.z, -targetTorsoPitch, k);
    this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, targetTorsoRoll, k);
    this.torso.rotation.y = THREE.MathUtils.lerp(this.torso.rotation.y, targetTorsoYaw, k);
    this.head.rotation.y = THREE.MathUtils.lerp(this.head.rotation.y, -targetTorsoYaw * 0.65, k);

    // 3rd-person arms
    if (anim.airborne && anim.grabbing) {
      this.leftShoulder.rotation.set(0.35, 0, -0.55);
      this.rightShoulder.rotation.set(-0.35, 0, -0.7);
      this.leftElbow.rotation.z = 0.65;
      this.rightElbow.rotation.z = 0.65;
    } else if (anim.inBarrel) {
      this.rightShoulder.rotation.set(1.22, 0, 0.32);
      this.rightElbow.rotation.set(0.2, 0, 0.25);
      this.leftShoulder.rotation.set(-0.52, 0, 0.88);
      this.leftElbow.rotation.set(-0.35, 0, 0.45);
    } else {
      const spread = 0.78 + Math.abs(anim.railLean) * 0.48;
      this.leftShoulder.rotation.set(-spread - anim.railLean * 0.24, 0, -0.42 + anim.turnRate * 0.18);
      this.rightShoulder.rotation.set(spread - anim.railLean * 0.24, 0, 0.52 - anim.turnRate * 0.18);
      this.leftElbow.rotation.set(0, 0, 0.35);
      this.rightElbow.rotation.set(0, 0, 0.35);
    }

    // First-person POV trailing hand reaches cleanly into the right peripheral frame to feel the glassy barrel wall!
    const targetReach = anim.inBarrel ? 1.0 : Math.max(0.12, anim.railLean * 0.65);
    this.povHandReach = THREE.MathUtils.lerp(this.povHandReach, targetReach, Math.min(1, dt * 6));
    this.povHandGroup.position.set(
      0.18 + this.povHandReach * 0.24,
      0.70 - anim.crouch * 0.14 + this.povHandReach * 0.12,
      0.34 + this.povHandReach * 0.04
    );
    this.povHandGroup.rotation.set(
      0.14 - this.povHandReach * 0.16,
      -0.28 + this.povHandReach * 0.14,
      -0.20 + this.povHandReach * 0.18
    );
  }

  public getPovWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.povAnchor.getWorldPosition(out);
  }

  public resetWake(pos: THREE.Vector3): void {
    for (let i = 0; i < WAKE_POINTS; i++) {
      this.wakeHistory[i].copy(pos);
      this.wakeNormals[i].set(0, 1, 0);
    }
    this.rebuildWakeGeometry(0);
  }

  public updateWake(
    tailWorldPos: THREE.Vector3,
    surfaceNormal: THREE.Vector3,
    advectX: number,
    active: boolean,
    railIntensity: number,
    time: number
  ): void {
    this.wakeMat.uniforms.uTime.value = time;

    for (let i = WAKE_POINTS - 1; i > 0; i--) {
      this.wakeHistory[i].copy(this.wakeHistory[i - 1]);
      this.wakeHistory[i].x -= advectX;
      this.wakeNormals[i].copy(this.wakeNormals[i - 1]);
    }
    if (active) {
      this.wakeHistory[0].copy(tailWorldPos);
      this.wakeNormals[0].copy(surfaceNormal);
    } else {
      this.wakeHistory[0].set(tailWorldPos.x, -20, tailWorldPos.z);
    }

    this.rebuildWakeGeometry(active ? 0.34 + railIntensity * 0.48 : 0.2);
  }

  private rebuildWakeGeometry(baseWidth: number): void {
    const dir = new THREE.Vector3();
    const side = new THREE.Vector3();

    for (let i = 0; i < WAKE_POINTS; i++) {
      const p = this.wakeHistory[i];
      const n = this.wakeNormals[i];
      const next = this.wakeHistory[Math.min(i + 1, WAKE_POINTS - 1)];
      const prev = this.wakeHistory[Math.max(i - 1, 0)];

      dir.subVectors(prev, next);
      if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
      dir.normalize();

      side.crossVectors(dir, n).normalize();
      const t = i / (WAKE_POINTS - 1);
      const halfW = baseWidth * (0.38 + t * 1.65);
      const lift = 0.045;

      const idx = i * 6;
      this.wakePositions[idx] = p.x - side.x * halfW + n.x * lift;
      this.wakePositions[idx + 1] = p.y - side.y * halfW + n.y * lift;
      this.wakePositions[idx + 2] = p.z - side.z * halfW + n.z * lift;

      this.wakePositions[idx + 3] = p.x + side.x * halfW + n.x * lift;
      this.wakePositions[idx + 4] = p.y + side.y * halfW + n.y * lift;
      this.wakePositions[idx + 5] = p.z + side.z * halfW + n.z * lift;
    }

    this.wakeGeometry.attributes.position.needsUpdate = true;
  }
}
