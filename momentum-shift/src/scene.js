import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export const PITCH = { W: 21, Z: 13.6 };
const HIST = 48, HIST_SPAN = 14; // boundary "wake" = last 14 match-minutes of momentum
const NW = 6;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const col = (h) => new THREE.Color(h);
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const terrainVS = /* glsl */ `
uniform float uTeam, uM, uFlow, uAmp;
uniform float uHist[${HIST}];
uniform vec4 uWave[${NW}];
uniform vec2 uSize;
varying vec2 vP; varying float vH; varying float vIn; varying float vRing; varying vec3 vW; varying float vSide;
float hist(float z){ float u = clamp(z/uSize.y+0.5,0.,1.)*${HIST - 1}.; int i=int(floor(u)); float f=u-float(i);
  return mix(uHist[i], uHist[min(i+1,${HIST - 1})], smoothstep(0.,1.,f)); }
float boundary(vec2 p){
  float m = uM*1.25;
  float bx = m*uSize.x*0.24;
  bx += (hist(p.y)*1.25-m)*uSize.x*0.20;
  bx += sin(p.y*0.75+uFlow*0.9)*0.35*(0.4+abs(m)) + sin(p.y*1.9-uFlow*1.3)*0.12;
  return bx;
}
void main(){
  vec2 p = position.xz;
  float bx = boundary(p);
  float lead = smoothstep(-0.25,0.95,uM*1.25*uTeam);
  float d = (p.x-bx)*uTeam;           // <0 inside own territory
  float inside = max(-d,0.);
  float h = 0.20 + 1.35*lead;
  h += (0.25+1.0*lead)*exp(-pow((inside-0.55)/0.95,2.));                 // crest at the front line
  h += 0.55*lead*smoothstep(0.,7.,inside)*(0.5+0.5*sin(p.y*0.5+uFlow*0.35));
  h += (0.10*sin(p.x*1.3+uFlow*1.1)*sin(p.y*1.1-uFlow*0.8) + 0.06*sin(p.x*3.1-uFlow*1.9+p.y*2.3))*(0.5+lead);
  float ring = 0.;
  for(int i=0;i<${NW};i++){
    vec4 w = uWave[i]; if(w.z < 0.) continue;
    float r = length(p-w.xy), R = w.z*8.5, k = r-R;
    float env = exp(-k*k/0.9) * exp(-w.z*0.9) * w.w;
    h += env*0.5*cos(k*4.5); ring += env;
  }
  h *= uAmp;
  vSide = 0.;
  vec3 pos = vec3(p.x, h, p.y);
  if(d>0.){ pos.x = bx; pos.y = h*(1.-smoothstep(0.,0.28,d)); vSide = 1.; }
  vP = p; vH = pos.y; vIn = inside; vRing = ring;
  vec4 wp = modelMatrix*vec4(pos,1.); vW = wp.xyz;
  gl_Position = projectionMatrix*viewMatrix*wp;
}`;
const terrainFS = /* glsl */ `
uniform vec3 uColor, uHot, uWaveCol; uniform float uGold, uAmp, uDim, uGain;
uniform vec2 uSize;
varying vec2 vP; varying float vH; varying float vIn; varying float vRing; varying vec3 vW; varying float vSide;
float grid(vec2 c){ vec2 f=fwidth(c); vec2 g=abs(fract(c-0.5)-0.5)/f; float l=1.-min(min(g.x,g.y),1.);
  float fade=1.-smoothstep(0.35,0.75,max(f.x,f.y)); return mix(0.28,l,fade); }
float sdBox(vec2 p, vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
float pitch(vec2 p){
  float d = abs(sdBox(p, uSize*0.5));
  d = min(d, abs(p.x)); d = min(d, abs(length(p)-1.83));
  vec2 q = vec2(abs(p.x), p.y);
  float bx = abs(sdBox(q-vec2(uSize.x*0.5,0.), vec2(3.3,4.03))); if(abs(p.x)<uSize.x*0.5-0.02) d=min(d,bx);
  float sx = abs(sdBox(q-vec2(uSize.x*0.5,0.), vec2(1.1,1.8)));  if(abs(p.x)<uSize.x*0.5-0.02) d=min(d,sx);
  return 1.-smoothstep(0., fwidth(d)*1.6+0.012, d);
}
void main(){
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.-abs(dot(n,V)),2.2);
  float hh = clamp(vH/2.6,0.,1.);
  float fine = grid(vP/0.105), major = grid(vP/0.84);
  float line = max(fine*0.8, major*0.95);
  vec3 base = mix(uColor*0.45, uColor, hh);
  vec3 c = uColor*(0.07+0.10*hh)*(0.5+abs(n.y));
  c += base*line*(0.55+0.75*hh);
  c += uHot*fres*0.16*(0.3+hh);
  float crest = exp(-vIn*2.6) * (1.-vSide*0.75);
  c += mix(uColor,vec3(1.),0.55)*crest*0.28*smoothstep(0.35,1.,hh+0.25);
  c += mix(vec3(1.),uColor,0.5)*pitch(vP)*0.38*(0.35+hh);
  vec3 wc = mix(uWaveCol, vec3(1.0,0.82,0.35), uGold);
  c += wc*vRing*(0.18+line*0.6);
  c *= uDim*uGain;
  gl_FragColor = vec4(c,1.);
}`;

