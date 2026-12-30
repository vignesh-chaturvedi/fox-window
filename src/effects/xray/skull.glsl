// A skull written as signed distances, in centimetres, in the same space as
// MediaPipe's reference face: x to the side, y up, z towards the camera.
// It is symmetric, so everything is written for x >= 0.
float ell(vec3 p, vec3 r){ float a=length(p/r), b=length(p/(r*r)); return a*(a-1.)/max(b,1e-4); }
float cap(vec3 p, vec3 a, vec3 b, float ra, float rb){ vec3 q=p-a, d=b-a; float h=clamp(dot(q,d)/dot(d,d),0.,1.); return length(q-d*h)-mix(ra,rb,h); }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float smax(float a,float b,float k){ return -smin(-a,-b,k); }
float rbox(vec3 p, vec3 b, float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }

// Eye socket: a cone that narrows towards the back and the middle.
float orbit(vec3 p){ vec3 q=p-vec3(3.2,2.42,3.4); q.xz*=rot(-.36); q.xy*=rot(-.13); float back=clamp(-q.z/5.2,0.,1.); vec2 r=vec2(1.92,1.74)*mix(1.,.28,back*back*.6+back*.4);
  float a=length(q.xy/r)-1.; vec2 e=q.xy/r; float sq=pow(pow(abs(e.x),2.6)+pow(abs(e.y),2.6),1./2.6)-1.; a=mix(a,sq,.7)*min(r.x,r.y); return max(a,-(q.z+5.2)); }
// Pear-shaped nose opening.
float nose(vec3 p){ float y=p.y+.45; float w=y<0. ? 1.28 : mix(1.28,.3,pow(clamp(y/1.95,0.,1.),1.25)); vec2 q=vec2(abs(p.x),y); float low=length(q*vec2(1.,1.02))-1.28; float high=max(q.x-w,abs(y-.98)-.98)*.8; float d=smin(low,high,.35); d=smax(d,-(length((q-vec2(0.,-1.62))*vec2(1.5,1.))-.42),.2); return max(d,-(p.z+.6)); }

