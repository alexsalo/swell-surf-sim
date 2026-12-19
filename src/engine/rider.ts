import * as T from 'three';
import { Reef, Ride, clamp } from './reef';
const V = T.Vector3;
const dropCount = 1800;
const up = new V(0, 1, 0);
export class Rider {
  root = new T.Group();
  body = new T.Group();
  bones = Array.from({ length: 14 }, () => new T.Bone());
  skin?: T.SkinnedMesh;
  trail = new Float32Array(dropCount * 3);
  speeds = new Float32Array(dropCount * 3);
  ages = new T.BufferAttribute(new Float32Array(dropCount).fill(2), 1);
  pixelScale = { value: 1 };
  drops: T.Points;
  cursor = 0;
  splash = false;
  smoothLean = 0;
  smoothLow = 0;
  prone = new T.Quaternion().setFromRotationMatrix(
    new T.Matrix4().makeBasis(new V(0, 0, -1), new V(1, 0, 0), new V(0, -1, 0)),
  );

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
    const surfboard = new T.Mesh(
      board,
      new T.MeshStandardMaterial({ map, roughness: 0.26 }),
    );
    surfboard.layers.enable(1);
    this.root.add(surfboard);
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
          new T.MeshStandardMaterial({
            vertexColors: true,
            color: 0xdeddd9,
            roughness: 0.32,
          }),
        ));
        skin.layers.enable(1);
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
    g.setAttribute('age', this.ages);
    this.trail.fill(-100);
    const drops = (this.drops = new T.Points(
      g,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { pixelScale: this.pixelScale },
        vertexShader: `
          uniform float pixelScale;
          attribute float age;
          varying float opacity;
          void main(){
            vec4 p=modelViewMatrix*vec4(position,1.);
            gl_Position=projectionMatrix*p;
            float seed=fract(float(gl_VertexID)*.618034);
            float mist=step(.79,seed);
            float size=mix(31.+66.*seed,260.+age*980.,mist);
            gl_PointSize=clamp(pixelScale*size/max(1.,-p.z),1.,96.);
            opacity=mix(.75,.125,mist)*(1.-smoothstep(.08,.48+seed*.15,age));
            if(opacity<.001)gl_Position=vec4(2.,2.,2.,1.);
          }`,
        fragmentShader: `
          varying float opacity;
          void main(){
            float radius=length(gl_PointCoord-.5);
            gl_FragColor=vec4(.91,.97,1.,opacity*(1.-smoothstep(.02,.5,radius)));
          }`,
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
  update(r: Reef, b: Ride, dt: number, cut: boolean) {
    const blend = cut ? 1 : 1 - Math.exp(-dt * 16);
    const lean = (this.smoothLean = T.MathUtils.lerp(
      this.smoothLean,
      b.lean,
      blend,
    ));
    const prone =
      b.paddling || b.miss ? 1 : T.MathUtils.smoothstep(b.popup, 0, 0.54);
    const fall = b.miss || !b.wipe ? 0 : 2.1 - b.wipe;
    if (cut) {
      this.trail.fill(-100);
      this.splash = false;
    }
    const low = (this.smoothLow = T.MathUtils.lerp(
      this.smoothLow,
      clamp(
        0.21 +
          0.45 * Math.abs(lean) +
          b.boost +
          b.air +
          0.22 * Math.sin(b.angle) ** 2,
        0,
        1,
      ),
      blend,
    ));
    const hip = new V(-0.09 - 0.05 * low, 0.75 - 0.27 * low, -0.18 * lean);
    const torso = this.bones[0];
    torso.quaternion.setFromEuler(
      new T.Euler(
        0.28 + 0.57 * low,
        0.54 + 0.36 * lean,
        -0.21 - 0.2 * lean,
        'YXZ',
      ),
    );
    torso.position
      .copy(hip)
      .sub(new V(0, 0.065, 0.012).applyQuaternion(torso.quaternion));
    const onBody = (p: T.Vector3) =>
      p.clone().applyQuaternion(torso.quaternion).add(torso.position);
    const neck = new V(0, 0.61, 0.025);
    this.bones[1].quaternion.setFromEuler(
      new T.Euler(0.13, 1.24 - b.angle * 0.29, -0.15, 'YXZ'),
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
    if (prone) {
      for (const [i, bone] of this.bones.entries()) {
        const side = i >= 8 ? 1 : -1;
        const joint = i >= 8 ? i - 6 : i;
        const q = this.prone.clone();
        const offset = new V(-0.12, 0.205, 0);
        if (i === 1) {
          q.premultiply(
            new T.Quaternion().setFromAxisAngle(new V(0, 0, 1), 0.68),
          );
          const pivot = new V(0, 0.615, 0.012);
          offset
            .add(pivot.clone().applyQuaternion(this.prone))
            .sub(pivot.applyQuaternion(q));
        } else if (joint === 2 || joint === 3) {
          const phase = (0.36 - b.stroke) * 17.45 + (side > 0 ? Math.PI : 0);
          const shoulder = new V(side * 0.176, 0.551, 0.016);
          const reach = new V(-0.55, -0.1, -0.37 * side).lerp(
            new V(-Math.cos(phase), -0.63 * Math.sin(phase), -0.34 * side),
            Math.min(1, b.stroke * 13),
          );
          const arm = new V(side * 0.15, -0.18, 0.02).applyQuaternion(q);
          q.premultiply(
            new T.Quaternion().setFromUnitVectors(
              arm.normalize(),
              reach.normalize(),
            ),
          );
          offset
            .add(shoulder.clone().applyQuaternion(this.prone))
            .sub(shoulder.applyQuaternion(q));
        }
        bone.position.lerp(offset, prone);
        bone.quaternion.slerp(q, prone);
      }
    }
    this.body.position.set(
      -Math.min(1.35, fall * 2),
      -Math.min(1.65, fall * fall * 2),
      Math.min(2, fall * 2),
    );
    this.body.rotation.z = Math.min(3, fall * 4);
    this.root.position.lerp(b.position, cut ? 1 : 1 - Math.exp(-dt * 38));
    const normal = b.normal.clone();
    if (b.paddling) normal.lerp(up, 0.52).normalize();
    if (b.float)
      normal.lerp(up, Math.sin((b.float / 1.05) * Math.PI) ** 0.5).normalize();
    if (b.flight) {
      const phase = 1 - b.flight / b.airtime;
      normal
        .lerp(up, T.MathUtils.smoothstep(Math.min(phase, 1 - phase), 0, 0.24))
        .normalize();
    }
    const forward = new V(1, 0, 0)
      .projectOnPlane(normal)
      .normalize()
      .applyAxisAngle(normal, b.angle + b.spin);
    const orientation = new T.Quaternion().setFromRotationMatrix(
      new T.Matrix4().makeBasis(forward, normal, forward.clone().cross(normal)),
    );
    orientation.multiply(
      new T.Quaternion().setFromAxisAngle(
        new V(1, 0, 0),
        -lean * 0.28 + fall * 2,
      ),
    );
    this.root.quaternion.slerp(orientation, cut ? 1 : 1 - Math.exp(-dt * 19));

    const tail = b.position.clone().addScaledVector(forward, -0.68);
    const power = b.rebound > 0 ? 1.6 : Math.abs(lean);
    this.ages.needsUpdate = true;
    for (let i = 0; i < this.trail.length; i += 3) {
      if (this.ages.array[i / 3] > 0.66) continue;
      this.ages.array[i / 3] += dt;
      this.speeds[i + 1] -= dt * 9.81;
      for (let j = i; j < i + 3; j++) this.trail[j] += this.speeds[j] * dt;
    }
    if (fall > 0.28 && !this.splash) {
      this.splash = true;
      for (let i = 0; i < dropCount; i++) {
        this.ages.array[i] = 0;
        b.position.toArray(this.trail, i * 3);
        this.trail[i * 3 + 2] += 0.52;
        const a = Math.random() * Math.PI * 2,
          radius = 1 + Math.random() * 4.7;
        this.speeds.set(
          [
            Math.cos(a) * radius,
            1 + Math.random() * 7.8,
            Math.sin(a) * radius + 2,
          ],
          i * 3,
        );
      }
    }
    if (b.wipe || b.paddling) {
      this.spray.needsUpdate = true;
      return;
    }
    for (let k = 0; k < dt * (920 + 820 * power) && !b.air; k++) {
      const i = (this.cursor++ % dropCount) * 3;
      this.ages.array[i / 3] = 0;
      tail.toArray(this.trail, i);
      this.trail[i] += Math.random() * 0.36;
      this.trail[i + 2] += Math.random() * 0.22 - 0.11;
      this.speeds.set(
        [
          -r.peel + Math.random() * 3,
          Math.random() * (0.96 + power * 5.1),
          Math.random() * 2 - 1 + lean * 3,
        ],
        i,
      );
    }
    this.spray.needsUpdate = true;
  }
}
