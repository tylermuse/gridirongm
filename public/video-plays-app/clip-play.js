/* Full set of plays: see-through video players on the live 3D field.
   Each play is one video holding every man: colour on the top half; below it, brightness is transparency and the blue tint is the ground shadow.
   v/<play>.json says where each man sits in the video (r), where his feet are in that tile (f) and how many pixels make a yard (k).
   PLAYS below says where each man stands and runs, how the ball flies and what the camera does. x: + is the left side of the screen; z: yards past the line. */
(async()=>{
const $=i=>document.getElementById(i);
let A=null;
const CATCH=67.4;
/* where the ball was snapped, and who had it. The game moves on to the next spot the moment a play ends, so a play holds on to its own until the next line-up. */
let held=null; const Z0=()=>(held?held.spot:G.fieldPos)-50, OFF=()=>held?held.off:G.off;
const smooth=u=>{u=Math.min(1,Math.max(0,u));return u*u*u*(u*(6*u-15)+10)}, clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

/* wait for the stadium */
while(!window.__x) await new Promise(r=>setTimeout(r,50));
const X=window.__x, T=X.THREE, G=X.G;

/* load the video whole, so a slow connection can't stall a play */
const vid=document.createElement('video'); vid.muted=true; vid.playsInline=true; vid.setAttribute('playsinline',''); vid.preload='auto';
async function get(url,on){ const r=await fetch(url); if(!r.ok) throw new Error('Could not load '+url); const rd=r.body.getReader(), parts=[]; let n=0; for(;;){ const {done,value}=await rd.read(); if(done) break; parts.push(value); n+=value.length; on&&on(n); } return new Blob(parts,{type:'video/mp4'}); }
const live=new T.VideoTexture(vid); const loader=new T.TextureLoader();
const prep=t=>{ t.colorSpace=T.NoColorSpace; t.minFilter=t.magFilter=T.LinearFilter; t.generateMipmaps=false; return t; }; prep(live);

/* recolour + transparency, done by the graphics chip */
const world=new T.Scene(), geo=new T.PlaneGeometry(1,1), U={tex:{value:live},S:{value:new T.Vector2(1,1)},hf:{value:1},off:{value:new T.Vector3()},def:{value:new T.Vector3()}};
const V4=a=>new T.Vector4(...a);
function man(L,name,flip){
  const g=L.p[name], rw=g.r[2], rh=g.r[3], m=new T.ShaderMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false,
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
    uniforms:{...U,box:{value:V4(g.r)},fade:{value:1}},
    vertexShader:`varying vec2 p; void main(){ p=vec2(${flip?'1.-uv.x':'uv.x'},1.-uv.y); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`precision highp float; varying vec2 p; uniform sampler2D tex; uniform vec2 S; uniform float hf; uniform vec4 box; uniform vec3 off,def; uniform float fade;
      vec4 at(vec2 px){ return texture2D(tex,vec2(px.x/S.x,1.-px.y/S.y)); }
      vec3 hsv(vec3 c){ float mx=max(c.r,max(c.g,c.b)), mn=min(c.r,min(c.g,c.b)), d=mx-mn+1e-5, h; if(mx==c.r) h=mod((c.g-c.b)/d,6.); else if(mx==c.g) h=(c.b-c.r)/d+2.; else h=(c.r-c.g)/d+4.; return vec3(h*60.,(mx-mn)/max(mx,1e-4),mx); }
      vec3 dye(vec3 c,vec3 kit,float m,float v){ float lum=dot(kit,vec3(.3,.59,.11)); return mix(c,v*mix(1.5,1.08,smoothstep(.35,.85,lum))*kit,m); }
      void main(){
        vec2 dx=dFdx(p)*.25, dy=dFdy(p)*.25; vec3 c=vec3(0.); float a=0., sh=0.;
        for(int i=0;i<4;i++){ vec2 q=p+(i==0?dx*.5+dy*1.5:i==1?dx*1.5-dy*.5:i==2?-dx*.5-dy*1.5:-dx*1.5+dy*.5), r=box.xy+clamp(q*box.zw,vec2(1.),box.zw-1.);
          vec4 k=at(r+vec2(0.,hf)); float o=smoothstep(.06,.94,k.r); c+=at(r).rgb*o; a+=o; sh+=clamp((k.b-k.r)/.464,0.,1.)*(1.-o); }
        c/=max(a,1e-3); a*=.25; sh*=.25;
        vec3 h=hsv(c); float s=smoothstep(.36,.54,h.y), mag=s*smoothstep(290.,302.,h.x)*(1.-smoothstep(346.,356.,h.x)), blu=s*smoothstep(190.,202.,h.x)*(1.-smoothstep(255.,267.,h.x));
        c=dye(dye(c,off,mag,h.z),def,blu,h.z); c=min(c*1.12,1.);
        vec2 e=min(p,1.-p); sh=clamp(sh*1.25,0.,.8)*smoothstep(0.,.05,min(e.x,e.y));
        a*=fade; sh*=fade; gl_FragColor=vec4(c*a, a+sh*(1.-a)); }`});
  const o=new T.Mesh(geo,m); o.frustumCulled=false; world.add(o); o.scale.set(rw/g.k,rh/g.k,1);
  const dx=(rw/2-g.f[0])/g.k*(flip?-1:1), dy=(g.f[1]-rh/2)/g.k, R=new T.Vector3(), Up=new T.Vector3();
  return {name,o,place(cam,x,z,near=3,lean=0){ R.set(1,0,0).applyQuaternion(cam.quaternion); Up.set(0,1,0).applyQuaternion(cam.quaternion); o.quaternion.copy(cam.quaternion);
      const cs=Math.cos(lean), sn=Math.sin(lean); if(lean) o.rotateZ(lean); o.position.set(x,0,z).addScaledVector(R,dx*cs-dy*sn).addScaledVector(Up,dx*sn+dy*cs); o.renderOrder=-z; const f=clamp((z-cam.position.z-near)/1.2,0,1); m.uniforms.fade.value=f; o.visible=f>0; }};
}
/* a point on a man, given in yards right of and above his feet as the camera sees him */
const on=(cam,x,z,rx,up)=>new T.Vector3(x,0,z).addScaledVector(new T.Vector3(1,0,0).applyQuaternion(cam.quaternion),rx).addScaledVector(new T.Vector3(0,1,0).applyQuaternion(cam.quaternion),up);
/* smooth path through [video frame, x, yards from the line] points */
const path=K=>t=>{ let i=0; while(i<K.length-2&&K[i+1][0]<=t) i++; const a=K[i],b=K[i+1],h=b[0]-a[0],u=clamp((t-a[0])/h,0,1),
  sl=(j,c)=>{ if(j===0||j===K.length-1) return 0; const p=K[j-1],q=K[j+1]; return (q[c]-p[c])/(q[0]-p[0]); }, u2=u*u,u3=u2*u,
  v=c=>(2*u3-3*u2+1)*a[c]+(u3-2*u2+u)*h*sl(i,c)+(-2*u3+3*u2)*b[c]+(u3-u2)*h*sl(i+1,c); return [v(1),v(2)]; };
/* the ball between throw and catch */
const ball=new T.Group(); { const pts=[]; for(let i=0;i<=16;i++){ const t=i/16*2-1; pts.push(new T.Vector2(.095*Math.pow(Math.max(0,1-t*t),.72)+1e-4,t*.165)); }
  ball.add(new T.Mesh(new T.LatheGeometry(pts,18),new T.MeshStandardMaterial({color:'#642f14',roughness:.6})));
  for(const y of [-.1,.1]){ const s=new T.Mesh(new T.TorusGeometry(.066,.016,6,20),new T.MeshBasicMaterial({color:'#ffffff'})); s.rotation.x=Math.PI/2; s.position.y=y; ball.add(s); }
  ball.scale.setScalar(1.35); ball.traverse(o=>{o.renderOrder=3;if(o.material){o.material.transparent=true;o.material.depthTest=true;}}); world.add(ball); }
world.add(new T.HemisphereLight('#ffffff','#4a6a3a',2.2)); { const l=new T.DirectionalLight('#fff4e0',2.6); l.position.set(-20,40,-30); world.add(l); }

const mix=(a,b,u)=>a+(b-a)*u, still_=(x,z)=>()=>[x,z];
/* ---------- shared assignments ---------- */
const go=[[0,-1],[6,-1],[20,2.2],[40,7.2],[62,13.4],[84,19.6],[104,25.2],[150,36],[230,48]], cover=[[0,5.6],[12,5.8],[30,7.4],[46,9.6],[60,13.2],[72,16.8],[84,20.2],[104,25.8],[150,36.6],[230,48.6]];
const lane=(K,x)=>path(K.map(([t,z])=>[t,x,z]));
const passBase=(tx,tz,see,o={})=>{ const far=tz>16;   /* linebackers drop, see the throw, then run to where the ball is going */
  return [['line',still_(0,-1.5)],['rb',path([[0,2.3,-6],[6,2.3,-6],[22,2.2,-5],[180,2.2,-5]])],
  ['te',path([[0,5,-1.7],[7,5,-1.7],[22,5,1.4],[44,5,7],[62,5,10.6],[80,4.8,12],[180,4.2,11.6]])],
  ['lb',far?path([[0,3.4,5],[8,3.4,5],[see*.65,3.2,7],[see+4,3,8],[see+14,2.2,9],[see+92,tx+4.6,tz-6],[see+118,tx+3.8,tz-3.6]])
           :path([[0,3.4,5],[8,3.4,5],[see*.65,3.2,7],[see+4,3,7.8],[see+12,2.2,8],...(o.dead?[[see+32,tx+7.4,6.9],[see+42,tx+7,6.8],[300,tx+7,6.8]]:o.flat?[[see+32,tx+6.2,8],[see+56,tx+4.4,tz-1.8],[see+76,tx+3.9,tz-1.6]]:[[see+58,tx+4.6,tz-1.6],[see+80,tx+4,tz-1.4]])])],
  ['mb',far?path([[0,-2,5],[8,-2,5],[see*.65,-2.1,6.9],[see+1,-2.2,7.7],[see+12,-3,9],[see+84,tx+2.6,tz-4],[see+106,tx+1.9,tz-2]])
           :path([[0,-2,5],[8,-2,5],[see*.65,-2.1,6.9],[see+1,-2.2,7.7],[see+9,-3,7.7],...(o.dead?[[see+30,tx+3.6,6.9],[see+40,tx+3.2,6.8],[300,tx+3.2,6.8]]:o.flat?[[see+29,tx+2.7,7.7],[see+50,tx+2.2,tz-1.5],[see+68,tx+1.9,tz-1.2]]:[[see+46,tx+2.5,tz-.7],[see+70,tx+2,tz-.5]])])],
  ['fs',far?path([[0,6.2,13.5],[10,6.2,13.5],[56,5.4,17.4],[90,3.6,Math.max(21,tz-7)],[100,1.6,Math.max(22,tz-5.4)],[136,tx+2.4,tz-.2],[150,tx+1.7,tz+.2]]):path([[0,6.2,13.5],[10,6.2,13.5],[34,6,15.2],[54,5.8,15.8],[70,5,14.8],...(o.dead?[[84,4,13.4],[92,3.8,13.1],[300,3.8,13.1]]:[[118,.4,Math.max(12,tz+2.6)],[150,-.4,Math.max(11.4,tz+2.2)]])])],
  ['ss',far?path([[0,-6.4,12.5],[10,-6.4,12.5],[56,-4.4,18.4],[92,-2.8,tz-1.6],[100,-3.6,tz-.6],[128,tx+1.6,tz+1.3],[144,tx+1,tz+1.2]]):path([[0,-6.4,12.5],[10,-6.4,12.5],[34,-6.4,14.6],[54,-6.6,15.4],[66,-6.7,14.8],...(o.dead?[[84,-6.7,12.2],[92,-6.7,11.8],[300,-6.7,11.8]]:[[104,-6.6,Math.max(10.5,tz+3)],[130,-6.8,Math.max(9.8,tz+2.4)]])])],
  ['wr',lane(go,12.7)],['cb',lane(cover,11.2)]]; };
const rightPair=[['wr',lane(go,-12.7),1],['cb',lane(cover,-11.2),1]];
/* The hole opens straight ahead of where he takes the ball, so he runs into it on his feet instead of sliding across to it.
   The end tackle drives his man out, the rest seal the other way (x about 1.2; every other snap is mirrored). TC = the frame the tackle clip takes over; the hit lands 9 later. */
const HX=1.2, TC=97, TS=78, CV=-1;
const runTo=(Y,T)=>path([[0,1,-4.2],[58,1,-4.2],[T,HX,mix(-4.2,Y-1,(T-58)/(T-51))],[T+7,HX,Y-1],[T+13,HX,Y-.2],[T+19,HX,Y],[260,HX,Y]]);
const wideRun=(x,fl,k=1)=>[['wr',lane([[0,-1],[6,-1],[30,3.2*k],[60,8.8*k],[90,16.4*k],[150,31*k],[240,45*k]],x),fl],['cb',lane([[0,5.6],[14,5.8],[40,8.6],[60,12.4*Math.sqrt(k)],[90,17.4*k],[150,31.6*k],[240,45.6*k]],x>0?x-1.5:x+1.5),fl]];
const runBase=(Y,te=1,X=HX)=>[['line',path([[0,0,-1.5],[14,0,-1.4],[56,-1.05,-.7],[84,-1.35,.1],[240,-1.45,.4]]),1],['line2',path([[0,0,-1.5],[14,0,-1.4],[56,.3,-.6],[84,.55,.2],[240,.6,.4]]),1],['qb',still_(0,-6)],['rb0',still_(0,-6),0,58],
  ['te',path([[0,5*te,-1.7],[7,5*te,-1.7],[22,5.1*te,1],[44,5.2*te,3.4],[70,5.2*te,5.2],[240,5*te,5.8]]),te<0?1:0],
  ['lb',path([[0,2.8,5],[14,2.8,5],[50,3.8,4.3],[84,3.7,4.5],[112,X+2.2,Math.max(4,Y-1.6)],[260,X+2,Math.max(4,Y-1.3)]])],
  ['mb',path([[0,-2,5],[14,-2,5],[50,-2.7,3.9],[80,-2.4,3.9],[114,X-2.2,Math.max(3.6,Y-2.4)],[128,X-1.9,Math.max(3.6,Y-1.8)],[260,X-1.9,Math.max(3.6,Y-1.7)]])],
  ['fs',path([[0,6.2,13.5],[24,6.2,13.6],[60,5.6,12.6],[116,X+2.6,Math.max(Y+3,8.5)],[136,X+2,Math.max(Y+2.3,7.6)]])],['ss',path([[0,-6.4,12.5],[28,-6.4,12.6],[60,-5.6,11.8],[112,X-3.4,Math.max(Y+3,8)],[134,X-2.8,Math.max(Y+2.2,7)]])],
  ...wideRun(12.7),...wideRun(-12.7,1)];
/* the tackler runs up to meet him, then the hit: always coming forward */
const hitAt=(s,T)=>t=>{ const u=clamp((t-T)/8,0,1), [x,z]=s(t); return [x-mix(1,.75,u),z+mix(2.5,1.2,u)]; };
const comeUp=(s,T,x0,z0,hold=26)=>{ const [x,z]=hitAt(s,T)(T); return path([[0,x0,z0],[hold,x0,z0+.1],[mix(hold,T,.4),mix(x0,x,.2),mix(z0,z,.16)],[T,x,z],[T+12,x+.3,z-3]]); };
const without=(M,...n)=>M.filter(m=>!n.includes(m[0]));
/* inside receiver: a real route, then he pulls up and watches */
const slotRun=(x)=>path([[0,x,-1.2],[4,x,-1.2],[24,x,2.2],[46,x,6.4],[80,x,12],[108,x,14.6],[130,x,15.2],[300,x,15.4]]);
const slotTrack=(Y,X=-8.6)=>{ const pre=clamp(Y*.36,2,5.4), run=Y-pre, a=[],b=[]; let sa=0,sb=0,z=-1.2; for(let t=0;t<136;t++){ const u=(t-3)/45; a[t]=t>=3&&t<48?u*(1-u):0; sa+=a[t]; b[t]=t>=69&&t<108?Math.min(1,(t-69)/6)*(t<98?1:Math.max(0,1-(t-98)/9)):0; sb+=b[t]; }
  const q=[]; for(let t=0;t<136;t++){ z+=a[t]/sa*(pre+1.2)+b[t]/sb*run; q[t]=z; } return t=>{ t=clamp(t,0,135); const i=Math.floor(t),j=Math.min(135,i+1); return [X,q[i]+(q[j]-q[i])*(t-i)]; }; };
const release=c=>on(c,0,Z0()-6,-.2,2.24), at=(f,t,rx,up)=>c=>{ const [x,z]=f(t); return on(c,x,Z0()+z,rx,up); }, spotAt=(x,y,z)=>()=>new T.Vector3(x,y,Z0()+z);
/* the usual shot: high behind the offense, then glide in behind the man who matters */
const wideStart={p:[0,9.6,-24.5],l:[0,.5,7.5],fov:34.5};
/* deep balls hang: play the route against the later catch */
const hang=(g,C,c0)=>t=>g(t<C?t*c0/C:t-C+c0);
const follow=(star,t0,t1,o={})=>t=>{ const u=smooth((t-t0)/(t1-t0)), [x,z]=star(t), S=o.start||wideStart, k=o.k??.92; return {p:[mix(S.p[0],x*k,u),mix(S.p[1],o.h??5.4,u),mix(S.p[2],z-(o.back??14.5),u)],l:[mix(S.l[0],x*k,u),mix(S.l[1],.7,u)+(o.arc?o.arc[2]*Math.sin(Math.PI*clamp((t-o.arc[0])/(o.arc[1]-o.arc[0]),0,1)):0),mix(S.l[2],z+7,u)],fov:mix(S.fov,32,u),n:mix(24,20.5,u)}; };
/* a little behind the man, so the camera never jerks when he plants or cuts */
const ease=(f,w=16)=>t=>{ let x=0,z=0,n=0; for(let i=-w;i<=w;i+=4){ const [a,b]=f(Math.max(0,t+i)); x+=a; z+=b; n++; } return [x/n,z/n]; };

/* interception at any depth: T is the frame he catches it. Everyone near the ball gets there, then celebrates. */
const picked=(o,want)=>{ const X=-11.5, z0=path(o.s)(200)[1], d=want?want-z0:0, s=path(o.s.map(([t,x,z])=>[t,x,z>0?z*(1+d/z0):z])), z1=s(200)[1], cam=follow(ease(s),...o.cam), H=o.T-10, names=['fs','ss','mb','lb'];
  const run=n=>{ const [x,z,t]=o.to[n], K0=o.from[n], K=K0.map((k,i)=>i===K0.length-1&&(n==='fs'||n==='ss')?[k[0],k[1],Math.max(k[2]+d,8)]:k), q=K[K.length-1]; return path([...K,[mix(q[0],t,.5),mix(q[1],X+x,.5),mix(q[2],z1+z,.52)],[t,X+x,z1+z],[300,X+x,z1+z]]); };
  /* where the picture of the two men puts him on the ground at the hand-off, seen from the camera at that moment */
  const C=cam(H), [sx,sz]=s(H), nrm=v=>{ const n=Math.hypot(...v); return v.map(a=>a/n); }, cr=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]], fw=nrm(C.l.map((v,i)=>v-C.p[i])), rt=nrm(cr(fw,[0,1,0])), up=cr(rt,fw),
    q=[sx,0,sz].map((v,i)=>v+rt[i]*.78+up[i]*1.21), kk=C.p[1]/(C.p[1]-q[1]), ex=C.p[0]+(q[0]-C.p[0])*kk-sx, ez=C.p[2]+(q[2]-C.p[2])*kk-sz;
  return {men:[...without(passBase(X,o.Y+d,o.see),...names),...names.flatMap((n,i)=>[[n,run(n),0,o.to[n][2]],['cel'+i,still_(X+o.to[n][0],z1+o.to[n][1]),0,0,o.to[n][2]]]),['qb',still_(0,-6)],['slot',slotRun(-6.4)],['star2',t=>{ const [x,z]=s(t), u=smooth(t/H); return [x+mix(-1.3,ex,u),z+mix(6.6,ez,u)]; },0,H],['star',s]],
    balls:[[o.ball[0],o.ball[1],release,at(s,o.T,1.14,3.12),o.ball[2],o.ball[3],o.T]],cam,say:'Intercepted!'}; };
/* ---------- the plays ---------- */
const PLAYS={
 short:{name:'Short catch',g:[6,17,12],make(Y,o={}){ const X=o.oob?-26:-8.6, s=slotTrack(Y,X), T=90, sx=o.oob?-15:-6.4; /* oob: the same catch by the sideline, and the hit carries him out */ return {men:[...without(passBase(X,Y,50,{flat:1}),'ss'),...rightPair,['qb',still_(0,-6)],['star',s],['ss',(()=>{ const [x,z]=hitAt(s,T)(T); return path([[0,sx,12.5],[10,sx,12.5],[46,X+.8,z+6.4],[60,X+.7,z+6.2],[T,x,z],[T+12,x-.3,z-3]]); })(),0,T],['star2',hitAt(s,T),0,0,T]],
   balls:[[51,65.8,release,at(s,CATCH,-.31,1.73),1.15,50,CATCH]],cam:follow(()=>[X,Y],36,100),say:`Complete for ${Y}.${Y>=10?' First down!':''}`,good:1}; }},
 short_inc:{name:'Pass broken up',make(){ const s=slotTrack(6.5), f=t=>s(Math.min(t,69)); return {men:[...passBase(-8.6,6.5,50,{dead:1}),...rightPair,['qb',still_(0,-6)],['star',f]],
   balls:[[51,66.5,release,at(f,CATCH,-.4,1.6),1.1,50,CATCH]],cam:follow(()=>[-8.6,6],36,110),say:'Incomplete. Broken up!'}; }},
 deep:{name:'Deep catch',g:[22,34,28],make(Y){ const s0=path([[0,-11.5,-1],[7,-11.5,-1],[24,-11.5,3],[48,-11.5,12*Y/28],[80,-11.5,Y-6],[106,-11.5,Y-.8],[126,-11.4,Y],[180,-11.4,Y]]), s=hang(s0,106,80), c=hang(t=>{ const [x,z]=s0(t); return [mix(-13.1,-12.6,smooth(t/90)),z+mix(6.6,.25,smooth(t/62))]; },106,80);
   return {men:[...passBase(-11.5,Y,64),['qb',still_(0,-6)],['slot',slotRun(-6.4)],['star2',c],['star',s]],balls:[[57,105,release,at(s,106,-.7,1.78),7.3,56,106]],cam:follow(ease(s),62,128,{arc:[56,106,3.2]}),say:`Deep ball, complete for ${Y}!`,good:1}; }},
 deep_td:{name:'Deep touchdown',g:[32,40,36],goal:1,make(Y){ const s0=path([[0,-11.5,-1],[7,-11.5,-1],[24,-11.5,3.2],[50,-11.4,(Y-9)*.5],[88,-11,Y-9],[114,-10.6,Y+1],[130,-10.4,Y+4.4],[200,-10.4,Y+4.6]]), s=hang(s0,112,88), c=hang(t=>{ const [x,z]=s0(Math.min(t,104)), u=clamp((t-93)/11,0,1); return [mix(mix(-13.1,-12.7,smooth(t/80)),x-.25,u),z+mix(mix(6.6,-.3,smooth(t/80)),-.9,u)]; },112,88);
   return {men:[...passBase(-10.5,Y,64),['qb',still_(0,-6)],['slot',slotRun(-6.4)],['star2',c],['star',s]],balls:[[57,111,release,at(s,112,-.43,1.67),7.9,56,112]],cam:follow(ease(s),62,134,{arc:[56,112,3.2]}),say:`Touchdown! ${Y} yards`,good:1,pts:6}; }},
 deep_inc:{name:'Deep ball, overthrown',make(){ const s0=path([[0,-11.5,-1],[4,-11.5,-1],[20,-11.5,3],[48,-11.5,12.5],[98,-11.5,29.5],[118,-11.4,33],[180,-11.4,34.4]]), s=hang(s0,112,98), c=hang(t=>{ const [x,z]=s0(t); return [-12.9,z+mix(6.6,.4,smooth(t/75))]; },112,98);
   return {men:[...passBase(-11.5,33,64),['qb',still_(0,-6)],['slot',slotRun(-6.4)],['star2',c],['star',s]],balls:[[57,112,release,spotAt(-10.9,.12,34.6),8.4,56,112],[112,124,spotAt(-10.9,.12,34.6),spotAt(-10.4,.12,37.6),.9],[124,134,spotAt(-10.4,.12,37.6),spotAt(-10.1,.12,39.4),.35],[134,400,spotAt(-10.1,.12,39.4),spotAt(-10,.12,39.8),0]],cam:follow(ease(s),62,132,{arc:[56,112,3.2]}),say:'Overthrown. Incomplete'}; }},
 int:{name:'Interception, deep pass',make:(Y,o={})=>picked({Y:27,see:64,T:100,s:[[0,-11.5,-1],[7,-11.5,-1],[24,-11.5,3],[50,-11.5,12],[83,-11.5,22.6],[100,-11.5,27.6],[106,-11.5,28.4],[300,-11.5,28.4]],
   to:{fs:[3.6,2,130],ss:[-.6,4.2,132],mb:[3.9,-2.2,146],lb:[7,.2,156]}, from:{fs:[[0,6.2,13.5],[10,6.2,13.5],[56,5.4,17.4],[90,2.4,22.5]],ss:[[0,-6.4,12.5],[10,-6.4,12.5],[56,-5.6,18.6],[96,-8.2,26.4]],mb:[[0,-2,5],[8,-2,5],[42,-2.1,6.9],[65,-2.2,7.7],[76,-3,9]],lb:[[0,3.4,5],[8,3.4,5],[42,3.2,7],[68,3,8],[78,2.2,9]]},
   ball:[57,99.5,7.6,56],cam:[62,120,{arc:[56,100,3.2],k:.93}]},o.goal&&Y)},
 int_short:{name:'Interception, short pass',make:(Y,o={})=>picked({Y:14.5,see:50,T:78,s:[[0,-11.5,-1],[6,-11.5,-1],[20,-11.5,2],[50,-11.5,8.6],[78,-11.5,14.4],[84,-11.5,15.2],[300,-11.5,15.2]],
   to:{fs:[3.6,2.4,115],ss:[-.6,4.4,113],mb:[3.9,-2.3,111],lb:[7.4,-.3,123]}, from:{fs:[[0,6.2,13.5],[10,6.2,13.5],[46,5.6,15.4]],ss:[[0,-6.4,12.5],[10,-6.4,12.5],[46,-8,18.8],[74,-8.6,20.4]],mb:[[0,-2,5],[8,-2,5],[33,-2.1,6.9],[52,-2.2,7.7],[60,-3,8]],lb:[[0,3.4,5],[8,3.4,5],[33,3.2,7],[54,3,7.8],[64,2.2,8]]},
   ball:[51,77.5,2.7,50],cam:[36,106,{k:.93}]},o.goal&&Y)},
 run_short:{name:'Run, short gain',mir:1,g:[0,3,2],make(Y){ /* he goes down where the play ended, behind the line too. On a stuff the backfield starts a little deeper after the snap (so he still has room to run into the hit) and the blockers get no push. */
   const deep=clamp((1-Y)*.5,0,2), back=t=>-deep*smooth((t-12)/44), push=clamp((Y+1)/4,0,1), e=Y<1?Y-.7:Y-.35;   /* the two of them fall forward of his feet */
   const s0=path([[0,1,-4.2],[58,1,-4.2],[TS,HX,mix(-4.2-deep,e-1,20/27)+deep],[TS+7,HX,e-1+deep],[TS+13,HX,e-.2+deep],[TS+19,HX,e+deep],[260,HX,e+deep]]), s=t=>{ const [x,z]=s0(t); return [x,z+back(t)]; };
   const B=without(runBase(Math.max(Y,1)),'mb').map(m=>{ const p=m[1], n=m[0]; if(n==='qb'||n==='rb0') return [n,t=>{ const [x,z]=p(t); return [x,z+back(t)]; },...m.slice(2)];
     if(n==='line'||n==='line2') return [n,t=>{ const [x,z]=p(t); return [x,mix(-1.5-(Y<0?.5:.1)*smooth((t-20)/50),z,push)]; },...m.slice(2)]; return m; });
   return {men:[...B,['mb',(()=>{ const [x,z]=hitAt(s,TS)(TS); return path([[0,-2,5],[20,-1.8,4.9],[50,-.7,4.9-Math.max(0,1-Y)*.45],[66,x-.15,mix(z,4.9,.5)],[TS,x,z],[TS+12,x,z-2]]); })(),0,TS],['star2',hitAt(s,TS),0,0,TS],['star',s,0,0,58]],cam:follow(()=>[.9,Math.max(Y,-1)],44,92,{back:16.5,h:8}),say:Y>0?`Stopped after ${Y}`:Y<0?`Stuffed! Loss of ${-Y}`:'Stuffed! No gain',good:0}; }},
 run:{name:'Run, solid gain',mir:1,g:[5,11,8],make(Y){ const s=runTo(Y-.6,TC);
   return {men:[...without(runBase(Y),'ss'),['ss',comeUp(s,TC,-5.4,13),0,TC],['star2',hitAt(s,TC),0,0,TC],['star',s,0,0,58]],cam:follow(ease(s),46,110,{back:mix(19,14,clamp((Y-6)/8,0,1)),h:mix(8,5.8,clamp((Y-6)/8,0,1))}),say:`Run for ${Y}.${Y>=10?' First down!':''}`,good:1}; }},
 run_td:{name:'Breakaway touchdown run',mir:1,g:[34,42,38],goal:1,make(Y){ /* he presses the hole toward the defence's side, they all bite, he plants and cuts back the other way into open grass */
   const s=path([[0,1,-4.2],[58,1,-4.2],[70,-.35,-2.6],[74,-.6,-2.2],[78,-.35,-1.8],[88,.95,-.1],[96,1.75,2],[110,3.1,6.6],[130,5.4,14.4],[202,8.4,Y+1.4],[218,8.6,Y+4.6],[230,8.6,Y+5.4],[312,8.6,Y+5.4]]);
   const B=runBase(8,-1).filter(m=>['line','line2','qb','rb0','te'].includes(m[0]));
   return {men:[...B,...wideRun(-13.2,1,.86),...wideRun(-9.4,1,.8),
    ['lb',path([[0,2.4,5],[14,2.4,5],[40,1.8,4.8],[58,.7,4.5],[76,-2.1,3.6],[86,-2.4,3.5],[114,.6,6.8],[154,3.8,14.6],[222,5.6,29.6],[247,6,34]])],['mb',path([[0,-2.2,5],[14,-2.2,5],[40,-2.4,4.8],[58,-3,4.4],[76,-4.8,3],[86,-4.9,3],[118,-.4,8.2],[166,4.2,17.6],[226,6.2,31],[247,6.5,35.4]])],
    ['fs',path([[0,-6.2,13.5],[24,-6.2,13.6],[58,-6,12.8],[80,-5.7,9.4],[90,-5.5,9.3],[122,-.2,13],[172,4.2,24],[226,6,35.4],[247,6.3,39]])],['ss',path([[0,-1.4,13.5],[20,-1.4,13.5],[58,-2.2,12.6],[80,-4.4,9.6],[90,-4.3,9.6],[120,.8,12.4],[172,5.6,22.4],[226,7.2,34],[247,7.4,38]])],['star',s,0,0,58]],
    lean:t=>{ const [a]=s(t-2),[c]=s(t+2); return clamp((c-a)/4*1.5,-.2,.2)*(1-smooth((t-92)/16)); },cam:follow(ease(s),62,120,{back:14}),say:`Touchdown! ${Y} yards`,good:1,pts:6}; }},
 fumble:{name:'Fumble, lost',mir:1,make(){ /* one man makes the hit and stays on the runner; the ball squirts loose, a different linebacker falls on it, and the rest celebrate */
   const Y=7, s=runTo(Y,TC), x=HX, F=[x+4.7,10.2,132], M=[x-2.6,8.6,138];
   return {men:[...without(runBase(Y,-1),'ss','lb','mb','fs'),['mb',path([[0,-2,5],[14,-2,5],[50,-2.7,4],[84,-2.4,4.2],[116,-1.8,6.6],[M[2],M[0],M[1]],[300,M[0],M[1]]]),0,M[2]],['cel1',still_(M[0],M[1]),0,0,M[2]],
    ['fs',path([[0,6.2,13.5],[24,6.2,13.6],[60,6.2,13],[100,6.1,12],[F[2],F[0],F[1]],[300,F[0],F[1]]]),0,F[2]],['cel0',still_(F[0],F[1]),0,0,F[2]],
    ['lb',path([[0,2.8,5],[14,2.8,5],[50,3.9,5],[84,5,7.6],[96,5.1,8.4],[117,x+3,6.6],[300,x+3,6.6]]),0,117],['grab',path([[117,x+3,6.6],[136,x+2.35,5.8],[300,x+2.35,5.8]]),0,0,117],
    ['ss',comeUp(s,TC,-5.4,13),0,TC],['star2',hitAt(s,TC),0,0,TC],['star',s,0,0,58]],
   balls:[[107,115,spotAt(x+.1,1,6.1),spotAt(x+.7,.1,5.9),.2],[115,124,spotAt(x+.7,.1,5.9),spotAt(x+1.35,.1,5.65),.45],[124,131,spotAt(x+1.35,.1,5.65),spotAt(x+1.75,.1,5.5),.17],[131,139,spotAt(x+1.75,.1,5.5),spotAt(x+1.9,.1,5.45),0]],cam:follow(ease(t=>{ const [a,b]=s(t); return [a+mix(0,.9,smooth((t-104)/24)),b]; }),46,112,{back:17,h:8.2}),say:'Fumble! Defense recovers'}; }},
 sack:{name:'Sack',make(L,o={}){ const B=without(passBase(-6,7,60),'mb').map(m=>m[0]==='rb'?['rb',path([[0,2.3,-6],[6,2.3,-6],[24,4,-4.3],[240,4.2,-4.3]])]:m);
   /* the blitzer comes off the edge outside the tackle and runs one straight line at the quarterback */
   const Q=o.goal?Math.min(-4.2,.8-L):-7.2, a=[-10,3.2], b=[-1.25,Q+2.1], rush=t=>{ const u=Math.pow(clamp((t-2)/60,0,1),1.2); return [mix(a[0],b[0],u),mix(a[1],b[1],u)]; };
   return {men:[...B,...rightPair,['slot',slotRun(-11)],['mb',rush,0,41],['rush',rush,0,61,41],['qb',path([[0,0,-6],[2,0,-6],[20,0,Q-1.8],[38,0,Q-1.7],[53,0,Q-.3],[59,0,Q],[300,0,Q]])]],cam:follow(()=>[0,-7.6],32,85,{back:12,h:5.4}),say:'Sacked! Loss of 8'}; }},
 scramble:{name:'Quarterback scramble',g:[4,10,7],make(Y){ const s=path([[0,0,-6],[8,0,-6],[30,0,-7.3],[70,-.4,-7.8],[80,-1.6,-7],[96,-4.6,-3.4],[112,-5.6,mix(-3.4,Y,.55)],[128,-5.7,Y-1.2],[142,-5.7,Y],[240,-5.7,Y]]);
   return {men:[...passBase(-5.7,Y+1,84).filter(m=>m[0]!=='mb'),['mb',path([[0,-2,5],[8,-2,5],[56,-2.2,8.6],[80,-2.5,9.4],[90,-3,9.6],[112,-4.7,Y+3.2],[130,-5,Y+1.2]]),0,132],['touch',path([[132,-5,Y+1.15],[142,-5.15,Y+.8],[300,-5.15,Y+.8]]),0,0,132],...rightPair,['slot',slotRun(-9.2)],['qb',s]],cam:follow(ease(s),62,132,{back:13.5}),say:`Scrambles for ${Y}, touched down`,good:1}; }},
 fg:{name:'Field goal',g:[28,52,42],kick:1,make(D,o){ const up=D-7, x=o.miss?-4.7:.9, u0=52.5, u1=53+Math.round(D*.95); const L=(t)=>{ const u=clamp((t-u0)/(u1-u0),0,1); return [x*u,Math.max(.1,.1+4*mix(7,10.5,(D-28)/24)*u*(1-u)+(o.miss?6:7)*u*u*.9),mix(-7,up,u)]; };
   return {men:[['line',still_(0,-1.4)],['wing',still_(4.9,-1.7)],['wing',still_(-4.9,-1.7),1],['wing',still_(6.2,-2.6)],['wing',still_(-6.2,-2.6),1],['star',still_(0,-7)],['lb',still_(2.6,2.6)],['mb',still_(-1.4,2.8)],['lb',still_(5.6,1.8)],['mb',still_(-5.4,1.8)],['fs',still_(4.4,8)],['ss',still_(-4.2,8.4)]],
   balls:[[53,u1+16,null,null,0,0,0,t=>{ const p=L(Math.min(t,u1)), e=Math.max(0,t-u1)/24; return [p[0]*(1+e*.4),Math.max(.4,p[1]-e*2-e*e*5),p[2]+e*9]; }]],
   cam:t=>{ const u=smooth((t-51)/46), w=smooth((t-53)/40), b=L(Math.min(t,u1)); return {p:[0,mix(6.4,7,u),mix(-24,-17,u)],l:[mix(0,b[0]*.8,w),mix(.6,Math.max(2.4,b[1]*.62),w),mix(6,Math.max(12,b[2]),w)],fov:mix(34,mix(32,22,clamp((D-28)/24,0,1)),u),n:mix(24,15,u)}; },
   say:o.miss?`No good from ${D}. Wide right`:`Good from ${D} yards!`,good:!o.miss,pts:o.miss?0:3}; }},
 punt:{name:'Punt and return',make(Y,o={}){ return kickPlay({k:56,c:142,run:44,from:[-.3,1.3,-11],land:49,tk:33,kicker:path([[0,0,-14],[12,0,-14],[50,0,-11.6],[70,0,-11],[400,0,-10.8]]),line:1,g:57,say:'Punted 49 yards, returned 16',start:{p:[0,8.6,-32],l:[0,.6,-1],fov:34},...kickAt(o)}); }},
 kickoff:{name:'Kickoff and return',fixed:35,make(Y,o={}){ return kickPlay({k:60,c:150,snap:1,run:66,from:[0,.2,0],land:64,tk:41,kicker:path([[0,1.7,-8.4],[14,1.7,-8.4],[34,1.2,-5],[50,.72,-1.7],[60,.56,-.05],[68,.45,1],[86,.2,3.4],[400,.2,4]]),g:61,say:'Returned to the 24',start:{p:[0,8.4,-25],l:[0,.6,5],fov:34},...kickAt(o)}); }}
};
/* The snap and handoff footage was filmed slow: squeeze the first a frames of a play into b (the video is squeezed the same way in plays.py). */
const QUICK={short:[50,38],short_inc:[50,38],deep:[50,38],deep_td:[50,38],deep_inc:[50,38],int:[50,38],int_short:[50,38],scramble:[50,38],run:[58,31],run_short:[58,31],run_td:[58,31],fumble:[58,31]};
if(typeof RAW==='undefined') for(const k in QUICK){ const [a,b]=QUICK[k], make=PLAYS[k].make.bind(PLAYS[k]), w=t=>t<b?t*a/b:t+a-b, q=t=>t<=a?t*b/a:t-a+b;
  PLAYS[k].make=(...z)=>{ const P=make(...z); return {...P,men:P.men.map(([n,p,f,u,r])=>[n,t=>p(w(t)),f,u&&q(u),r&&q(r)]),balls:(P.balls||[]).map(c=>[q(c[0]),q(c[1]),c[2],c[3],c[4],c[5]&&q(c[5]),c[6]&&q(c[6]),c[7]&&(t=>c[7](w(t)))]),lean:P.lean&&(t=>P.lean(w(t))),cam:t=>P.cam(w(t))}; }; }
const kickAt=o=>o.land?{land:o.land,tk:o.tk,dead:o.dead}:{};
function kickPlay(o){ const tx=-2.2, N=o.c+o.run, ret=path([[0,-1,o.land],[o.c,-1,o.land],[o.c+7,-1,o.land-1],[N,tx+.2,o.tk+6],[N+400,tx+.2,o.tk+6]]), sx=o.line?4.8:2.4, run=path([[0,sx,-1.2],[o.g,sx,-1.2],[o.g+14,sx,1.4],[N-44,mix(sx,tx+1.1,.75),o.tk-14],[N,tx+1.1,o.tk-3],[N+400,tx+1.1,o.tk-3]]),
  star=t=>{ if(t<N) return run(t); const v=clamp((t-N)/18,0,1), u=1-(1-v)*(1-v); return [mix(tx+1.1,tx,u),mix(o.tk-3,o.tk,u)]; };
  const cov=(x,ex,ez,d=0)=>path([[0,x,-1.2],[o.g+d,x,-1.2],[o.g+d+14,x,1.4],[mix(o.g,N,.55),mix(x,ex,.35),ez*.52],[N+6,ex,ez],[N+76,mix(ex,tx,.2),ez+1]]);
  /* everyone holds until the ball is kicked; then the return team comes up the field and each blocker picks up a man */
  const E=N-12, men=[['kick',o.kicker],['ret',ret,0,N],['star2',t=>{const u=clamp((t-N)/12,0,1.2); return [mix(tx+.2,tx-.2,u),mix(o.tk+6,o.tk+3,u)];},0,0,N],['star',star]];
  const meet=(c,x,ex,ez,b,bx,fl)=>{ const p=cov(x,ex,ez), [mx,mz]=p(E), w=o.c-(o.line?30:4); men.push([c,p,fl,E],[b,path([[0,bx,o.tk+9],[w,bx,o.tk+9],[w+12,mix(bx,mx,.08),o.tk+8],[E,mx,mz+1.1]]),fl,E],['pair',path([[E,mx,mz],[E+40,mx,mz+.8],[N+90,mx,mz+1]]),fl,0,E]); };
  const free=(c,x,ex,ez,fl)=>men.push([c,cov(x,ex,ez),fl]);
  if(o.line){ meet('cov1',-9,-7,o.tk-3.4,'blk2',-5); meet('cov2',9,5,o.tk-3,'blk1',4,1); meet('cov2',-15,-11,o.tk-1.6,'blk1',-11,1); men.push(['blk2',path([[0,11,o.tk+9],[o.c-30,11,o.tk+9],[o.c-18,10.6,o.tk+8],[E,7.5,o.tk+1.4],[N+76,6.6,o.tk+.2]]),1]); }
  else { meet('cov1',-9,-6.6,o.tk-3.2,'blk2',-5); meet('cov2',9,4.6,o.tk-2.6,'blk1',4,1); meet('cov1',15,9,o.tk-3.6,'blk2',9,1); meet('cov2',-15,-10.6,o.tk-1.8,'blk1',-10,1); meet('cov1',20,13.4,o.tk-3,'blk1',14); free('cov3',-4,2.6,o.tk-7.6); free('cov3',5,-4.4,o.tk-8.4,1); free('cov2',-20,-14,o.tk-4); men.push(['blk2',path([[0,-16,o.tk+9],[o.c-4,-16,o.tk+9],[o.c+8,-15.6,o.tk+8],[E,-12.4,o.tk+.6],[N+76,-12,o.tk-.4]])]); }
  if(o.line) men.push(['line',still_(0,-1.5)],['wing',still_(2.6,-8)]);
  const T0=o.k, T1=o.c, B=t=>{ let u=clamp((t-T0)/(T1-T0),0,1); if(o.snap) u=1-Math.pow(1-u,1.3); return [mix(o.from[0],-1,u),mix(o.from[1],2.1,u)+4*12.5*u*(1-u),mix(o.from[2],o.land-.3,u)]; };
  return {men,balls:[...(o.line?[]:[[0,T0,spotAt(0,.17,0),spotAt(0,.17,0),0]]),[T0,T1,null,null,0,0,0,B]],
   cam:t=>{ const u=smooth((t-T0+4)/(T1-T0+18)), w=smooth((t-T0)/22)*(1-smooth((t-T1+34)/40)), b=B(t), S=o.start, r=ease(ret,12)(Math.min(t,N)); const v=smooth((t-T1)/(N-T1)); const ez=o.tk; return {p:[mix(S.p[0],tx*.8,u),mix(S.p[1],mix(7.6,6.4,v),u),mix(S.p[2],ez-18.5,u)],l:[mix(mix(S.l[0],r[0]*.8,u),b[0],w*.8),mix(mix(S.l[1],1,u),b[1],w*.55),mix(mix(S.l[2],mix(r[1],ez+6,v),u),Math.max(b[2],S.l[2]),w*.8)],fov:mix(S.fov,32,u),n:mix(24,20.5,u)}; },say:o.say,...(o.dead?{end:o.c+9}:{})}; }

/* '?r=9' on this script's own address goes on every play file too, so a saved copy of an older round is never mixed in */
const VER=document.currentScript?new URL(document.currentScript.src).search:'';
/* ---------- running a play ---------- */
/* in a live game (embed=1) the game sends the play: opt holds its numbers, run its callbacks; off means the 3D players have the field */
const Q=new URLSearchParams(location.search), GAME=Q.get('embed')==='1', RATE=Math.min(2,Math.max(.5,+Q.get('clipspeed')||1)); let opt={}, run=null, filmed=!GAME, slow=0; const pics={};
let key='short', yards=12, spot=30, miss=false, now=null, cast=[], f=0, state='loading', perf=null, points=0;
const look=new T.Vector3(), store={};
/* every play is fetched once; asking again (or while it is still on its way) shares the same download */
const coming={};
function fetchPlay(k,on){ if(store[k]) return Promise.resolve(store[k]); if(coming[k]){ coming[k].on=on||coming[k].on; return coming[k].p; } const c=coming[k]={on};
  c.p=(async()=>{ const [L,pic,blob]=await Promise.all([fetch(`v/${k}.json${VER}`).then(r=>r.json()),loader.loadAsync(`v/${k}.jpg${VER}`).then(prep),get(`v/${k}.mp4${VER}`,n=>c.on&&c.on(n))]); return store[k]={L,pic,url:URL.createObjectURL(blob)}; })().finally(()=>{ delete coming[k]; }); return c.p; }
/* load-ahead: once a play is ready, quietly bring in the next ones, one at a time, so they start at once */
const AHEAD=navigator.connection?.saveData?0:2; let aheadOn=0;
async function loadAhead(k){ const me=++aheadOn, all=Object.keys(PLAYS), i=all.indexOf(k); for(let j=1;j<=AHEAD;j++){ if(me!==aheadOn) return; try{ await fetchPlay(all[(i+j)%all.length]); }catch(e){} } }
/* Nobody moves until the ball does: SNAP frames of stillness while the ball goes back. Some runs are mirrored so they don't all go one way. */
const SNAP=4, TAKE={run:[0,1.15,-5.7],run_short:[0,1.15,-5.7],run_td:[0,1.15,-5.7],fumble:[0,1.15,-5.7],punt:[-.1,1.35,-13.7,13],fg:[.1,.85,-6.8,12]}; let side=1;
function staged(P,k){ const S=k==='kickoff'?0:SNAP, M=PLAYS[k].mir?side:1, b=S&&(TAKE[k]||[0,1.3,-5.7]), fx=g=>c=>{ const v=g(c); v.x*=M; return v; };
  const back=opt.goal?opt.goal+9.3:1e3;   /* nobody runs out through the back of the end zone */
  const men=P.men.map(([n,p,fl,until,from])=>[n,t=>{ const [x,z]=p(Math.max(0,t-S)); return [x*M,Math.min(z,back)]; },M<0?!fl:!!fl,until?until+S:0,from?from+S:0]);
  const balls=(P.balls||[]).map(q=>[q[0]+S,q[1]+S,q[2]&&fx(q[2]),q[3]&&fx(q[3]),q[4],q[5]?q[5]+S:0,q[6]?q[6]+S:0,q[7]&&(t=>{ const v=q[7](t-S); return [v[0]*M,v[1],v[2]]; })]);
  if(b) balls.unshift([0,S+(b[3]||3),spotAt(0,.2,-1),spotAt(b[0]*M,b[1],b[2]),.12]);
  return {...P,men,balls,end:P.end?P.end+S:0,lean:P.lean&&(t=>P.lean(Math.max(0,t-S))*M),cam:t=>{ const c=P.cam(Math.max(0,t-S)); return M<0?{...c,p:[-c.p[0],c.p[1],c.p[2]],l:[-c.l[0],c.l[1],c.l[2]]}:c; }}; }
function lineup(){ const S=store[key]||pics[key]; A=S.L; for(const m of cast){ world.remove(m.m.o); m.m.o.material.dispose(); } now=staged(PLAYS[key].make(yards,{miss,...opt}),key); now.N=A.n; now.key=key;
  cast=now.men.filter(m=>A.p[m[0]]).map(([n,p,flip,until,from])=>({m:man(A,n,!!flip),p,until:until||1e9,from:from||0,near:n.startsWith('line')||n==='qb'||n==='rb0'?3.2:2.5})); U.S.value.set(A.w,A.h); U.hf.value=A.half; }
function aim(cam,t){ const c=now.cam(t), z0=Z0(), a=cam.aspect; cam.fov=Math.max(c.fov,2*Math.atan(Math.tan(c.n*Math.PI/180)/a)*180/Math.PI); cam.updateProjectionMatrix();
  cam.position.set(c.p[0],c.p[1],c.p[2]+z0); look.set(c.l[0],c.l[1],c.l[2]+z0); cam.lookAt(look); cam.updateMatrixWorld(); }
/* one clock: the video leads, the camera glides between its frames */
let vt=0, vtAt=0; const seen=(n,m)=>{ vt=m.mediaTime; vtAt=performance.now(); if(state==='live') vid.requestVideoFrameCallback(seen); };
function clock(dt){ if(state!=='live') return; const t=performance.now(); if(!vid.requestVideoFrameCallback){ vt=vid.currentTime; vtAt=t; }
  const want=(vt+Math.min(1/A.fps,(t-vtAt)/1000)*RATE)*A.fps; f+=dt*A.fps*RATE; const e=want-f; f+=Math.abs(e)>2.5?e:e*Math.min(1,dt*6); if(vid.ended||f>=(now.end||A.n-1.2)||t-vtAt>2500) finish(); }   /* 2.5 s with no new picture: the phone gave up on the video, never hold the game */
const hex=h=>new T.Color().setStyle(h,T.LinearSRGBColorSpace);
function paint(){ const k=i=>{const c=hex(X.team(i).jersey); return new T.Vector3(c.r,c.g,c.b)}; U.off.value.copy(k(OFF())); U.def.value.copy(k(1-OFF())); }
const up3=new T.Vector3(0,1,0), d3=new T.Vector3();
/* What each set of fans makes of the play at frame f: [home, visitors], 0 quiet to 1 everybody up. Read from the play itself, so it lands on the catch, the hit or the kick, never on the banner. */
function mood(){ if(!filmed) return [0,0]; const m=react(); return OFF()?[m[1],m[0]]:m; }
function react(){ if(!now||now.key!==key) return [0,0];   /* between plays: the next one is not lined up yet */ const P=PLAYS[key], t=f, B=now.balls||[], last=B[B.length-1], man=n=>now.men.find(m=>m[0]===n), at=(T,v)=>t>=T?v:0,
    past=(m,z)=>m&&t>=(m[4]||0)&&m[1](t)[1]>=z, caught=B.reduce((a,b)=>b[6]||a,0);
  if(opt.td&&!P.goal){ const m=man(key==='scramble'?'qb':'star'); return [t>=Math.max(caught,m[4]||0)&&m[1](t)[1]>=opt.goal-.3?1:0,0]; }
  if(P.goal){ const m=man('star'); if(!m||t<(m[4]||0)||last&&t<last[1]) return [0,0]; const left=yards-m[1](t)[1]; return [left<=0?1:.4*clamp(1-left/12,0,1),0]; }   /* rising over the last 12 yards, all up at the goal line */
  switch(key){
    case 'short': return [Math.max(at(caught,.3),yards>=10?at(caught+14,.6):0),0];
    case 'deep': return [at(caught,.8),0];
    case 'short_inc': case 'deep_inc': return [0,at(caught,.45)];
    case 'int': case 'int_short': return [0,at(caught,1)];
    case 'run': return [yards>=10&&past(man('star'),9.6)?.6:0,0];
    case 'scramble': return [yards>=10&&past(man('qb'),9.6)?.6:0,0];
    case 'run_short': return [0,yards<=1?at(man('star2')[4]+6,.6):0];
    case 'sack': return [0,at(man('rush')[3]+4,1)];
    case 'fumble': return [0,Math.max(at(B[1][0],.55),at(last[0],1))];        /* loose ball, then recovered */
    case 'fg': return miss?[0,at(last[1]-16,1)]:[at(last[1]-16,.9),0]; }       /* as it goes through (or past) the uprights */
  return [0,0]; }
window.__clip={ mood, get f(){return state==="live"?f:-1}, has:k=>!!store[k]&&slow<2, get on(){return filmed}, play:gamePlay, idle, off, skip(){ if(run) finish(); }, get slow(){return slow>=2},
  cam(dt){ if(!filmed) return; if(X.actors().length) X.clearPlayers(); X.ball.visible=false; clock(dt); if(now){ aim(X.camera,f); const v=X.camera.position.z>-58; for(const o of X.nearPosts||[]) o.visible=v; } if(perf) perf.t.push(dt*1000); },
  draw(){ if(!filmed||!now) return; const cam=X.camera, z0=Z0(), r=X.renderer, t=f, shown=state==='live'?Math.round(vt*A.fps):f;
    for(const c of cast){ if(shown<c.from||shown>=c.until){ c.m.o.visible=false; continue; } const [x,z]=c.p(t); c.m.place(cam,x,z0+z,c.near,now.lean&&c.m.name==='star'?now.lean(t):0); }
    ball.visible=false; for(const b of now.balls||[]){ if(shown<b[0]||t<b[0]||shown>=b[1]) continue; ball.visible=true; const g=q=>{ if(b[7]){ const p=b[7](q); return new T.Vector3(p[0],p[1],p[2]+z0); } const a=b[5]||b[0], e=b[6]||b[1], u=clamp((q-a)/(e-a),0,1), v=b[2](cam).lerp(b[3](cam),u); v.y+=4*b[4]*u*(1-u); return v; };
      ball.position.copy(g(t)); d3.copy(g(t+.6)).sub(g(t-.6)); if(d3.lengthSq()<1e-4){ b[7]||b[4]?0:d3.set(b[2]===b[3]?0:.4,b[2]===b[3]?1:0,1); } ball.quaternion.setFromUnitVectors(up3,d3.normalize()); if(key==='kickoff'&&t<60) ball.quaternion.identity(); if((key==='punt'||key==='kickoff'||key==='fg')&&t>(key==='kickoff'?60:57)) ball.quaternion.setFromAxisAngle(new T.Vector3(1,0,0),-t*.9);
      const far=ball.position.distanceTo(cam.position); ball.scale.setScalar(Math.max(1.12,.014*2*far*Math.tan(cam.fov*Math.PI/360)/.33)); /* true size; never thinner than a few dots */ ball.renderOrder=0; ball.children.forEach(o=>o.renderOrder=-ball.position.z); /* sorts with the men: hidden by whoever is nearer */ }
    const ac=r.autoClear; r.autoClear=false; r.setRenderTarget(null); r.clearDepth(); r.render(world,cam); r.autoClear=ac; } };

/* ---------- in a live game ---------- */
/* the 3D players take the field (a play with no video) */
function off(){ filmed=false; for(const o of X.nearPosts||[]) o.visible=true; held=null; state='idle'; now=null; for(const m of cast){ world.remove(m.m.o); m.m.o.material.dispose(); } cast=[]; X.ball.visible=true; }
/* between plays: the first picture of the play that lines up this way, standing at the real spot */
function idle(kind){ const k=kind==='fg'||kind==='punt'||kind==='kickoff'?kind:'short'; if(slow>=2||!pics[k]) return false;
  filmed=true; run=null; held=null; vid.pause(); key=k; yards=kind==='fg'?Math.max(18,117-G.fieldPos):12; miss=false; opt={goal:100-G.fieldPos,...(k==='punt'?{land:49,tk:33}:k==='kickoff'?{land:64,tk:41}:{})}; state='idle'; f=0; paint(); lineup(); U.tex.value=pics[k].pic; return true; }
/* run the video for a result the game has already decided; no() hands the play back to the 3D players if the video won't start */
async function gamePlay(c,done,no){ const me=run={done}, S=store[c.key]; held={spot:G.fieldPos,off:G.off}; state='starting'; let gone=false; const fail=()=>{ if(gone||run!==me||state==='live') return; gone=true; run=null; held=null; no(); }; setTimeout(fail,4000);
  try{ vid.src=S.url; await new Promise((r,j)=>{ vid.onloadeddata=r; vid.onerror=()=>j(new Error('video')); vid.load(); }); if(run!==me||gone) return;
    filmed=true; key=c.key; yards=c.yards; miss=!!c.miss; opt=c; f=0; vt=0; paint(); lineup(); U.tex.value=S.pic; vid.playbackRate=RATE;
    const start=()=>{ if(run!==me||gone||state==='live') return; state='live'; f=0; vtAt=performance.now(); U.tex.value=live; perf={t:[]}; };
    if(vid.requestVideoFrameCallback) vid.requestVideoFrameCallback((n,m)=>{ start(); seen(n,m); }); else vid.addEventListener('playing',start,{once:true});
    await vid.play(); }catch(e){ fail(); } }
async function gameLoad(){ /* the line-ups first (small pictures), then the videos, the most used first; until one is in, its plays are drawn in 3D */
  const order=['kickoff','short','run','run_short','short_inc','fg','punt','sack','deep','deep_inc','int_short','int','fumble','scramble','deep_td','run_td'];
  const pic=async k=>{ const [L,p]=await Promise.all([fetch(`v/${k}.json${VER}`).then(r=>r.json()),loader.loadAsync(`v/${k}.jpg${VER}`).then(prep)]); pics[k]={L,pic:p}; };
  await Promise.all(['kickoff','short','fg','punt'].map(k=>pic(k).catch(()=>{})));
  const next=async()=>{ for(let k;k=order.shift();) try{ await fetchPlay(k); }catch(e){ console.warn('video did not load',k,e); } }; await Promise.all([next(),next()]); window.__films=true; }
if(GAME) gameLoad();

/* ---------- controls ---------- */
const note=s=>$('verdict').textContent=s, P=()=>PLAYS[key];
function setup(){ const p=P(); G.fieldPos=p.fixed||(p.goal?100-yards:p.kick?117-yards:spot); G.off=0; G.down=key==='punt'||key==='fg'?4:1; G.toGo=10; G.score=[points,0]; f=0; U.tex.value=store[key].pic; $('banner').hidden=true; X.setupFormation(); X.clearPlayers(); X.renderBug(); paint(); lineup(); }
function dials(){ const p=P(), y=$('yards'); y.disabled=!p.g; if(p.g){ y.min=p.g[0]; y.max=p.g[1]; y.value=yards=p.g[2]; } $('gl').textContent=p.kick?'Distance':'Gain'; $('yv').textContent=p.g?yards+' yards':'Set by the play'; const fixed=p.fixed||p.goal||p.kick; $('spotSel').disabled=!!fixed; $('missBox').hidden=!p.kick; }
let want=0; async function choose(k){ const me=++want; key=k; state='loading'; vid.pause(); dials(); const b=$('snap'); b.disabled=true; b.textContent='Loading'; $('play').value=k;
  try{ await fetchPlay(k,n=>{ if(me===want) b.textContent='Loading '+(n/1e6).toFixed(1)+' MB'; }); if(me!==want) return false; vid.src=store[k].url; await new Promise((r,j)=>{ vid.onloadeddata=r; vid.onerror=()=>j(new Error('This browser could not read the video')); vid.load(); }); if(me!==want) return false;
    state='ready'; setup(); b.disabled=false; b.textContent='Snap'; note('Press Snap to run it.'); loadAhead(k); return true; }catch(e){ if(me===want){ b.textContent='Did not load'; note(e.message); } return false; } }
let done=null; function snap(){ if(state!=='ready') return; setup(); state='starting'; const b=$('snap'); b.disabled=true; b.textContent='Live'; const q=vid.getVideoPlaybackQuality?.(); vid.currentTime=0; vt=0;
  const start=()=>{ if(state!=='starting') return; state='live'; f=0; vtAt=performance.now(); U.tex.value=live; perf={t:[],drop:q?.droppedVideoFrames||0}; };
  if(vid.requestVideoFrameCallback) vid.requestVideoFrameCallback((n,m)=>{ start(); seen(n,m); }); else vid.addEventListener('playing',start,{once:true});
  vid.play().catch(e=>{ state='ready'; b.disabled=false; b.textContent='Snap'; reel=false; note('The video was not allowed to start: '+e.message); }); }
function finish(){ side=-side; if(run){ const r=run, p=perf; run=null; perf=null; state='idle'; vid.pause(); if(p&&p.t.length>40){ const fps=1000*p.t.length/p.t.reduce((a,b)=>a+b,0); window.__last={key,fps}; slow=fps<22&&Q.get('clipslow')!=='0'?slow+1:slow>=2?slow:0; } r.done(); return; }
  if(state!=='live') return; state='ready'; vid.pause(); f=A.n-1.2; const p=perf; perf=null; const b=$('banner'); b.textContent=now.say; b.className='banner '+(now.good?'good':''); b.hidden=false; if(now.pts){ points+=now.pts; G.score=[points,0]; X.renderBug(); }
  $('snap').disabled=false; $('snap').textContent='Snap again'; const t=p.t.slice(2).sort((a,b)=>a-b), avg=t.reduce((a,b)=>a+b,0)/t.length, q=vid.getVideoPlaybackQuality?.(), worst=t[Math.floor(t.length*.99)]||0, fps=1000/avg, drop=q?q.droppedVideoFrames-p.drop:null;
  window.__last={key,fps,worst,drop}; $('fps').textContent=Math.round(fps); $('slow').textContent=Math.round(worst)+' ms'; $('drop').textContent=drop==null?'Not reported':drop+' of '+A.n; note(fps>=50?'Smooth on this device.':fps>=28?'Playable on this device, but not as smooth as it should be.':'Too slow on this device.'); done&&done(); }
let reel=false; async function playAll(){ if(reel){ reel=false; $('all').textContent='Play them all'; return; } reel=true; $('all').textContent='Stop after this play'; for(const k of Object.keys(PLAYS)){ if(!reel) break; if(!await choose(k)) break; await new Promise(r=>setTimeout(r,900)); if(!reel) break; await new Promise(r=>{ done=r; snap(); }); done=null; await new Promise(r=>setTimeout(r,1500)); } reel=false; $('all').textContent='Play them all'; }
for(const k in PLAYS) $('play').add(new Option(PLAYS[k].name,k));
for(const [id,sel,v] of [['off','teamA',0],['def','teamB',4]]){ const e=$(id); if(GAME) continue; X.TEAMS.forEach((t,i)=>e.add(new Option(t.name,i))); e.value=v; const s=$(sel); s.value=v; e.addEventListener('change',()=>{ s.value=e.value; if(window.__ready) s.dispatchEvent(new Event('change')); if(state==='ready') setup(); else paint(); }); }
const relabel=()=>{ $('yv').textContent=$('yards').value+' yards'; if(state==='ready'){ yards=+$('yards').value; setup(); } };
$('yards').addEventListener('input',relabel); $('spotSel').addEventListener('change',e=>{ spot=+e.target.value; if(state==='ready') setup(); }); $('miss').addEventListener('change',e=>{ miss=e.target.checked; if(state==='ready') setup(); });
$('play').addEventListener('change',e=>{ reel=false; choose(e.target.value); }); $('snap').addEventListener('click',()=>snap()); $('all').addEventListener('click',playAll);
while(!$('hint').textContent.startsWith('Pre-snap')) await new Promise(r=>setTimeout(r,60));
if(!GAME){ $('teamA').dispatchEvent(new Event('change')); await choose('short'); } window.__ready=true;
window.__test={store,coming,moodAt(t){ const o=f; f=t; const v=mood(); f=o; return v; },flip(){ side=-side; },ball(){ const v=ball.position.clone().project(X.camera); return [v.x,v.y,ball.visible,ball.scale.x,ball.position.y,ball.position.z-(Z0())]; },choose,snap,PLAYS,get n(){return A.n},get state(){return state},setF(t){ return new Promise(r=>{ state='hold'; U.tex.value=live; f=t; vid.onseeked=()=>setTimeout(r,60); vid.currentTime=(t+.5)/A.fps; }); },set(y,m){ yards=y; miss=!!m; state='ready'; setup(); },ready(){state='ready'}};
})();
