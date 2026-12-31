// Draws the holes: light, sky, ground, grass, trees, water, golfer and the final picture.
import * as T from "./three.bundle.js";
import { WATER, DOM, CUP, BALL, ss, mix, rnd, noise, setTrees } from "./course.js";
import { LOOK } from "./looks.js";

export const TIERS = {
  low: { map: 512, pr: 1, msaa: 2, shadow: 2048, near: 5200, far: 5200, mesh: 7, refl: 256, tex: 512 },
  medium: { map: 640, pr: 1.35, msaa: 4, shadow: 2048, near: 11000, far: 10000, mesh: 13, refl: 512, tex: 1024 },
  high: { map: 1024, pr: 1.6, msaa: 4, shadow: 4096, near: 30000, far: 30000, mesh: 32, refl: 1024, tex: 1024 },
};
const V3 = (x, y, z) => new T.Vector3(x, y, z), f = n => n.toFixed(4);

/* ---- shared shader pieces: haze that glows toward the sun, golfer shadow, light through leaves ---- */
const HAZE = `uniform vec3 uSn,uHz0,uHz1; uniform float uHzd; vec3 haze(vec3 c, vec3 w){ float d=length(w); vec3 dir=w/max(d,1e-3); float s=max(dot(dir,uSn),0.); float a=1.-exp(-d*uHzd*mix(1.,.45,clamp(dir.y*3.,0.,1.))); vec3 h=mix(uHz0,uHz1,pow(s,5.)*.75); return mix(c,h,a); }`;
T.ShaderChunk.fog_pars_vertex = `varying vec3 vFW;`;
T.ShaderChunk.fog_vertex = `vFW = transpose(mat3(viewMatrix)) * mvPosition.xyz;`;
T.ShaderChunk.fog_pars_fragment = `varying vec3 vFW; uniform vec4 uLamp[2]; uniform vec3 uLampC;\n${HAZE}`;
T.ShaderChunk.fog_fragment = `gl_FragColor.rgb = haze(gl_FragColor.rgb, vFW);`;
T.ShaderChunk.lights_pars_begin = `vec3 gSun=vec3(0.); vec3 gL=vec3(0.,1.,0.);
#ifdef DYN
uniform sampler2D uGS; uniform mat4 uGM; uniform float uGO;
float gshadow(vec4 c){ vec3 p=(uGM*vec4(c.xyz/c.w,1.)).xyz; if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) return 1.; float s=0.; for(int i=-1;i<2;i++)for(int j=-1;j<2;j++){ s+=step(p.z-uGO,texture2D(uGS,p.xy+vec2(float(i),float(j))*.0011).r); } return s/9.; }
#endif
` + T.ShaderChunk.lights_pars_begin;
T.ShaderChunk.lights_fragment_begin = T.ShaderChunk.lights_fragment_begin.replace("vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif", `vDirectionalShadowCoord[ i ] ) : 1.0;
		#ifdef DYN
		directLight.color *= gshadow( vDirectionalShadowCoord[ i ] );
		#endif
		#endif
		gSun = directLight.color; gL = directLight.direction;`);
T.ShaderChunk.lights_fragment_end += `
#ifdef STANDARD
 for(int i=0;i<2;i++) if(uLamp[i].w>0.){ vec3 lq=uLamp[i].xyz-(vFW+cameraPosition); float l2=dot(lq,lq); if(l2<260.){ float ln=saturate(dot(normal,normalize((viewMatrix*vec4(lq,0.)).xyz))*.6+.4); reflectedLight.directDiffuse += uLampC*uLamp[i].w*ln/(l2+.12)*smoothstep(260.,120.,l2)*diffuseColor.rgb*RECIPROCAL_PI; } }
#endif
#ifdef TRANSL
 { float tb = pow( saturate( dot( -geometryViewDir, gL ) ), 3. ) * .8 + .2; reflectedLight.directDiffuse += gSun * diffuseColor.rgb * vec3(1.15,1.,.45) * TRANSL * tb * RECIPROCAL_PI; }
#endif`;

T.ShaderChunk.lights_physical_fragment += `
#ifdef SPEC
 material.specularColor*=SPEC; material.specularColorBlended*=SPEC; material.specularF90=SPEC;
#endif`;

export async function loadAll(tier, onProgress) {
  const files = ["tex/sky.jpg", "tex/g_green.jpg", "tex/g_fair.jpg", "tex/g_rough.jpg", "tex/g_green_n.jpg", "tex/g_fair_n.jpg", "tex/g_rough_n.jpg", "tex/sand.jpg", "tex/sand_n.jpg", "tex/noise.png", "tex/water_n.jpg", "tex/leaf_oak.webp", "tex/leaf_ash.webp", "tex/leaf_pine.webp", "tex/bark_oak.jpg", "tex/bark_oak_n.jpg", "tex/bark_pine.jpg", "tex/bark_pine_n.jpg", "tex/golfer.jpg", "tex/golfer_n.jpg", "tex/logo.png", "a/golfer.b64.js", "a/trees.js", "a/trees.b64.js"];
  let got = 0; const TOTAL = 11.4e6, out = {};
  await Promise.all(files.map(async u => {
    const r = await fetch(new URL(u, import.meta.url)); if (!r.ok) throw new Error("Could not load " + u);
    let b; if (r.body?.getReader) { const rd = r.body.getReader(), parts = []; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress(Math.min(.97, got / TOTAL)); } b = new Blob(parts); } else b = await r.blob();
    if (u.endsWith(".b64.js")) { const t = atob(JSON.parse(await b.text()).b64), d = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) d[i] = t.charCodeAt(i); out[u] = d.buffer; } else if (u.endsWith(".js")) out[u] = JSON.parse(await b.text());
    else { const url = URL.createObjectURL(b), im = new Image(); im.src = url; await im.decode(); out[u] = im; }
  }));
  return out;
}

