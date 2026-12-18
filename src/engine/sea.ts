import * as T from 'three';
import { Reef, smoothstep } from './reef';
const common = `
uniform float travel, tahiti;
uniform vec3 rider;
uniform vec3 tracks[8];
uniform sampler2D noiseMap,panorama;
varying vec3 world;
float n(vec2 p){return texture2D(noiseMap,p/256.).r;}
float fb(vec2 p){return .51*n(p)+.27*n(p*2.11)+.14*n(p*4.36)+.08*n(p*9.12);}
vec3 sun(){return normalize(mix(vec3(.78,.122,-.59),vec3(.96,.18,-.22),tahiti));}
vec3 sky(vec3 d){
  float h=max(.001,d.y);
  vec3 horizon=mix(vec3(1.,.69,.52),vec3(.88,.79,.72),tahiti);
  vec3 c=mix(horizon,vec3(.065,.22,.40),1.-exp(-h*4.7));
  float s=max(0.,dot(d,sun()));
  c+=vec3(1.,.67,.27)*(.33*pow(s,14.)+.49*pow(s,155.)+2.*smoothstep(.99978,.99992,s));
  float az=atan(d.z,d.x)-atan(sun().z,sun().x);
  vec2 eq=vec2(.609+az*.159155,.501+asin(clamp(d.y,0.,1.))*.31831);
  vec3 photo=texture2D(panorama,eq).rgb;
  vec3 warm=mix(vec3(1.14,.85,.72),vec3(.84,.97,1.12),smoothstep(.0,.49,h));
  c=mix(c,photo*warm,.85*smoothstep(.0,.026,h)*step(.02,photo.r));
  c+=vec3(1.,.76,.47)*(.34*pow(s,45.)+1.6*smoothstep(.99982,.99996,s));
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
uniform samplerCube coastline;
void main(){
 vec3 V=normalize(cameraPosition-world);
 float dist=distance(cameraPosition,world);
 // Advect the short waves along the face, including the vertical wall.
 vec2 uv=vec2(world.x+travel,world.z-world.y*.87-travel*.34);
 vec3 N=normalize(norm);
 if(dot(N,V)<0.) N=-N;
 float thin=smoothstep(.42,1.13,data.x);
 float wall=smoothstep(.08,.7,data.x);
 vec2 swell=texture2D(noiseMap,uv*vec2(.92,2.4)/256.).rg-.5;
 vec2 q=uv*mix(vec2(2.8,10.),vec2(9.,2.6),wall)+swell*1.6;
 vec2 ripple=texture2D(noiseMap,q/256.).rg-.5;
 ripple+=.54*(texture2D(noiseMap,(q*3.5+travel*.68)/256.).rg-.5);
 ripple+=.34*(texture2D(noiseMap,(q*9.2-travel*.8)/256.).rg-.5);
 vec2 slope=swell*.16+ripple*(.132+.19*data.y);
 N=normalize(N+vec3(slope.x,-slope.y*N.z,slope.y*N.y));
 vec3 R=reflect(-V,N);
 float edge=pow(1.-clamp(dot(N,V),0.,1.),4.1);
 float veins=fb(uv*vec2(5.2,1.17)+ripple*.87);
 float depth=clamp(.12+veins*.32+world.y*.046,0.,1.);
 vec3 body=mix(vec3(.009,.055,.115),vec3(.015,.255,.39),depth);
 vec3 transmission=mix(vec3(.016,.27,.34),vec3(.045,.59,.55),tahiti);
 body+=transmission*(.22+thin*.92)*(.27+veins);
 body+=vec3(.19,.33,.32)*pow(thin,3.)*(veins+.15);
 body*=1.-data.z*.39*(1.-thin);
 vec3 reflection=mix(vec3(.055,.22,.29),textureCube(coastline,R).rgb,smoothstep(-.16,.12,R.y));
 float facing=clamp(dot(N,V),0.,1.);
 float sheen=pow(1.-facing,1.6);
 vec3 col=mix(body,reflection,.036+.52*edge+.33*sheen);
 float glint=max(dot(R,sun()),0.);
 col+=vec3(1.,.78,.49)*(pow(glint,80.)*.23+pow(glint,740.)*1.28+pow(glint,3100.)*3.);
 float lace=fb(uv*3.1+2.8*ripple+veins);
 float bubbles=n(uv*76.+slope*12.);
 float streak=fb(uv*vec2(14.,1.7)+veins*3.);
 float froth=data.y+.61*smoothstep(1.67,1.92,data.x)*pow(data.z,5.);
 froth+=.23*smoothstep(.53,.72,streak)*wall+.12*(bubbles-.5);
 vec3 delta=world-rider;
 if(delta.x<.42 && delta.x>-10. && abs(delta.z)<8.){
   float trail=0.;
   for(int i=0;i<7;++i){
     vec3 v=tracks[i+1]-tracks[i];
     vec3 offset=world-tracks[i];
     float t=clamp(dot(offset,v)/max(.0001,dot(v,v)),0.,1.);
     float age=(float(i)+t)/7.;
     float spread=.14+age*.65;
     float r=length(offset-v*t)/spread;
     float ring=abs(r-.76+.51*(lace-.5));
     float strength=exp(-ring*3.)+.36*exp(-r*r);
     if(length(v)<2.)trail=max(trail,strength*(1.-age));
   }
   froth+=trail*(.64+lace+.36*bubbles);
   col+=vec3(.13,.34,.29)*trail;
 }
 col*=1.-.52*exp(-dot(delta*vec3(1.4,3.,3.),delta*vec3(1.4,3.,3.)));
 float mask=smoothstep(.635,.82,lace*.82+froth*.91);
 float spindrift=smoothstep(.58,.76,lace*.54+streak*.46)*smoothstep(.45,.99,data.x);
 col+=vec3(.42,.62,.66)*spindrift;
 col+=vec3(.24,.32,.34)*smoothstep(.72,.95,bubbles)*smoothstep(.06,.47,froth);
 col=mix(col,mix(vec3(.36,.58,.69),vec3(1.,.99,.96),lace+.24*N.y+.22*bubbles),mask);
 float sheet=smoothstep(1.52,1.86,data.x)*data.z;
 col=mix(col,vec3(.74,.91,.93),sheet*(.25+.46*bubbles));
 float haze=1.-exp(-dist*.0045);
 col=mix(col,mix(vec3(.74,.74,.78),vec3(1.,.78,.59),pow(max(dot(-V,sun()),0.),5.)),haze);
 col+=vec3(1.,.63,.34)*pow(max(0.,dot(-V,sun())),26.)*.12;
 // Fade the last few centimetres into wind-shredded filaments.
 vec2 turbulent=vec2(uv.x*12.,world.y*9.+travel*2.2);
 float strands=fb(turbulent+3.*swell+1.2*ripple)+.46*n(turbulent*4.5);
 col=mix(col,vec3(.78,.9,.96),sheet*.47*smoothstep(.2,.95,strands));
 float sprayEdge=data.x+.092*(strands-.72)+.047*(lace-.5);
 float coverage=1.-smoothstep(1.826,1.893,sprayEdge);
 if(coverage<.02)discard;
 gl_FragColor=vec4(col,coverage);
}`;
// Per-column profiles from Reef drive a dense GPU sheet; the smaller
// collision grid samples the same curve on the CPU.
const sheetVertex = `
uniform sampler2D profiles;
uniform float travel;
varying vec3 world,norm,data;
vec3 surface(float x,float u,vec4 p){
 float h=p.x,curl=p.y,broken=p.z;
 float a=clamp(u,0.,1.)*1.570796;
 float t=max(u-1.,0.)*(.32+.68*curl*curl);
 float arc=3.54*t;
 float y=h*(1.-cos(a))*(1.-.32*curl);
 float z=h*(1.75-.69*curl)*(1.-sin(a))-min(u,0.)*6.;
 y+=h*(.32*curl*sin(arc)-.55*t*t*(1.-curl)-.81*curl*t*t*t*t-p.w*smoothstep(0.,.43,t)*.81);
 z+=h*(.54*curl*(1.-cos(arc))-.78*t*(1.-curl)*(1.-curl)-p.w*smoothstep(0.,.75,t)*.45);
 float d=x+travel;
 float n=sin(d*1.7+z*2.3)+.48*sin(d*3.8-z*4.6)+.24*cos(d*7.8+z*9.);
 float foam=broken*smoothstep(-.35,.64,u);
 z+=foam*h*(.65+.105*n)+.035*sin(d*.62);
 y+=n*(.015+.12*foam+.066*t*t)+(.12*sin(.56*z+travel*.47+x*.16)+.06*sin(z*1.44-d*.32))*(1.-smoothstep(-1.,.15,u));
 float fall=smoothstep(1.52,1.9,u)*curl;
 float finger=.5*sin(d*4.4)+.32*cos(d*8.2)+.18*sin(d*13.7);
 y-=fall*h*(.205+.015*finger);
 z+=fall*(.012*finger+.012*n);
 return vec3(x,y,z);
}
void main(){
 int i=int(position.z);
 vec4 p=texelFetch(profiles,ivec2(i,0),0);
 float x=position.x,u=position.y;
 world=surface(x,u,p);
 vec4 nextP=texelFetch(profiles,ivec2(min(i+1,512),0),0);
 float s=float(i+1)/256.-1.;
 float nextX=8.+23.*s+142.*s*s*s*s*s*s*s;
 vec3 along=surface(nextX,u,nextP)-world;
 vec3 across=surface(x,u+.003,p)-world;
 norm=normalize(cross(along,across));
 float foam=.22*smoothstep(.87,1.04,u)*(1.-smoothstep(1.04,1.2,u))+.19*p.y*smoothstep(1.34,1.82,u)+p.z*smoothstep(-1.,.35,u)+.34*smoothstep(.94,1.13,u)*(1.-smoothstep(1.13,1.38,u));
 data=vec3(u,foam,p.y);
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
export class Sea {
  // Cache the distant landscape and sky in all directions. The moving
  // water samples the cube at the reflected viewing angle per fragment.
  environment = new T.WebGLCubeRenderTarget(512, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  capture = new T.CubeCamera(0.1, 500, this.environment);
  captured = '';
  reflect(renderer: T.WebGLRenderer, scene: T.Scene) {
    const key =
      this.uniforms.tahiti.value + ':' + this.uniforms.panorama.value.version;
    if (key === this.captured) return;
    this.captured = key;
    this.capture.layers.set(2);
    this.capture.position.set(0, 1, 0);
    this.capture.update(renderer, scene);
  }
  profiles = new T.DataTexture(
    new Float32Array(513 * 4),
    513,
    1,
    T.RGBAFormat,
    T.FloatType,
  );
  uniforms = {
    profiles: { value: this.profiles },
    coastline: { value: this.environment.texture },
    panorama: {
      value:
        typeof document === 'undefined'
          ? new T.Texture()
          : new T.TextureLoader().load('/sky.webp'),
    },
    tracks: {
      value: Array.from({ length: 8 }, () => new T.Vector3(0, -100, 0)),
    },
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
  nx = 128;
  ny = 48;
  positions = new T.BufferAttribute(
    new Float32Array((this.nx + 1) * (this.ny + 1) * 3),
    3,
  );

  plume = new T.BufferAttribute(new Float32Array(3600 * 3), 3);
  land = new T.Group();
  constructor(scene: T.Scene) {
    this.uniforms.panorama.value.wrapS = T.RepeatWrapping;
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
    scene.children[scene.children.length - 1].layers.enable(2);
    this.geo.copy(new T.PlaneGeometry(1, 1, 128, 512));
    const grid = this.geo.attributes.position;
    for (let i = 0; i <= 512; i++) {
      const s = i / 256 - 1;
      for (let j = 0; j <= 128; j++) {
        const u = j < 24 ? -15.7 * ((24 - j) / 24) ** 3 : (j - 24) / 55;
        grid.setXYZ(i * 129 + j, 8 + 23 * s + 142 * s ** 7, u, i);
      }
    }
    const mat = new T.ShaderMaterial({
      uniforms,
      vertexShader: sheetVertex,
      fragmentShader: water,
      alphaToCoverage: true,
      side: T.DoubleSide,
    });
    const sheet = new T.Mesh(this.geo, mat);
    sheet.frustumCulled = false;
    const floor = new T.PlaneGeometry(540, 540)
      .rotateX(-Math.PI / 2)
      .translate(0, -0.32, 0);
    floor.setAttribute('info', new T.BufferAttribute(new Float32Array(12), 3));
    scene.add(
      sheet,
      new T.Mesh(
        floor,
        new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader: water }),
      ),
      this.land,
    );
    const mist = new T.BufferGeometry();
    mist.setAttribute('position', this.plume);
    const spray = new T.Points(
      mist,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `
        varying float alpha; varying float seed;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*p;
          seed=fract(float(gl_VertexID)*.61803);
          gl_PointSize=clamp((27.+670.*seed*seed)/-p.z,1.,88.);
          alpha=(.51-.437*seed)*smoothstep(.2,2.,-p.z);
        }`,
        uniforms,
        fragmentShader:
          common +
          `
        varying float alpha; varying float seed;
        void main(){
          float density=n(gl_PointCoord*7.+seed*199.);
          gl_FragColor=vec4(1.,.974,.92,alpha*(.3+1.18*density)*(1.-smoothstep(.04,.48,length(gl_PointCoord-.5))));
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
        const radius =
          118 + k * 47 + f * (k == 0 ? 9 : 28) + Math.cos(theta * 14) * 8;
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
        float peak=fb(p)+.32*(fb(p*4.)-.5)+.17*(n(p*12.)-.5);
        float shore=smoothstep(-.31,.68,-position.z/length(position.xz));
        shore*=smoothstep(.21,.39,peak+layer*.08);
        float h=mix(3.+peak*24.,5.+pow(peak,2.)*100.,tahiti);
        world=vec3(position.x,position.y*h*shore*(.66+.31*layer)-2.,position.z);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
            fragmentShader:
              common +
              `uniform float layer;
      void main(){
        float grit=fb(world.xz*.6+world.y*.037);
        vec3 stone=mix(vec3(.08,.19,.21),vec3(.46,.37,.29),grit*grit);
        vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
        float rim=abs(dot(normal,sun()));
        stone=mix(stone,vec3(.055,.156,.14),smoothstep(.28,.7,grit)*.7);
        stone*=.36+grit*.62;
        stone+=vec3(.13,.095,.075)*smoothstep(.55,.92,n(vec2(world.x*.35,world.y*1.1+grit)));
        stone=mix(stone,vec3(.05,.12,.085),smoothstep(.42,.78,abs(normal.y))*grit);
        stone+=vec3(.65,.35,.21)*rim*(.37+grit);
        float mist=.045+layer*.225+(.32+.28*fb(world.xz*.07+travel*.001))*exp(-max(world.y,0.)*.17);
        gl_FragColor=vec4(mix(stone,mix(vec3(.74,.64,.69),vec3(1.,.75,.57),rim),mist),1.);
      }`,
          }),
        ),
      );
    }
    this.land.children.forEach((m) => m.layers.enable(2));
  }
  // Test only the mesh columns between the subject and lens. If the
  // curtain closes across the line of sight, track from within the tube.
  clearView(eye: T.Vector3, board: T.Vector3) {
    const origin = board.clone().add(new T.Vector3(0, 0.48, 0.12));
    const ray = new T.Ray(origin, eye.clone().sub(origin).normalize());
    const a = new T.Vector3(),
      b = a.clone(),
      c = a.clone(),
      d = a.clone(),
      hit = a.clone();
    const stride = this.ny + 1;
    let range = eye.distanceTo(origin);
    for (let i = 0; i < this.nx; i++) {
      if (this.positions.getX(i * stride) > Math.max(eye.x, board.x)) break;
      if (this.positions.getX((i + 1) * stride) < Math.min(eye.x, board.x))
        continue;
      for (let j = 0; j < this.ny; j++) {
        const offset = i * stride + j;
        a.fromBufferAttribute(this.positions, offset);
        b.fromBufferAttribute(this.positions, offset + stride);
        c.fromBufferAttribute(this.positions, offset + 1);
        d.fromBufferAttribute(this.positions, offset + stride + 1);
        if (
          ray.intersectTriangle(a, b, c, false, hit) ||
          ray.intersectTriangle(b, d, c, false, hit)
        ) {
          range = Math.min(range, Math.max(0.2, hit.distanceTo(origin) - 0.18));
        }
      }
    }
    ray.at(range, eye);
    return range;
  }
  lastTravel = 0;
  lastTrail = 0;
  update(r: Reef) {
    const path = this.uniforms.tracks.value;
    const dx = r.distance - this.lastTravel;
    this.lastTravel = r.distance;
    if (dx < 0 || dx > 2 || this.uniforms.rider.value.y < -50) {
      for (const v of path) v.set(0, -100, 0);
    } else {
      for (const v of path) v.x -= dx;
      if (r.distance - this.lastTrail > 0.64 || this.lastTrail > r.distance) {
        for (let i = 7; i > 0; i--) path[i].copy(path[i - 1]);
        this.lastTrail = r.distance;
      }
      path[0].copy(this.uniforms.rider.value);
    }
    this.uniforms.travel.value = r.distance;
    this.uniforms.tahiti.value = +r.tahiti;
    const v = new T.Vector3();
    const values = this.profiles.image.data as Float32Array;
    for (let i = 0; i <= 512; i++) {
      const p = r.profile(this.geo.attributes.position.getX(i * 129));
      values[i * 4] = p.h;
      values[i * 4 + 1] = p.curl;
      values[i * 4 + 2] = p.broken;
      values[i * 4 + 3] = p.closing;
    }
    this.profiles.needsUpdate = true;
    for (let i = 0; i <= this.nx; i++) {
      const profile = r.profile(-6 + i * 0.32);
      for (let j = 0; j <= this.ny; j++) {
        r.point(profile, j * 0.04, v);
        v.toArray(this.positions.array, (i * (this.ny + 1) + j) * 3);
      }
    }
    // Recycle along the crest in reef coordinates so the wind carries the
    // same spray offshore while the breaking point advances.
    for (let i = 0; i < this.plume.count; i++) {
      const age = (i * 0.618034 + r.distance * 0.14 + 100) % 1;
      const x = ((i * 13.348 - (r.distance % 46) + 46) % 46) - 18;
      const p = r.profile(x);
      const impact = i % 3 !== 0 && p.curl > 0.66;
      r.point(
        p,
        impact ? 1.82 + Math.sin(i * 9.2) * 0.04 : 1 + p.curl * 0.34,
        v,
      );
      const strength =
        (0.21 +
          0.14 * Math.sin(x * 1.7 + r.distance) +
          p.broken +
          p.curl * 0.65) *
        Math.min(1.4, p.h / 2.2);
      const drift = Math.sin(i * 27.16);
      if (impact) {
        v.y += age * (drift * 0.68 - 0.67) * strength;
      } else {
        v.y += strength * (age * (1 - age) * 4.5 + age * drift * 0.68);
      }
      v.z += age * (impact ? 0.06 : -3.2) * strength + drift * 0.32;
      v.x += age * (drift - (impact ? 0.13 : 1.6));
      v.toArray(this.plume.array, 3 * i);
    }
    this.plume.needsUpdate = true;
  }
}
