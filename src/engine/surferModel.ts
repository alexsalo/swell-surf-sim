import * as THREE from 'three';

const WAKE_POINTS = 44;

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
 * Stylized articulated 3D surfer & thruster surfboard rig + dynamic wake ribbon.
 * Local axes:
 *   +X = surfboard nose (forward)
 *   +Y = normal out of deck (up)
 *   +Z = starboard / right rail
 */
export class SurferModel {
  public readonly root = new THREE.Group();
  public readonly boardGroup = new THREE.Group();
  public readonly riderGroup = new THREE.Group();
  public readonly wakeMesh: THREE.Mesh;

  private readonly hips = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();
  private readonly povAnchor = new THREE.Object3D();

  private readonly wakeHistory: THREE.Vector3[] = [];
  private readonly wakeNormals: THREE.Vector3[] = [];
  private readonly wakeGeometry: THREE.BufferGeometry;
  private readonly wakePositions: Float32Array;

  constructor() {
    this.root.add(this.boardGroup);
    this.boardGroup.add(this.riderGroup);

    this.buildSurfboard();
    this.buildSurfer();

    // POV camera anchor positioned at surfer's eye/mouth-mount height framing the surfboard nose cleanly!
    this.povAnchor.position.set(-0.36, 1.06, -0.06);
    this.torso.add(this.povAnchor);

    // Dynamic carved wake foam ribbon trailing behind the surfboard tail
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

    const wakeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {},
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          float edgeFade = pow(sin(vUv.x * 3.14159265), 1.6);
          float tailFade = pow(1.0 - vUv.y, 1.5) * smoothstep(0.0, 0.08, vUv.y);
          float streak = 0.68 + 0.32 * sin(vUv.x * 18.0) * cos(vUv.y * 28.0);
          float alpha = edgeFade * tailFade * streak * 0.52;
          vec3 col = mix(vec3(0.78, 0.93, 0.96), vec3(0.98, 0.99, 1.0), edgeFade);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.wakeMesh = new THREE.Mesh(this.wakeGeometry, wakeMat);
    this.wakeMesh.frustumCulled = false;
  }