const bgVS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.999,1.); }`;
const bgFS = `uniform vec3 uA, uB; uniform float uM, uAspect, uPulse; varying vec2 vUv;
void main(){ vec2 c=(vUv-vec2(0.5,0.46))*vec2(uAspect*0.9,1.);
  float r=length(c); vec3 base=vec3(0.006,0.010,0.028);
  vec3 glow=mix(uB,uA,0.5+0.5*clamp(uM*1.4,-1.,1.))*0.16;
  vec3 col=base+glow*exp(-r*r*5.5)*(1.+uPulse*2.5)+vec3(0.01,0.02,0.06)*exp(-r*r*2.0);
  gl_FragColor=vec4(col,1.); }`;

const ambVS = `uniform float uT, uScale, uM; attribute vec4 aR; varying float vA; varying vec3 vC; uniform vec3 uA, uB;
void main(){ vec3 p=position; float y=mod(aR.x*9.+uT*(0.12+aR.y*0.35),9.);
  p.y=y-0.3; p.x+=sin(uT*0.25+aR.z*6.28)*0.6; p.z+=cos(uT*0.2+aR.w*6.28)*0.6;
  vec4 mv=viewMatrix*modelMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
  gl_PointSize=(0.025+aR.y*0.05)*uScale/-mv.z; vA=(0.25+0.75*aR.w)*smoothstep(0.,1.5,y)*(1.-smoothstep(6.5,9.,y))*(0.6+0.4*sin(uT*1.5+aR.z*20.));
  vC=mix(uB,uA,smoothstep(-5.,5.,p.x-uM*5.)); }`;
const ambFS = `varying float vA; varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.,d); gl_FragColor=vec4(vC,a*a*vA*0.5); }`;

const burstVS = `uniform float uAge, uScale, uGold; uniform vec3 uOrigin; attribute vec3 aDir; attribute vec4 aR; varying float vA; varying float vG; varying float vW;
void main(){ float a=uAge; float life=mix(1.1,2.6,aR.x); float k=2.0;
  vec3 v=aDir*(3.5+9.5*aR.y); vec3 p=uOrigin+v*(1.-exp(-k*max(a,0.)))/k; p.y-=1.6*a*a*aR.z;
  float alive=step(0.,a)*(1.-smoothstep(life*0.55,life,a));
  vec4 mv=viewMatrix*modelMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
  gl_PointSize=(0.05+0.17*aR.w)*alive*uScale/-mv.z*(1.+0.5*exp(-a*6.));
  vA=alive; vG=step(0.55,aR.z)*uGold; vW=step(0.82,aR.y); }`;
const burstFS = `uniform vec3 uColor; varying float vA; varying float vG; varying float vW; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.,d);
  vec3 c=mix(uColor,vec3(1.),vW*0.7); c=mix(c,vec3(1.0,0.78,0.28),vG); gl_FragColor=vec4(c*1.1,a*a*vA); }`;

const finalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAb: { value: 0 }, uFlash: { value: 0 }, uFlashCol: { value: new THREE.Color(1, 1, 1) }, uFade: { value: 0 }, uSat: { value: 1 }, uAspect: { value: 0.56 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime,uAb,uFlash,uFade,uSat,uAspect; uniform vec3 uFlashCol; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
  void main(){ vec2 c=vUv-0.5; float r=length(c*vec2(1.,1.));
    vec2 off=c*uAb*(0.4+r);
    vec3 col=vec3(texture2D(tDiffuse,vUv+off).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-off).b);
    float l=dot(col,vec3(0.299,0.587,0.114)); col=mix(vec3(l),col,uSat);
    col*=1.-smoothstep(0.35,0.95,r*1.15)*0.7;
    col+=(h(vUv*vec2(1080.,1920.)+uTime)-0.5)*0.025;
    col+=uFlashCol*uFlash*(1.-r*1.2);
    col*=1.-uFade;
    gl_FragColor=vec4(col,1.); }`
};

