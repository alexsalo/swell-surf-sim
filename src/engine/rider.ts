import * as T from 'three';
import { Reef, Ride, clamp } from './reef';
const V = T.Vector3;
const up = new V(0, 1, 0);
export class Rider {
  root = new T.Group();
  body = new T.Group();
  bones = Array.from({ length: 14 }, () => new T.Bone());
  skin?: T.SkinnedMesh;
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
    fetch('/surfer.bin')
      .then((res) => res.arrayBuffer())
      .then((data) => {
        if (!this.root.parent) return;
        const count = new Uint32Array(data, 0, 1)[0];
        const geo = new T.BufferGeometry();
        geo.setAttribute(
          'position',
          new T.BufferAttribute(new Float32Array(data, 4, count * 3), 3),
        );
        geo.setAttribute(
          'skinIndex',
          new T.BufferAttribute(
            new Uint8Array(data, 4 + count * 12, count * 4),
            4,
          ),
        );
        geo.setAttribute(
          'skinWeight',
          new T.BufferAttribute(
            new Uint8Array(data, 4 + count * 16, count * 4),
            4,
            true,
          ),
        );
        const colors = new Float32Array(count * 3);
        new Uint32Array(data, 4 + count * 20, count).forEach((c, i) =>
          new T.Color(c).toArray(colors, i * 3),
        );
        geo.setAttribute('color', new T.BufferAttribute(colors, 3));
        geo.setIndex(
          new T.BufferAttribute(new Uint16Array(data, 4 + count * 24), 1),
        );
        geo.computeVertexNormals();
        const skin = (this.skin = new T.SkinnedMesh(
          geo,
          new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.44 }),
        ));
        skin.frustumCulled = false;
        skin.add(...this.bones);
        skin.bind(
          new T.Skeleton(
            this.bones,
            this.bones.map(() => new T.Matrix4()),
          ),
          new T.Matrix4(),
        );
        this.body.add(skin);
      });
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
  // Each bone maps an anatomical rest segment to the current stance.
  segment(
    i: number,
    start: T.Vector3,
    end: T.Vector3,
    a: T.Vector3,
    b: T.Vector3,
  ) {
    const bone = this.bones[i];
    const rest = end.clone().sub(start);
    const posed = b.clone().sub(a);
    bone.quaternion.setFromUnitVectors(rest.normalize(), posed.normalize());
    bone.position.copy(a).sub(start.clone().applyQuaternion(bone.quaternion));
  }
  update(r: Reef, b: Ride, dt: number, pov: boolean) {
    const lean = b.lean;
    const low = clamp(
      0.14 + 0.47 * Math.abs(lean) + b.boost + (b.tube ? 0.82 : 0) + b.air,
      0,
      1,
    );
    const hip = new V(-0.095, 0.79 - 0.29 * low, -0.105 * lean);
    const torso = this.bones[0];
    torso.quaternion.setFromEuler(
      new T.Euler(0.25 + 0.66 * low, 0.49, -0.16 - 0.19 * lean, 'YXZ'),
    );
    torso.position
      .copy(hip)
      .sub(new V(0, 0.065, 0.012).applyQuaternion(torso.quaternion));
    const onBody = (p: T.Vector3) =>
      p.clone().applyQuaternion(torso.quaternion).add(torso.position);
    const neck = new V(0, 0.61, 0.025);
    this.bones[1].quaternion.setFromEuler(
      new T.Euler(0.13, 1.27 - b.angle * 0.38, -0.15, 'YXZ'),
    );
    this.bones[1].position
      .copy(onBody(neck))
      .sub(neck.applyQuaternion(this.bones[1].quaternion));
    for (const s of [-1, 1]) {
      const j = s > 0 ? 8 : 2;
      const shoulder = new V(s * 0.176, 0.551, 0.016),
        elbow = new V(s * 0.329, 0.366, 0.014),
        hand = new V(s * 0.453, 0.257, 0.185);
      const a = onBody(shoulder);
      const e = a
        .clone()
        .add(new V(0.192 * s, -0.146 - 0.1 * lean * s, -0.09 * s));
      const wrist = e
        .clone()
        .add(new V(0.18 * s + 0.033, -0.127 - 0.09 * low, 0.06));
      this.segment(j, shoulder, elbow, a, e);
      this.segment(j + 1, elbow, hand, e, wrist);
      const thigh = new V(s * 0.115, 0.051, 0.013),
        knee = new V(0.166 * s, -0.387, 0.034),
        ankle = new V(s * 0.231, -0.782, 0);
      const top = onBody(thigh),
        foot = new V(s * 0.325, 0.143, -0.052);
      const mid = top.clone().lerp(foot, 0.53);
      const axis = foot.clone().sub(top);
      const bend = new V(0.34 - 0.29 * s, 0, 1)
        .projectOnPlane(axis.normalize())
        .normalize();
      mid.addScaledVector(
        bend,
        Math.sqrt(
          Math.max(0.012, 0.42 ** 2 - top.distanceToSquared(foot) * 0.25),
        ),
      );
      this.segment(j + 2, thigh, knee, top, mid);
      this.segment(j + 3, knee, ankle, mid, foot);
      const shoe = this.bones[j + 4];
      shoe.quaternion.setFromAxisAngle(up, s > 0 ? 0.62 : 0.06);
      shoe.position.copy(foot).sub(ankle.applyQuaternion(shoe.quaternion));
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
