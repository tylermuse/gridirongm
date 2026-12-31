/* Realistic crowd: every fan is one flat picture (2 triangles) turned toward the camera, tinted in the graphics chip.
   Pictures: fans.jpg, 8 x 4 people. Top half: R brightness, G shirt, B skin (what is left is hair, hats, trousers). Bottom half: outline.
   Rows: 0-1 seated, 2 on their feet cheering, 3 sideline staff.   ?crowd=old brings the 3D block crowd back. */
(async()=>{
if(new URLSearchParams(location.search).get('crowd')==='old') return;
while(!window.__x) await new Promise(r=>setTimeout(r,30));
const X=window.__x, T=X.THREE, {scene,renderer,TIERS,perimeter,crowdU,concrete}=X;
const tex=await new T.TextureLoader().loadAsync('fans.jpg'); tex.colorSpace=T.NoColorSpace; tex.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
let seed=4242; const rnd=()=>{ seed=(seed+0x6D2B79F5)|0; let t=Math.imul(seed^(seed>>>15),1|seed); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; };
const U={tex:{value:tex},uTime:crowdU.uTime,uCheer:{value:new T.Vector2(0,0)},uSky:{value:new T.Color()},uGnd:{value:new T.Color()},uSun:{value:new T.Color()},uDir:{value:new T.Vector3()},uGain:{value:1},...T.UniformsUtils.clone(T.UniformsLib.fog)};
const mat=new T.ShaderMaterial({uniforms:U,fog:true,side:T.DoubleSide,vertexShader:`
 attribute vec4 aAt, aLook; attribute vec3 aShirt, aSkin, aHair; attribute float aSide; uniform float uTime; uniform vec2 uCheer;   /* uCheer: home, visitors */ varying vec2 vUv; varying vec3 vShirt,vSkin,vHair,vN; varying float vUp,vShade;
 #include <common>
 #include <fog_pars_vertex>
 void main(){ /* aAt: feet x,y,z and phase.  aLook: picture, size, facing, kind (0 seated, 1 standing, 2 staff) */
  float ph=aAt.w, cell=aLook.x, kind=aLook.w; float mine=aSide>.5? uCheer.y : uCheer.x; bool up=kind<1.5 && mine>ph*.9+.08, tall=up||(kind>.5&&kind<1.5);
  if(up) cell=16.+floor(ph*7.99); if(kind>1.5) cell+=24.;
  vec2 wh=kind>1.5? vec2(1.667,2.083) : vec2(1.,1.25); float base=kind>1.5? -.02 : up? .62 : tall? .37 : .12;
  vec3 at=aAt.xyz; vec2 to=normalize(cameraPosition.xz-at.xz), face=vec2(sin(aLook.z),cos(aLook.z)); vec2 f=normalize(mix(face,to,.8)); vec3 R=vec3(f.y,0.,-f.x);
  float sway=sin(uTime*(1.1+ph*2.)+ph*61.)*.018, hop=up? abs(sin(uTime*(5.+ph*2.)+ph*40.))*.10*mine : 0.;
  vec2 q=vec2(position.x*(fract(ph*37.)>.5?1.:-1.),position.y); vec3 w=at+R*(q.x*wh.x*aLook.y+sway*(position.y+.5)*2.)+vec3(0.,(position.y+.5)*wh.y*aLook.y+base+hop,0.);
  vUv=vec2((mod(cell,8.)+position.x*.97+.5)/8., (floor(cell/8.)+.5-position.y*.965)/4.); vUp=position.y+.5; vShirt=aShirt; vSkin=aSkin; vHair=aHair; vN=vec3(face.x,.75,face.y); vShade=.82+.3*fract(ph*91.);
  vec4 mvPosition=viewMatrix*vec4(w,1.); gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
 }`,fragmentShader:`
 uniform sampler2D tex; uniform vec3 uSky,uGnd,uSun,uDir; uniform float uGain; varying vec2 vUv; varying vec3 vShirt,vSkin,vHair,vN; varying float vUp,vShade;
 #include <common>
 #include <fog_pars_fragment>
 void main(){ float cover=texture2D(tex,vec2(vUv.x,.5-vUv.y*.5)).r; if(cover<.42) discard;
  vec3 k=texture2D(tex,vec2(vUv.x,1.-vUv.y*.5)).rgb; float rest=clamp(1.-k.g-k.b,0.,1.);
  vec3 c=(vShirt*k.g+vSkin*k.b+vHair*rest)*pow(k.r*1.61,1.05)*1.75;
  vec3 n=normalize(vN); vec3 L=mix(uGnd,uSky,.5+.5*n.y)+uSun*max(dot(n,uDir),0.);
  c*=L*uGain*vShade*mix(.50,1.08,smoothstep(.05,.62,vUp));                 /* knees and laps sit in the shade of the row in front */
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
 }`});

/* ---- who sits where ---- */
const P=[]; const seats=Object.entries(TIERS); let row=0;
for(const [name,t] of seats) for(let r=0;r<t.rows;r++,row++){ const d=t.d0+r*t.depth+t.depth*.45, y=t.y0+(r+1)*t.rise, off=(r%2)*.27;
  for(const [x,z,th] of perimeter(d,.54)){ if(Math.abs((((x+z*3.1)/13)%1+1)%1-.5)<.03) continue;
    if(rnd()<.012) continue; const stand=rnd()<(name==='lower'?.16:.07); P.push({x:x+(rnd()-.5)*.16+off*Math.cos(th),y,z:z+(rnd()-.5)*.1-off*Math.sin(th),th,kind:stand?1:0,cell:rnd()*16|0,s:1.02+rnd()*.2}); } }
/* staff, photographers and security along both end walls and, thinner, down the sidelines */
for(const s of [-1,1]){ for(let x=-29;x<29;x+=.9+rnd()*1.7) if(Math.abs(x)>1.2) P.push({x,y:0,z:s*(67.4+rnd()*1.7),th:s>0?Math.PI:0,kind:2,cell:rnd()*8|0,s:.93+rnd()*.12});
  for(let z=-56;z<56;z+=2.2+rnd()*3.4) if(Math.abs(z)>24) P.push({x:s*(32+rnd()),y:0,z,th:s>0?-Math.PI/2:Math.PI/2,kind:2,cell:rnd()*8|0,s:.93+rnd()*.12}); }

const N=24, wedge=p=>Math.min(N-1,Math.floor((Math.atan2(p.x,p.z)+Math.PI)/(Math.PI*2)*N)), W=Array.from({length:N},()=>[]); P.forEach(p=>W[wedge(p)].push(p));
const C=h=>new T.Color(h), skins=['#e8b997','#d9a37e','#c08560','#94603f','#6a4230','#43291d','#e3b08c','#efc9ab'].map(C), hairs=['#17110d','#241810','#3a2919','#0f0f10','#5b442e','#8a7048','#9a9691'].map(C),
 plain=['#1d1f23','#2a2d33','#3c4048','#5d626b','#8d9198','#d8d6cf','#eceae4','#23324c','#46597a','#4c5239','#6d2f33','#77604a'].map(C), staff=['#c6e21e','#c6e21e','#c6e21e','#16181c','#16181c','#1c2b49','#e9e9e6','#d4581d'].map(C);
const quad=new T.PlaneGeometry(1,1), meshes=[];
W.forEach(list=>{ if(!list.length) return; list.sort((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z));       /* front rows first: hidden people behind them cost nothing */
  const g=new T.InstancedBufferGeometry(); g.index=quad.index; g.setAttribute('position',quad.attributes.position); g.instanceCount=list.length;
  const f=(n,k)=>{ const a=new T.InstancedBufferAttribute(new Float32Array(list.length*k),k); g.setAttribute(n,a); return a; }, At=f('aAt',4), Lk=f('aLook',4), Sh=f('aShirt',3), Sk=f('aSkin',3), Hr=f('aHair',3), Sd=f('aSide',1), box=new T.Box3();
  list.forEach((p,i)=>{ p.u=rnd(); p.v=rnd(); p.w=rnd(); At.setXYZW(i,p.x,p.y,p.z,rnd()); Lk.setXYZW(i,p.cell,p.s,p.th,p.kind); const c=skins[rnd()*skins.length|0]; Sk.setXYZ(i,c.r,c.g,c.b); box.expandByPoint(new T.Vector3(p.x,p.y,p.z)); });
  g.boundingSphere=box.getBoundingSphere(new T.Sphere()); g.boundingSphere.radius+=2.5; const m=new T.Mesh(g,mat); m.userData={list,Sh,Hr,Sd}; scene.add(m); meshes.push(m); });

/* clothes: a home crowd. One corner block of visiting fans, a few more scattered about, everyone else in the home colours, white or everyday clothes */
let key=''; const c=new T.Color(), w=new T.Color('#e9e8e3');
function dress(){ const A=X.team(0), B=X.team(1), k=[A.jersey,A.num,B.jersey,B.num].join(); if(k===key) return; key=k; const a=C(A.jersey), a2=C(A.num), b=C(B.jersey), b2=C(B.num);
  for(const m of meshes){ const {list,Sh,Hr,Sd}=m.userData; list.forEach((p,i)=>{ let hat;
    if(p.kind===2){ c.copy(staff[p.v*staff.length|0]); hat=plain[p.w*3|0]; }
    else { const guest=(p.x>21&&p.z>46&&p.y<20)? .82 : .05, us=p.u>=guest, side=Sd.setX(i,us?0:1), u=us?(p.u-guest)/(1-guest):p.u/guest, one=us?a:b, two=us?a2:b2;
      if(u<.58) c.copy(one); else if(u<.68) c.copy(two); else if(u<.78) c.copy(w); else c.copy(plain[p.v*plain.length|0]);
      c.multiplyScalar(.8+p.w*.5); c.r+=.018; c.g+=.018; c.b+=.02; hat=p.v<.55? one : plain[p.w*plain.length|0]; }
    Sh.setXYZ(i,c.r,c.g,c.b); const capped=p.kind===2||[1,3,5,6,11,12,13,16,19,22,23].includes(p.cell), h=capped?hat:hairs[p.w*hairs.length|0]; Hr.setXYZ(i,h.r,h.g,h.b); });
    Sh.needsUpdate=Hr.needsUpdate=Sd.needsUpdate=true; } }
dress(); for(const id of ['teamA','teamB']) document.getElementById(id).addEventListener('change',()=>setTimeout(dress,0));

/* the stands take the stadium's own light; the steps and seats under the fans go dark, as they are when every seat is taken */
const D=new T.Vector3(); let was=0;
function light(){ const h=X.hemi, s=X.sun, k=1/Math.PI, dome=window.__field?.venue==='dome'; U.uSky.value.copy(h.color).multiplyScalar(h.intensity*k); U.uGnd.value.copy(h.groundColor).multiplyScalar(h.intensity*k*1.6);
  U.uSun.value.copy(s.color).multiplyScalar(s.intensity*k*(dome?.35:.8)); D.copy(s.position).sub(s.target.position).normalize(); U.uDir.value.copy(D); U.uGain.value=dome?.80:1; concrete.forEach(m=>m.material.color.set(dome?'#454953':'#777b85')); }
scene.onBeforeRender=()=>{ const now=performance.now(), dt=Math.min(.1,(now-was)/1000); was=now; light(); const want=window.__clip?.mood?.()||[0,0], v=U.uCheer.value;
  for(const [k,i] of [['x',0],['y',1]]) v[k]+=(want[i]-v[k])*Math.min(1,dt*(want[i]>v[k]?(want[i]>=.8?10:5):1.6)); };
window.__crowd={dress,count:P.length,meshes,U};
})();
