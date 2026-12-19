import { capillarySlopes } from './capillary';
import * as T from 'three';
import { Reef } from './reef';
import { SPOTS } from '../config/spots';
const common = `
uniform float travel, tahiti,maui,clockTime;
uniform vec3 rider,boardAxis;
uniform vec3 tracks[8];
uniform sampler2D noiseMap,panorama,coast,foamMap;
varying vec3 world;
float n(vec2 p){return texture2D(noiseMap,p/256.).r;}
float fb(vec2 p){return .51*n(p)+.27*n(p*2.11)+.14*n(p*4.36)+.08*n(p*9.12);}
vec3 sun(){return normalize(mix(mix(vec3(.41,.16,-.92),vec3(.87,.36,-.42),tahiti),vec3(-.61,.68,-.47),maui));}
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
  float offset=mix(.68,.69,tahiti);
  float waterline=mix(.231,.276,tahiti)-.056*maui;
  vec2 plate=vec2(offset+atan(d.x,-d.z)*.74,waterline+d.y*mix(4.25-1.27*maui,2.75,tahiti));
  // Frame the Bukit cliffs around the shore camera's fixed bearing.
  // Compress the outer margins on ultrawide screens to keep the coast continuous.
  if(tahiti+maui<.5){
    float bearing=atan(d.x,-d.z)+.313;
    float lateral=1.13*bearing;
    float extra=max(0.,abs(lateral)-.446);
    plate.x=.5+sign(lateral)*(min(abs(lateral),.446)+.054*extra/(.054+extra));
    plate.y=.362+5.96*d.y/max(.8,cos(bearing));
  }
  float frame=smoothstep(.0,maui+tahiti<.5?.012:.06,min(plate.x,1.-plate.x))*smoothstep(-.14,-.01,d.y)*(1.-smoothstep(.9,1.,plate.y));
  return mix(c,texture2D(coast,plate).rgb,frame);
}`;
const vertexShader = `
varying vec3 world;
varying vec3 norm;
varying vec3 data;
attribute vec3 info;varying vec2 ridge;
void main(){
 ridge=vec2(0.);world=position;norm=normal;data=info;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const water =
  common +
  `
varying vec3 norm,data;
uniform samplerCube coastline;
uniform sampler2D capillary,figure;
uniform float shift,wind;
varying vec2 ridge;