// smooth keyframe interpolation (Catmull-Rom) for camera
function catmull(keys, p) {
  const n = keys.length - 1; const x = clamp(p, 0, 1) * n; const i = Math.min(n - 1, Math.floor(x)); const t = x - i;
  const k = (j) => keys[clamp(j, 0, n)]; const o = [];
  for (let c = 1; c < keys[0].length; c++) {
    const p0 = k(i - 1)[c], p1 = k(i)[c], p2 = k(i + 1)[c], p3 = k(i + 2)[c];
    o.push(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t));
  }
  return o;
}
// p, azimuth(deg), elevation(deg), distance, tx, ty, tz, fov
const CAM = [
  [0.00, 150, 70, 44, 0, 0.3, 0, 40],
  [0.08, 168, 48, 36, 0, 0.5, 0, 38],
  [0.28, 190, 36, 31, 0, 0.8, 0, 37],
  [0.42, 205, 31, 30, 0, 0.9, 0, 37],
  [0.50, 180, 78, 34, 0, 0.5, 0, 38],      // half-time: high lift
  [0.60, 165, 38, 30, 0, 0.8, 0, 37],
  [0.78, 195, 32, 29, 0, 0.9, 0, 36],
  [0.85, 185, 44, 32, 0, 0.6, 0, 37],
  [0.92, 170, 54, 37, 0, 0.4, 0, 39],
  [1.00, 160, 62, 44, 0, 0.3, 0, 40]
];