float cranium(vec3 p){
  float d=ell(p-vec3(0.,5.15,-4.4),vec3(7.05,6.95,9.2));
  d=smin(d,ell(p-vec3(0.,5.1,.35),vec3(5.75,4.7,4.35)),2.2);
  d=smin(d,ell(p-vec3(0.,1.7,-7.6),vec3(5.5,4.2,5.2)),2.4);
  d=smin(d,ell(p-vec3(4.35,1.35,-4.7),vec3(2.05,2.7,2.9)),1.6);
  d=smax(d,-ell(p-vec3(8.7,2.4,.9),vec3(2.75,3.6,3.2)),1.5);
  return smax(d,-(p.y+1.6+.16*(p.z+2.)),1.6);
}
float cheek(vec3 p){
  vec3 q=p-vec3(4.55,.25,2.35); q.xz*=rot(-.55); float d=ell(q,vec3(1.55,1.15,.78));
  d=smin(d,cap(p,vec3(4.95,.9,2.2),vec3(5.35,3.5,1.75),.48,.5),1.);
  d=smin(d,cap(p,vec3(5.35,.1,1.5),vec3(6.55,.3,-1.),.46,.34),.8);
  return smin(d,cap(p,vec3(6.55,.3,-1.),vec3(6.2,.6,-3.6),.34,.45),.4);
}
float maxilla(vec3 p){
  float d=ell(p-vec3(0.,-.4,1.9),vec3(3.7,3.1,2.75));
  d=smin(d,cap(p,vec3(1.15,3.4,3.9),vec3(1.55,-.6,4.1),.55,.6),.8);
  float a=atan(p.x,max(p.z-.1,1e-3)); vec2 arch=vec2(2.75*sin(min(a,1.6)),.1+4.05*cos(min(a,1.6)));
  float ridge=length(vec2(length(p.xz-arch),(p.y+2.95)*.62))-.62; return smin(d,ridge,.8);
}
float brow(vec3 p){ float d=cap(p,vec3(.7,3.95,4.35),vec3(3.2,4.55,3.85),.62,.5); d=smin(d,cap(p,vec3(3.2,4.55,3.85),vec3(5.3,3.6,2.05),.5,.48),.4); return smin(d,cap(p,vec3(0.,3.5,4.5),vec3(0.,1.25,5.55),.62,.34),.6); }
float skullSolid(vec3 p){
  float d=cranium(p); d=smin(d,maxilla(p),.9); d=smin(d,cheek(p),.7); d=smin(d,brow(p),.8);
  d=smin(d,ell(p-vec3(5.15,-1.15,-4.6),vec3(.95,1.75,1.2)),1.3);
  d=smin(d,ell(p-vec3(4.5,2.3,-.1),vec3(1.05,2.3,2.7)),.9);
  d=smax(d,-orbit(p),.28); d=smax(d,-nose(p),.22);
  return d;
}
// Teeth sit along one arch. i counts from the middle, 0 to 7.
const float UP[8]=float[8](0.8600,0.6600,0.7600,0.7000,0.6800,1.0200,0.9600,0.8600);
const float LO[8]=float[8](0.5400,0.5800,0.6800,0.7000,0.7200,1.0800,1.0200,0.9600);
const float UP_AT[8]=float[8](0.1452,0.3914,0.6032,0.8030,0.9788,1.1831,1.4105,1.6154);
const float LO_AT[8]=float[8](0.0991,0.2995,0.5102,0.7213,0.9209,1.1559,1.4153,1.6542);
vec4 teeth(vec3 p,bool upper){ // x: crown distance, y: root distance, z: pulp distance
  float crown=1e3,root=1e3,pulp=1e3; float bite=upper?-4.28:-4.34;
  float A=upper?2.95:2.72, B=upper?4.45:4.15;
  for(int i=0;i<8;i++){ float w=upper?UP[i]:LO[i]; float a=upper?UP_AT[i]:LO_AT[i];
    vec3 c=vec3(A*sin(a),0.,.05+B*cos(a)); vec2 t=normalize(vec2(A*cos(a),-B*sin(a)));
    vec3 q=p-c; q.xz=vec2(dot(q.xz,t),dot(q.xz,vec2(-t.y,t.x))); q.y=upper?(p.y-bite):(bite-p.y);
    float molar=step(4.5,float(i)); float canine=float(i==2); float tall=mix(.98,.72,molar)+.1*canine; float deep=mix(i<3?.3:.42,.52,molar);
    vec3 b=q-vec3(0.,tall*.5-.08*canine,0.); b.x/=mix(1.,.86,smoothstep(0.,tall,b.y+tall*.5)); 
    crown=min(crown,rbox(b,vec3(w*.5-.025,tall*.5,deep),.17));
    float lng=mix(1.35,1.15,molar)+.35*canine; vec3 r0=vec3(0.,tall*.8,0.);
    float r= molar>.5 ? min(cap(q,r0+vec3(-.2,0,0),vec3(-.3,tall+lng,0),.23,.1),cap(q,r0+vec3(.2,0,0),vec3(.27,tall+lng,0),.23,.1)) : cap(q,r0,vec3(.03,tall+lng,-.05),w*.36,.11);
    root=min(root,r); pulp=min(pulp,cap(q,vec3(0,tall*.5,0),vec3(0,tall+lng*.8,0),.07,.03)); }
  return vec4(crown,root,pulp,0.); }
float enamel(vec3 p){ return mix(5.2,2.3,smoothstep(1.4,3.,p.x)); }

