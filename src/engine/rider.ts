import * as T from 'three';
import { Reef, Ride, clamp } from './reef';
const V = T.Vector3;
const up = new V(0, 1, 0);
export class Rider {
  face = new T.Group();
  root = new T.Group();
  body = new T.Group();
  joints: T.Mesh[] = [];
  trail = new Float32Array(1800);
  speeds = new Float32Array(1800);
  drops: T.Points;
  cursor = 0;
  spray = new T.BufferAttribute(this.trail, 3);
  constructor(scene: T.Scene) {
    scene.add(this.root);
    this.root.add(this.body);
    const board = new T.SphereGeometry(1, 40, 24);
    const pos = board.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setXYZ(
        i,
        x,
        pos.getY(i) * 0.055 + 0.175 * x ** 4,
        pos.getZ(i) * 0.27 * (1 - 0.32 * x ** 2),
      );
    }
    board.computeVertexNormals();
    const deck = document.createElement('canvas');
    deck.width = 1024;
    deck.height = 256;
    const ink = deck.getContext('2d')!;
    ink.fillStyle = '#fff9eb';
    ink.fillRect(0, 0, 1024, 256);
    ink.fillStyle = '#92664c';
    ink.fillRect(0, 127, 1024, 2);
    ink.fillStyle = '#e14621';
    ink.fillRect(807, 0, 7, 256);
    ink.fillRect(822, 0, 25, 256);
    ink.fillStyle = '#14222a';
    for (let j = 0; j < 3; j++) ink.fillRect(53, 49 + j * 55, 273, 50);
    const map = new T.CanvasTexture(deck);
    map.colorSpace = T.SRGBColorSpace;
    const uv = board.attributes.uv;
    for (let i = 0; i < pos.count; i++)
      uv.setXY(i, 0.5 + pos.getX(i) * 0.5, 0.5 + pos.getZ(i) * 1.8);
    this.root.add(
      new T.Mesh(board, new T.MeshStandardMaterial({ map, roughness: 0.26 })),
    );
    const ball = new T.SphereGeometry(1, 14, 10);
    for (const color of [
      0xf05529,
      0x132534,
      0xa95e38,
      0x251b17,
      ...Array(4).fill(0x10202e),
      0xf05529,
      0xa95e38,
      0xf05529,
      0xa95e38,
      0xa95e38,
      0xa95e38,
      0xa95e38,
      0xa95e38,
    ]) {
      const part = new T.Mesh(ball, new T.MeshStandardMaterial({ color }));
      this.body.add(part);
      this.joints.push(part);
    }
    // Tapered rash vest, wetsuit panels and an articulated head.
    const form = (points: number[][]) =>
      new T.LatheGeometry(
        points.map(([x, y]) => new T.Vector2(x, y)),
        20,
      );
    this.joints[0].geometry = form([
      [0, -1],
      [0.86, -0.92],
      [0.8, -0.42],
      [0.96, 0.22],
      [1.12, 0.69],
      [0.97, 0.92],
      [0.5, 1],
      [0, 1],
    ]);
    const limb = form([
      [0, -1],
      [0.54, -0.91],
      [0.86, -0.45],
      [1, 0.18],
      [0.95, 0.61],
      [0.6, 0.9],
      [0, 1],
    ]);
    for (const i of [4, 5, 6, 7, 8, 9, 10, 11]) this.joints[i].geometry = limb;
    this.body.add(this.face);
    const detail = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      color: number,
    ) => {
      const mesh = new T.Mesh(
        ball,
        new T.MeshStandardMaterial({ color, roughness: 0.67 }),
      );
      mesh.position.set(x, y, z);
      mesh.scale.set(w, h, d);
      this.face.add(mesh);
    };
    detail(0.016, 0, 0, 0.101, 0.136, 0.089, 0x98512e);
    detail(0.113, -0.013, 0, 0.025, 0.028, 0.018, 0x98512e);
    for (const side of [-1, 1]) {
      detail(0.105, 0.012, 0.039 * side, 0.007, 0.006, 0.012, 0x291914);
      detail(-0.015, -0.012, 0.088 * side, 0.021, 0.032, 0.014, 0x98512e);
    }
    for (let i = 0; i < 17; i++) {
      detail(
        Math.cos(i * 2.4) * 0.069 - 0.018,
        0.077 + 0.013 * Math.sin(i * 5),
        Math.sin(i * 2.4) * 0.063,
        0.057,
        0.056,
        0.044,
        0x241713,
      );
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', this.spray);
    this.trail.fill(-100);
    const drops = (this.drops = new T.Points(
      g,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(74./-p.z,1.,46.);}`,
        fragmentShader: `void main(){gl_FragColor=vec4(.96,.99,1.,.52*(1.-smoothstep(.05,.5,length(gl_PointCoord-.5))));}`,
      }),
    ));
    drops.frustumCulled = false;
    scene.add(drops);
  }
  link(i: number, a: T.Vector3, b: T.Vector3, w: number, depth = w) {
    const m = this.joints[i];
    m.position.lerpVectors(a, b, 0.5);
    m.scale.set(w, a.distanceTo(b) * 0.59, depth);
    m.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
  }
  update(r: Reef, b: Ride, dt: number, pov: boolean) {
    const lean = b.lean,
      crouch = clamp(
        0.18 + 0.54 * Math.abs(lean) + b.boost + (b.tube ? 0.73 : 0) + b.air,
        0,
        1,
      );
    const hip = new V(-0.09, 0.81 - 0.31 * crouch, -lean * 0.16);
    const chest = new V(
      0.08 + 0.19 * crouch,
      hip.y + 0.45 - 0.19 * crouch,
      hip.z - 0.18 * lean,
    );
    this.link(0, hip, chest, 0.162, 0.128);

    this.link(
      1,
      hip.clone().add(new V(-0.16, 0, 0)),
      hip.clone().add(new V(0.16, 0, 0)),
      0.128,
    );
    const head = chest.clone().add(new V(0.098, 0.219, -0.02));
    this.face.position.copy(head);
    this.face.rotation.set(0, -0.18 - b.angle * 0.34, -0.12 - b.angle * 0.25);
    this.link(2, chest, head, 0.072);
    this.link(
      3,
      head.clone().add(new V(-0.036, 0, 0)),
      head.clone().add(new V(-0.021, 0.122, 0)),
      0.099,
    );
    for (let i = 0; i < 2; i++) {
      const s = i * 2 - 1;
      const foot = new V(s * 0.34, 0.07, 0);
      this.link(
        12 + i,
        foot.clone().add(new V(-0.05, 0, -0.065)),
        foot.clone().add(new V(0.09, 0, 0.13)),
        0.054,
      );
      const knee = new V(0.15 + s * 0.23, hip.y * 0.53, 0.16 + crouch * 0.13);
      this.link(4 + i * 2, hip, knee, 0.105);
      this.link(5 + i * 2, knee, foot, 0.072);
      const shoulder = chest.clone().add(new V(0.086 * s, -0.026, -s * 0.108));
      const elbow = shoulder
        .clone()
        .add(new V(0.255 * s, -0.17 - s * lean * 0.18, -0.17 * s));
      this.link(8 + i * 2, shoulder, elbow, 0.074);
      const wrist = elbow
        .clone()
        .add(new V(0.2 * s + 0.056, -0.12 + s * 0.084, -0.12 * s));
      this.link(9 + i * 2, elbow, wrist, 0.052);
      this.link(
        14 + i,
        wrist,
        wrist.clone().add(new V(0.094 * s, -0.048, 0.05)),
        0.043,
      );
    }
    this.body.visible = !pov;
    this.root.position.copy(b.position);
    const normal = b.normal.clone();
    if (b.air) normal.lerp(up, clamp(b.air * 4, 0, 1)).normalize();
    const forward = new V(1, 0, 0)
      .projectOnPlane(normal)
      .normalize()
      .applyAxisAngle(normal, b.angle + b.spin);
    this.root.quaternion.setFromRotationMatrix(
      new T.Matrix4().makeBasis(forward, normal, forward.clone().cross(normal)),
    );
    this.root.rotateX(lean * 0.14);

    const tail = b.position.clone().addScaledVector(forward, -0.68);
    const power = b.rebound > 0 ? 1.6 : Math.abs(lean);
    for (let i = 0; i < this.trail.length; i += 3) {
      this.speeds[i + 1] -= dt * 9.81;
      for (let j = i; j < i + 3; j++) this.trail[j] += this.speeds[j] * dt;
    }
    for (let k = 0; k < dt * 560 && !b.air; k++) {
      const i = (this.cursor++ % 600) * 3;
      tail.toArray(this.trail, i);
      this.trail[i] += Math.random() * 0.36;
      this.trail[i + 2] += Math.random() * 0.22 - 0.11;
      this.speeds.set(
        [
          -r.peel + Math.random() * 3,
          Math.random() * (1.3 + power * 4.4),
          Math.random() * 2 - 1 + lean * 3,
        ],
        i,
      );
    }
    this.spray.needsUpdate = true;
  }
}