export function createScene(canvas, RW, RH, data, TL) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(RW, RH, false);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, RW / RH, 0.1, 200);
  const cA = col(data.meta.home.color), cB = col(data.meta.away.color);
  const hot = (c) => c.clone().lerp(new THREE.Color(1, 1, 1), 0.45);

  const hist = new Float32Array(HIST);
  const waves = Array.from({ length: NW }, () => new THREE.Vector4(0, 0, -1, 0));
  const shared = {
    uM: { value: 0 }, uFlow: { value: 0 }, uAmp: { value: 1 }, uHist: { value: hist }, uWave: { value: waves },
    uSize: { value: new THREE.Vector2(PITCH.W, PITCH.Z) }, uWaveCol: { value: cA.clone() }, uGold: { value: 0 }, uDim: { value: 1 }
  };
  const geo = new THREE.PlaneGeometry(PITCH.W, PITCH.Z, 300, 194); geo.rotateX(-Math.PI / 2);
  const mk = (team, c) => new THREE.Mesh(geo, new THREE.ShaderMaterial({
    vertexShader: terrainVS, fragmentShader: terrainFS, side: THREE.DoubleSide, extensions: { derivatives: true },
    uniforms: { ...shared, uTeam: { value: team }, uGain: { value: team > 0 ? 1.45 : 1.0 }, uColor: { value: c }, uHot: { value: hot(c) } }
  }));
  const home = mk(1, cA), away = mk(-1, cB);
  home.frustumCulled = away.frustumCulled = false;
  scene.add(home, away);

  // faint ground slab (depth cue)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x02030a }));
  ground.position.y = -0.04; /* disabled: ground slab showed as a hard edge */

  // background
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: bgVS, fragmentShader: bgFS, depthWrite: false, depthTest: false,
    uniforms: { uA: { value: cA }, uB: { value: cB }, uM: { value: 0 }, uAspect: { value: RW / RH }, uPulse: { value: 0 } }
  }));
  bg.renderOrder = -10; bg.frustumCulled = false; scene.add(bg);

  // ambient particles
  const R = rng(11), NA = 1500, ap = new Float32Array(NA * 3), ar = new Float32Array(NA * 4);
  for (let i = 0; i < NA; i++) { ap[i * 3] = (R() - 0.5) * 30; ap[i * 3 + 2] = (R() - 0.5) * 20; for (let j = 0; j < 4; j++) ar[i * 4 + j] = R(); }
  const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.BufferAttribute(ap, 3)); ag.setAttribute('aR', new THREE.BufferAttribute(ar, 4));
  const ambU = { uT: { value: 0 }, uScale: { value: RH * 0.9 }, uM: { value: 0 }, uA: { value: cA }, uB: { value: cB } };
  const amb = new THREE.Points(ag, new THREE.ShaderMaterial({ vertexShader: ambVS, fragmentShader: ambFS, uniforms: ambU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  amb.frustumCulled = false; scene.add(amb);

  // goal burst particles
  const NB = 1100, bp = new Float32Array(NB * 3), bd = new Float32Array(NB * 3), br = new Float32Array(NB * 4);
  for (let i = 0; i < NB; i++) {
    const u = R() * 2 - 1, a = R() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    bd[i * 3] = s * Math.cos(a); bd[i * 3 + 1] = Math.abs(u) * 0.9 + 0.25; bd[i * 3 + 2] = s * Math.sin(a);
    for (let j = 0; j < 4; j++) br[i * 4 + j] = R();
  }
  const bg2 = new THREE.BufferGeometry(); bg2.setAttribute('position', new THREE.BufferAttribute(bp, 3)); bg2.setAttribute('aDir', new THREE.BufferAttribute(bd, 3)); bg2.setAttribute('aR', new THREE.BufferAttribute(br, 4));
  const burstU = { uAge: { value: -1 }, uScale: { value: RH * 0.9 }, uGold: { value: 0 }, uOrigin: { value: new THREE.Vector3() }, uColor: { value: cA.clone() } };
  const burst = new THREE.Points(bg2, new THREE.ShaderMaterial({ vertexShader: burstVS, fragmentShader: burstFS, uniforms: burstU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  burst.frustumCulled = false; scene.add(burst);

  // post
  const composer = new EffectComposer(renderer); composer.setPixelRatio(1); composer.setSize(RW, RH);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(RW, RH), 0.6, 0.55, 0.32); composer.addPass(bloom);
  const fin = new ShaderPass(finalShader); fin.uniforms.uAspect.value = RW / RH; composer.addPass(fin);

  // goal geometry: where on the terrain each goal erupts (scoring team's attacking third)
  const goalPos = (gl) => { const r = rng(gl.minute * 977 + 5); return new THREE.Vector3((gl.team === 'home' ? 1 : -1) * PITCH.W * (0.26 + r() * 0.08), 1.3, (r() - 0.5) * 6); };
  TL.goals.forEach((gl) => { gl.pos = goalPos(gl); });

  function update(t, S) {
    const amp = sstep(0.0, 2.8, t) * (0.15 + 0.85 * sstep(0.4, 3.2, t));
    shared.uAmp.value = S.kind === 'intro' ? amp : 1;
    shared.uM.value = S.m; shared.uFlow.value = S.flow * 0.9;
    for (let i = 0; i < HIST; i++) hist[i] = TL.momentum(S.g - (1 - i / (HIST - 1)) * HIST_SPAN);
    shared.uDim.value = 1;

    // goal celebration
    let push = 0, flash = 0, ab = 0, sat = 1, pulse = 0, shake = 0, goalFocus = null;
    waves.forEach((w) => { w.z = -1; });
    burstU.uAge.value = -1; shared.uGold.value = 0;
    // celebration spans whichever goal segment is active (or just ended: waves linger into the next run)
    const gl = TL.goals.find((g) => t >= g.t0 && t < g.t0 + g.D + 1.2);
    if (gl) {
      const age = t - gl.t0, imp = age - 0.35, home = gl.team === 'home', c = home ? cA : cB;
      goalFocus = gl.pos;
      push = (sstep(0.0, 0.7, age) * (1 - sstep(gl.D - 0.9, gl.D + 0.3, age)));
      if (age < 0.35) { sat = 1 - 0.55 * sstep(0, 0.3, age); shared.uDim.value = 1 - 0.35 * sstep(0, 0.3, age); }
      else { sat = 1; shared.uDim.value = 1 - 0.35 * (1 - sstep(0.35, 0.6, age)); }
      if (imp >= 0) {
        flash = Math.exp(-imp * 7) * (gl.decisive ? 0.55 : 0.4); ab = Math.exp(-imp * 6) * 0.012;
        shake = Math.exp(-imp * 6) * Math.sin(imp * 70);
        pulse = Math.exp(-imp * 2.2);
        const n = gl.decisive ? 6 : 3;
        for (let i = 0; i < n; i++) waves[i].set(gl.pos.x, gl.pos.z, imp - i * (gl.decisive ? 0.2 : 0.22), (1.0 - i * 0.12) * (gl.decisive ? 1.25 : 1));
        waves.forEach((w) => { if (w.z < 0) w.z = -1; });
        shared.uWaveCol.value.copy(c); shared.uGold.value = gl.decisive ? sstep(0.5, 1.2, imp) * 0.7 : 0;
        burstU.uAge.value = imp; burstU.uOrigin.value.copy(gl.pos); burstU.uColor.value.copy(c); burstU.uGold.value = gl.decisive ? 1 : 0;
        finalShader.uniforms.uFlashCol.value.copy(c).lerp(new THREE.Color(1, 1, 1), 0.5).lerp(new THREE.Color(1, 0.85, 0.4), gl.decisive ? 0.4 : 0);
        fin.uniforms.uFlashCol.value.copy(finalShader.uniforms.uFlashCol.value);
      }
    }
    bloom.strength = 0.55 + flash * 1.0 + pulse * 0.15;
    fin.uniforms.uFlash.value = flash; fin.uniforms.uAb.value = ab; fin.uniforms.uSat.value = sat; fin.uniforms.uTime.value = (t * 60) % 1000;
    fin.uniforms.uFade.value = (t < 0.4 ? 1 - t / 0.4 : 0) + sstep(TL.total - 0.7, TL.total, t);
    bg.material.uniforms.uM.value = S.m; bg.material.uniforms.uPulse.value = pulse;
    ambU.uT.value = S.flow; ambU.uM.value = S.m * 1.25;

    // camera
    const k = catmull(CAM, t / TL.total);
    let [az, el, dist, tx, ty, tz, fov] = k;
    az += 4 * Math.sin(t * 0.37); el += 1.2 * Math.sin(t * 0.51 + 1);
    if (S.kind === 'intro') { az -= (1 - sstep(0, 3.5, t)) * 35; }
    const tgt = new THREE.Vector3(tx, ty, tz);
    if (goalFocus) { tgt.lerp(goalFocus, 0.55 * push); }
    dist *= 1 - (gl && gl.decisive ? 0.42 : 0.34) * push; fov += push * 3; el -= push * 7;
    const a = az * Math.PI / 180, e = el * Math.PI / 180;
    camera.position.set(tgt.x + dist * Math.cos(e) * Math.cos(a), tgt.y + dist * Math.sin(e), tgt.z + dist * Math.cos(e) * Math.sin(a));
    camera.position.y += shake * 0.18; camera.position.x += shake * 0.12;
    camera.fov = fov; camera.updateProjectionMatrix(); camera.lookAt(tgt);
    camera.rotation.z += 0; // portrait: keep horizon level
  }
  function render(t, S) { update(t, S); composer.render(); }
  return { render, renderer, setSize(w, h) { renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); ambU.uScale.value = burstU.uScale.value = h * 0.9; bloom.resolution.set(w, h); fin.uniforms.uAspect.value = w / h; bg.material.uniforms.uAspect.value = w / h; } };
}
