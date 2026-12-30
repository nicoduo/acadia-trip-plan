/* Figurita dificil: the holographic foil of Juegos Nico.
   <fig-seal a="eye" b="dagger"></fig-seal>  a round seal with two hidden pictures; drag or tilt to switch
   <fig-foil></fig-foil>                     foil filling its parent; add the attribute "calm" to put text on it,
                                             shape="..." to change its outline and icon="..." for a picture on it
   <fig-icon shape="nube" icon="pregunta">   the same outline and picture, small and in flat ink
   Also sets --foil-img on :root, used by buttons while they are pressed.
   Source of truth: estilo/figurita.js in nicoduo/acadia-trip-plan. */
(() => {
'use strict';
if (customElements.get('fig-seal')) return;
const T=6.28318;
/* the metal of each palette: shadow, light, tint. The palette is the nearest data-palette attribute. */
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
const METAL={billete:['#bd8f45','#fff4c9',[1.08,.9,.8]],sobremesa:['#68747c','#eef4f2',[1,1,1]],kiosco:['#7e8791','#ffffff',[.9,1,1.05]],pileta:['#5a86ad','#e9fbff',[.8,1,1.1]],truco:['#a5674a','#ffe6d6',[1.1,.92,.92]],patio:['#8f4f33','#ffe3c4',[1.05,.95,.85]]};
const palette=el=>{const p=el.closest('[data-palette]');return METAL[p&&p.dataset.palette]||METAL.billete};
const poly=(c,a)=>{c.beginPath();a.forEach((q,i)=>i?c.lineTo(...q):c.moveTo(...q));c.closePath()};
const hole=(c,f)=>{c.save();c.globalCompositeOperation='destination-out';f();c.restore()};
const dot=(c,x,y,r)=>{c.beginPath();c.arc(x,y,r,0,T);c.fill()};
const word=(c,s,z,y=0,f='900',ff='"Sansita Swashed",Georgia,serif')=>{c.font=`${f} ${z}px ${ff}`;c.textAlign='center';c.textBaseline='middle';c.fillText(s,0,y)};
const pic={
eye(c){c.beginPath();c.moveTo(-36,2);c.quadraticCurveTo(0,-38,36,2);c.quadraticCurveTo(0,38,-36,2);c.fill();hole(c,()=>dot(c,0,1,15));dot(c,0,1,10);hole(c,()=>dot(c,4,-3,3.2));
 c.lineWidth=5;c.lineCap='round';[-24,-9,9,24].forEach(x=>{c.beginPath();c.moveTo(x*.95,-24+Math.abs(x)*.22);c.lineTo(x*1.2,-33+Math.abs(x)*.25);c.stroke()})},
dagger(c){c.rotate(.6);poly(c,[[-8,-4],[8,-4],[7,24],[0,40],[-7,24]]);c.fill();hole(c,()=>{c.fillRect(-1.2,0,2.4,26)});c.beginPath();c.roundRect(-20,-12,40,8,4);c.fill();c.beginPath();c.roundRect(-5,-32,10,21,3);c.fill();dot(c,0,-34,7.5);hole(c,()=>{c.fillRect(-5,-26,10,2.4);c.fillRect(-5,-20,10,2.4)})},
mouth(c){c.beginPath();c.moveTo(-37,-6);c.bezierCurveTo(-24,-20,-12,-28,0,-19);c.bezierCurveTo(12,-28,24,-20,37,-6);c.bezierCurveTo(26,24,12,32,0,32);c.bezierCurveTo(-12,32,-26,24,-37,-6);c.fill();
 hole(c,()=>{c.beginPath();c.moveTo(-27,-5);c.quadraticCurveTo(0,-14,27,-5);c.quadraticCurveTo(16,21,0,21);c.quadraticCurveTo(-16,21,-27,-5);c.fill()});
 c.beginPath();c.moveTo(-22,-5);c.quadraticCurveTo(0,-12,22,-5);c.lineTo(19,2);c.quadraticCurveTo(0,-3,-19,2);c.fill();c.beginPath();c.ellipse(0,15,11,5,0,0,T);c.fill()},
nose(c){c.beginPath();c.moveTo(-34,-16);c.bezierCurveTo(-32,-40,0,-42,6,-20);c.lineTo(8,-9);c.lineTo(38,-13);c.quadraticCurveTo(44,-7,38,-2);c.lineTo(9,5);c.lineTo(11,10);c.lineTo(5,14);c.lineTo(9,19);c.quadraticCurveTo(7,31,-6,29);c.lineTo(-10,38);c.lineTo(-32,38);c.quadraticCurveTo(-25,18,-31,6);c.quadraticCurveTo(-35,-4,-34,-16);c.fill();hole(c,()=>{dot(c,-3,-13,4.6);c.lineWidth=3;c.lineCap='round';c.beginPath();c.moveTo(-6,15);c.lineTo(4,14);c.stroke();c.beginPath();c.arc(-21,-4,5,1.6,5.2);c.stroke()})},
mate(c){c.lineWidth=5;c.lineCap='round';c.beginPath();c.moveTo(4,-14);c.lineTo(17,-37);c.lineTo(27,-39);c.stroke();c.beginPath();c.moveTo(-18,-14);c.bezierCurveTo(-36,8,-26,36,0,36);c.bezierCurveTo(26,36,36,8,18,-14);c.fill();c.beginPath();c.roundRect(-22,-21,44,9,4);c.fill();hole(c,()=>{c.fillRect(-21,-11,42,2.6);c.lineWidth=3.4;c.beginPath();c.arc(-1,10,18,2.3,3.5);c.stroke()})},
gracias(c){c.rotate(-.12);word(c,'¡Gracias!',19)},
chute(c){c.beginPath();c.moveTo(-34,-6);c.bezierCurveTo(-32,-46,32,-46,34,-6);c.quadraticCurveTo(26,-13,17,-6);c.quadraticCurveTo(9,-13,0,-6);c.quadraticCurveTo(-9,-13,-17,-6);c.quadraticCurveTo(-26,-13,-34,-6);c.fill();c.lineWidth=2;[-33,-16,16,33].forEach(x=>{c.beginPath();c.moveTo(x,-7);c.lineTo(0,20);c.stroke()});dot(c,0,20,5);c.beginPath();c.roundRect(-5,24,10,14,4);c.fill()},
face(c){dot(c,0,0,35);hole(c,()=>{dot(c,-13,-7,5);dot(c,13,-7,5);c.lineWidth=5;c.lineCap='round';c.beginPath();c.arc(0,3,17,.35,2.79);c.stroke()})},
impostor(c){dot(c,0,0,35);hole(c,()=>{c.beginPath();c.moveTo(-40,-19);c.quadraticCurveTo(-18,-22,0,-15);c.quadraticCurveTo(18,-22,40,-19);c.bezierCurveTo(38,4,12,10,0,-1);c.bezierCurveTo(-12,10,-38,4,-40,-19);c.fill();c.lineWidth=5;c.lineCap='round';c.beginPath();c.moveTo(-12,19);c.quadraticCurveTo(6,24,15,12);c.stroke()});
 [-1,1].forEach(s=>{c.beginPath();c.ellipse(s*15,-9,8,4.6,s*.2,0,T);c.fill()})},
globo(c){c.beginPath();c.roundRect(-34,-31,68,48,20);c.fill();poly(c,[[-20,10],[-21,37],[4,14]]);c.fill();hole(c,()=>[-16,0,16].forEach(x=>dot(c,x,-7,5)))},
corazon(c){c.beginPath();c.roundRect(-34,-31,68,48,20);c.fill();poly(c,[[20,10],[21,37],[-4,14]]);c.fill();hole(c,()=>{c.beginPath();c.moveTo(0,11);c.bezierCurveTo(-30,-8,-14,-32,0,-17);c.bezierCurveTo(14,-32,30,-8,0,11);c.fill()})},
puntos(c){[-27,0,27].forEach(x=>dot(c,x,0,10))},
pregunta(c){word(c,'?',84,4)},
mesa(c){dot(c,0,0,24);hole(c,()=>[0,1,2,3].forEach(i=>dot(c,Math.cos(i*T/4)*14,Math.sin(i*T/4)*14,5)));c.lineWidth=9;c.lineCap='round';for(let i=0;i<4;i++){c.beginPath();c.arc(0,0,36,i*T/4-.42,i*T/4+.42);c.stroke()}},
rayo(c){poly(c,[[9,-38],[-23,7],[-3,7],[-9,38],[23,-9],[3,-9]]);c.lineJoin='round';c.lineWidth=4;c.fill();c.stroke()},
amor(c){c.beginPath();c.moveTo(0,33);c.bezierCurveTo(-60,-6,-28,-50,0,-19);c.bezierCurveTo(28,-50,60,-6,0,33);c.fill()},
camara(c){c.beginPath();c.roundRect(-35,-19,70,48,11);c.fill();c.beginPath();c.roundRect(-14,-30,28,18,6);c.fill();hole(c,()=>{dot(c,0,5,16);dot(c,25,-9,3.4)});dot(c,0,5,9.5)},
target(c){dot(c,0,0,34);hole(c,()=>dot(c,0,0,25.5));dot(c,0,0,17.5);hole(c,()=>dot(c,0,0,9));dot(c,0,0,4)},
};
const scal=(c,R)=>{c.beginPath();for(let i=0;i<=240;i++){const a=i/240*T,r=R*(.925+.075*Math.pow(Math.abs(Math.cos(a*5)),.7));c[i?'lineTo':'moveTo'](Math.cos(a)*r,Math.sin(a)*r)}c.closePath()};
const lobed=(w,h,rad,size,dep)=>{const W=w-2*dep,H=h-2*dep,R=Math.min(rad,W/2,H/2),q=Math.PI*R/2,a=W-2*R,b=H-2*R,L=2*a+2*b+4*q,n=Math.max(8,Math.round(L/size));
const at=d=>{d=(d+L)%L;const g=[[a,t=>[R+t,0]],[q,t=>[W-R+Math.sin(t/R)*R,R-Math.cos(t/R)*R]],[b,t=>[W,R+t]],[q,t=>[W-R+Math.cos(t/R)*R,H-R+Math.sin(t/R)*R]],[a,t=>[W-R-t,H]],[q,t=>[R-Math.sin(t/R)*R,H-R+Math.cos(t/R)*R]],[b,t=>[0,H-R-t]],[q,t=>[R-Math.cos(t/R)*R,R-Math.sin(t/R)*R]]];
for(const[len,f]of g){if(d<=len)return f(d);d-=len}return[R,0]};
const o=new Path2D();let p=at(a/2);o.moveTo(p[0]+dep,p[1]+dep);for(let i=1;i<=n;i++){const z=at(a/2+i*L/n),x=z[0]-p[0],y=z[1]-p[1],l=Math.hypot(x,y)||1,k=dep*1.9;o.bezierCurveTo(p[0]+dep+y/l*k*.75+x*.08,p[1]+dep-x/l*k*.75+y*.08,z[0]+dep+y/l*k*.75-x*.08,z[1]+dep-x/l*k*.75-y*.08,z[0]+dep,z[1]+dep);p=z}o.closePath();return o};

/* outlines a foil can take; d is one CSS pixel. The text area of each is up to the page. */
const SHAPE={
lobulos:(w,h,d)=>lobed(w,h,34*d,30*d,6*d),
nube:(w,h,d)=>lobed(w,h,58*d,66*d,13*d),
globo(w,h,d){const o=new Path2D(),t=28*d,b=h-t,r=Math.min(46*d,b/2),x=w*.2;o.moveTo(r,0);o.arcTo(w,0,w,b,r);o.arcTo(w,b,0,b,r);o.lineTo(x+44*d,b);o.quadraticCurveTo(x+20*d,b+6*d,x-6*d,h);o.quadraticCurveTo(x+4*d,b+10*d,x,b);o.arcTo(0,b,0,0,r);o.arcTo(0,0,w,0,r);o.closePath();return o},
redonda(w,h){const o=new Path2D(),q=v=>Math.sign(v)*Math.pow(Math.abs(v),2/2.9);for(let i=0;i<180;i++){const a=i/180*T;o[i?'lineTo':'moveTo'](w/2+q(Math.cos(a))*w/2,h/2+q(Math.sin(a))*h/2)}o.closePath();return o},
estallido(w,h,d){const o=new Path2D(),k=15*d,side=(x,y,X,Y,nx,ny)=>{const n=Math.max(3,Math.round(Math.hypot(X-x,Y-y)/(40*d))),a=[];for(let i=0;i<n;i++){const f=i/n,g=(i+.5)/n;a.push([x+(X-x)*f,y+(Y-y)*f],[x+(X-x)*g+nx*k,y+(Y-y)*g+ny*k])}return a};
const p=[...side(k,k,w-k,k,0,-1),...side(w-k,k,w-k,h-k,1,0),...side(w-k,h-k,k,h-k,0,1),...side(k,h-k,k,k,-1,0)],m=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2],n=p.length;
o.moveTo(...m(p[n-1],p[0]));p.forEach((v,i)=>{const e=m(v,p[(i+1)%n]);o.arcTo(v[0],v[1],e[0],e[1],3.5*d);o.lineTo(...e)});o.closePath();return o},
estampilla(w,h,d){const o=new Path2D(),r=7*d,q=20*d,row=(x,y,X,Y,a)=>{const L=Math.hypot(X-x,Y-y),n=Math.max(2,Math.round(L/(24*d))),ux=(X-x)/L,uy=(Y-y)/L;for(let i=0;i<n;i++){const s=L*(i+.5)/n;o.lineTo(x+ux*(s-r),y+uy*(s-r));o.arc(x+ux*s,y+uy*s,r,a+Math.PI,a,true)}o.lineTo(X,Y)};
o.moveTo(q,0);row(q,0,w-q,0,0);o.arcTo(w,0,w,q,q);row(w,q,w,h-q,T/4);o.arcTo(w,h,w-q,h,q);row(w-q,h,q,h,T/2);o.arcTo(0,h,0,h-q,q);row(0,h-q,0,q,T*3/4);o.arcTo(0,0,q,0,q);o.closePath();return o},
marco(w,h,d){const o=new Path2D(),r=30*d,c=9*d;o.moveTo(r+c,0);o.lineTo(w-r-c,0);o.quadraticCurveTo(w-r,0,w-r,c);o.quadraticCurveTo(w-r+2*d,r-2*d,w-c,r);o.quadraticCurveTo(w,r,w,r+c);o.lineTo(w,h-r-c);o.quadraticCurveTo(w,h-r,w-c,h-r);o.quadraticCurveTo(w-r+2*d,h-r+2*d,w-r,h-c);o.quadraticCurveTo(w-r,h,w-r-c,h);o.lineTo(r+c,h);o.quadraticCurveTo(r,h,r,h-c);o.quadraticCurveTo(r-2*d,h-r+2*d,c,h-r);o.quadraticCurveTo(0,h-r,0,h-r-c);o.lineTo(0,r+c);o.quadraticCurveTo(0,r,c,r);o.quadraticCurveTo(r-2*d,r-2*d,r,c);o.quadraticCurveTo(r,0,r+c,0);o.closePath();return o}
};
/* a picture in one flat color, on its own layer because pictures cut holes in themselves */
const stamp=(c,name,x,y,size,col)=>{const o=document.createElement('canvas');o.width=o.height=Math.ceil(size);const k=o.getContext('2d');k.fillStyle=k.strokeStyle=col;k.translate(size/2,size/2);k.scale(size/100,size/100);pic[name](k);c.drawImage(o,x-size/2,y-size/2)};

/* one WebGL context draws every foil; each element copies the result to its own canvas */
const gc=document.createElement('canvas'),gl=gc.getContext('webgl',{premultipliedAlpha:false});const U={};let blank=null;
if(gl){
const V='attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const F=`precision highp float;uniform sampler2D m;uniform vec2 r,t;uniform vec3 lo,hi,tint;uniform float cut;
float hs(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13);}
vec3 bump(vec3 x){return max(vec3(0.),1.-x*x);}
vec3 sp(float h){return bump(4.*(h-vec3(.72,.5,.27)));}
void main(){vec2 uv=gl_FragCoord.xy/r,p=(uv-.5)*vec2(r.x/r.y,1.);float a=atan(p.y,p.x),l=length(p);
vec2 c=floor(p*70.);float h=hs(c+91.),g,tex;
if(cut<.5){g=floor(h*7.)/7.*3.1416;vec2 q=fract(p*70.)-.5;tex=1.-smoothstep(.3,.62,length(q))*.5;}
else if(cut<1.5){float s=floor(a/6.28318*60.+.5);g=s*.733;tex=.9+.1*sin(l*330.);}
else{float w=l+.022*sin(a*10.)+.012*sin(a*20.+l*30.);g=floor(w*26.)*.62+a;tex=.86+.14*sin(w*330.);}
vec2 d=vec2(cos(g),sin(g));
float q=abs(dot(p-t*.55,d))*1.75+.12*t.x;
vec3 s=sp(fract(q))+sp(fract(q-.5)*1.)*.18;
float sh=.5+.5*cos((p.x*.9+p.y*.6-t.x*.8+t.y*.4)*4.6+dot(d,vec2(.5,.3)));
vec3 met=mix(lo,hi,sh*.85+.1)*tex;
float k=clamp(max(s.r,max(s.g,s.b)),0.,1.)*.74;if(r.x>r.y*1.2)k*=1.-.72*smoothstep(.1,.42,t.x);
vec3 col=mix(met,met*.28+s*tint*.95*tex,k);
if(cut<.5)col+=step(.975,hs(c+floor(t.x*9.)+floor(t.y*9.)))*.5;
vec4 k4=texture2D(m,uv);
float A=k4.r*smoothstep(.1,.42,-t.x),B=k4.g*smoothstep(.1,.42,t.x);
vec3 dk=lo*.13+s*tint*.16;
col=mix(col,dk,max(A,B)*.96);
col=mix(col,hi*(.7+.3*sh),k4.b*.75);
gl_FragColor=vec4(col,1.);}`;
const sh=(t,q)=>{const o=gl.createShader(t);gl.shaderSource(o,q);gl.compileShader(o);return o};
const pr=gl.createProgram();gl.attachShader(pr,sh(gl.VERTEX_SHADER,V));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,F));gl.linkProgram(pr);gl.useProgram(pr);
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
const al=gl.getAttribLocation(pr,'a');gl.enableVertexAttribArray(al);gl.vertexAttribPointer(al,2,gl.FLOAT,false,0,0);
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
for(const n of['r','t','lo','hi','tint','cut'])U[n]=gl.getUniformLocation(pr,n);
gl.uniform1f(U.cut,1);
blank=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,blank);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))}
/* fills c (w x h) with metal at tilt x,y; a plain gradient when WebGL is missing */
const metal=(c,w,h,m,x,y,P)=>{
if(!gl){const g=c.createLinearGradient(0,0,w,h);g.addColorStop(0,P[0]);g.addColorStop(.5,P[1]);g.addColorStop(1,P[0]);c.fillStyle=g;c.fillRect(0,0,w,h);if(m)c.drawImage(x<0?m.la:m.lb,0,0,w,h);return}
if(gc.width!==w||gc.height!==h){gc.width=w;gc.height=h}gl.viewport(0,0,w,h);gl.bindTexture(gl.TEXTURE_2D,m?m.tx:blank);gl.uniform2f(U.r,w,h);gl.uniform2f(U.t,x,y);gl.uniform3fv(U.lo,hex(P[0]));gl.uniform3fv(U.hi,hex(P[1]));gl.uniform3fv(U.tint,P[2]);gl.drawArrays(gl.TRIANGLES,0,3);c.drawImage(gc,0,0)};
const masks={};
const mask=(a,b)=>{const id=a+b;if(masks[id])return masks[id];
const lay=(f,col)=>{const o=document.createElement('canvas');o.width=o.height=512;const c=o.getContext('2d');c.fillStyle=c.strokeStyle=col;c.translate(256,256);c.scale(5.12,5.12);f(c);return o};
const rim=c=>{c.lineWidth=.9;scal(c,43.5);c.stroke()};
if(!gl)return masks[id]={la:lay(pic[a],'#222'),lb:lay(pic[b],'#222')};
const o=document.createElement('canvas');o.width=o.height=512;const c=o.getContext('2d');c.fillStyle='#000';c.fillRect(0,0,512,512);c.globalCompositeOperation='lighter';
c.drawImage(lay(pic[a],'#f00'),0,0);c.drawImage(lay(pic[b],'#0f0'),0,0);c.drawImage(lay(rim,'#00f'),0,0);
const tx=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tx);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,o);
for(const[k,v]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);
return masks[id]={tx}};

const live=new Set(),memo={},still=matchMedia('(prefers-reduced-motion:reduce)');let raf=0;
const tick=()=>{raf=0;let go=false;for(const e of live){const s=e.s,k=still.matches?1:.16;s.x+=(s.X-s.x)*k;s.y+=(s.Y-s.y)*k;const mv=Math.abs(s.X-s.x)+Math.abs(s.Y-s.y)>.003;if(mv||e.dirty){e.dirty=false;e.paint()}go=go||mv}if(go)raf=requestAnimationFrame(tick)};
const kick=()=>{raf=raf||requestAnimationFrame(tick)};
const ro=new ResizeObserver(es=>{for(const e of es)e.target.dirty=true;kick()});
const clamp=v=>Math.max(-1,Math.min(1,v));
class Base extends HTMLElement{
connectedCallback(){if(!this.cv){this.cv=document.createElement('canvas');this.cv.style.cssText='display:block;width:100%;height:100%';this.append(this.cv);this.setAttribute('aria-hidden','true')}
/* the games redraw their HTML often: the tilt is remembered by key so the foil does not jump */
const key=this.getAttribute('key')||this.localName+(this.getAttribute('a')||'')+(this.getAttribute('b')||'');const x=this.rest();
this.s=memo[key]=memo[key]||{x,y:.1,X:x,Y:.1};this.init&&this.init();live.add(this);ro.observe(this);this.paint();kick()}
disconnectedCallback(){live.delete(this);ro.unobserve(this)}
size(){const d=Math.min(devicePixelRatio||1,2),w=Math.round(this.clientWidth*d),h=Math.round(this.clientHeight*d);if(w&&h&&(this.cv.width!==w||this.cv.height!==h)){this.cv.width=w;this.cv.height=h}return[w,h,d]}
}
customElements.define('fig-seal',class extends Base{
rest(){return this.hasAttribute('flip')?.62:-.62}
init(){if(this.wired)return;this.wired=true;const mv=e=>{const b=this.getBoundingClientRect();this.s.X=clamp(((e.clientX-b.left)/b.width-.5)*2.1);this.s.Y=clamp((.5-(e.clientY-b.top)/b.height)*1.4);kick()};this.addEventListener('pointermove',mv);this.addEventListener('pointerdown',mv)}
paint(){const[w]=this.size();if(!w)return;const c=this.cv.getContext('2d'),R=w*.47,o=w*.018;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,w,w);c.translate(w/2,w/2);
c.save();c.translate(o*.6,o);c.fillStyle='rgba(0,0,0,.28)';scal(c,R);c.fill();c.restore();
c.save();scal(c,R);c.clip();c.translate(-w/2,-w/2);metal(c,w,w,mask(this.getAttribute('a'),this.getAttribute('b')),this.s.x,this.s.y,palette(this));c.restore()}});
customElements.define('fig-foil',class extends Base{
static get observedAttributes(){return['calm']}
attributeChangedCallback(){if(this.s){this.s.X=this.rest();kick()}}
rest(){return this.hasAttribute('calm')?.8:0}
init(){this.s.X=this.rest()}
paint(){const[w,h,d]=this.size();if(!w||!h)return;const c=this.cv.getContext('2d'),W=w-3*d,H=h-5*d;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,w,h);const f=this.getAttribute('shape')||'lobulos',k=w+'x'+h+f;if(this.k!==k){this.k=k;this.g=SHAPE[f](W,H,d)}
c.save();c.translate(1.5*d,3*d);c.fillStyle='rgba(0,0,0,.28)';c.fill(this.g);c.restore();c.save();c.clip(this.g);
/* the shader calms down only on wide shapes, so draw wide and stretch */
const q=Math.min(h,Math.floor(w/1.3));if(!this.t)this.t=document.createElement('canvas');this.t.width=w;this.t.height=q;metal(this.t.getContext('2d'),w,q,null,this.s.x,this.s.y,palette(this));c.drawImage(this.t,0,0,w,h);
if(this.s.x>0){c.fillStyle=`rgba(255,255,255,${Math.min(.42,this.s.x*.5)})`;c.fillRect(0,0,w,h)}
const pi=this.getAttribute('icon'),al=1-this.s.x/.4;if(pi&&al>0){c.globalAlpha=Math.min(1,al);stamp(c,pi,W/2,H*.4,Math.min(W*.5,H*.56),getComputedStyle(this).getPropertyValue('--ink').trim()||'#07333c')}
c.restore()}});
customElements.define('fig-icon',class extends Base{
rest(){return 0}
paint(){const[w,h]=this.size();if(!w||!h)return;const c=this.cv.getContext('2d'),st=getComputedStyle(this),f=this.getAttribute('shape'),d=w/190;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,w,h);
c.fillStyle=st.getPropertyValue('--ink').trim();c.fill(SHAPE[f](w,h,d));stamp(c,this.getAttribute('icon'),w/2,h*(f==='globo'?.42:.5),h*.62,st.getPropertyValue('--paper').trim())}});
/* pictures made of letters need the font */
document.fonts&&document.fonts.load('900 40px "Sansita Swashed"','?').then(()=>{for(const e of live)e.dirty=true;kick()},()=>{});
/* phones that share their tilt without asking (Android) move every seal */
addEventListener('deviceorientation',e=>{if(e.gamma==null)return;for(const el of live)if(el.localName==='fig-seal'){el.s.X=clamp(e.gamma/28);el.s.Y=clamp((e.beta-40)/45)}kick()});
/* pressed buttons turn to foil */
{const o=document.createElement('canvas');o.width=600;o.height=130;const c=o.getContext('2d');metal(c,600,130,null,.85,.3,palette(document.documentElement));c.fillStyle='rgba(255,255,255,.25)';c.fillRect(0,0,600,130);document.documentElement.style.setProperty('--foil-img',`url(${o.toDataURL('image/jpeg',.85)})`)}
addEventListener('pointerdown',e=>{const b=e.target.closest&&e.target.closest('button');if(b&&!b.disabled){b.classList.add('lit');setTimeout(()=>b.classList.remove('lit'),280)}},true);
document.addEventListener('touchstart',()=>{},{passive:true});
})();