// The jaw's body: one tall bar that follows a curve seen from above. Each point
// holds x, z, the height of the bar's middle and half its height.
const vec4 JAW[7]=vec4[7](vec4(0.,3.72,-7.28,1.04),vec4(1.05,3.6,-7.24,1.02),vec4(2.,3.05,-7.1,1.),vec4(2.8,2.1,-6.88,.99),vec4(3.5,.95,-6.56,1.),vec4(4.2,-.35,-6.08,1.05),vec4(4.8,-1.7,-5.4,1.16));
float jawBody(vec3 p){ float best=1e3; vec2 m=vec2(0.); for(int i=0;i<6;i++){ vec4 a=JAW[i],d=JAW[i+1]-a; vec2 q=p.xz-a.xy; float h=clamp(dot(q,d.xy)/dot(d.xy,d.xy),0.,1.); float l=length(q-d.xy*h); if(l<best){ best=l; m=a.zw+d.zw*h; } }
  vec2 e=max(vec2(best,abs(p.y-m.x)-m.y),0.); return length(e)-.47; }
float jawSolid(vec3 p){
  float d=jawBody(p);
  d=smin(d,ell(p-vec3(0.,-8.05,3.72),vec3(1.5,.82,.86)),1.);
  d=smin(d,ell(p-vec3(1.25,-8.2,3.55),vec3(.8,.55,.65)),.8);
  // ramus: a flat plate that climbs to the ear, notched at the top
  vec3 r=p-vec3(4.95,-2.75,-1.5); r.zy*=rot(-.2); r.x-=.09*r.y; float ramus=rbox(r,vec3(.34,3.05,1.45),.3);
  ramus=smax(ramus,-(length(vec2(r.z-.1,r.y-3.35))-1.05),.35); d=smin(d,ramus,1.2);
  d=smin(d,cap(p,vec3(5.2,-1.,-2.55),vec3(5.4,.2,-2.75),.42,.5),.5);
  return smin(d,ell(p-vec3(5.4,.35,-2.75),vec3(.98,.46,.5)),.35);
}
float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float solidIn(float d){ return smoothstep(.08,-.08,d); }
// Dense outer wall, spongy inside, hollow further in.
float bone(float d,float wall,float inside){ float in_=solidIn(d); return in_*mix(inside,1.,smoothstep(-wall-.12,-wall+.05,d)); }

vec4 sculpt(vec3 p){
  p.x=abs(p.x);
  vec4 up=teeth(p,true), lo=teeth(p,false);
  float s=skullSolid(p); float sponge=.75+.5*noise(p*3.1);
  // braincase, sinuses and nasal cavity are hollow
  float brain=ell(p-vec3(0.,5.2,-4.6),vec3(6.55,6.4,8.6)); float sinus=ell(p-vec3(2.55,-.1,1.7),vec3(1.35,1.75,1.7)); float front=ell(p-vec3(1.25,4.55,3.75),vec3(1.25,.85,.5)); float mouth=ell(p-vec3(0.,-3.6,.9),vec3(2.35,1.,3.2));
  float hollow=min(min(brain,sinus),min(front,mouth)); float body=smax(s,-hollow,.15);
  float skull=bone(body,.26,.34*sponge);
  skull=max(skull,.55*solidIn(max(max(p.x-.09,abs(p.y+.3)-2.),abs(p.z-2.2)-2.1))); // septum
  skull=max(skull,.9*solidIn(cap(p,vec3(5.4,.5,-3.7),vec3(1.5,.7,-2.1),.75,.45)));  // petrous ridge
  skull=max(skull,1.25*solidIn(up.y)); skull=mix(skull,enamel(p),solidIn(up.x)); skull*=1.-.65*solidIn(up.z);
  float j=jawSolid(p); float jaw=bone(j,.24,.36*sponge); jaw=max(jaw,1.25*solidIn(lo.y)); jaw=mix(jaw,enamel(p),solidIn(lo.x)); jaw*=1.-.65*solidIn(lo.z);
  float surf=min(smin(s,up.y+.12,.25),up.x); float jsurf=min(smin(j,lo.y+.12,.25),lo.x);
  return vec4(skull,jaw,surf,jsurf);
}
