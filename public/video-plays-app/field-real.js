/* Realistic field: one ground surface, coloured per pixel. Replaces the painted-canvas field, its grain overlay and the apron.
   Grass comes from turf-blades.jpg (close up) and turf-patches.jpg (mottling, wear); every line is computed, so it stays sharp at any distance.
   Markings are NFL size: 4 in lines, 8 in goal line, hashes 18 ft 6 in apart, 6 ft numbers 12 yd in, 6 ft white border.
   x: across the field, z: along it (goal lines at -50 and 50), 1 unit = 1 yard.  Four stadiums (VENUES below), picked on the page or with ?field=grass|turf|dome|winter.  ?field=old brings the previous field back. */
(async()=>{
if(new URLSearchParams(location.search).get('field')==='old') return;
while(!window.__x) await new Promise(r=>setTimeout(r,30));
const X=window.__x, T=X.THREE, {scene,renderer,field,grain,apron,losLine,ltgLine}=X, loader=new T.TextureLoader();
const aniso=Math.min(16,renderer.capabilities.getMaxAnisotropy());
const tile=async u=>{ const t=await loader.loadAsync(u); t.wrapS=t.wrapT=T.RepeatWrapping; t.colorSpace=T.NoColorSpace; t.anisotropy=aniso; return t; };
let blades,patches; try{ [blades,patches]=await Promise.all([tile('turf-blades.jpg'),tile('turf-patches.jpg'),document.fonts.load('800 100px "Saira Condensed"')]); }catch(e){ console.warn('grass textures did not load, keeping the old field',e); return; }

/* ---- painted artwork: end zone word, midfield mark, numbers, in one picture ---- */
const AW=2048, AH=1024, cv=document.createElement('canvas'); cv.width=AW; cv.height=AH; const g=cv.getContext('2d');
const art=new T.CanvasTexture(cv); art.colorSpace=T.SRGBColorSpace; art.anisotropy=aniso; art.flipY=false;
function fit(s,x,y,w,h,squash){ g.font='800 400px "Saira Condensed", Arial'; g.textAlign='left'; g.textBaseline='alphabetic'; const m=g.measureText(s), bw=m.actualBoundingBoxLeft+m.actualBoundingBoxRight, bh=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
  let sy=h/bh, sx=Math.min(w/bw,sy*(squash||1.25)); g.save(); g.translate(x-bw*sx/2,y-h/2); g.scale(sx,sy); g.translate(m.actualBoundingBoxLeft,m.actualBoundingBoxAscent); return ()=>g.restore(); }
function word(s,x,y,w,h,fill,edges){ const end=fit(s,x,y,w,h); g.lineJoin='round'; for(const [c,k] of edges){ g.strokeStyle=c; g.lineWidth=k; g.strokeText(s,0,0); } g.fillStyle=fill; g.fillText(s,0,0); end(); }
function paint(){ const h=X.team(0); g.clearRect(0,0,AW,AH);
  g.fillStyle=h.jersey; g.fillRect(0,0,2048,384); word(h.name.toUpperCase().split('').join('\u2009\u200a'),1024,192,1500,236,h.num,[]);
  word(h.id.split('').join('\u2009\u2009'),384,704,600,330,h.jersey,[['#eef0e8',30]]);
  g.fillStyle='#fff'; for(let i=0;i<5;i++){ const x=768+i*256, s=String((i+1)*10); for(let d=0;d<2;d++){ const end=fit(s[d],x+128+(d?56:-56),512,76,126,1.2); g.fillStyle='#fff'; g.fillText(s[d],0,0); end(); } }
  art.needsUpdate=true; }
paint(); document.getElementById('teamA').addEventListener('change',()=>setTimeout(paint,0));

const U={tBlade:{value:blades},tPatch:{value:patches},tArt:{value:art},uLos:{value:new T.Vector2(0,0)},uLtg:{value:new T.Vector2(0,0)},DARK:{value:new T.Vector3()},LITE:{value:new T.Vector3()},DRY:{value:new T.Vector3()},SOIL:{value:new T.Vector3()},uMix:{value:new T.Vector4()},uTex:{value:new T.Vector4()}}; window.__field={U,paint};
const mat=new T.MeshLambertMaterial();
mat.onBeforeCompile=sh=>{ Object.assign(sh.uniforms,U);
  sh.vertexShader='varying vec3 vW;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vW=(modelMatrix*vec4(position,1.)).xyz;');
  sh.fragmentShader=`varying vec3 vW; uniform sampler2D tBlade,tPatch,tArt; uniform vec2 uLos,uLtg;
  /* how much of this pixel a stripe of width w covers, d from its middle: thin far lines fade instead of flickering */
  float bar(float d,float w,float px){ return clamp((min(d+px*.5,w*.5)-max(d-px*.5,-w*.5))/px,0.,1.); }
  float span(float v,float a,float b,float px){ return bar(v-(a+b)*.5,b-a,px); }
  vec3 lin(vec3 c){ return pow(c,vec3(2.2)); }
  uniform vec3 DARK,LITE,DRY,SOIL; uniform vec4 uMix,uTex;\n`+sh.fragmentShader.replace('#include <map_fragment>',`
  {
    vec2 P=vW.xz; vec2 dx=dFdx(P), dy=dFdy(P); vec2 fw=abs(dx)+abs(dy)+1e-5;
    vec3 V=normalize(cameraPosition-vW); float ax=abs(P.x), az=abs(P.y);
    /* grass stands up: shift the lookup toward the eye by the height of the clump */
    vec2 par=V.xz/max(V.y,.22)*.010;
    float h0=texture2D(tBlade,P/2.).g-.5; vec2 Q=P+par*h0*2.;
    vec4 b1=texture2D(tBlade,Q/2.), b2=texture2D(tBlade,mat2(.62,.785,-.785,.62)*Q/3.3+.37);
    vec4 p1=texture2D(tPatch,P/9.), p2=texture2D(tPatch,P.yx/47.+.21), p3=texture2D(tPatch,P/140.+.6);
    float mott=p1.g-.5, broad=p2.g-.5, vast=p3.g-.5, spk=p1.b-.5+(p2.b-.5)*.5;
    float mixer=smoothstep(.35,.65,p2.r); vec4 bl=mix(b1,b2,mixer*.7); float blade=bl.r-.5, clump=bl.g-.5, dead=smoothstep(.56,.8,bl.b);
    /* tufts: the same blades drawn four times larger, brushed over each other in two directions; this is the grain a TV camera sees */
    float t1=texture2D(tBlade,(P+vec2(p2.r,p2.b)*.8)/9.).r-.5, t2=texture2D(tBlade,mat2(.88,.47,-.47,.88)*P/6.1+.13).r-.5, tuft=mix(t1,t2,smoothstep(.3,.7,p1.g));

    /* colour measured from game footage: a muted sage, in soft clouds of lighter and darker turf; mown bands are only a hint */
    float inPlay=step(az,60.)*step(ax,26.67), zz=P.y+(p1.r-.5)*.3, tri=abs(fract(zz/10.)*2.-1.)-.5;
    float band=clamp(tri*10./max(.6,fw.y*2.),-1.,1.)*inPlay*clamp(-V.z*1.5,-1.,1.);
    float cloud=.5+(mott*.95+broad*.50+vast*.45+(p1.b-.5)*.45)*uMix.y+band*uMix.x;
    vec3 grass=mix(DARK,LITE,clamp(cloud,0.,1.));
    grass=mix(grass,DRY,dead*uTex.z);
    /* light traffic down the middle: a little paler and flatter, no mud */
    float mid=exp(-P.x*P.x/70.)*(1.-.5*smoothstep(20.,52.,az))*inPlay, worn=smoothstep(.1,.8,.45+(p1.b-.5)*.8+broad*.6)*mid;
    grass=mix(grass,DRY*.82,worn*.16*min(uMix.z,1.));
    float thinG=smoothstep(.30,.95,.30+mott*.9+broad*.8+(p1.b-.5)*.5+mid*.38)*(uMix.z-1.)*step(1.,uMix.z)*inPlay; grass=mix(grass,DRY,thinG*.62);
    float div=smoothstep(.34,.60,spk*.8+(p1.r-.5)*.55+mid*.12)*(.3+mid)*uMix.w*inPlay; grass=mix(grass,SOIL,div*.6);
    float tex=1.+blade*uTex.x+clump*.2+tuft*uTex.y; grass*=max(tex,.2);
    grass*=1.-.45*smoothstep(29.5,33.6,max(ax,az-36.3));      /* settles into shade under the wall */

    /* ---- white paint ---- */
    vec2 J=P+vec2(b1.b-.5,b1.r-.5)*.035; float w=0.;
    float inX=step(ax,26.45), onF=step(az,50.05);
    float d5=(fract(J.y/5.+.5)-.5)*5.; w=max(w,bar(d5,.125,fw.y)*inX*step(az,47.6));                      /* every 5 yards */
    w=max(w,span(abs(J.y),49.95,50.18,fw.y)*step(ax,26.67));                                               /* goal lines */
    float d1=(fract(J.y+.5)-.5), hx=span(abs(J.x),3.083,3.75,fw.x)+span(abs(J.x),25.7,26.37,fw.x);
    w=max(w,bar(d1,.115,fw.y)*min(hx,1.)*step(az,49.5));                                                   /* hashes */
    w=max(w,bar(d5,.667,fw.y)*bar(abs(J.x)-3.083,.115,fw.x)*step(az,47.6));                                /* cross ticks on the 5s */
    w=max(w,bar(abs(J.y)-48.,.115,fw.y)*bar(J.x,1.,fw.x));                                                 /* conversion mark */
    float bx=span(abs(J.x),26.67,28.67,fw.x)*step(az,62.), bz=span(abs(J.y),60.,62.,fw.y)*step(ax,28.67); w=max(w,max(bx,bz));   /* border */
    /* number arrows point at the nearer goal */
    { float n=abs(fract(P.y/10.)-.5)*10., zc=floor(P.y/10.+.5)*10.; float s=sign(zc), a=(J.y-zc)*s-1.68, y=ax-13.0;
      if(abs(zc)>5.&&abs(zc)<45.) w=max(w,step(0.,a)*clamp((.23*(1.-a/.72)-abs(y))/max(fw.x,.01)+.5,0.,1.)*step(a,.72)); }

    /* ---- artwork ---- */
    vec4 A=vec4(0.); { vec2 uv=vec2(-1.), sx=vec2(0.), sy=vec2(0.); float zc=floor(P.y/10.+.5)*10.;
      if(az>50.18&&az<60.&&ax<26.67){ float z0=P.y>0.?50.:-60.; uv=vec2(.5-J.x/53.333,(1.-(J.y-z0)/10.)*.375); sx=vec2(-dx.x/53.333,-dx.y*.0375); sy=vec2(-dy.x/53.333,-dy.y*.0375); uv.y=clamp(uv.y,.004,.371); }
      else if(ax<4.6&&az<7.5){ vec2 k=vec2(768./15./2048.,640./12.5/1024.); uv=vec2(.1875+J.y*k.x,.6875-J.x*k.y); sx=vec2(dx.y*k.x,-dx.x*k.y); sy=vec2(dy.y*k.x,-dy.x*k.y); }
      else if(ax>12.62&&ax<14.72&&abs(P.y-zc)<1.95&&abs(zc)<45.){ float s=sign(P.x), i=(50.-abs(zc))/10.-1.; vec2 k=vec2(256./4./2048.,126./2./1024.);
        uv=vec2((768.+i*256.+128.)/2048.-s*(J.y-zc)*k.x,.5+(abs(J.x)-13.67)*k.y); sx=vec2(-s*dx.y*k.x,s*dx.x*k.y); sy=vec2(-s*dy.y*k.x,s*dy.x*k.y); }
      if(uv.x>=0.) A=textureGrad(tArt,uv,sx,sy); }

    if(ax<4.6&&az<7.5) w*=1.-min(1.,A.a*1.2);      /* lines stop at the logo */
    /* paint sits on the blades: tips poke through, it thins where men have been running, and it takes the texture of the grass */
    float thin=clamp(.97+blade*.40+tuft*.25-worn*.12-div*.45+(p1.r-.5)*.16,.4,1.), shade=.93+blade*.40+tuft*.22;
    vec3 col=grass; if(A.a>.003) col=mix(col,(A.rgb/max(A.a,.01)*.86+.012)*shade,A.a*thin*.95);
    col=mix(col,vec3(.80,.81,.79)*shade,w*thin);
    /* broadcast lines: added by the TV truck, so even, but the grass still shows */
    float los=bar(P.y-uLos.x,.26,fw.y)*uLos.y*step(ax,26.6), ltg=bar(P.y-uLtg.x,.3,fw.y)*uLtg.y*step(ax,26.6);
    col=mix(col,vec3(.03,.10,.36)*(.9+blade*.7),los*.8); col=mix(col,vec3(.80,.56,.03)*(.92+blade*.7),ltg*.86);
    diffuseColor.rgb=col;
  }`); };
const ground=new T.Mesh(new T.PlaneGeometry(110,200),mat); ground.rotation.x=-Math.PI/2; ground.receiveShadow=true; scene.add(ground);
ground.onBeforeRender=()=>{ U.uLos.value.set(losLine.position.z,losLine.userData.on?1:0); U.uLtg.value.set(ltgLine.position.z,ltgLine.visible?1:0); };
/* the old pieces stay in the scene (the game still moves the two lines) but are no longer drawn */
for(const o of [field,grain,apron,losLine,ltgLine]) o.layers.set(31); losLine.userData.on=true;
scene.traverse(o=>{ if(o.isMesh&&o.position.y===.005&&o.geometry.type==='PlaneGeometry') o.visible=false; });

/* ---- the stadiums ---- */
const VENUES={
 grass: {name:'Outdoor, natural grass', dark:[.042,.096,.025],lite:[.100,.172,.053],dry:[.17,.185,.075],soil:[.09,.065,.035],mix:[.30,.62,.8,.10],tex:[.80,.80,.18]},
 turf:  {name:'Outdoor, artificial turf',dark:[.036,.104,.034],lite:[.078,.160,.060],dry:[.11,.17,.08],soil:[.03,.035,.03],mix:[.17,.36,.3,0],tex:[.62,.50,.05]},
 dome:  {name:'Indoor dome, turf',       dark:[.046,.090,.021],lite:[.098,.152,.044],dry:[.14,.165,.07],soil:[.04,.045,.04],mix:[.05,.72,.5,0],tex:[.66,.74,.06],
         light:{base:'night',hemi:['#eef2f6','#5c6a55',.74],sun:['#fbfbf8',.98],from:[-5,80,-8],expo:1.0,crowd:'#b9bbc2',roof:1}},
 winter:{name:'Outdoor, late-season grass',dark:[.070,.104,.038],lite:[.140,.180,.084],dry:[.235,.205,.112],soil:[.105,.078,.048],mix:[.09,1.,2.,.9],tex:[.80,.88,.30],
         light:{base:'day',hemi:['#dfe6ee','#4a5040',.86],sun:['#f3f4f2',.62],from:[-32,46,-26],expo:.96,sky:['#aab4c0','#dfe3e7'],fog:'#cfd5db'}}};
/* the dome's closed roof: dark deck, steel trusses, rows of LED banks */
let roof=null; function makeRoof(){ const R=new T.Group(), deck=new T.Mesh(new T.PlaneGeometry(210,260),new T.MeshBasicMaterial({color:'#20242c',side:T.DoubleSide,fog:false})); deck.rotation.x=Math.PI/2; deck.position.y=57; R.add(deck);
  const steel=new T.MeshBasicMaterial({color:'#59606c',fog:false}), pale=new T.MeshBasicMaterial({color:'#373d48',fog:false}), led=new T.MeshBasicMaterial({color:'#ffffff',fog:false}), M=new T.Matrix4();
  const many=(w,h,d,mat,P)=>{ const m=new T.InstancedMesh(new T.BoxGeometry(w,h,d),mat,P.length); P.forEach((p,i)=>m.setMatrixAt(i,M.makeTranslation(p[0],p[1],p[2]))); m.frustumCulled=false; R.add(m); };
  const chord=[],thin=[],post=[],lamp=[]; for(let z=-112;z<=112;z+=16){ chord.push([0,48,z],[0,54.5,z]); for(let x=-96;x<=96;x+=8) post.push([x,51.2,z]); if(Math.abs(z)<90) for(let x=-36;x<=36;x+=6) lamp.push([x,47.3,z]); } for(let x=-96;x<=96;x+=12) thin.push([x,55.6,0]);
  many(200,.7,.7,steel,chord); many(.5,.5,240,pale,thin); many(.3,6.5,.3,steel,post); many(3.6,.35,1.1,led,lamp); scene.add(R); return R; }
const say=X.scene.fog, V3=(u,a)=>U[u].value.set(...a); let venue='';
function set(k,quiet){ if(!VENUES[k]) k='grass'; venue=k; window.__field.venue=k; const v=VENUES[k], L=v.light||{base:'day'}; V3('DARK',v.dark); V3('LITE',v.lite); V3('DRY',v.dry); V3('SOIL',v.soil); U.uMix.value.set(...v.mix); U.uTex.value.set(...v.tex,0);
  X.setLighting(L.base); const h=X.hemi, s=X.sun, K=X.LEGACY_K;
  if(L.hemi){ h.color.set(L.hemi[0]); h.groundColor.set(L.hemi[1]); h.intensity=L.hemi[2]*K; s.color.set(L.sun[0]); s.intensity=L.sun[1]*K; X.setSun(...L.from); renderer.toneMappingExposure=L.expo; }
  if(L.crowd) X.crowd.mats.forEach(m=>m.color.set(L.crowd)); if(L.sky) X.paintSky(...L.sky); if(L.fog) say.color.set(L.fog);
  if(L.roof&&!roof) roof=makeRoof(); if(roof) roof.visible=!!L.roof;
  if(!quiet) try{ localStorage.setItem('bsgm.venue',k); }catch(e){} const e=document.getElementById('venue'); if(e) e.value=k; }
{ const e=document.getElementById('venue'); if(e){ for(const k in VENUES) e.add(new Option(VENUES[k].name,k)); e.addEventListener('change',()=>set(e.value)); } }
let first=new URLSearchParams(location.search).get('field'); if(!first) try{ first=localStorage.getItem('bsgm.venue'); }catch(e){}
set(first||'grass'); Object.assign(window.__field,{set,VENUES,ready:true});
})();