void main(){
 vec3 V=normalize(cameraPosition-world);
 float dist=distance(cameraPosition,world);
 // Advect the short waves along the face, including the vertical wall.
 // Bend the surface coordinates with the water rather than projecting
 // vertical streaks onto the face. Keep fine detail moving at the trough.
 vec2 uv=vec2(world.x+travel,world.z-world.y*.87-travel*.31-clockTime*.36);
 uv.x+=.23*sin(world.y*.91+travel*.29+world.x*.36)+.17*cos(uv.y*.91+clockTime);
 uv+=.48*(texture2D(noiseMap,uv*.0016).rg-.5);
 float foamZone=clamp(data.y,0.,1.);
 float breaker=1.-smoothstep(-4.,6.,world.x);
 vec3 N=normalize(norm);
 if(dot(N,V)<0.) N=-N;
 float thin=smoothstep(.42,1.13,data.x);
 float wall=smoothstep(.08,.7,data.x);
 vec2 swell=texture2D(noiseMap,uv*vec2(.92,2.4)/256.).rg-.5;
 vec2 q=uv*mix(vec2(3.2,7.),vec2(5.6,2.9),wall)+swell*1.6;
 q+=vec2(uv.y*.85,-uv.x*.6);
 vec2 ripple=texture2D(noiseMap,q/256.).rg-.5;
 ripple+=.54*(texture2D(noiseMap,(q*3.5+travel*.68)/256.).rg-.5);
 ripple+=.34*(texture2D(noiseMap,(q*9.2-travel*.8)/256.).rg-.5);
 // Cross-seas and short wind ripples travel at different phase speeds.
 vec2 st=uv+vec2(.04*ripple.x,.032*ripple.y);
 vec2 gravity=texture2D(capillary,st*.094+clockTime*vec2(-.116,.087)).rg-.5;
 vec2 chop=texture2D(capillary,st*.161+clockTime*vec2(.086,-.11)).ba-.5;
 vec2 small=texture2D(capillary,st*.51+clockTime*vec2(.073,.19)).rg-.5;
 vec2 slope=(.58*gravity+.5*chop+.32*small+.068*swell+.052*ripple)*(.7+wind*.31);
 slope+=ripple*.13*foamZone;
 N=normalize(N+vec3(slope.x,-slope.y*N.z,slope.y*N.y));
 vec3 R=reflect(-V,N);
 float edge=pow(1.-clamp(dot(N,V),0.,1.),4.1);
 float veins=fb(uv*vec2(5.2,1.17)+ripple*.87);
 float depth=clamp(.12+veins*.32+world.y*.046,0.,1.);
 vec3 deep=mix(vec3(.008,.072,.11),vec3(.006,.114,.153),tahiti);
 deep=mix(deep,vec3(.017,.075,.118),maui);
 vec3 body=mix(deep,mix(vec3(.016,.26,.34),vec3(.016,.18,.34),maui),depth);
 vec3 transmission=mix(vec3(.012,.39,.39),vec3(.018,.63,.51),tahiti);
 transmission=mix(transmission,vec3(.04,.30,.37),maui);
 float backlit=.55+.45*max(0.,dot(-sun(),V));
 body+=transmission*(.08+thin*1.08)*(.23+veins)*backlit;
 body+=vec3(.17,.3,.31)*pow(thin,3.)*(veins+.15);
 body*=1.-data.z*.42*(1.-thin);
 body*=1.-.24*breaker*(1.-thin);
 vec3 reflection=mix(deep*1.44,textureCube(coastline,R).rgb,smoothstep(-.08,.18,R.y));
 // The bright horizon still illuminates the underside of the spilling lip.
 float horizon=pow(max(0.,1.-abs(R.y-.12)),8.);
 reflection+=mix(vec3(.38,.18,.095),vec3(.115,.175,.2),max(tahiti,maui))*horizon;
 // Trace the reflected ray against the rising wall at the rear of
 // the trough. Sample its optical depth at the intercept to shade the
 // reflection. This keeps bright open sky out of the wave's shadow.
 float rayT=(world.z-shift)/max(.05,-R.z);
 float hitHeight=(world.y+R.y*rayT)/max(.1,ridge.x);
 float wallHit=smoothstep(.1,.45,-R.z)*(1.-smoothstep(.83,1.11,hitHeight))
     *(1.-smoothstep(.14,.6,data.x))*step(.1,ridge.x);
 vec3 bounced=mix(deep*.78,transmission*.86,smoothstep(.02,1.,hitHeight));
 bounced+=vec3(.18,.22,.24)*smoothstep(.61,.99,hitHeight);
 bounced=mix(bounced,vec3(.58,.71,.76),1.-smoothstep(-2.,4.,world.x+rayT*R.x));
 reflection=mix(reflection,bounced,.69*wallHit);
 float facing=clamp(dot(N,V),0.,1.);
 float sheen=pow(1.-facing,1.6);
 // Backlight passes through less water at a feathering crest.
 float thickness=max(.0,1.-thin+.15*(veins-.5)+.08*slope.y);
 vec3 transmitted=exp(-vec3(7.9,3.8,2.7)*thickness);
 body*=vec3(.78,.83,.89)+.22*transmitted;
 body+=transmitted*vec3(.088,.14,.12)*thin;
 vec3 col=mix(body,reflection,.025+.63*edge+.26*sheen);
 // Intersect the local reflected ray with a small live image of
 // the board and skinned rider. The short waves break up the silhouette.
 vec3 rel=world-rider;
 if(abs(rel.x)<5. && rel.z>0. && rel.z<7. && R.z<-.05){
   float t=-rel.z/R.z;
   vec2 hit=rel.xy+t*R.xy;
   vec2 lookup=(hit+vec2(1.5,.9))/3.;
   vec4 sampleColor=textureLod(figure,lookup,0.);
   float visible=(1.-smoothstep(3.,7.,t))*smoothstep(.01,.13,rel.z);
   vec3 image=sqrt(max(vec3(0.),sampleColor.rgb));
   col=mix(col,image,visible*sampleColor.a*(.24+.48*edge));
 }
 float glint=clamp(dot(R,sun()),0.,1.);
 col+=mix(vec3(1.,.78,.49),vec3(.82,.94,1.),maui)*((pow(glint,110.)*.15+pow(glint,1350.)*1.12+pow(glint,5000.)*2.05)*(1.-.9*wallHit));
 // Advect two layers of foam at different speeds. The incoming edge
 // folds into a dense core and leaves a much slower cellular residue.
 vec2 flow=vec2(world.x+travel,world.z-world.y*.74-travel*.39-clockTime*.41);
 vec2 bend=texture2D(noiseMap,flow*.0035).rg-.5;
 vec2 warped=flow+.52*bend+.09*swell;
 float lace=texture2D(foamMap,warped*vec2(.114,.144)).r;
 float micro=texture2D(foamMap,vec2(warped.y,-warped.x)*.31+clockTime*.037).r;
 float bubbles=n(uv*76.+slope*12.);
 float streak=fb(uv*vec2(12.,1.6)+veins*3.);
 float fine=n(uv*vec2(28.,3.3)+swell*2.);
 col+=vec3(.075,.099,.112)*wall*smoothstep(.67,.93,fine)*(.28+.72*thin);
 float froth=foamZone+.64*smoothstep(1.57,1.9,data.x)*pow(data.z,4.);
 froth+=.21*smoothstep(.47,.72,streak)*wall;
 float wash=(1.-smoothstep(-3.,9.+3.*bend.x,world.x))*(1.-smoothstep(.0,.71,data.x))*smoothstep(-2.9,-.35,data.x);
 wash*=step(.1,ridge.x)*(.64+.36*lace);
 float lipWash=smoothstep(.71,1.06,data.x)*(.35+.6*veins);
 froth+=lipWash*.33;
 froth+=wash*(.41+.42*lace);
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
   froth+=trail*(.7+.54*lace+.34*micro);
   col+=vec3(.13,.34,.29)*trail;
 }
 // Rail pressure throws a short fan of bubbles off the tail.
 float fore=dot(delta,boardAxis);
 float across=length(delta-boardAxis*fore);
 float rail=abs(across-(.21-.13*fore+.075*(micro-.5)));
 float bite=exp(-rail*11.)*smoothstep(-1.36,-.6,fore)*(1.-smoothstep(-.4,.58,fore));
 froth+=bite*(.65+.44*bubbles);
 col*=1.-.56*exp(-fore*fore*1.44-across*across*13.);
 float churn=clamp(froth+.29*(micro-.52)+.14*(bubbles-.5),0.,1.);
 float veinsMask=smoothstep(.19,.91,lace*.8+.31*micro);
 float mask=smoothstep(.105,.81,churn)*(.32+veinsMask*.68);
 mask=max(mask,smoothstep(.4,.91,churn+.24*lace));
 mask=max(mask,.68*veinsMask*wash);
 float ribbons=smoothstep(.54,.89,streak)*smoothstep(.43,1.,data.x);
 col+=vec3(.19,.39,.43)*ribbons;
 vec3 foamShadow=mix(vec3(.32,.52,.61),vec3(.38,.54,.74),maui);
 vec3 foamLight=mix(vec3(1.,.93,.84),vec3(.97,1.,1.),max(tahiti,maui));
 float shade=clamp(.57+.32*dot(N,sun())+.27*thin+.3*(micro-.44)+.15*lace,0.,1.);
 // Low-angle light catches the ridges of the foam. Keep small
 // bubbles shaded in the hollows even when the roller is backlit.
 shade+=.22*(lace-.5)+.18*(veins-.5)-.12*ridge.y*(1.-thin);
 vec3 suds=mix(foamShadow,foamLight,clamp(shade,0.,1.));
 col=mix(col,transmission*.72+vec3(.025,.11,.17),.48*churn);
 col=mix(col,suds,mask);
 col+=vec3(.17,.2,.19)*smoothstep(.52,.86,bubbles)*mask;
 float sheet=smoothstep(1.52,1.86,data.x)*data.z;
 col=mix(col,vec3(.74,.91,.93),sheet*(.25+.46*bubbles));
 // Filaments of aerated water streak down the face after the lip.
 float threads=texture2D(foamMap,flow*vec2(.19,.049)+.018*chop+.012*swell+.046*bend).r;
 float stream=smoothstep(.56,.94,threads)*smoothstep(.15,.87,data.x);
 col=mix(col,vec3(.73,.87,.91),stream*(.045+.21*smoothstep(.37,.71,veins)));
 float underLip=(1.-smoothstep(.05,.82,data.x))*smoothstep(.15,.87,data.z);
 col*=1.-.22*underLip;
 float haze=1.-exp(-max(dist-28.,0.)*.005);
 haze+=.125*smoothstep(54.,105.,dist)*(1.-haze);
 col=mix(col,mix(mix(vec3(.8,.75,.71),vec3(.57,.72,.85),max(maui,tahiti)),vec3(1.,.78,.59),pow(max(dot(-V,sun()),0.),5.)),haze);
 col+=vec3(1.,.63,.34)*pow(max(0.,dot(-V,sun())),26.)*.12;
 // Fade the last few centimetres into wind-shredded filaments.
 vec2 turbulent=vec2(uv.x*12.,world.y*9.+travel*2.2);
 float strands=fb(turbulent+3.*swell+1.2*ripple)+.46*n(turbulent*4.5);
 col=mix(col,vec3(.78,.9,.96),sheet*.47*smoothstep(.2,.95,strands));
 float sprayEdge=data.x+.092*(strands-.72)+.047*(lace-.5);
 float coverage=1.-smoothstep(1.826,1.893,sprayEdge);
 if(coverage<.02)discard;
 // Soft highlight roll-off retains the texture in whitewater.
 vec3 bright=max(col-.77,0.);
 col=min(col,vec3(.77))+.25*(1.-exp(-bright*4.));
 gl_FragColor=vec4(col,coverage);
}`;
// The board samples the same profile and cross-section as the dense GPU sheet.
const surfaceShader = `
uniform sampler2D profiles;uniform float shift;
uniform float travel;
varying vec3 world,norm,data;
vec3 surface(float x,float u,vec4 p){
 float h=p.x,curl=p.y,broken=p.z;
 float a=clamp(u,0.,1.)*1.570796;
 float t=max(u-1.,0.)*(.32+.68*curl*curl);
 float arc=3.54*t;
 float y=h*(1.-cos(a))*(1.-.32*curl);
 float z=h*(p.w-.69*curl)*(1.-sin(a))-min(u,0.)*6.;
 y+=h*(.32*curl*sin(arc)-.55*t*t*(1.-curl)-.81*curl*t*t*t*t);
 z+=h*(.54*curl*(1.-cos(arc))-.78*t*(1.-curl)*(1.-curl));
 float d=x+travel;
 float n=sin(d*1.7+z*2.3)+.48*sin(d*3.8-z*4.6)+.24*cos(d*7.8+z*9.);
 float foam=broken*smoothstep(-.35,.64,u);
 // Traveling lobes on the collapsed portion of the face.
 float roller=broken*smoothstep(-.34,.18,u)*(1.-smoothstep(.82,1.28,u));
 float fold=.42*sin(d*2.1+u*16.-travel*.69)+.21*cos(4.5*d+u*23.+travel*.31)+.14*sin(d*8.-u*53.);
 y+=roller*h*(.11+.099*fold);
 z+=roller*h*(.09+.08*fold);
 z+=foam*h*(.65+.105*n)+.035*sin(d*.62);
 y+=n*(.015+.12*foam+.066*t*t)+(.12*sin(.56*z+travel*.47+x*.16)+.06*sin(z*1.44-d*.32))*(1.-smoothstep(-1.,.15,u));
 float fall=smoothstep(1.52,1.9,u)*curl;
 float finger=.5*sin(d*4.4)+.32*cos(d*8.2)+.18*sin(d*13.7);
 y-=fall*h*(.205+.015*finger);
 z+=fall*(.012*finger+.012*n);
 return vec3(x,y,z+shift);
}
`;
const sheetVertex =
  surfaceShader +
  `varying vec2 ridge;