export async function createWorld(host, tierName, A, onStep = async () => {}) {
  const Q = { ...TIERS[tierName] };
  const R = new T.WebGLRenderer({ antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap; R.shadowMap.autoUpdate = false; R.info.autoReset = false; R.toneMapping = T.NoToneMapping;
  const maxA = Math.min(8, R.capabilities.getMaxAnisotropy());
  host.prepend(R.domElement);
  const S = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, .08, 5000);
  S.fog = new T.Fog(0xffffff, 1, 2);
  const c3 = (r = 1, g = 1, b = 1) => new T.Color(r, g, b);
  const U = { uSn: { value: V3(0, 1, 0) }, uHz0: { value: c3() }, uHz1: { value: c3() }, uHzd: { value: .001 }, uLamp: { value: [new T.Vector4(), new T.Vector4()] }, uLampC: { value: c3(9, 11, 4) }, uPin: { value: new T.Vector2() }, uGT: { value: 0 }, uTurf: { value: c3() }, uRgh: { value: c3() }, uBl: { value: new T.Vector2(1, 1) }, uRock: { value: c3() }, uShore: { value: c3() }, uLit: { value: c3() }, uSnow: { value: 0 }, uGlow: { value: 0 }, uHA: { value: c3() }, uHB: { value: c3() }, uTime: { value: 0 }, uGS: { value: null }, uGM: { value: new T.Matrix4() }, uGO: { value: .002 }, uC: { value: new T.Vector2() }, uC2: { value: new T.Vector2() }, uWind: { value: new T.Vector2(1, .2) } };
  const tex = (n, o = {}) => { const t = new T.Texture(A["tex/" + n]); t.colorSpace = o.lin ? T.NoColorSpace : T.SRGBColorSpace; t.wrapS = t.wrapT = o.clamp ? T.ClampToEdgeWrapping : T.RepeatWrapping; t.anisotropy = o.a ?? maxA; t.flipY = o.flip ?? true; t.needsUpdate = true; return t; };
  const patch = (m, defs, vs, fs, uni = {}) => { m.defines = { ...(m.defines || {}), ...defs }; m.onBeforeCompile = s => { Object.assign(s.uniforms, U, uni); for (const [a, b] of vs) { if (!s.vertexShader.includes(a)) throw new Error("vs " + a); s.vertexShader = s.vertexShader.replace(a, b); } for (const [a, b] of fs) { if (!s.fragmentShader.includes(a)) throw new Error("fs " + a); s.fragmentShader = s.fragmentShader.replace(a, b); } }; const k = JSON.stringify([defs, vs, fs]); m.customProgramCacheKey = () => k; return m; };

  /* ---- sky and light ---- */
  const SK = { sky: { value: null }, uST: { value: c3() }, uSG: { value: c3() }, uDisc: { value: c3() }, uDS: { value: 1 }, uStar: { value: 0 }, uTurn: { value: 0 } }, skyT = {};
  const skyF = `uniform sampler2D sky; uniform float env,uDS,uStar,uTime,uTurn; uniform vec3 uST,uSG,uDisc,uSn,uHz0,uHz1; varying vec3 d;
    float h3(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    void main(){ vec3 n=normalize(d); float el=asin(clamp(n.y,-1.,1.)); vec2 uv=vec2(fract((atan(n.z,n.x)-uTurn)/6.2831853),clamp(el/1.5707963,.004,.998)); vec3 t=pow(texture2D(sky,uv).rgb,vec3(2.2)); vec3 c=t*uST;
      vec3 hz=mix(uHz0,uHz1,pow(max(dot(n,uSn),0.),5.)*.75); c=mix(c,hz,smoothstep(.10,0.,n.y)*.55);
      if(env>.5){ c=mix(c,uSG,smoothstep(.02,-.06,n.y)); } else { float s=dot(n,uSn); float r=acos(clamp(s,-1.,1.)); float disc=smoothstep(.0135*uDS,.0118*uDS,r); vec3 dc=uDisc; if(uStar>0.){ vec3 q=normalize(cross(uSn,vec3(0.,1.,0.))); vec2 m=vec2(dot(n,q),dot(n,cross(q,uSn)))/(.0125*uDS); dc*=.62+.38*smoothstep(.0,.5,length(m-vec2(.25,.2)))*smoothstep(.1,.42,length(m+vec2(.35,-.3)))*smoothstep(.0,.3,length(m+vec2(-.1,.55)));
          float dk=1.-smoothstep(.10,.34,t.r); vec3 g=n*190.; vec3 id=floor(g); float h=h3(id); vec3 f=fract(g)-.5; float st=step(.988,h)*smoothstep(.30,.02,length(f))*(.4+.6*sin(uTime*2.+h*900.)*.5+.3); c+=vec3(.8,.9,1.2)*st*dk*smoothstep(.02,.25,n.y)*uStar*fract(h*713.); }
        c=mix(c,dc,disc)+uDisc*(.085*pow(max(s,0.),420.)+.0075*pow(max(s,0.),24.)); }
      gl_FragColor=vec4(c,1.); }`;
  const skyM = e => new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { ...SK, uSn: U.uSn, uHz0: U.uHz0, uHz1: U.uHz1, uTime: U.uTime, env: { value: e } }, vertexShader: "varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }", fragmentShader: skyF });
  const sky = new T.Mesh(new T.SphereGeometry(10, 48, 32), skyM(0)); sky.frustumCulled = false; sky.renderOrder = 5; S.add(sky);
  const es = new T.Scene(), pm = new T.PMREMGenerator(R); let envRT = null; es.add(new T.Mesh(new T.SphereGeometry(10, 48, 32), skyM(1)));
  const getSky = async n => { if (skyT[n]) return skyT[n]; if (!A["tex/" + n]) { const im = new Image(); im.src = new URL("tex/" + n, import.meta.url).href; await im.decode(); A["tex/" + n] = im; } const t = tex(n, { lin: true, a: 1 }); t.wrapT = T.ClampToEdgeWrapping; t.generateMipmaps = false; t.minFilter = T.LinearFilter; return skyT[n] = t; };
  const SUN = U.uSn.value, sun = new T.DirectionalLight(0xffffff, 1); S.add(sun, sun.target); sun.castShadow = true;
  sun.shadow.mapSize.set(Q.shadow, Q.shadow); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05; sun.shadow.radius = 1.6;
  await onStep(.1);

  const HN = Q.map, MN = HN, hT = new T.DataTexture(new Float32Array(HN * HN), HN, HN, T.RedFormat, T.FloatType), mT = new T.DataTexture(new Uint8Array(MN * MN * 4), MN, MN, T.RGBAFormat); mT.minFilter = mT.magFilter = T.LinearFilter;
  const nT = tex("noise.png", { lin: true });

  /* ---- ground ---- */
  const arr = (names, srgb) => { const n = Q.tex, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d", { willReadFrequently: true }), d = new Uint8Array(n * n * 4 * names.length); names.forEach((m, i) => { g.drawImage(A["tex/" + m], 0, 0, n, n); d.set(g.getImageData(0, 0, n, n).data, i * n * n * 4); }); const t = new T.DataArrayTexture(d, n, n, names.length); t.format = T.RGBAFormat; t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.anisotropy = maxA; if (srgb) t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; return t; };
  const cA = arr(["g_green.jpg", "g_fair.jpg", "g_rough.jpg", "sand.jpg"], true), nA = arr(["g_green_n.jpg", "g_fair_n.jpg", "g_rough_n.jpg", "sand_n.jpg"], false);
  const MAPS = { uMask: { value: mT }, uH: { value: hT }, uNz: { value: nT }, uC4: { value: cA }, uN4: { value: nA } };
  const TURF = `uniform sampler2D uMask,uNz; uniform highp sampler2D uH; uniform vec2 uPin,uBl; uniform float uGT; uniform vec3 uTurf,uRgh;
    vec4 maskAt(vec2 p){ return texture2D(uMask,(p-vec2(${f(DOM.x0)},${f(DOM.z0)}))/${f(DOM.s)}); }
    float hAt(vec2 p){ vec2 q=(p-vec2(${f(DOM.x0)},${f(DOM.z0)}))/${f(DOM.s)}*${f(HN)}-.5; if(q.x<0.||q.y<0.||q.x>${f(HN-1)}||q.y>${f(HN-1)}) return -4.6; ivec2 i=ivec2(floor(q)); vec2 t=q-floor(q); float a=texelFetch(uH,i,0).r,b=texelFetch(uH,i+ivec2(1,0),0).r,c=texelFetch(uH,i+ivec2(0,1),0).r,d=texelFetch(uH,i+ivec2(1,1),0).r; return mix(mix(a,b,t.x),mix(c,d,t.x),t.y); }
    // tint for each cut of grass: mowing stripes, dry patches, slow colour drift
    vec3 turfTint(vec2 p,float g,float fw){ vec4 n=texture2D(uNz,p*.013), n2=texture2D(uNz,p*.071+.3); float v=(n.r-.5)*1.1+(n2.g-.5)*.7; vec3 c=vec3(1.);
      if(g<0.){ vec2 q=mat2(.94,-.34,.34,.94)*p/1.25; float s=smoothstep(-.12,.12,sin(q.x*3.14159))+smoothstep(-.12,.12,sin(q.y*3.14159)); c=vec3(1.24,1.22,1.12)*(.92+.085*s); c*=1.+v*.10; }
      else if(g<1.4){ c=vec3(1.02,1.02,.95)*(1.+v*.12); }
      else if(fw<0.){ float s=smoothstep(-.1,.1,sin(p.x*3.14159/2.4)); c=vec3(1.10,1.10,1.)*(.90+.20*s)*(1.+v*.18); }
      else { c=mix(vec3(.80,.80,.74),vec3(1.36,1.12,.86),clamp(.42+v*1.25,0.,1.)); vec4 n3=texture2D(uNz,p*.021+.6); c*=.80+.40*smoothstep(.25,.75,n3.b*.6+n2.b*.4); return c*uRgh; }
      return c*uTurf; }`;
  const lines = (a, b, zones) => { const o = []; let v = a; while (v < b) { o.push(v); let st = 3.2; for (const [c, h, s] of zones) { const d = Math.max(0, Math.abs(v - c) - h); st = Math.min(st, s + d * .09); } v += st; } o.push(b); return o; };
  const fine = tierName === "low" ? .75 : .42, gGeo0 = new T.BufferGeometry();
  const ground = new T.Mesh(gGeo0, patch(new T.MeshStandardMaterial({ roughness: .95 }), { DYN: 1, SPEC: "float(.25)", TRANSL: ".30" },
    [["#include <common>", "#include <common>\nvarying vec3 vW;"], ["#include <begin_vertex>", "#include <begin_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;"]],
    [["#include <common>", `#include <common>\nvarying vec3 vW; uniform highp sampler2DArray uC4,uN4; uniform vec3 uRock,uShore,uLit; uniform float uGlow; ${TURF} vec3 gN,gE; float gR;`],
    ["#include <map_fragment>", `
      vec2 p=vW.xz; if(distance(p,uPin)<${f(CUP)}) discard;
      vec4 mk=maskAt(p); vec4 nz=texture2D(uNz,p*.35); float jit=(nz.b-.5)*.22; float g=(mk.r-.5)*16., bk=(mk.g-.5)*16.+jit*.5, fw=(mk.b-.5)*16.+jit*1.5; float gj=g+jit*.25;
      vec2 dx=dFdx(p),dy=dFdy(p); float px=length(fwidth(p));
      float layer=gj<0.?0.:(fw<0.||gj<1.4)?1.:2.; float sc=layer<.5?.30:layer<1.5?.60:1.2; bool sand=bk<0.; bool wild=layer>1.5&&uGT>.5&&!sand; if(sand||wild){layer=3.;sc=1.0;} gE=vec3(0.); vec3 wN=inverseTransformDirection(normalize(vNormal),viewMatrix); float cliff=(sand||layer<1.5)?0.:smoothstep(.80,.66,wN.y+(nz.r-.5)*.16);
      vec2 uv=p/sc; mat2 rt=mat2(.6,-.8,.8,.6); float s2=sc*2.7; vec2 u2=rt*p/s2;
      vec3 c1=textureGrad(uC4,vec3(uv,layer),dx/sc,dy/sc).rgb, c2=textureGrad(uC4,vec3(u2,layer),rt*dx/s2,rt*dy/s2).rgb;
      vec3 n1=textureGrad(uN4,vec3(uv,layer),dx/sc,dy/sc).xyz*2.-1.;
      float wm=smoothstep(.3,.7,texture2D(uNz,p*.11).r); vec3 col=mix(c1,c2,.25+.5*wm); vec2 ns=n1.xy*(sand?.8:.75); gR=.96;
      if(wild){ vec4 q1=texture2D(uNz,p*.021),q2=texture2D(uNz,p*.13+.4); float v=q1.g*.6+q2.r*.4; float l3=dot(col,vec3(.4,.4,.2));
        if(uGT<1.5){ col=mix(vec3(.30,.105,.045),vec3(.50,.235,.105),smoothstep(.3,.7,v))*(.55+l3*1.5); float pb=smoothstep(.70,.78,texture2D(uNz,p*.9).g); col=mix(col,vec3(.20,.075,.04)*(.6+nz.r),pb*.6); ns*=1.1; }
        else if(uGT<2.5){ col=vec3(.60,.66,.75)*(.86+.12*v)*(.94+l3*.14); ns*=.42; gR=.55; float sp=step(.985,fract(sin(dot(floor(p*160.),vec2(12.9,78.2)))*43758.5)); col+=sp*.35*smoothstep(.02,.004,px); }
        else { col=mix(vec3(.020,.017,.017),vec3(.070,.058,.054),smoothstep(.3,.72,v))*(.45+l3*2.2); ns*=1.9; gR=.8; } }
      else if(!sand){ col*=turfTint(p,gj,fw); float ed=smoothstep(.55,0.,bk); col=mix(col,col*.62,ed*.6); col=mix(col,vec3(.16,.115,.06)*(.6+nz.g*.8),smoothstep(.10,.0,bk)*.85); }
      else { float rk=sin((p.x*.8+p.y*.6+sin(p.y*.7)*.4)*46.); ns.x+=rk*.16*smoothstep(.03,.0,px); col*=vec3(1.02,1.,.96)*(.86+.28*nz.r); col*=mix(.72,1.,smoothstep(0.,-.45,bk)); gR=1.; }
      if(cliff>0.){ vec2 cu=vec2(p.x+p.y,vW.y); vec4 r1=texture2D(uNz,cu*vec2(.05,.17)),r2=texture2D(uNz,cu*vec2(.31,.9)); float bd=sin(vW.y*2.1+r1.r*5.)*.5+.5; vec3 rk=uRock*(.45+.55*r1.g+.45*r2.b)*(uGT>.5&&uGT<1.5?mix(vec3(.72,.55,.5),vec3(1.35,1.25,1.1),bd):vec3(1.)); col=mix(col,rk,cliff); ns=mix(ns,(r2.rg-.5)*2.6,cliff); }
      float wl=vW.y-(${f(WATER)}); float wet=smoothstep(.34,.02,wl+(nz.g-.5)*.22); vec3 mud=mix(vec3(.11,.085,.05),vec3(.20,.17,.115),nz.b)*(.7+.6*c1.g*4.)*uShore; if(uGT>1.5&&uGT<2.5) wet*=.35; col=mix(col,mud,wet); gR=mix(gR,.42,wet); if(uGlow>0.){ float hot=smoothstep(.55,.0,wl+(nz.g-.5)*.5); gE=vec3(9.,1.7,.16)*hot*hot*uGlow; } if(wl<0.&&uGT<1.5) col*=mix(.7,.22,clamp(-wl*.7,0.,1.));
      float ao=mk.a; { float lit=smoothstep(.86,.50,ao+(nz.g-.5)*.35)*smoothstep(6.,9.,fw); if(!wild) col=mix(col,mix(vec3(.060,.045,.022),vec3(.13,.095,.048),nz.b)*(.55+c1.g*5.)*uLit,lit*.75); } col*=mix(.5,1.,ao); diffuseColor.rgb=col; gN=normalize(vec3(ns.x*mix(1.,.3,wet),1.,-ns.y*mix(1.,.3,wet)));`],
    ["#include <roughnessmap_fragment>", "float roughnessFactor=gR;"], ["#include <emissivemap_fragment>", "totalEmissiveRadiance+=gE;"],
    ["#include <normal_fragment_maps>", `{ vec3 wn=inverseTransformDirection(normal,viewMatrix); vec3 nn=normalize(vec3(wn.x+gN.x*wn.y,wn.y,wn.z+gN.z*wn.y)); normal=normalize((viewMatrix*vec4(nn,0.)).xyz); }`]], MAPS));
  ground.receiveShadow = true; ground.castShadow = true; S.add(ground);
  await onStep(.5);

  /* ---- hills beyond the course ---- */
  const hG = new T.PlaneGeometry(1, 1, 220, 60);
  { const m = patch(new T.MeshStandardMaterial({ roughness: 1, color: 0xffffff, side: T.DoubleSide }), {}, [["#include <common>", "#include <common>\nvarying vec3 vW;"], ["#include <begin_vertex>", "#include <begin_vertex>\nvW=transformed;"]],
      [["#include <common>", "#include <common>\nvarying vec3 vW; uniform sampler2D uNz; uniform vec3 uHA,uHB; uniform float uGT,uSnow;"], ["#include <map_fragment>", "vec4 a=texture2D(uNz,vW.xz*.0021),b=texture2D(uNz,vW.xz*.013),c=texture2D(uNz,vW.xz*.06); float t=a.r*.5+b.g*.35+c.b*.3; diffuseColor.rgb=mix(uHA,uHB,smoothstep(.42,.75,t)); float hy=inverseTransformDirection(normalize(vNormal),viewMatrix).y; if(uGT>.5&&uGT<1.5) diffuseColor.rgb*=.7+.6*(sin(vW.y*.16+a.g*4.)*.5+.5); if(uSnow>0.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.60,.66,.75),smoothstep(.35,.75,hy+(b.r-.5)*.8)*uSnow);"], ["#include <emissivemap_fragment>", "if(uGT>2.5){ float dc=distance(vW.xz,vec2(330.,-1500.)); float st=texture2D(uNz,vec2(atan(vW.z+1500.,vW.x-330.)*1.6,dc*.0006)).r; totalEmissiveRadiance+=vec3(9.,1.5,.12)*smoothstep(.60,.70,st)*smoothstep(620.,60.,dc)*.9; }"], ["#include <normal_fragment_maps>", "{ vec3 q=texture2D(uNz,vW.xz*.05).rgb-.5; normal=normalize(normal+(viewMatrix*vec4(q.x*.9,0.,q.y*.9,0.)).xyz); }"]], MAPS);
    const h = new T.Mesh(hG, m); h.frustumCulled = false; S.add(h); }

  /* ---- grass blades: they follow the camera and read the ground maps on the GPU ---- */
  const windG = `uniform float uTime; uniform vec2 uWind; vec2 gust(vec2 p){ float a=sin(dot(p,uWind)*.55-uTime*1.9)*.5+sin(dot(p,uWind.yx)*.9+uTime*1.3)*.25; float b=sin(p.x*3.1+uTime*4.7)*.12+sin(p.y*3.7-uTime*5.3)*.12; return uWind*(.55+a*.6)+vec2(b,-b); }`;
  function blades(count, size, perTuft, spread, near) {
    const g = new T.InstancedBufferGeometry(), pos = [], rt = [], nr = [], id = [], q = rnd(near ? 5 : 9), SG = near ? 2 : 3;
    for (let b = 0; b < perTuft; b++) { const a = q() * 6.283, rr = Math.sqrt(q()) * spread, rx = Math.cos(a) * rr, rz = Math.sin(a) * rr, d = q() * 6.283, bend = .25 + q() * .65, hh = .65 + q() * .5, w = 1, o = pos.length / 3;
      for (let s = 0; s <= SG; s++) { const t = s / SG, fw = bend * t * t, y = t * hh * (1 - bend * .25 * t), ww = w * (1 - Math.pow(t, 1.8)); for (const e of s === SG ? [0] : [-1, 1]) { pos.push(-Math.sin(d) * e * ww, y, Math.cos(d) * e * ww); rt.push(rx, rz, Math.cos(d) * fw * hh, Math.sin(d) * fw * hh); nr.push(Math.cos(d), .8, Math.sin(d)); } }
      for (let s = 0; s < SG; s++) { const i = o + s * 2; if (s === SG - 1) id.push(i, i + 1, i + 2); else id.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } }
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("root", new T.Float32BufferAttribute(rt, 4)); g.setAttribute("normal", new T.Float32BufferAttribute(nr, 3)); g.setIndex(id);
    const off = new Float32Array(count * 4), side = Math.ceil(Math.sqrt(count)); for (let i = 0; i < count; i++) { off[i * 4] = ((i % side) + q()) / side; off[i * 4 + 1] = (Math.floor(i / side) + q()) / side; off[i * 4 + 2] = q() * 6.283; off[i * 4 + 3] = q(); } g.setAttribute("off", new T.InstancedBufferAttribute(off, 4)); g.instanceCount = count;
    const H = size / 2, C = near ? "uC" : "uC2";
    const m = patch(new T.MeshStandardMaterial({ roughness: .62, side: T.DoubleSide }), { DYN: 1, SPEC: near ? "float(.12)" : "float(.25)", TRANSL: near ? ".34" : ".8" },
      [["#include <common>", `#include <common>\nattribute vec4 off,root; uniform vec2 uC,uC2; varying vec3 vCol; ${TURF} ${windG} vec3 gTN;`],
      ["#include <beginnormal_vertex>", `
        vec2 ce=${C}; vec2 wp=ce+mod(off.xy*${f(size)}-ce+${f(H)},${f(size)})-${f(H)}; float cr=cos(off.z),sr=sin(off.z); mat2 ro=mat2(cr,sr,-sr,cr);
        vec2 rp=wp+ro*root.xy; vec4 mk=maskAt(rp); float g=(mk.r-.5)*16.,bk=(mk.g-.5)*16.,fw=(mk.b-.5)*16.; float hy=hAt(rp); float shore=hy-(${f(WATER)});
        float nn=texture2D(uNz,rp*.09).r; float len=0.,wd=0.;
        ${near ? `if(g<0.){len=.0075;wd=.0011;} else if(g<1.4){len=.020;wd=.0016;} else if(fw<0.){len=.021;wd=.0017;} else {len=(.055+.05*nn)*mix(1.,uBl.y,.5);wd=.0024; if(fract(off.w*57.3)>uBl.x) len=0.;}`
        : `if(g>1.6&&fw>.15){ len=(.075+.13*smoothstep(.35,.75,nn))*(.7+.6*off.w)*smoothstep(.1,1.2,fw)*uBl.y+.03; wd=.0042; if(fract(off.w*57.3+texture2D(uNz,rp*.03).g*2.)>uBl.x) len=0.; float rd=smoothstep(1.1,.12,shore)*smoothstep(-.35,-.05,shore)*step(.46,texture2D(uNz,rp*.05+.7).g)*step(uGT,.5)*step(uBl.y,1.3); if(rd>.0){ len=mix(len,.55+.75*off.w,rd); wd=mix(wd,.0085,rd);} }`}
        if(bk<.12||shore<${near ? ".02" : "-.35"}) len=0.; if(distance(rp,uPin)<.062) len=0.;
        float dd=length(wp-ce)/${f(H)}; float fd=1.-smoothstep(${near ? ".55" : ".7"},1.,dd); len*=fd; float dist=distance(vec3(rp.x,hy,rp.y),cameraPosition); wd*=max(1.,dist*${near ? ".30" : ".115"}); if(len<.0015) wd=0.;
        vec2 e=vec2(.35,0.); gTN=normalize(vec3(hAt(rp-e.xy)-hAt(rp+e.xy),.7,hAt(rp-e.yx)-hAt(rp+e.yx))); if(gTN.y<.76) wd=0.;
        vec3 bn=vec3(ro*normal.xz,normal.y).xzy; vec3 objectNormal=normalize(gTN*2.2+vec3(bn.x,0.,bn.z)*.55);
        vec3 tc=vec3(.074,.128,.0225)*turfTint(rp,g,fw); tc*=.82+.42*fract(off.w*7.3+root.x*31.); float dry=step(${near ? ".965" : ".93"},fract(off.w*13.7+root.y*47.)); tc=mix(tc,vec3(.26,.21,.09),dry*.7); vCol=tc*mix(.42,1.42,position.y)*mix(.55,1.,mk.a);`],
      ["#include <begin_vertex>", `vec2 wv=gust(rp)*position.y*position.y*${near ? ".10" : ".22"}; vec2 lean=ro*root.zw+wv; vec2 sd=ro*position.xz*wd; vec3 transformed=vec3(rp.x+sd.x+lean.x*len,hy+position.y*len-.002,rp.y+sd.y+lean.y*len);`]],
      [["#include <common>", "#include <common>\nvarying vec3 vCol;"], ["#include <map_fragment>", "diffuseColor.rgb=vCol;"], ["#include <normal_fragment_begin>", "vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;"]], MAPS);
    const M = new T.Mesh(g, m); M.frustumCulled = false; M.receiveShadow = true; M.layers.set(1); S.add(M); return M;
  }
  const grassNear = blades(Q.near, 9, 7, .055, true), grassFar = blades(Q.far, 52, 9, .17, false);
  await onStep(.6);

  /* ---- trees: full models close by, pictures of the same models further away ---- */
  const TJ = A["a/trees.js"], TB = A["a/trees.b64.js"], LEAF = ["leaf_oak.webp", "leaf_oak.webp", "leaf_ash.webp", "leaf_pine.webp", "leaf_ash.webp"], models = [];
  const TYPES = ["oakA", "oakB", "ashA", "pineA", "bush"];
  const barkO = { map: tex("bark_oak.jpg"), normalMap: tex("bark_oak_n.jpg", { lin: true }) }, barkP = { map: tex("bark_pine.jpg"), normalMap: tex("bark_pine_n.jpg", { lin: true }) }, leafT = {};
  const lq = rnd(3), lr = Array.from({ length: 1024 }, lq);
  for (const [i, n] of TYPES.entries()) {
    const mk = (d, leaf) => { const g = new T.BufferGeometry(), P = new Int16Array(TB, d.p, d.n * 4), N = new Int8Array(TB, d.nn, d.n * 4), Uv = new Float32Array(TB, d.u, d.n * 2), p = new Float32Array(d.n * 3), nn = new Float32Array(d.n * 3), c = new Float32Array(d.n * 3); let top = 0, rad = 0;
      for (let k = 0; k < d.n; k++) for (let q = 0; q < 3; q++) { p[k * 3 + q] = P[k * 4 + q] / 32767 * d.s; nn[k * 3 + q] = N[k * 4 + q] / 127; }
      for (let k = 0; k < d.n; k++) { top = Math.max(top, p[k * 3 + 1]); rad = Math.max(rad, Math.hypot(p[k * 3], p[k * 3 + 2])); }
      let lo = 1e9; if (leaf) for (let k = 0; k < d.n; k++) lo = Math.min(lo, p[k * 3 + 1]); const cy = leaf ? (lo + top) / 2 - (top - lo) * .12 : 0, ry = leaf ? (top - lo) / 2 : 1;
      for (let k = 0; k < d.n; k++) { let ao = 1; if (leaf) { const x = p[k * 3] / rad, y = (p[k * 3 + 1] - cy) / ry, z = p[k * 3 + 2] / rad, l = Math.hypot(x, y, z) || 1; ao = .34 + .66 * ss(.25, .95, l) * (.72 + .28 * ss(-.8, .5, y)); const w = i === 3 ? .55 : .8; nn[k * 3] = nn[k * 3] * (1 - w) + x / l * w; nn[k * 3 + 1] = nn[k * 3 + 1] * (1 - w) + (y / l + .15) * w; nn[k * 3 + 2] = nn[k * 3 + 2] * (1 - w) + z / l * w; } else ao = .55 + .3 * ss(top, 0, p[k * 3 + 1]); if (leaf) ao *= .72 + .56 * lr[k >> 2 & 1023]; c[k * 3] = c[k * 3 + 1] = c[k * 3 + 2] = ao; }
      g.setAttribute("position", new T.BufferAttribute(p, 3)); g.setAttribute("normal", new T.BufferAttribute(nn, 3)); g.setAttribute("uv", new T.BufferAttribute(Uv, 2)); g.setAttribute("color", new T.BufferAttribute(c, 3)); g.setIndex(new T.BufferAttribute(d.big ? new Uint32Array(TB, d.i, d.c) : new Uint16Array(TB, d.i, d.c), 1)); return { g, top, rad }; };
    const b = mk(TJ[n].bark, false), l = mk(TJ[n].leaf, true); leafT[LEAF[i]] ??= tex(LEAF[i], { a: 4 });
    models.push({ bark: b.g, leaf: l.g, h: l.top * 1.01, r: l.rad * 1.01, tex: leafT[LEAF[i]], bt: i === 3 ? barkP : barkO, tint: [new T.Color(.62, .70, .42), new T.Color(.56, .68, .40), new T.Color(.70, .80, .50), new T.Color(.50, .62, .50), new T.Color(.62, .78, .46)][i] });
  }
  { // palm, cactus and bare tree
    const wt = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); wt.colorSpace = T.SRGBColorSpace; wt.needsUpdate = true; const q = rnd(11);
    const G = () => ({ p: [], n: [], c: [], i: [] }), fin = o => { const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(o.p, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(o.n, 3)); g.setAttribute("color", new T.Float32BufferAttribute(o.c, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array(o.p.length / 3 * 2).fill(.5), 2)); g.setIndex(o.i); return g; };
    const tube = (o, pts, rad, seg, col, rib = 0) => { const b0 = o.p.length / 3, d = V3(0, 0, 0), a = V3(0, 0, 0), b = V3(0, 0, 0); pts.forEach((P, i) => { d.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize(); a.set(1, 0, .01).cross(d).normalize(); b.crossVectors(d, a); const t = i / (pts.length - 1), R0 = rad(t); for (let k = 0; k <= seg; k++) { const h = k / seg * 6.28318, rr = R0 * (1 + rib * (k % 2 ? -1 : 1)), x = Math.cos(h), y = Math.sin(h); o.p.push(P.x + (a.x * x + b.x * y) * rr, P.y + (a.y * x + b.y * y) * rr, P.z + (a.z * x + b.z * y) * rr); o.n.push(a.x * x + b.x * y, a.y * x + b.y * y + (t > .97 ? .8 : 0), a.z * x + b.z * y); o.c.push(...col(t, k)); if (i && k) { const m = b0 + i * (seg + 1) + k; o.i.push(m - seg - 2, m - 1, m, m - seg - 2, m, m - seg - 1); } } }); };
    const trunk = G(), fr = G(), Tp = V3(1.1, 8.6, .2), cv = new T.QuadraticBezierCurve3(V3(0, -.3, 0), V3(.1, 5, 0), Tp); tube(trunk, cv.getPoints(26), t => .19 - .07 * t + (t < .06 ? .08 : 0), 9, t => { const k = .75 + .35 * (Math.floor(t * 52) % 2); return [k * 1.05, k * .92, k * .75]; });
    for (let f0 = 0; f0 < 19; f0++) { const az = f0 * 2.39996, lift = 1.15 - f0 / 19 * 1.75, len = 3.1 + q() * .8, NS = 26; let P = Tp.clone(), el = lift; const dr = V3(Math.cos(az), 0, Math.sin(az)), sd = V3(-dr.z, 0, dr.x); for (let i = 0; i < NS; i++) { const t = i / NS, st = len / NS, P2 = P.clone().addScaledVector(dr, Math.cos(el) * st).add(V3(0, Math.sin(el) * st, 0)); el -= .085 * (1 + t); const L = .95 * Math.pow(Math.sin(Math.PI * Math.min(1, t * .92 + .10)), .6) + .06; for (const e of [-1, 1]) { const k = fr.p.length / 3, tip = P.clone().addScaledVector(sd, e * L * .8).addScaledVector(dr, L * .45).add(V3(0, -L * (.28 + .4 * t) + (q() - .5) * .08, 0)); for (const [v, m] of [[P, .75], [P2, .75], [tip, 1.12]]) { fr.p.push(v.x, v.y, v.z); fr.n.push(sd.x * e * .35 + dr.x * .2, 1, sd.z * e * .35 + dr.z * .2); const y = f0 > 15 ? [1.5, 1.0, .5] : [1, 1, 1], g = m * (.8 + q() * .35); fr.c.push(y[0] * g, y[1] * g, y[2] * g); } fr.i.push(k, k + 1, k + 2); } P = P2; } }
    models.push({ bark: fin(trunk), leaf: fin(fr), h: 11.3, r: 4.9, tex: wt, bt: { map: wt }, bcol: new T.Color(.20, .165, .125), tint: new T.Color(.060, .115, .022) });
    const sg = G(), gc = (t, k) => { const m = (k % 2 ? .62 : 1.1) * (.8 + .25 * t); return [m, m, m]; }, cap = t => Math.sqrt(Math.max(.02, 1 - Math.max(0, (t - .9) / .1) ** 2)); tube(sg, Array.from({ length: 24 }, (_, i) => V3(0, -.2 + i / 23 * 5.4, 0)), t => .27 * cap(t) * (.86 + .2 * Math.sin(t * 3)), 26, gc, .07);
    for (const [y0, az, up_, out] of [[2.1, .3, 2.0, .85], [2.8, 3.5, 1.5, .75], [1.7, 2.0, 1.1, .7]]) { const c = new T.CatmullRomCurve3([V3(0, y0, 0), V3(Math.cos(az) * out * .6, y0 + .02, Math.sin(az) * out * .6), V3(Math.cos(az) * out, y0 + .4, Math.sin(az) * out), V3(Math.cos(az) * out, y0 + up_, Math.sin(az) * out)]); tube(sg, c.getPoints(20), t => .17 * cap(t), 20, gc, .07); }
    const none = () => { const o = G(); o.p.push(0, 0, 0, 0, 0, 0, 0, 0, 0); o.n.push(0, 1, 0, 0, 1, 0, 0, 1, 0); o.c.push(0, 0, 0, 0, 0, 0, 0, 0, 0); o.i.push(0, 1, 2); return fin(o); };
    models.push({ bark: fin(sg), leaf: none(), h: 5.4, r: 1.25, tex: wt, bt: { map: wt }, bcol: new T.Color(.085, .125, .048), tint: new T.Color(1, 1, 1) });
    models.push({ bark: models[1].bark, leaf: none(), h: models[1].h * .98, r: models[1].r, tex: wt, bt: barkO, tint: new T.Color(1, 1, 1) }); }
  const NR = models.length, SNOWF = "diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.60,.66,.75),uSnow*smoothstep(.12,.55,dot(normal,(viewMatrix*vec4(0.,1.,0.,0.)).xyz)));";
  const sway = [["#include <common>", `#include <common>\n${windG} varying vec2 vLu;`], ["#include <begin_vertex>", `#include <begin_vertex>
      #ifdef USE_INSTANCING
      { vec2 ip=instanceMatrix[3].xz; float k=length(instanceMatrix[0].xyz); vec2 w=gust(ip*.12); float hh=position.y*k; vec2 off=w*hh*hh*.0011; 
      #ifdef LEAF
        float ph=dot(position.xz,vec2(.7,.9))+position.y; off+=vec2(sin(uTime*2.6+ph),cos(uTime*2.2+ph))*.035;
      #endif
        transformed+=(transpose(mat3(instanceMatrix))*vec3(off.x,0.,off.y))/(k*k); }
      #endif
      vLu=uv*512.;`]];
  const COV = ["#include <alphatest_fragment>", "{ vec2 a=dFdx(vLu),b=dFdy(vLu); float ld=max(0.,.5*log2(max(dot(a,a),dot(b,b)))); diffuseColor.a*=1.+ld*.22; diffuseColor.a=(diffuseColor.a-.5)/max(fwidth(diffuseColor.a),.0001)+.5; if(diffuseColor.a<.35) discard; }"];
  for (const m of models) {
    m.lm = patch(new T.MeshStandardMaterial({ map: m.tex, color: m.tint, vertexColors: true, roughness: .62, side: T.DoubleSide, alphaTest: .5, alphaToCoverage: true }), { LEAF: 1, SPEC: "float(.14)", TRANSL: ".55" }, sway, [["#include <common>", "#include <common>\nvarying vec2 vLu; uniform float uSnow;"], COV, ["#include <normal_fragment_begin>", "vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal; " + SNOWF]]);
    m.bm = patch(new T.MeshStandardMaterial({ ...m.bt, vertexColors: true, roughness: .9, color: m.bcol || 0x9c978c }), {}, sway, [["#include <common>", "#include <common>\nvarying vec2 vLu; uniform float uSnow;"], ["#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + SNOWF]]);
    m.dm = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: m.tex, alphaTest: .45, side: T.DoubleSide });
  }
  // photograph every model from 8 sides
  const CELL = tierName === "high" ? 384 : 256, atlasOf = () => new T.WebGLRenderTarget(CELL * 8, CELL * NR, { minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, generateMipmaps: true, anisotropy: 4 }), aC = atlasOf(), aN = atlasOf();
  { const s = new T.Scene(), oc = new T.OrthographicCamera(-1, 1, 1, -1, .1, 1000), cap = (map, col, leaf, nrm) => new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { map: { value: map }, col: { value: col } }, vertexShader: "varying vec2 u; varying vec3 n,c; attribute vec3 color; void main(){u=uv;n=normal;c=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: `uniform sampler2D map; uniform vec3 col; varying vec2 u; varying vec3 n,c; void main(){ vec4 t=texture2D(map,u); ${leaf ? "if(t.a<.42) discard;" : ""} gl_FragColor=${nrm ? "vec4(normalize(n)*.5+.5,1.)" : "vec4(sqrt(t.rgb*col*c),1.)"}; }` });
    const keep = R.getClearColor(new T.Color()), ka = R.getClearAlpha(); R.autoClear = false;
    for (const [rt, nrm] of [[aC, 0], [aN, 1]]) { R.setRenderTarget(rt); R.setClearColor(nrm ? new T.Color().setRGB(.5, .75, .5) : new T.Color().setRGB(.30, .42, .2), 0); R.clear();
      models.forEach((m, row) => { s.clear(); s.add(new T.Mesh(m.bark, cap(m.bt.map, m.bcol || new T.Color(.30, .29, .27), 0, nrm)), new T.Mesh(m.leaf, cap(m.tex, m.tint, 1, nrm))); oc.left = -m.r; oc.right = m.r; oc.bottom = 0; oc.top = m.h; oc.updateProjectionMatrix();
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; oc.position.set(Math.sin(a) * 300, 0, Math.cos(a) * 300); oc.lookAt(0, 0, 0); rt.viewport.set(k * CELL, row * CELL, CELL, CELL); rt.scissor.set(k * CELL, row * CELL, CELL, CELL); rt.scissorTest = true; R.setRenderTarget(rt); R.render(s, oc); } }); rt.viewport.set(0, 0, CELL * 8, CELL * NR); rt.scissorTest = false; }
    R.setRenderTarget(null); R.setClearColor(keep, ka); R.autoClear = true; }
  const M4 = new T.Matrix4(), qt = new T.Quaternion(), up = V3(0, 1, 0), farG = new T.PlaneGeometry(1, 1).translate(0, .5, 0);
  let farM; { const m = farM = patch(new T.MeshStandardMaterial({ roughness: .75, alphaTest: .5, alphaToCoverage: true, side: T.DoubleSide }), { SPEC: "float(.15)", TRANSL: ".5" },
      [["#include <common>", "#include <common>\nattribute vec3 inf; varying vec2 vA; flat varying vec2 vY; varying vec2 vLu;"], ["#include <beginnormal_vertex>", `vec3 objectNormal=vec3(0.,1.,0.);`],
      ["#include <begin_vertex>", `vec3 ip=instanceMatrix[3].xyz; float ik=length(instanceMatrix[0].xyz); vec3 cl=transpose(mat3(instanceMatrix))*(cameraPosition-ip); float an=atan(cl.x,cl.z); float id=floor(an/.7853982+.5); vec2 dr=normalize(cl.xz); vec3 rgt=vec3(dr.y,0.,-dr.x); vec3 transformed=rgt*position.x*inf.x*2.+vec3(0.,position.y*inf.y,0.);
        vA=vec2((mod(id+8.,8.)+clamp(position.x+.5,.004,.996))/8.,(inf.z+clamp(position.y,.004,.996))/${f(NR)}); vY=normalize(vec2(instanceMatrix[0].x,instanceMatrix[0].z)); vLu=vA*vec2(${f(CELL * 8)},${f(CELL * NR)});`]],
      [["#include <common>", "#include <common>\nuniform sampler2D aC,aN; uniform float uSnow; varying vec2 vA; flat varying vec2 vY; varying vec2 vLu;"], ["#include <map_fragment>", "vec4 tx=texture2D(aC,vA); tx.rgb/=max(tx.a,.03); diffuseColor*=vec4(tx.rgb*tx.rgb,tx.a);"], ["#include <alphatest_fragment>", "{ vec2 a=dFdx(vLu),b=dFdy(vLu); float ld=max(0.,.5*log2(max(dot(a,a),dot(b,b)))); diffuseColor.a*=1.+ld*.3; diffuseColor.a=(diffuseColor.a-.5)/max(fwidth(diffuseColor.a),.0001)+.5; if(diffuseColor.a<.35) discard; }"],
      ["#include <normal_fragment_begin>", "vec4 on4=texture2D(aN,vA); vec3 on=normalize(on4.rgb/max(on4.a,.03)*2.-1.); vec3 wn=vec3(on.x*vY.x-on.z*vY.y,on.y,on.x*vY.y+on.z*vY.x); vec3 normal=normalize((viewMatrix*vec4(wn,0.)).xyz); vec3 nonPerturbedNormal=normal; " + SNOWF]], { aC: { value: aC.texture }, aN: { value: aN.texture } });
  }
  await onStep(.75);

  /* ---- rocks on the shore ---- */
  let rockG, rockM; { const g = rockG = new T.IcosahedronGeometry(1, 3), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + noise(x * 1.7 + 5, z * 1.7 + y * 2) * .28 + noise(x * 4 + y * 3, z * 4) * .09; p.setXYZ(i, x * k, y * k * .62, z * k); } g.computeVertexNormals();
    rockM = patch(new T.MeshStandardMaterial({ roughness: .8, color: 0xffffff }), {}, [["#include <common>", "#include <common>\nvarying vec3 vW;"], ["#include <begin_vertex>", "#include <begin_vertex>\nvW=(instanceMatrix*vec4(position,1.)).xyz;"]], [["#include <common>", "#include <common>\nvarying vec3 vW; uniform sampler2D uNz; uniform float uSnow,uGT;"], ["#include <map_fragment>", `vec4 a=texture2D(uNz,vW.xz*.7+vW.y*.4),b=texture2D(uNz,vW.zy*2.1); diffuseColor.rgb=mix(vec3(.13,.12,.105),vec3(.36,.34,.30),a.g*.6+b.b*.5)*mix(.4,1.,smoothstep(.0,.16,vW.y-(${f(WATER)})))*(uGT>2.5?.28:1.);`], ["#include <normal_fragment_maps>", "{ vec3 q=texture2D(uNz,vW.xz*1.3+vW.y).rgb-.5; normal=normalize(normal+q*1.1); } " + SNOWF]], MAPS);
  }

  /* ---- water with real reflections ---- */
  const rRT = new T.WebGLRenderTarget(Q.refl, Q.refl, { type: T.HalfFloatType, generateMipmaps: false }), rCam = new T.PerspectiveCamera(), rM = new T.Matrix4(), wn = tex("water_n.jpg", { lin: true });
  const uWK = { value: 0 }, uWA = { value: c3() }, uWB = { value: c3() }, uSC = { value: c3() };
  const water = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, ...MAPS, uTime: U.uTime, uWind: U.uWind, rT: { value: rRT.texture }, rM: { value: rM }, wn: { value: wn }, uWK, uWA, uWB, uSC },
    vertexShader: "varying vec3 w; varying vec4 r; uniform mat4 rM; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; r=rM*p; gl_Position=projectionMatrix*viewMatrix*p; }",
    fragmentShader: `varying vec3 w; varying vec4 r; uniform sampler2D rT,wn; uniform float uTime,uWK; uniform vec2 uWind; uniform vec3 uWA,uWB,uSC; ${TURF} ${HAZE}
    void main(){ float dep=w.y-hAt(w.xz); if(dep<-.02) discard; vec3 v=cameraPosition-w; float d=length(v); v/=d;
      if(uWK>1.5){ vec2 q=w.xz*.045; float t=uTime*.012; vec2 wp=(texture2D(uNz,q*.35+t*.3).rg-.5)*.55; float a=texture2D(uNz,q*.6+wp*.5+vec2(t,t*.4)).r, b=texture2D(uNz,q*1.9+wp-vec2(t*1.3,0.)).g, e=texture2D(uNz,q*6.+wp*2.).b; float cr=abs(a*.62+b*.38-.5)*2.; float h=smoothstep(.22,.0,cr)*(.55+.6*e); h=max(h,smoothstep(.9,.0,dep)*.8); float pl=.75+.25*sin(uTime*.8+a*20.); vec3 cl=vec3(.030,.018,.016)*(.5+e*1.4)+vec3(10.,1.55,.10)*h*h*pl+vec3(1.1,.09,.0)*(1.-cr)*.55; gl_FragColor=vec4(haze(cl,-v*d),smoothstep(-.02,.06,dep)); return; }
      if(uWK>.5){ vec4 a=texture2D(uNz,w.xz*.03), b=texture2D(uNz,w.xz*.21), e=texture2D(uNz,w.xz*.9); vec3 N=normalize(vec3((b.r-.5)*.05,1.,(b.g-.5)*.05)); vec2 ru=r.xy/r.w+N.xz*.35; vec3 rf=texture2D(rT,clamp(ru,.002,.998)).rgb*.55+texture2D(rT,clamp(ru+.006,.002,.998)).rgb*.45; float F=.04+.96*pow(1.-max(dot(N,v),0.),5.); float ck=smoothstep(.022,.0,abs(texture2D(uNz,w.xz*.045+b.rg*.03).b-.5))+smoothstep(.012,.0,abs(texture2D(uNz,w.xz*.10+.3).r-.52))*.7; vec3 body=mix(vec3(.13,.24,.31),vec3(.30,.44,.52),a.g)*(.8+.4*e.r); body=mix(body,vec3(.74,.82,.90),clamp(ck,0.,1.)*.55); float sn=smoothstep(.56,.72,a.r*.7+b.g*.35)+smoothstep(.35,.0,dep); body=mix(body,vec3(.80,.86,.95),clamp(sn,0.,1.)*.9); vec3 cl=mix(body*uSC,rf,F*(1.-.85*clamp(sn,0.,1.))); vec3 H=normalize(uSn+v); cl+=uSC*pow(max(dot(N,H),0.),300.)*2.; gl_FragColor=vec4(haze(cl,-v*d),smoothstep(-.02,.02,dep)); return; }
      vec2 p=w.xz; float t=uTime; vec3 n=texture2D(wn,p*.115+uWind*t*-.012).xyz+texture2D(wn,p*.31+vec2(-uWind.y,uWind.x)*t*.018).xyz*.8+texture2D(wn,p*.9-uWind*t*.05).xyz*.45+texture2D(wn,p*.021+t*.002).xyz*.9; n=n/3.15*2.-1.; float cal=smoothstep(.35,.7,texture2D(uNz,p*.011+t*.0012).r);
      float amp=(uWK<-.5?1.9:1.)*mix(.10,.34,cal)*mix(1.,uWK<-.5?.8:.45,smoothstep(20.,130.,d)); vec3 N=normalize(vec3(n.x*amp,1.,n.y*amp));
      vec2 ru=r.xy/r.w+N.xz*vec2(.55,.95)*mix(.10,.05,smoothstep(5.,80.,d)); vec3 rf=texture2D(rT,clamp(ru,.002,.998)).rgb;
      float c=max(dot(N,v),0.); float F=.02+.98*pow(1.-c,5.); F=min(F*1.15,1.);
      vec3 body=mix(uWA,uWB,1.-exp(-dep*.85))*uSC*.42;
      vec3 L=uSn; vec3 H=normalize(L+v); float nh=max(dot(N,H),0.); float sp=pow(nh,900.)*70.+pow(nh,160.)*2.2; vec3 col=mix(body,rf,F)+uSC*vec3(.2)*sp*.55;
      float al=clamp(1.-exp(-dep*2.6),0.,1.); al=max(al,F*.9)*smoothstep(-.02,.05,dep); float fm=smoothstep(.16,.0,dep)*smoothstep(.45,.8,texture2D(uNz,p*.8+t*.02).b+.12*sin(t*1.4+p.x)); float su=0.; if(uWK<-.5){ float wv=sin(dep*5.5+t*1.1+n.x*1.5+texture2D(uNz,p*.03).r*6.); su=smoothstep(.62,1.,wv)*smoothstep(1.5,.15,dep)*(.4+.6*texture2D(uNz,p*.5+t*.01).g)+smoothstep(.13,.02,dep)*.8; float cap=smoothstep(.70,.78,texture2D(uNz,p*.05+uWind*t*-.01).r*.6+texture2D(uNz,p*.31-t*.015).g*.5)*smoothstep(3.,4.5,dep); su=max(su,cap*.35); }
      col=mix(col,uSC*vec3(.38,.41,.44)*.6,max(fm*.35,clamp(su,0.,.85))); al=max(al,su*.9);
      gl_FragColor=vec4(haze(col,-v*d),al); }` }));
  water.position.y = WATER; water.renderOrder = 8; S.add(water);

  /* ---- things on the course ---- */
  const std = (c, r = .6, m = 0, o = {}) => patch(new T.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...o }), { DYN: 1 }, [], []);
  const add = (g, m, x, y, z, sh = true) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = sh; o.receiveShadow = true; S.add(o); return o; };
  const cupG = new T.Group(); S.add(cupG); const cupM = (c, r) => patch(new T.MeshStandardMaterial({ color: c, roughness: r, side: T.BackSide }), {}, [], []);
  for (const [g, m, y] of [[new T.CylinderGeometry(CUP, CUP, .12, 40, 1, true), cupM(0xd9d9d4, .7), -.085], [new T.CylinderGeometry(CUP, CUP, .03, 40, 1, true), cupM(0x1d160c, 1), -.012], [new T.CircleGeometry(CUP, 32).rotateX(Math.PI / 2), cupM(0x15130f, 1), -.145]]) { const o = new T.Mesh(g, m); o.position.y = y; o.receiveShadow = true; cupG.add(o); }
  const flagG = new T.Group(); S.add(flagG);
  { const c = document.createElement("canvas"); c.width = 128; c.height = 512; const g = c.getContext("2d"); g.fillStyle = "#f4f4f0"; g.fillRect(0, 0, 128, 512); g.fillStyle = "#c62828"; for (let i = 0; i < 8; i += 2) g.fillRect(0, i * 64, 128, 64); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const p = new T.Mesh(new T.CylinderGeometry(.009, .011, 2.25, 12), std(0xffffff, .35, 0, { map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0 })); p.position.y = 1.0; p.castShadow = true; flagG.add(p); }
  const label = (w, h, bg, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.fillStyle = bg; g.fillRect(0, 0, w, h); draw(g, w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  const logo = A["tex/logo.png"], lw = logo.width, lh = logo.height * .70, inkLogo = (g, x, y, w, inv) => { const c = document.createElement("canvas"); c.width = w; c.height = w * lh / lw; const q = c.getContext("2d"); if (inv) q.filter = "invert(1) grayscale(1) contrast(1.6)"; q.drawImage(logo, 0, 0, lw, lh, 0, 0, w, c.height); g.globalCompositeOperation = inv ? "screen" : "multiply"; g.drawImage(c, x, y); g.globalCompositeOperation = "source-over"; };
  const flagT = label(512, 340, "#f2f2ee", (g, w, h) => { g.fillStyle = "#0f5a3c"; g.fillRect(0, h - 54, w, 54); g.fillRect(0, 0, w, 14); inkLogo(g, 76, 70, 360); });
  const flag = new T.Mesh(new T.PlaneGeometry(.62, .42, 22, 10).translate(.31, 0, 0), patch(new T.MeshStandardMaterial({ map: flagT, emissiveMap: flagT, emissive: 0xffffff, emissiveIntensity: 0, side: T.DoubleSide, roughness: .8 }), { DYN: 1, TRANSL: ".5" }, [["#include <common>", "#include <common>\nuniform float uTime;"], ["#include <beginnormal_vertex>", "float fq=position.x/.62; float fa=cos(position.x*11.-uTime*7.5+position.y*2.)*.9*fq; vec3 objectNormal=normalize(vec3(-fa,0.,1.));"], ["#include <begin_vertex>", "vec3 transformed=position; transformed.z+=sin(position.x*11.-uTime*7.5+position.y*2.)*.075*fq+sin(position.x*5.-uTime*4.1)*.05*fq; transformed.y-=fq*fq*.05;"]], []));
  flag.position.set(.01, 1.9, 0); flag.castShadow = true; flagG.add(flag);
  const teeM = [-1, 1].map(k => { const m = add(new T.SphereGeometry(.05, 24, 16), std(0xd8ff3e, .35, 0, { emissive: 0xd8ff3e, emissiveIntensity: 0 }), k * 2.3, 0, -.5); m.scale.y = .85; return m; });
  const boards = [["INDIA GOLF CARNIVAL", "#0B1F17"], ["", "#f4f4f0"], ["ISLWORLD.IN", "#0B1F17"], ["", "#f4f4f0"], ["INDIA GOLF CARNIVAL", "#0B1F17"]].map(([t, bg]) => { const tx = label(1024, 230, bg, (g, w, h) => { if (t) { g.fillStyle = "#fff"; g.font = "700 92px Figtree,Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, w / 2, h / 2 + 6, w * .88); } else inkLogo(g, w / 2 - 165, 30, 330); }); return add(new T.BoxGeometry(6.6, 1.05, .1), [0, 0, 0, 0, 1, 0].map(k => k ? std(0xffffff, .55, 0, { map: tx }) : std(0xe8e8e4, .6)), 0, 0, 0); });
  const signG = new T.Group(); S.add(signG); const signC = document.createElement("canvas"), signT = new T.CanvasTexture(signC); signC.width = 768; signC.height = 512; signT.colorSpace = T.SRGBColorSpace; signT.anisotropy = 8;
  { const post = std(0x3a2a1c, .7); for (const k of [-1, 1]) { const p = new T.Mesh(new T.BoxGeometry(.09, 1.25, .09), post); p.position.set(k * .52, .62, 0); p.castShadow = true; signG.add(p); } const p = new T.Mesh(new T.BoxGeometry(1.12, .74, .05), [0, 0, 0, 0, 1, 0].map(k => k ? std(0xffffff, .5, 0, { map: signT }) : post)); p.position.y = .92; p.castShadow = true; signG.add(p); }
  const drawSign = H => { const c = signC.getContext("2d"), w = 768; c.fillStyle = "#0B1F17"; c.fillRect(0, 0, w, 512); inkLogo(c, 254, 34, 260, true); c.fillStyle = "#fff"; c.textAlign = "center"; c.font = "800 118px Unbounded,Figtree,Arial"; c.fillText("HOLE " + H.n, w / 2, 318, w * .9); c.fillStyle = "#D8FF3E"; c.font = "700 64px Figtree,Arial"; c.fillText(Math.round(H.D) + " M", w / 2, 428); signT.needsUpdate = true; };
  const hoop = new T.Mesh(new T.TorusGeometry(3.2, .10, 14, 80), patch(new T.MeshStandardMaterial({ color: 0x223300, emissive: 0xd8ff3e, emissiveIntensity: 5, roughness: .4 }), {}, [], [])); hoop.visible = false; S.add(hoop);
  await onStep(.82);

  /* ---- golfer ---- */
  const gl = await new T.GLTFLoader().parseAsync(A["a/golfer.b64.js"], ""), man = new T.Group(), body = gl.scene; man.add(body); S.add(man);
  const skinTex = (n, lin) => tex(n, { lin, flip: false }), GO = {};
  const bodyM = patch(new T.MeshStandardMaterial({ map: skinTex("golfer.jpg"), normalMap: skinTex("golfer_n.jpg", true), roughness: .78 }), { DYN: 1, TRANSL: ".08" }, [], []);
  const capT = label(1024, 512, "#f1f1ec", (g, w, h) => { g.strokeStyle = "rgba(0,0,0,.10)"; g.lineWidth = 2; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(i * w / 6 + w / 12, 0); g.lineTo(i * w / 6 + w / 12, h); g.stroke(); } g.save(); g.translate(w * .75, h * .70); inkLogo(g, -62, -34, 124); g.restore(); }); capT.flipY = true;
  body.traverse(o => { if (!o.isMesh) return; o.frustumCulled = false; o.receiveShadow = true; o.layers.enable(2); const n = o.material.name; o.material = n === "golfer" ? bodyM : n === "glasses" ? std(0x06080a, .08, .35) : n === "cap" ? std(0xffffff, .85, 0, { map: capT, side: T.DoubleSide }) : n === "club_grip" ? std(0x111113, .8) : n === "club_shaft" ? std(0xb9bcc0, .24, 1) : std(0xaeb2b6, .3, 1); });
  GO.iron = []; GO.putter = []; body.traverse(o => { let p = o; while (p) { if (p.name === "Iron" && o.isMesh) GO.iron.push(o); if (p.name === "Putter" && o.isMesh) GO.putter.push(o); p = p.parent; } });
  const mixer = new T.AnimationMixer(body), act = {}; for (const c of gl.animations) for (const k of ["", "2"]) { const cc = k ? c.clone() : c, a = mixer.clipAction(cc); a.setLoop(T.LoopOnce); a.clampWhenFinished = true; a.timeScale = 0; a.play(); a.setEffectiveWeight(0); act[c.name + k] = a; }

  /* ---- ball, tee peg, trail and aiming marks ---- */
  const dimp = label(1024, 512, "#808080", (g, w, h) => { const N = 332; for (let i = 0; i < N; i++) { const y = 1 - 2 * (i + .5) / N, a = i * 2.39996, u = ((a / 6.28318) % 1) * w, v = Math.acos(y) / Math.PI * h, rr = 15, sx = 1 / Math.max(.2, Math.sqrt(1 - y * y)); for (const o of [-w, 0, w]) { g.save(); g.translate(u + o, v); g.scale(sx, 1); const q = g.createRadialGradient(0, 0, 2, 0, 0, rr); q.addColorStop(0, "#3a3a3a"); q.addColorStop(.8, "#6a6a6a"); q.addColorStop(1, "#808080"); g.fillStyle = q; g.beginPath(); g.arc(0, 0, rr, 0, 7); g.fill(); g.restore(); } } }); dimp.colorSpace = T.NoColorSpace;
  const ball = new T.Mesh(new T.SphereGeometry(BALL, 40, 28), std(0xf7f7f4, .28, 0, { emissive: 0xffffff, emissiveIntensity: 0, bumpMap: dimp, bumpScale: 1.2 })); ball.receiveShadow = true; ball.layers.enable(2); S.add(ball);
  const peg = new T.Mesh(new T.CylinderGeometry(.006, .003, .03, 10), std(0xe9d9b0, .5)); S.add(peg);
  const ribbon = (n, col, wd, blend) => { const g = new T.BufferGeometry(), p = new Float32Array(n * 6), q = new Float32Array(n * 6), s = new Float32Array(n * 2), a = new Float32Array(n * 2), id = []; for (let i = 0; i < n; i++) { s[i * 2] = -1; s[i * 2 + 1] = 1; if (i < n - 1) id.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); } for (const [k, v, z] of [["position", p, 3], ["nx", q, 3], ["sd", s, 1], ["al", a, 1]]) g.setAttribute(k, new T.BufferAttribute(v, z)); g.setIndex(id);
    const m = new T.Mesh(g, new T.ShaderMaterial({ side: T.DoubleSide, transparent: true, depthWrite: false, blending: blend ? T.AdditiveBlending : T.NormalBlending, uniforms: { c: { value: new T.Color(...col) }, w: { value: wd }, res: { value: new T.Vector2(1, 1) } }, vertexShader: "attribute vec3 nx; attribute float sd,al; uniform float w; uniform vec2 res; varying float v,a; void main(){ v=sd; a=al; vec4 p=projectionMatrix*viewMatrix*vec4(position,1.),q=projectionMatrix*viewMatrix*vec4(nx,1.); vec2 d=(q.xy/max(q.w,.01)-p.xy/max(p.w,.01))*res; d=length(d)>1e-5?normalize(d):vec2(1.,0.); p.xy+=vec2(-d.y,d.x)/res*w*sd*p.w; gl_Position=p; }", fragmentShader: "uniform vec3 c; varying float v,a; void main(){ float e=1.-v*v; gl_FragColor=vec4(c,a*pow(e,.8)); }" })); m.frustumCulled = false; m.renderOrder = 12; m.layers.set(1); S.add(m);
    m.set = (pts, al) => { const k = Math.min(n, pts.length); for (let i = 0; i < k; i++) { const A_ = pts[i], B = i < k - 1 ? pts[i + 1] : [2 * A_[0] - pts[Math.max(0, i - 1)][0], 2 * A_[1] - pts[Math.max(0, i - 1)][1], 2 * A_[2] - pts[Math.max(0, i - 1)][2]]; for (const e of [0, 3]) { p.set(A_, i * 6 + e); q.set(B, i * 6 + e); } a[i * 2] = a[i * 2 + 1] = al(i / Math.max(1, k - 1)); } g.setDrawRange(0, Math.max(0, k - 1) * 6); for (const x of ["position", "nx", "al"]) g.attributes[x].needsUpdate = true; m.visible = k > 1; }; m.visible = false; return m; };
  const trail = ribbon(420, [5.5, 4.2, 1.1], 3.2, false), aimLine = ribbon(90, [3.4, 3.4, 3.2], 2.2, false), swoosh = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, vertexShader: "attribute float al; varying float a; void main(){a=al;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}", fragmentShader: "varying float a; void main(){gl_FragColor=vec4(vec3(2.3,2.4,2.5),a);}" })); swoosh.frustumCulled = false; swoosh.layers.set(1); swoosh.visible = false; S.add(swoosh);
  const ring = new T.Mesh(new T.RingGeometry(.82, 1, 72, 1), new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, side: T.DoubleSide, uniforms: { t: U.uTime }, vertexShader: "varying vec2 p; void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "varying vec2 p; uniform float t; void main(){ gl_FragColor=vec4(vec3(5.,4.,1.2),.85); }" })); ring.visible = false; ring.renderOrder = 13; ring.layers.set(1); S.add(ring);

  const target = ribbon(98, [2.6, 3.4, .5], 2.6, false);

  /* ---- a new hole: the numbers are worked out in small steps while the last hole is being played, then swapped in ---- */
  async function prep(H, rest = async () => {}) {
    const K = LOOK[H.world], { height, normal, greenD, bunkD, teeD, fairD, dry, bed, PIN } = H, hd = new Float32Array(HN * HN), md = new Uint8Array(MN * MN * 4), enc = d => Math.max(0, Math.min(255, Math.round((d / 16 + .5) * 255)));
    for (let j = 0; j < HN; j++) { for (let i = 0; i < HN; i++) { const x = DOM.x0 + (i + .5) / HN * DOM.s, z = DOM.z0 + (j + .5) / HN * DOM.s, t = teeD(x, z), w = fairD(x, z), k = (j * MN + i) * 4; hd[j * HN + i] = bed(x, z); md[k] = enc(greenD(x, z)); md[k + 1] = enc(t < 1 ? 8 : bunkD(x, z)); md[k + 2] = enc(t < 6 ? Math.min(w, t) : w); md[k + 3] = 255; } if (j % 4 === 3) await rest(j / HN * .5); }
    /* trees */
    const TR = K.trees, r = rnd(H.seed + 77), trees = [], cell = new Map(), pz = PIN.z, open = TR.open || 0, wet = TR.dry || 3.5, cor = H.W.corridor;
    const isl = H.world === "island", clear = (x, z) => greenD(x, z) > (H.sea ? 6 : 13) && bunkD(x, z) > (H.world === "island" ? -6 : 4) && teeD(x, z) > (isl ? 3 : 9) && dry(x, z) > wet && !(Math.abs(x - H.line(z)) < cor && z > pz && z < 30) && !(Math.abs(x) < (isl ? 9 : 15) && z > -8 && z < 34) && !(Math.abs(x - PIN.x) < 26 && z < pz + 40 && z > pz - (isl ? 4 : H.sea ? 12 : 25)) && (H.world === "autumn" || isl || fairD(x, z) > 7);
    const dens = (x, z) => Math.max(open, ss(cor + 5, cor + 42, Math.abs(x - H.line(z))) + ss(pz - 27, pz - 44, z) + ss(14, 26, z)), size = k => TR.size?.[k] ?? (k === 3 ? .34 : k === 4 ? .12 : .205);
    for (let n = 0; n < 5200 && trees.length < TR.n; n++) { if (n % 200 === 199) await rest(.5); const x = DOM.x0 + 4 + r() * (DOM.s - 8), z = DOM.z0 + 4 + r() * (DOM.s - 8); if (!clear(x, z)) continue; const forest = dens(x, z); if (r() > (open ? 0 : .22) + forest) continue; if (H.world === "canyon" && H.normal(x, z)[1] < .9) continue;
      let ok = true; const gx = Math.floor(x / 6), gz = Math.floor(z / 6), min = forest > .8 ? 4.6 : 7.5; for (let i = -1; i < 2 && ok; i++) for (let j = -1; j < 2; j++) { for (const t of cell.get((gx + i) + "," + (gz + j)) || []) if (Math.hypot(t.x - x, t.z - z) < min) { ok = false; break; } } if (!ok) continue;
      const k = TR.pick(r(), noise(x * .02 + 40 + H.seed % 50, z * .02) > .18), t = { x, z, k, s: size(k) * (.78 + r() * .5), a: r() * 6.283, c: .82 + r() * .36, w: r() }; trees.push(t); const c = gx + "," + gz; cell.has(c) ? cell.get(c).push(t) : cell.set(c, [t]); }
    if (TR.bushes) { let b = 0; for (let n = 0; n < 5200 && b < 420; n++) { if (n % 200 === 199) await rest(.55); const x = DOM.x0 + 4 + r() * (DOM.s - 8), z = DOM.z0 + 4 + r() * (DOM.s - 8); if (!clear(x, z)) continue; const F = dens(x, z); if (F < .12 || r() > .30 + .25 * noise(x * .06, z * .06)) continue; b++; trees.push({ x, z, k: 4, s: .045 + r() * r() * .075, a: r() * 6.283, c: .62 + r() * .4, w: r(), low: 1 }); } }
    for (const t of trees) { t.y = bed(t.x, t.z) - (t.k === 5 || t.k === 6 ? .1 : .25); const slim = t.k > 4, rad = t.k === 4 ? (t.low ? 1 : 2) : t.k === 3 ? 4 : slim ? 1.4 : 6, i0 = Math.floor((t.x - DOM.x0 - rad) / DOM.s * MN), j0 = Math.floor((t.z - DOM.z0 - rad) / DOM.s * MN), w = Math.ceil(rad * 2 / DOM.s * MN); for (let j = Math.max(0, j0); j < Math.min(MN, j0 + w); j++) for (let i = Math.max(0, i0); i < Math.min(MN, i0 + w); i++) { const d = Math.hypot(DOM.x0 + i / MN * DOM.s - t.x, DOM.z0 + j / MN * DOM.s - t.z) / rad; if (d < 1) { const k = (j * MN + i) * 4 + 3; md[k] = Math.max(50, md[k] * (1 - (slim ? .2 : .46) * (1 - d * d))); } } }
    await rest(.6);
    /* ground mesh: fine where the ball is played */
    const start = H.onTee ? [0, 9, fine] : [H.start.z, 12, fine], X = lines(DOM.x0, DOM.x0 + DOM.s, [[H.gx, 24, fine], [0, 7, fine], [H.start.x, 9, fine]]), Z = lines(DOM.z0, DOM.z0 + DOM.s, [[H.gz, 23, fine], start, [pz * .53, Math.abs(pz) * .28, 1.3]]);
    const nv = X.length * Z.length, p = new Float32Array(nv * 3), nn = new Float32Array(nv * 3), id = new Uint32Array((X.length - 1) * (Z.length - 1) * 6); { let k = 0, q = 0; const o = [0, 0, 0]; for (let j = 0; j < Z.length; j++) { for (const x of X) { const z = Z[j], e = .15, a = bed(x - e, z) - bed(x + e, z), c = bed(x, z - e) - bed(x, z + e), l = Math.hypot(a, 2 * e, c); p[k] = x; p[k + 1] = bed(x, z); p[k + 2] = z; nn[k] = a / l; nn[k + 1] = 2 * e / l; nn[k + 2] = c / l; k += 3; } if (j % 3 === 2) await rest(.6 + .25 * j / Z.length); } for (let j = 0; j < Z.length - 1; j++) for (let i = 0; i < X.length - 1; i++) { const a = j * X.length + i, b = a + X.length; id[q++] = a; id[q++] = b; id[q++] = a + 1; id[q++] = b; id[q++] = b + 1; id[q++] = a + 1; } }
    /* land beyond the course */
    const cl = (v, a, b) => Math.min(b, Math.max(a, v)), far = (x, z) => { const ex = cl(x, DOM.x0 + 3, DOM.x0 + DOM.s - 3), ez = cl(z, DOM.z0 + 3, DOM.z0 + DOM.s - 3), o = Math.hypot(x - ex, z - ez), e = bed(ex, ez); if (o < 1) return e - 5; const d = Math.hypot(x, z + 88), f = ss(260, 2300, d), nz = noise(x * .0042, z * .0042) * .6 + noise(x * .011, z * .011) * .28 + noise(x * .03, z * .03) * .12; let y; const lo = K.low ? .25 : 1;
      if (H.world === "canyon") { const q = (noise(x * .0036 + 9, z * .0036) * .7 + noise(x * .012, z * .012) * .3) * .5 + .5; y = 6 + (ss(.44, .50, q) * 38 + ss(.55, .60, q) * 52 + ss(.68, .72, q) * 60) * ss(150, 700, d) * (1 + f) + nz * 5; }
      else y = (12 + ss(118, 420, d) * 14) * lo + nz * (14 + 330 * f * K.hills) + (f * 175 - 34 * ss(0, .4, 1 - Math.abs(noise(x * .0021 + 3, z * .0021))) * f) * K.hills;
      if (K.lava) { const c = Math.hypot(x - 330, z + 1500); y = y * .7 + Math.pow(Math.max(0, 1 - c / 640), 1.5) * 560 - 190 * ss(90, 20, c); }
      if (H.sea) { const isle = H.world === "island" ? 1 : ss(-1, 3, -e); y = mix(y, -14 + 150 * ss(.30, .85, noise(x * .0016 + H.seed % 31, z * .0016)) * ss(600, 1300, d) * (1 + nz), isle); }
      return mix(e - 1.2, y, ss(4, 230, o)); };
    const hp = new Float32Array(hG.attributes.position.count * 3), uvh = hG.attributes.uv; for (let i = 0; i < uvh.count; i++) { const a = uvh.getX(i) * Math.PI * 2, d = 118 + Math.pow(1 - uvh.getY(i), 1.7) * 3100, x = Math.cos(a) * d, z = -88 + Math.sin(a) * d; hp[i * 3] = x; hp[i * 3 + 1] = far(x, z); hp[i * 3 + 2] = z; if (i % 150 === 149) await rest(.9); }
    for (let i = 0; i < TR.out; i++) { const a = r() * 6.283, d = 126 + Math.pow(r(), 1.6) * 230, x = Math.cos(a) * d, z = -88 + Math.sin(a) * d, k = TR.outK[Math.floor(r() * TR.outK.length)]; if (Math.max(Math.abs(x) - 126, -214 - z, z - 38) < 0) continue; const s = TR.size?.[k] ?? (k === 3 ? .36 : .23), y = far(x, z); if (y < WATER + 1) continue; trees.push({ x, z, k, s: s * (.8 + r() * .5), a: r() * 6.28, c: .75 + r() * .35, w: r(), out: 1, y: y - .8 }); if (i % 40 === 0) await rest(.95); }
    /* stones along the water, or scattered on open ground */
    const L = [], q = rnd(H.seed + 5), wild = H.world === "canyon" || K.lava; for (let n = 0; n < 5000 && L.length < 150; n++) { if (n % 250 === 249) await rest(.97); const x = -100 + q() * 200, z = -200 + q() * 225; if (greenD(x, z) < 4 || teeD(x, z) < 3 || bunkD(x, z) < 1 && H.world !== "island" || fairD(x, z) < 1) continue; const h = bed(x, z); if (wild ? n % 9 === 0 && h > WATER + .1 && dry(x, z) > .5 : h > WATER - .25 && h < WATER + .35 && noise(x * .09, z * .09) > .02) L.push([x, h - .05, z, .16 + q() * q() * (wild ? 1.1 : .75), q() * 6.28]); }
    /* who stands close enough to draw as a full model */
    const key = [[0, 4, 1], [0, -8, 1.1], [PIN.x, pz, .9], [PIN.x + 15, pz + 22, 1.2], [PIN.x - 15, pz + 22, 1.2], [H.start.x, H.start.z, 1]]; for (const t of trees) t.d = Math.min(...key.map(([x, z, w]) => Math.hypot(t.x - x, t.z - z) * w)) + (t.low ? 14 : 0) + (t.out ? 200 : 0); trees.sort((a, b) => a.d - b.d);
    setTrees(H, trees.filter(t => !t.out && !(t.k === 4 && t.s < .06)).map(t => { const m = models[t.k], h = m.h * t.s; return { x: t.x, z: t.z, y: t.y, h, r: Math.max(t.k === 6 ? .3 : .25, t.k === 5 ? 2.6 : t.k === 6 ? .75 : t.k === 7 ? .3 : m.r * t.s * .82), tr: t.k === 4 ? .05 : t.k === 6 ? .3 : t.k === 5 ? .18 : .28, lo: h * (t.k === 5 ? .72 : t.k === 4 ? .02 : t.k === 3 ? .12 : .30), cone: t.k === 3 }; }));
    await getSky(K.sky); return { H, K, hd, md, p, nn, id, hp, trees, rocks: L };
  }
  const world0 = {}, world = world0; let treeG = null, cur = null; const LD = V3(0, 1, 0), lb = V3(0, 0, 0);
  function show(D) {
    const { H, K } = cur = D, { PIN, bed } = H, a3 = (u, a) => u.value.setRGB(...a);
    hT.image.data = D.hd; hT.needsUpdate = true; mT.image.data = D.md; mT.needsUpdate = true;
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(D.p, 3)); g.setAttribute("normal", new T.BufferAttribute(D.nn, 3)); g.setIndex(new T.BufferAttribute(D.id, 1)); g.boundingSphere = new T.Sphere(V3(0, 0, -88), 260); ground.geometry.dispose(); ground.geometry = g;
    hG.attributes.position.array.set(D.hp); hG.attributes.position.needsUpdate = true; hG.computeVertexNormals();
    /* colours and light */
    SUN.set(...K.sun).normalize(); LD.set(...(K.lit || K.sun)).normalize(); sun.color.setRGB(...K.light); a3(U.uHz0, K.hz0); a3(U.uHz1, K.hz1); U.uHzd.value = K.haze; U.uPin.value.set(PIN.x, PIN.z); U.uGT.value = K.ground; a3(U.uTurf, K.turf); a3(U.uRgh, K.rough); U.uBl.value.set(...K.blades); a3(U.uRock, K.rock); a3(U.uShore, K.shore); a3(U.uLit, K.litter); U.uSnow.value = K.snow || 0; U.uGlow.value = K.lava ? 1 : 0; a3(U.uHA, K.hillA); a3(U.uHB, K.hillB);
    SK.sky.value = skyT[K.sky]; a3(SK.uST, K.tint); a3(SK.uSG, K.bounce); a3(SK.uDisc, K.disc); SK.uDS.value = K.moon || 1; SK.uStar.value = K.stars || 0; SK.uTurn.value = K.turn || 0; fin.uniforms.ex.value = K.exposure || 1.02;
    const e = pm.fromScene(es, .02, .1, 50); S.environment = e.texture; envRT?.dispose(); envRT = e;
    uWK.value = H.sea ? -1 : K.water; a3(uWA, K.shallow); a3(uWB, K.deep); a3(uSC, K.light.map(v => v * .27)); water.visible = H.hasWater; world.wet = H.hasWater;
    if (H.sea) { water.scale.set(6400, 1, 6400); water.position.set(0, WATER, -88); } else if (H.lakes.length) { const b = [1e3, -1e3, 1e3, -1e3]; for (const l of H.lakes) { const m = Math.max(l[2], l[3]) * 1.25 + 4, mz = (Math.abs(l[4]) > .12 ? l[3] * 1.3 + l[2] * Math.abs(Math.sin(l[4])) * 1.2 : l[3] * 1.4) + 5; b[0] = Math.min(b[0], l[0] - m); b[1] = Math.max(b[1], l[0] + m); b[2] = Math.min(b[2], l[1] - mz); b[3] = Math.max(b[3], l[1] + mz); } b[0] = Math.max(-127, b[0]); b[1] = Math.min(127, b[1]); water.scale.set(b[1] - b[0], 1, b[3] - b[2]); water.position.set((b[0] + b[1]) / 2, WATER, (b[2] + b[3]) / 2); }
    /* sun shadow covers the part of the course that is played */
    { const c = sun.shadow.camera, end = PIN.z - 34; sun.target.position.set(PIN.x / 2, 0, end / 2); sun.position.copy(LD).multiplyScalar(260).add(sun.target.position); sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); c.position.copy(sun.position); c.lookAt(sun.target.position); c.updateMatrixWorld(); const b = [1e3, -1e3, 1e3, -1e3]; for (const x of [-62, 62]) for (const z of [16, end]) for (const y of [-2, 12]) { lb.set(x, y, z).applyMatrix4(c.matrixWorldInverse); b[0] = Math.min(b[0], lb.x); b[1] = Math.max(b[1], lb.x); b[2] = Math.min(b[2], lb.y); b[3] = Math.max(b[3], lb.y); } Object.assign(c, { left: b[0], right: b[1], bottom: b[2], top: b[3], near: 10, far: 560 }); c.updateProjectionMatrix(); }
    /* trees and stones */
    if (treeG) { S.remove(treeG); treeG.traverse(o => { if (o.isInstancedMesh) { if (o.geometry.userData.own) o.geometry.dispose(); o.dispose(); } }); } treeG = new T.Group(); S.add(treeG); const col = new T.Color(), put = t => M4.compose(lb.set(t.x, t.y, t.z), qt.setFromAxisAngle(up, t.a), v0.set(t.s, t.s, t.s)), tint = t => { const c = K.trees.col(t); return col.setRGB(c[0] * t.c, c[1] * t.c, c[2] * t.c); };
    const near = D.trees.slice(0, Q.mesh), rest = D.trees.slice(Q.mesh); models.forEach((m, k) => { const L = near.filter(t => t.k === k); if (!L.length) return; for (const [g, mt, leaf] of [[m.bark, m.bm, 0], [m.leaf, m.lm, 1]]) { if (leaf && k > 5) continue; const I = new T.InstancedMesh(g, mt, L.length); L.forEach((t, i) => { I.setMatrixAt(i, put(t)); I.setColorAt(i, leaf || k > 5 ? tint(t) : col.setRGB(1, 1, 1)); }); I.castShadow = I.receiveShadow = true; if (leaf) I.customDepthMaterial = m.dm; I.frustumCulled = false; treeG.add(I); } });
    if (rest.length) { const N = rest.length, inf = new Float32Array(N * 3), fg = farG.clone(); fg.userData.own = 1; const I = new T.InstancedMesh(fg, farM, N); rest.forEach((t, i) => { I.setMatrixAt(i, put(t)); I.setColorAt(i, tint(t)); inf[i * 3] = models[t.k].r; inf[i * 3 + 1] = models[t.k].h; inf[i * 3 + 2] = t.k; }); fg.setAttribute("inf", new T.InstancedBufferAttribute(inf, 3)); I.frustumCulled = false; I.receiveShadow = true; treeG.add(I); }
    if (D.rocks.length) { const I = new T.InstancedMesh(rockG, rockM, D.rocks.length); D.rocks.forEach((t, i) => I.setMatrixAt(i, M4.compose(lb.set(t[0], t[1], t[2]), qt.setFromAxisAngle(up, t[4]), v0.set(t[3] * 1.2, t[3], t[3])))); I.castShadow = I.receiveShadow = true; I.frustumCulled = false; treeG.add(I); }
    /* flag, signs, boards */
    const py = bed(PIN.x, PIN.z); cupG.position.set(PIN.x, py, PIN.z); flagG.position.copy(cupG.position); const nite = K.night ? 1 : 0; for (const o of flagG.children) o.material.emissiveIntensity = nite * (o === flag ? .9 : 1.6); teeM.forEach((m, i) => { m.position.y = bed(i ? 2.3 : -2.3, -.5) + .035; m.material.emissiveIntensity = nite * 1.5; });
    boards.forEach((m, i) => { const a = (i - 2) * .17, x = PIN.x + Math.sin(a) * 47, z = PIN.z + 17 - Math.cos(a) * 49, y = Math.min(bed(x - 3, z), bed(x + 3, z), bed(x, z)); m.visible = y > WATER + .3 && !H.sea; m.position.set(x, y + .72, z); m.rotation.y = -a; });
    signG.position.set(-3.9, bed(-3.9, -3.2), -3.2); signG.rotation.y = .38; drawSign(H); ball.material.color.setHex(K.ball); ball.material.emissive.setHex(nite ? 0xe6ff70 : 0xffffff);
    if (H.target) { const a = []; for (let i = 0; i <= 96; i++) { const t = i / 96 * 6.28318, x = PIN.x + Math.cos(t) * H.target, z = PIN.z + Math.sin(t) * H.target; a.push([x, Math.max(WATER, H.height(x, z)) + .05, z]); } target.set(a, () => .9); } else target.visible = false;
    hoop.visible = false; R.shadowMap.needsUpdate = true;
  }
  const v0 = V3(0, 0, 0);

  /* ---- small sharp shadow for golfer and ball ---- */
  const gRT = new T.WebGLRenderTarget(1024, 1024, { depthTexture: new T.DepthTexture(1024, 1024, T.UnsignedIntType), minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false }), gCam = new T.OrthographicCamera(-2, 2, 2, -2, 1, 60), depM = patch(new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide }), {}, [], []); gCam.layers.set(2); U.uGS.value = gRT.depthTexture;
  const bias = new T.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1), tmpM = new T.Matrix4();
  function golferShadow(c, size) { gCam.left = gCam.bottom = -size; gCam.right = gCam.top = size; gCam.position.copy(c).addScaledVector(LD, 25); gCam.lookAt(c); gCam.updateProjectionMatrix(); gCam.updateMatrixWorld(); U.uGO.value = .0006 + size * .0002;
    const env = S.environment, fg = S.fog; S.overrideMaterial = depM; const v = sky.visible; sky.visible = false; R.setRenderTarget(gRT); R.clear(); R.render(S, gCam); R.setRenderTarget(null); S.overrideMaterial = null; sky.visible = v;
    U.uGM.value.multiplyMatrices(bias, gCam.projectionMatrix).multiply(gCam.matrixWorldInverse).multiply(tmpM.copy(sun.shadow.matrix).invert()); }

  /* ---- final picture: glow, lens, colour ---- */
  const fsT = new T.BufferGeometry(); fsT.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); const fsS = new T.Scene(), fsC = new T.Camera(), fsM = new T.Mesh(fsT); fsM.frustumCulled = false; fsS.add(fsM);
  const pass = (fs, u) => new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: u, vertexShader: "varying vec2 v; void main(){v=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}", fragmentShader: "varying vec2 v;" + fs });
  let main, bl = []; const dn = pass("uniform sampler2D t; uniform vec2 px; uniform float th; vec3 s(vec2 o){vec3 c=min(texture2D(t,v+o*px).rgb,vec3(40.)); if(th>0.){float l=max(c.r,max(c.g,c.b)); c*=smoothstep(th,th*2.6,l);} return c;} void main(){ vec3 c=s(vec2(0.))*.25+(s(vec2(1.,1.))+s(vec2(-1.,1.))+s(vec2(1.,-1.))+s(vec2(-1.,-1.)))*.125+(s(vec2(2.,0.))+s(vec2(-2.,0.))+s(vec2(0.,2.))+s(vec2(0.,-2.)))*.0625; gl_FragColor=vec4(c,1.); }", { t: { value: null }, px: { value: new T.Vector2() }, th: { value: 0 } }),
    upm = pass("uniform sampler2D t; uniform vec2 px; void main(){ vec3 c=vec3(0.); for(int i=-1;i<2;i++)for(int j=-1;j<2;j++){ float w=(i==0?2.:1.)*(j==0?2.:1.); c+=texture2D(t,v+vec2(float(i),float(j))*px).rgb*w; } gl_FragColor=vec4(c/16.,1.); }", { t: { value: null }, px: { value: new T.Vector2() } }); upm.blending = T.AdditiveBlending; upm.transparent = true;
  const fin = pass(`uniform sampler2D t,b; uniform vec2 px; uniform float ex,time,fade,sharp; uniform vec3 sunP;
    vec3 aces(vec3 x){ x*=.6; mat3 a=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777),o=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x=a*x; x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081); return clamp(o*x,0.,1.); }
    vec3 tm(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))); } vec3 it(vec3 c){ return c/max(1.-max(c.r,max(c.g,c.b)),1e-3); }
    void main(){ vec3 c=tm(texture2D(t,v).rgb); vec3 n=tm(texture2D(t,v+vec2(px.x,0.)).rgb)+tm(texture2D(t,v-vec2(px.x,0.)).rgb)+tm(texture2D(t,v+vec2(0.,px.y)).rgb)+tm(texture2D(t,v-vec2(0.,px.y)).rgb); c=max(c+(c-n*.25)*sharp,0.); c=it(min(c,vec3(.985)));
      vec3 gl=texture2D(b,v).rgb; c+=gl*.05; if(sunP.z>0.){ vec2 d=v-sunP.xy; d.x*=px.y/px.x; vec2 g=vec2(.5)-sunP.xy; float s=0.; vec3 fl=vec3(0.); for(int i=1;i<5;i++){ vec2 q=sunP.xy+g*(.55*float(i)); vec2 e=v-q; e.x*=px.y/px.x; float r=.018+.016*float(i); fl+=vec3(.9,.7,.35)*smoothstep(r,r*.7,length(e))*.03; } c+=fl*sunP.z; c+=vec3(1.,.82,.5)*exp(-length(d)*3.2)*.30*sunP.z; }
      c*=ex; vec2 q=v-.5; c*=1.-dot(q,q)*.55; c=aces(c); c=pow(c,vec3(1./2.2)); float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.10); c=mix(c,c*c*(3.-2.*c),.22); c=mix(c,c*vec3(1.03,1.,.95),smoothstep(.3,.9,l)); c+=(fract(sin(dot(gl_FragCoord.xy+time,vec2(12.9898,78.233)))*43758.5453)-.5)*.014; gl_FragColor=vec4(c*fade,1.); }`, { t: { value: null }, b: { value: null }, px: { value: new T.Vector2() }, ex: { value: 1.02 }, time: { value: 0 }, fade: { value: 1 }, sharp: { value: .32 }, sunP: { value: V3(0, 0, 0) } });
  const draw = (m, rt) => { fsM.material = m; R.setRenderTarget(rt); R.render(fsS, fsC); };
  let W = 2, H = 2, scale = 1;
  function resize() { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; const pr = Math.min(devicePixelRatio || 1, Q.pr) * scale; R.setPixelRatio(pr); R.setSize(w, h, false); W = Math.round(w * pr); H = Math.round(h * pr); main?.dispose(); main = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, samples: Q.msaa }); bl.forEach(b => b.dispose()); bl = []; let a = W, b = H; for (let i = 0; i < 6; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); bl.push(new T.WebGLRenderTarget(a, b, { type: T.HalfFloatType })); } cam.aspect = w / h; cam.updateProjectionMatrix(); fin.uniforms.px.value.set(1 / W, 1 / H); for (const x of [trail, aimLine, target]) x.material.uniforms.res.value.set(W / 2 / pr, H / 2 / pr); }
  resize();

  const vec = V3(0, 0, 0), v2 = V3(0, 0, 0), plane = new T.Plane(), clip = new T.Vector4(), qv = new T.Vector4(); let fr = 0;
  function reflect() { // mirror the camera in the lake
    cam.updateMatrixWorld(); vec.setFromMatrixPosition(cam.matrixWorld); if (vec.y < WATER + .02) return; rCam.position.set(vec.x, 2 * WATER - vec.y, vec.z); cam.getWorldDirection(v2); v2.y *= -1; rCam.up.set(0, 1, 0); rCam.up.set(0, 1, 0).applyQuaternion(cam.quaternion); rCam.up.y *= -1; rCam.up.negate(); rCam.lookAt(v2.add(rCam.position)); rCam.near = cam.near; rCam.far = cam.far; rCam.projectionMatrix.copy(cam.projectionMatrix); rCam.updateMatrixWorld(); rCam.matrixWorldInverse.copy(rCam.matrixWorld).invert();
    rM.copy(bias).multiply(rCam.projectionMatrix).multiply(rCam.matrixWorldInverse);
    plane.set(up, -WATER + .03).applyMatrix4(rCam.matrixWorldInverse); clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant); const P = rCam.projectionMatrix, e = P.elements; qv.x = (Math.sign(clip.x) + e[8]) / e[0]; qv.y = (Math.sign(clip.y) + e[9]) / e[5]; qv.z = -1; qv.w = (1 + e[10]) / e[14]; clip.multiplyScalar(2 / clip.dot(qv)); e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    water.visible = false; R.setRenderTarget(rRT); R.clear(); R.render(S, rCam); water.visible = true; }
  cam.layers.enable(1); cam.layers.enable(2);

  Object.defineProperties(world0, Object.getOwnPropertyDescriptors({ T, S, R, cam, U, man, body, mixer, act, GO, ball, peg, trail, aimLine, swoosh, ring, flagG, grassNear, grassFar, fin, Q, sun, water, tier: tierName, prep, show, hoop, target, patch, get look() { return cur.K; }, get hole() { return cur.H; },
    resize, setScale(s) { if (Math.abs(s - scale) > .01) { scale = s; resize(); } }, get scale() { return scale; },
    shadows() { R.shadowMap.needsUpdate = true; },
    render(t, focus, size) { fr++; R.info.reset(); U.uTime.value = t; fin.uniforms.time.value = t % 7;
      cam.getWorldDirection(vec); const py = cam.position; U.uC.value.set(focus.x, focus.z); U.uC2.value.set(py.x + vec.x * 21, py.z + vec.z * 21);
      if (R.shadowMap.needsUpdate) { sun.shadow.camera.updateMatrixWorld(); } golferShadow(focus, size); const nl = cur.K.night, lp = U.uLamp.value; if (nl) { const b = ball.position; lp[0].set(b.x, b.y + .16, b.z, ball.visible ? .62 : 0); const q = flagG.position; lp[1].set(q.x, q.y + 1.5, q.z, .8); } else lp[0].w = lp[1].w = 0;
      cam.updateMatrixWorld(); v2.copy(water.position).sub(py); if (world.wet && uWK.value < 1.5 && (uWK.value < 0 || vec.dot(v2.normalize()) > -.35) && (Q.refl > 256 || fr % 2 === 0)) reflect();
      R.setRenderTarget(main); R.clear(); R.render(S, cam);
      let src = main.texture, w = W, h = H; bl.forEach((b, i) => { dn.uniforms.t.value = src; dn.uniforms.px.value.set(1 / w, 1 / h); dn.uniforms.th.value = i ? 0 : 3.2; draw(dn, b); src = b.texture; w = b.width; h = b.height; });
      R.autoClear = false; for (let i = bl.length - 1; i > 0; i--) { upm.uniforms.t.value = bl[i].texture; upm.uniforms.px.value.set(1 / bl[i].width, 1 / bl[i].height); draw(upm, bl[i - 1]); } R.autoClear = true;
      v2.copy(SUN).multiplyScalar(1000).add(py).project(cam); const on = vec.dot(SUN) > 0 ? Math.max(0, 1 - Math.max(0, Math.max(Math.abs(v2.x), Math.abs(v2.y)) - .9) * 2.2) : 0; fin.uniforms.sunP.value.set(v2.x * .5 + .5, v2.y * .5 + .5, on);
      fin.uniforms.t.value = main.texture; fin.uniforms.b.value = bl[0].texture; draw(fin, null); },
    dispose() { R.dispose(); R.forceContextLoss(); R.domElement.remove(); } }));
  await onStep(.9);
  return world;
}
