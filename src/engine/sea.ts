import * as T from 'three';
import { Reef, smoothstep } from './reef';
const common = `
uniform float travel, tahiti;
uniform vec3 rider;
uniform sampler2D noiseMap;
varying vec3 world;
float n(vec2 p){return texture2D(noiseMap,p/256.).r;}
float fb(vec2 p){return .51*n(p)+.27*n(p*2.11)+.14*n(p*4.36)+.08*n(p*9.12);}
vec3 sun(){return normalize(mix(vec3(.78,.155,-.59),vec3(.96,.22,-.22),tahiti));}
vec3 sky(vec3 d){
  float h=max(.001,d.y);
  vec3 horizon=mix(vec3(1.,.68,.46),vec3(1.,.63,.54),tahiti);
  vec3 c=mix(horizon,vec3(.16,.39,.56),1.-exp(-h*3.7));
  float s=max(0.,dot(d,sun()));
  c+=vec3(1.,.67,.27)*(.33*pow(s,14.)+.49*pow(s,155.)+2.*smoothstep(.99978,.99992,s));
  vec2 uv=d.xz/(h+.045)*vec2(1.7,3.)+travel*.0008;
  float cloud=fb(uv+fb(uv*2.));
  c=mix(c,mix(vec3(1.,.83,.7),vec3(.38,.45,.56),smoothstep(.48,.83,cloud)),smoothstep(.47,.74,cloud)*.75*smoothstep(.01,.12,h));
  return c;
}`;
const vertexShader = `
varying vec3 world;
varying vec3 norm;
varying vec3 data;
attribute vec3 info;
void main(){
 world=position;norm=normal;data=info;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const water =
  common +
  `