  private buildSurfboard(): void {
    // Sculpted high-performance shortboard (1.92m long, 0.50m wide, nose rocker)
    const shape = new THREE.Shape();
    shape.moveTo(0.96, 0); // pointed nose (+X)
    shape.bezierCurveTo(0.65, 0.22, 0.12, 0.27, -0.45, 0.22);
    shape.bezierCurveTo(-0.74, 0.19, -0.92, 0.12, -0.96, 0.08);
    shape.lineTo(-0.96, -0.08); // squash tail
    shape.bezierCurveTo(-0.92, -0.12, -0.74, -0.19, -0.45, -0.22);
    shape.bezierCurveTo(0.12, -0.27, 0.65, -0.22, 0.96, 0);

    const boardGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 3,
      curveSegments: 16,
    });
    // Rotate so flat deck faces +Y and nose points +X
    boardGeo.rotateX(Math.PI / 2);
    // Add subtle nose & tail rocker bend
    const pos = boardGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const noseRocker = vx > 0.2 ? Math.pow((vx - 0.2) / 0.76, 2.2) * 0.12 : 0;
      const tailRocker = vx < -0.4 ? Math.pow((-0.4 - vx) / 0.56, 2) * 0.04 : 0;
      pos.setXYZ(i, vx, vy + noseRocker + tailRocker + 0.04, vz);
    }
    boardGeo.computeVertexNormals();

    const deckMat = new THREE.MeshStandardMaterial({
      color: '#f7f4ec',
      roughness: 0.22,
      metalness: 0.05,
    });
    const boardMesh = new THREE.Mesh(boardGeo, deckMat);
    this.boardGroup.add(boardMesh);

    // Center wood stringer stripe + colorful nose rail accent
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(1.76, 0.006, 0.028),
      new THREE.MeshStandardMaterial({ color: '#d97736', roughness: 0.35 })
    );
    stripe.position.set(-0.02, 0.068, 0);
    this.boardGroup.add(stripe);

    // Dark EVA tail traction pad
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.01, 0.28),
      new THREE.MeshStandardMaterial({ color: '#1b2024', roughness: 0.92 })
    );
    pad.position.set(-0.68, 0.068, 0);
    this.boardGroup.add(pad);

    // 3 Thruster fins underneath tail
    const finMat = new THREE.MeshStandardMaterial({ color: '#161b20', roughness: 0.4 });
    const finGeo = new THREE.BoxGeometry(0.11, 0.12, 0.012);
    const finOffsets: [number, number, number][] = [
      [-0.82, -0.05, 0],
      [-0.68, -0.05, 0.11],
      [-0.68, -0.05, -0.11],
    ];
    for (const [fx, fy, fz] of finOffsets) {
      const fin = new THREE.Mesh(finGeo, finMat);
      fin.position.set(fx, fy, fz);
      this.boardGroup.add(fin);
    }
  }

  private buildSurfer(): void {
    const skinMat = new THREE.MeshStandardMaterial({ color: '#d89b72', roughness: 0.65 });
    const wetsuitMat = new THREE.MeshStandardMaterial({ color: '#1a232b', roughness: 0.72 });
    const jerseyMat = new THREE.MeshStandardMaterial({ color: '#f25f3a', roughness: 0.55 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#2b2017', roughness: 0.85 });

    // Stance rotated slightly sideways (natural surfer stance facing wave wall)
    this.riderGroup.position.set(-0.14, 0.07, 0);

    // Hips root
    this.hips.position.set(0, 0.72, 0);
    this.riderGroup.add(this.hips);

    const shorts = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.24), wetsuitMat);
    this.hips.add(shorts);

    // Legs (front foot forward +X, back foot over tail pad -X)
    const thighGeo = new THREE.CapsuleGeometry(0.068, 0.28, 6, 10);
    const calfGeo = new THREE.CapsuleGeometry(0.055, 0.28, 6, 10);

    // Back leg (-X)
    this.leftLeg.position.set(-0.22, -0.04, 0.05);
    const lThigh = new THREE.Mesh(thighGeo, skinMat);
    lThigh.position.set(-0.04, -0.16, 0);
    lThigh.rotation.z = -0.35;
    const lCalf = new THREE.Mesh(calfGeo, skinMat);
    lCalf.position.set(-0.08, -0.46, 0);
    lCalf.rotation.z = 0.28;
    this.leftLeg.add(lThigh, lCalf);
    this.hips.add(this.leftLeg);

    // Front leg (+X)
    this.rightLeg.position.set(0.24, -0.04, -0.04);
    const rThigh = new THREE.Mesh(thighGeo, skinMat);
    rThigh.position.set(0.05, -0.16, 0);
    rThigh.rotation.z = 0.32;
    const rCalf = new THREE.Mesh(calfGeo, skinMat);
    rCalf.position.set(0.09, -0.46, 0);
    rCalf.rotation.z = -0.24;
    this.rightLeg.add(rThigh, rCalf);
    this.hips.add(this.rightLeg);

    // Torso (WSL comp rashguard jersey)
    this.torso.position.set(0, 0.1, 0);
    this.hips.add(this.torso);

    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.28, 8, 12), jerseyMat);
    chest.scale.set(0.85, 1.0, 1.12);
    chest.position.set(0, 0.22, 0);
    this.torso.add(chest);

    // Head
    this.head.position.set(0.02, 0.52, 0);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), skinMat);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.118, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hair.position.set(-0.01, 0.02, 0);
    this.head.add(skull, hair);
    this.torso.add(this.head);

    // Arms for dynamic carving balance & dragging hand in barrel
    const armGeo = new THREE.CapsuleGeometry(0.044, 0.42, 6, 10);

    this.leftArm.position.set(-0.05, 0.36, -0.18);
    const lArmMesh = new THREE.Mesh(armGeo, skinMat);
    lArmMesh.position.set(0, -0.2, 0);
    this.leftArm.add(lArmMesh);
    this.torso.add(this.leftArm);

    this.rightArm.position.set(0.08, 0.36, 0.18);
    const rArmMesh = new THREE.Mesh(armGeo, skinMat);
    rArmMesh.position.set(0, -0.2, 0);
    this.rightArm.add(rArmMesh);
    this.torso.add(this.rightArm);
  }

  public updatePose(anim: SurferAnimState, dt: number): void {
    const k = Math.min(1, dt * 12);

    // Deep knee crouch during barrels, pumps, and high-G bottom turns
    const targetHipY = 0.72 - anim.crouch * 0.26;
    this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, targetHipY, k);

    // Lean torso into the turn & forward into the barrel
    const targetTorsoPitch = anim.crouch * 0.42 + (anim.inBarrel ? 0.26 : 0);
    const targetTorsoRoll = -anim.railLean * 0.48;
    const targetTorsoYaw = THREE.MathUtils.clamp(-anim.turnRate * 0.28, -0.55, 0.55);

    this.torso.rotation.z = THREE.MathUtils.lerp(this.torso.rotation.z, -targetTorsoPitch, k);
    this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, targetTorsoRoll, k);
    this.torso.rotation.y = THREE.MathUtils.lerp(this.torso.rotation.y, targetTorsoYaw, k);

    // Keep head looking down the line ahead
    this.head.rotation.y = THREE.MathUtils.lerp(this.head.rotation.y, -targetTorsoYaw * 0.6, k);

    // Arms: wide balance on carves, inside hand reaching out to brush the wave face in barrels!
    if (anim.airborne && anim.grabbing) {
      // Mid-air rail grab tuck
      this.leftArm.rotation.set(0.35, 0, -0.5);
      this.rightArm.rotation.set(-0.35, 0, -0.65);
    } else if (anim.inBarrel) {
      // Classic barrel stance: right hand trailing against the glassy wall!
      this.rightArm.rotation.set(1.15, 0, 0.35);
      this.leftArm.rotation.set(-0.55, 0, 0.85);
    } else {
      const spread = 0.75 + Math.abs(anim.railLean) * 0.45;
      this.leftArm.rotation.set(-spread - anim.railLean * 0.25, 0, -0.45 + anim.turnRate * 0.2);
      this.rightArm.rotation.set(spread - anim.railLean * 0.25, 0, 0.55 - anim.turnRate * 0.2);
    }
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
    railIntensity: number
  ): void {
    // Shift wake trail backward along the wave (down-the-line advection)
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

    this.rebuildWakeGeometry(active ? 0.32 + railIntensity * 0.42 : 0.2);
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
      const halfW = baseWidth * (0.42 + t * 1.45);
      const lift = 0.05;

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