void main(){
 int i=int(position.z);
 vec4 p=texelFetch(profiles,ivec2(i,0),0);
 float x=position.x,u=position.y;
 ridge=vec2(p.x,p.z);world=surface(x,u,p);
 vec4 nextP=texelFetch(profiles,ivec2(min(i+1,512),0),0);
 float s=float(i+1)/256.-1.;
 float nextX=8.+23.*s+142.*s*s*s*s*s*s*s;
 vec3 along=surface(nextX,u,nextP)-world;
 vec3 across=surface(x,u+.003,p)-world;
 norm=normalize(cross(along,across));
 float foam=.37*smoothstep(.87,1.04,u)*(1.-smoothstep(1.04,1.2,u))+.19*p.y*smoothstep(1.34,1.82,u)+p.z*smoothstep(-1.,.35,u)+.34*smoothstep(.94,1.13,u)*(1.-smoothstep(1.13,1.38,u));
 data=vec3(u,foam,p.y);
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
// Each spray parcel starts on the actual pitching sheet. Larger, denser
// billows form at the impact line. Offshore wind carries fine droplets away.
const sprayVertex =
  surfaceShader +
  `
uniform float clockTime,wind,pixelScale;
varying vec4 parcel;
float hash(float x){return fract(sin(x*17.21)*17338.267);}
void main(){
 float id=float(gl_VertexID)+1.;
 float r=hash(id+.18),k=hash(id+79.),v=hash(id*1.71);
 bool impact=id<5100.;
 bool mist=k>.56;
 float lifetime=impact?1.34:1.05;
 float age=fract(clockTime/lifetime+hash(id+2.));
 float seconds=age*lifetime;
 // Sample the profile LUT in the central, almost linear part of the grid.
 float x=impact?mix(-9.,5.,r):mix(-8.,25.,r);
 x-=seconds*(impact?2.6:3.8);
 float s=clamp((x-8.)/23.,-.65,.65);
 for(int j=0;j<4;j++){
   float s6=s*s*s*s*s*s;
   s-=(8.+23.*s+142.*s*s6-x)/(23.+994.*s6);
 }
 float column=256.+256.*s;
 int i=int(column);
 vec4 p=mix(texelFetch(profiles,ivec2(i,0),0),texelFetch(profiles,ivec2(i+1,0),0),fract(column));
 float h=p.x;
 float intensity=smoothstep(.28,.93,p.y)+.68*p.z;
 float gust=.74+.26*sin(1.14*x+clockTime*2.6)+.14*cos(x*3.2-clockTime);
 float scatter=hash(id+61.);
 vec3 pos;
 if(impact){
   // Spray, entrained air and aerated wash along the collapsed wall.
   float level=.035+.86*scatter*scatter;
   pos=surface(x,level,p);
   pos.z+=h*(.035+.29*age+.13*v)*intensity;
   pos.y+=h*(.34+.57*v)*age*(1.-age)-h*age*age*.49;
   pos.x+=age*(v-.3)*2.3;
 }else{
   pos=surface(x,1.+p.y*.31,p);
   float speed=(.61+intensity*.42)*wind*gust;
   pos.y+=speed*seconds*(1.9+v*3.6)-2.65*seconds*seconds;
   pos.z-=seconds*(1.2+3.2*v)*wind;
   pos.x-=seconds*wind*(.95+2.7*scatter);
 }
 vec4 view=modelViewMatrix*vec4(pos,1.);
 gl_Position=projectionMatrix*view;
 float scale=clamp(38./-view.z,.45,2.);
 float amount=impact?smoothstep(.17,1.27,intensity)*(.62+.32*sin(x*2.1+clockTime*3.1)):(.29+.37*intensity)*gust;
 float opacity=amount*smoothstep(.0,.13,age)*(1.-smoothstep(.3,1.,age));
 float radius=mist?(impact?66.:53.)*(.36+age)*(.45+v):1.1+4.4*k;
 gl_PointSize=clamp(radius*scale*min(h/5.,1.38)*pixelScale,1.,min(300.,115.*pixelScale));
 parcel=vec4(opacity*(mist?(impact?.45:.22):.69),r,k,age);
}`;
const sprayFragment = `
uniform sampler2D foamMap;
uniform float tahiti,maui;
varying vec4 parcel;
void main(){
 vec2 local=gl_PointCoord-.5;
 float d=length(local);
 if(d>.5||parcel.x<.002)discard;
 vec2 offset=vec2(parcel.y,parcel.z);
 float eddy=texture2D(foamMap,offset+local*.22+vec2(.024,-.058)*parcel.w).r;
 float fade=1.-smoothstep(.05,.51,d+.14*(.48-eddy));
 float lum=.77+.31*eddy-.23*local.y;
 vec3 tint=mix(vec3(1.,.928,.856),vec3(.915,.965,1.),max(tahiti,maui));
 gl_FragColor=vec4(lum*tint,fade*parcel.x*(.36+.85*eddy));
}`;
export class Sea {
  // Cache the distant landscape and sky in all directions. The moving
  // water samples the cube at the reflected viewing angle per fragment.
  environment = new T.WebGLCubeRenderTarget(512, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  capture = new T.CubeCamera(0.1, 500, this.environment);
  coasts = Object.values(SPOTS).map((s) => new T.TextureLoader().load(s.coast));
  disposeTextures() {
    for (const t of this.coasts) t.dispose();
    this.figure.dispose();
    this.uniforms.foamMap.value.dispose();
    this.uniforms.capillary.value.dispose();
  }
  figure = new T.WebGLRenderTarget(192, 192);
  figureCamera = new T.OrthographicCamera(-1.5, 1.5, 2.1, -0.9, 0.05, 8);
  reflectRider(renderer: T.WebGLRenderer, scene: T.Scene) {
    const eye = this.figureCamera;
    eye.layers.set(1);
    eye.position.copy(this.uniforms.rider.value);
    eye.position.z += 4;
    const target = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.figure);
    renderer.setClearAlpha(0);
    renderer.render(scene, eye);
    renderer.setRenderTarget(target);
    renderer.setClearAlpha(alpha);
  }
  captured = '';
  reflect(renderer: T.WebGLRenderer, scene: T.Scene) {
    const key =
      this.uniforms.maui.value +
      ':' +
      this.uniforms.tahiti.value +
      ':' +
      this.uniforms.panorama.value.version +
      ':' +
      this.uniforms.coast.value.version;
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
    figure: { value: this.figure.texture },
    capillary: { value: capillarySlopes() },
    pixelScale: { value: 1 },
    coast: { value: this.coasts[0] },
    foamMap: { value: new T.TextureLoader().load('/foam.webp') },
    maui: { value: 0 },
    clockTime: { value: 0 },
    wind: { value: 1 },
    shift: { value: 0 },
    swell: { value: new T.Vector2() },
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
    boardAxis: { value: new T.Vector3(1, 0, 0) },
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

  constructor(scene: T.Scene) {
    this.coasts[0].anisotropy = 4;
    const foam = this.uniforms.foamMap.value;
    foam.wrapS = foam.wrapT = T.MirroredRepeatWrapping;
    foam.anisotropy = 4;
    this.uniforms.panorama.value.wrapS = T.RepeatWrapping;
    const tex = this.uniforms.noiseMap.value;
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearMipMapLinearFilter;
    tex.generateMipmaps = true;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.needsUpdate = true;
    const uniforms = this.uniforms;
    const sky = new T.Mesh(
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
    );
    sky.layers.enable(2);
    scene.add(sky);
    this.geo.copy(new T.PlaneGeometry(1, 1, 128, 512));
    const grid = this.geo.attributes.position;
    for (let i = 0; i <= 512; i++) {
      const s = i / 256 - 1;
      for (let j = 0; j <= 128; j++) {
        const u = j < 24 ? -15.7 * ((24 - j) / 24) ** 2 : (j - 24) / 55;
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
    );
    const mist = new T.BufferGeometry();
    mist.setAttribute(
      'position',
      new T.BufferAttribute(new Float32Array(9400 * 3), 3),
    );
    const spray = new T.Points(
      mist,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms,
        vertexShader: sprayVertex,
        fragmentShader: sprayFragment,
      }),
    );
    spray.frustumCulled = false;
    scene.add(spray);
    // Two offshore swells behind the active break.
    const offshore = new T.PlaneGeometry(340, 220, 156, 260)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, -110);
    const waves = new T.Mesh(
      offshore,
      new T.ShaderMaterial({
        uniforms,
        fragmentShader: water,
        vertexShader: `
      uniform vec2 swell;
      uniform float shift,travel;
      varying vec3 world,norm,data; varying vec2 ridge;
      float sea(vec2 p){
        float d=-p.y+shift+.6*sin(p.x*.12);
        float h=swell.x*exp(-pow(abs(d-41.)*.076,2.))+swell.y*exp(-pow(abs(d-84.)*.062,2.));
        return h*(.98+.07*sin(.16*p.x))+.09*sin(p.y*1.6+p.x*.34+travel)+.12*sin(p.y*.62-p.x*.52);
      }
      void main(){
        ridge=vec2(0.);world=position;
        world.z+=shift;
        world.y=sea(world.xz);
        norm=normalize(vec3(world.y-sea(world.xz+vec2(.2,0)),.2,world.y-sea(world.xz+vec2(0,.2))));
        data=vec3(-1.,0.,0.);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
      }),
    );
    waves.frustumCulled = false;
    scene.add(waves);
  }
  lastTravel = 0;
  lastTrail = 0;
  update(r: Reef, dt: number) {
    this.uniforms.clockTime.value += dt;
    this.uniforms.wind.value = r.config.wind;
    this.uniforms.coast.value = this.coasts[Object.keys(SPOTS).indexOf(r.spot)];
    this.uniforms.maui.value = Number(r.spot === 'jaws');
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
    this.uniforms.tahiti.value = Number(r.spot === 'teahupoo');

    const values = this.profiles.image.data as Float32Array;
    for (let i = 0; i <= 512; i++) {
      const p = r.profile(this.geo.attributes.position.getX(i * 129));
      values[i * 4] = p.h;
      values[i * 4 + 1] = p.curl;
      values[i * 4 + 2] = p.broken;
      values[i * 4 + 3] = r.config.width;
    }
    this.profiles.needsUpdate = true;
    this.uniforms.shift.value = r.shift;
    this.uniforms.swell.value.set(r.swell[0], r.swell[1]);
  }
}