varying vec3 norm,data;
void main(){
 vec3 V=normalize(cameraPosition-world);
 float dist=distance(cameraPosition,world);
 vec2 uv=vec2(world.x+travel,world.z-world.y*.84-travel*.34);
 vec3 N=normalize(norm);
 if(dot(N,V)<0.) N=-N;
 vec2 q=uv*vec2(2.7,8.2);
 vec2 ripple=texture2D(noiseMap,q/256.).rg-.5;
 ripple+=.5*(texture2D(noiseMap,(q*3.8+travel)/256.).rg-.5);
 N=normalize(N+vec3(ripple.x,.22*ripple.y,ripple.y)*(.16+.12*data.y));
 vec3 R=reflect(-V,N);
 float edge=pow(1.-clamp(dot(N,V),0.,1.),3.8);
 float thin=smoothstep(.48,1.35,data.x);
 float veins=fb(uv*vec2(6.,1.2)+ripple*.75);
 vec3 body=mix(vec3(.015,.135,.19),vec3(.025,.51,.51),clamp(.19+world.y*.13+veins*.27,0.,1.));
 body+=vec3(.18,.42,.31)*thin*(.36+veins);
 body*=1.-data.z*.46*(1.-smoothstep(.5,1.35,data.x));
 body+=vec3(.07,.09,.08)*smoothstep(.54,.76,veins);
 vec3 reflection=mix(vec3(.04,.21,.26),sky(R),smoothstep(-.18,.18,R.y));
 vec3 col=mix(body,reflection,.07+.83*edge);
 float glint=max(dot(R,sun()),0.);
 col+=vec3(1.,.76,.43)*(pow(glint,160.)*.48+pow(glint,1550.)*2.);
 float lace=fb(uv*3.1+2.8*ripple+veins);
 float froth=data.y+.61*smoothstep(1.67,1.92,data.x)*pow(data.z,5.);
 vec3 delta=world-rider;
 float wake=abs(length(delta.yz)-abs(delta.x)*.155);
 froth+=.86*exp(-wake*6.)*smoothstep(-4.,-.4,delta.x)*(1.-smoothstep(-.8,-.2,delta.x));
 col*=1.-.52*exp(-dot(delta*vec3(1.4,3.,3.),delta*vec3(1.4,3.,3.)));
 float mask=smoothstep(.63,.79,lace*.84+froth*.84);
 col=mix(col,mix(vec3(.49,.69,.74),vec3(1.,.98,.9),lace+.23*N.y),mask);
 col=mix(col,vec3(.98,.78,.65),1.-exp(-dist*.004));
 gl_FragColor=vec4(col,1.);
}`;
export class Sea {
  uniforms = {
    rider: { value: new T.Vector3(0, -100, 0) },
    travel: { value: 0 },
    tahiti: { value: 0 },
    noiseMap: {
      value: new T.DataTexture(
        new Uint8Array(256 * 256 * 4).map(() => Math.random() * 256),
        256,
        256,
      ),
    },
  };
  geo = new T.BufferGeometry();
  nx = 284;
  ny = 104;
  positions = new T.BufferAttribute(
    new Float32Array((this.nx + 1) * (this.ny + 1) * 3),
    3,
  );
  info = this.positions.clone();
  plume = new T.BufferAttribute(new Float32Array(3600 * 3), 3);
  land = new T.Group();
  constructor(scene: T.Scene) {
    const tex = this.uniforms.noiseMap.value;
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearMipMapLinearFilter;
    tex.generateMipmaps = true;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.needsUpdate = true;
    const uniforms = this.uniforms;
    scene.add(
      new T.Mesh(
        new T.SphereGeometry(420, 40, 24),
        new T.ShaderMaterial({
          uniforms,
          vertexShader,
          side: T.BackSide,
          fragmentShader:
            common +
            `
    void main(){gl_FragColor=vec4(sky(normalize(world-cameraPosition)),1.);}`,
        }),
      ),
    );
    const indices = [];
    for (let i = 0; i < this.nx; i++)
      for (let j = 0; j < this.ny; j++) {
        const a = i * (this.ny + 1) + j,
          b = a + this.ny + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    this.geo.setAttribute('position', this.positions);
    this.geo.setAttribute('info', this.info);
    this.geo.setIndex(indices);
    const mat = new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader: water,
      side: T.DoubleSide,
    });
    const sheet = new T.Mesh(this.geo, mat);
    sheet.frustumCulled = false;
    const floor = new T.PlaneGeometry(540, 540)
      .rotateX(-Math.PI / 2)
      .translate(0, -0.32, 0);
    floor.setAttribute('info', new T.BufferAttribute(new Float32Array(12), 3));
    scene.add(sheet, new T.Mesh(floor, mat), this.land);
    const mist = new T.BufferGeometry();
    mist.setAttribute('position', this.plume);
    const spray = new T.Points(
      mist,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `
        varying float alpha;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*p;
          float seed=fract(float(gl_VertexID)*.61803);
          gl_PointSize=clamp((25.+430.*seed*seed)/-p.z,1.,88.);
          alpha=(.44-.37*seed)*smoothstep(.2,2.,-p.z);
        }`,
        fragmentShader: `
        varying float alpha;
        void main(){
          gl_FragColor=vec4(1.,.974,.92,alpha*(1.-smoothstep(0.,.5,length(gl_PointCoord-.5))));
        }`,
      }),
    );
    spray.frustumCulled = false;
    scene.add(spray);
    // Three ridgelines at different distances with atmospheric scattering.
    for (let k = 0; k < 3; k++) {
      const g = new T.PlaneGeometry(1, 1, 540, 24),
        a = g.attributes.position;
      for (let i = 0; i < a.count; i++) {
        const theta = a.getX(i) * Math.PI * 2,
          f = a.getY(i) + 0.5;
        const radius = 118 + k * 47 + f * 27 + Math.cos(theta * 14) * 8;
        a.setXYZ(i, Math.cos(theta) * radius, f, -Math.sin(theta) * radius);
      }
      this.land.add(
        new T.Mesh(
          g,
          new T.ShaderMaterial({
            side: T.DoubleSide,
            uniforms: { ...uniforms, layer: { value: k } },
            vertexShader:
              common +
              `uniform float layer;
      void main(){
        vec2 p=position.xz*.026+layer*17.;
        float peak=fb(p);
        float shore=smoothstep(-.41,.64,-position.z/length(position.xz));
        float h=mix(12.+peak*20.,9.+pow(peak,1.65)*72.,tahiti);
        world=vec3(position.x,position.y*h*shore*(.72+.22*layer)-2.,position.z);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
            fragmentShader:
              common +
              `uniform float layer;
      void main(){
        float grit=fb(world.xz*.6+world.y*.037);
        vec3 stone=mix(vec3(.08,.19,.21),vec3(.46,.37,.29),grit*grit);
        float mist=.09+layer*.24+.49*exp(-max(world.y,0.)*.17);
        gl_FragColor=vec4(mix(stone,vec3(1.,.76,.61),mist),1.);
      }`,
          }),
        ),
      );
    }
  }
  update(r: Reef) {
    this.uniforms.travel.value = r.distance;
    this.uniforms.tahiti.value = +r.tahiti;
    const v = new T.Vector3();
    for (let i = 0; i <= this.nx; i++) {
      const s = (i / this.nx) * 2 - 1,
        x = 8 + 35 * s + 130 * s ** 7;
      const profile = r.profile(x);
      for (let j = 0; j <= this.ny; j++) {
        const u =
          j < 32
            ? -((32 - j) / 32) * (0.7 + 15 * ((32 - j) / 32) ** 3)
            : (j - 32) / 38;
        r.point(profile, u, v);
        const idx = i * (this.ny + 1) + j;
        v.toArray(this.positions.array, idx * 3);
        const foam =
          0.36 * smoothstep(u, 0.87, 1.04) * (1 - smoothstep(u, 1.04, 1.2)) +
          0.19 * profile.curl * smoothstep(u, 1.34, 1.82) +
          profile.broken * smoothstep(u, -1, 0.35) +
          0.52 * smoothstep(u, 0.94, 1.13) * (1 - smoothstep(u, 1.13, 1.38));
        this.info.setXYZ(idx, u, foam, profile.curl);
      }
    }
    // Recycle along the crest in reef coordinates so the wind carries the
    // same spray offshore while the breaking point advances.
    for (let i = 0; i < this.plume.count; i++) {
      const age = (i * 0.618034 + r.distance * 0.19) % 1;
      const x = ((i * 13.348 - (r.distance % 46) + 46) % 46) - 18;
      const p = r.profile(x);
      const impact = i % 3 === 0 && p.curl > 0.73;
      r.point(p, impact ? 1.88 : 1 + p.curl * 0.34, v);
      const strength = 0.22 + p.broken + p.curl * 0.56;
      const drift = Math.sin(i * 27.16);
      v.y += strength * (age * (1 - age) * 3.6 + age * drift * 0.6);
      v.z += age * (impact ? 1.1 : -1.9) * strength + drift * 0.18;
      v.x += age * drift;
      v.toArray(this.plume.array, 3 * i);
    }
    this.plume.needsUpdate = true;
    this.info.needsUpdate = this.positions.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}
