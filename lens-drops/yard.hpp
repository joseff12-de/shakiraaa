// The wet garage lane: static geometry, the soldier, the camouflage net and their materials.
// Metres. X right, Y up, Z down the lane.
#pragma once
#include "film.hpp"
#include <thread>

enum Mat{GROUND,BRICK,PAINT,CONCRETE,FACADE,GLASS,BARK,CAMO,GEAR,SKIN,STEEL,CORD};
const V sun=unit(V(-.5f,.72f,-.48f));

template<class F>void rows(int h,F f){
 int n=max(1u,std::thread::hardware_concurrency());vector<std::thread> pool;
 for(int k=0;k<n;k++)pool.emplace_back([=]{for(int y=k;y<h;y+=n)f(y);});
 for(auto&t:pool)t.join();
}
// Overcast sky with thin bright breaks.
inline V sky(V d){
 float h=up(d.y),k=1/(h+.18f);
 float c=fbm(d.x*k*1.3f,d.z*k*1.3f,6,.55f);
 return mix(V(.56,.59,.62),V(.42,.47,.54),ss(0,.7,h))+V(.2,.2,.19)*ss(-.1,.8,c)-V(.1,.095,.085)*ss(0,-.7,c);
}

// Superellipsoid: e=1 is an ellipsoid, smaller values square it off.
inline void pad(Mesh& m,int mat,V p,V r,V c,float e=.35f,Axes a={},int n=24){
 m.globe(mat,n,n/2+2,[&](V q,float,float){
  V s(sp(q.x,e),sp(q.y,e),sp(q.z,e)),g(sp(q.x,2-e),sp(q.y,2-e),sp(q.z,2-e));
  V at=p+a*(s*r);return Vertex{at,c,at,a*unit(g/r)};
 });
}
// Box split into small faces, so none straddles the camera plane while on screen.
inline void box(Mesh& m,int mat,V p,V r,V c){
 auto face=[&](V n,V u,V v){
  int a=max(1,int(length(u*r)*5)),b=max(1,int(length(v*r)*5));
  m.grid(mat,min(a,90),min(b,90),[&](float s,float t){V at=p+(n+u*(2*s-1)+v*(2*t-1))*r;return Vertex{at,c,at,n};});
 };
 face(X,Y,Z);face(-X,Z,Y);face(Y,Z,X);face(-Y,X,Z);face(Z,X,Y);face(-Z,Y,X);
}
inline void rod(Mesh& m,int mat,V a,V b,float r,float e,V c,int s=8){m.strut(mat,a,b,r,e,c,s);}
// Limb or garment through a few stations: position and two cross-section radii.
inline void limb(Mesh& m,int mat,const vector<V>& p,const vector<V>& r,V c,V hint=Z,int around=28){
 m.loft(mat,(p.size()-1)*10,around,[&](float u){
  float k=u*(p.size()-1);int i=min(int(p.size())-2,int(k));float f=k-i;
  return Mesh::Node{path(p,u),mix(r[i],r[i+1],soft(f)),c};
 },hint);
}

inline void branch(Mesh& m,RNG& g,V p,V d,float len,float r,int depth){
 V end=p+d*len,bend=mix(p,end,.5f)+g.v()*len*.12f;
 m.tube(BARK,depth>2?7:3,depth>2?9:4,[&](float u){return quad(p,bend,end,u);},V(.035,.028,.022),r,r*.62f);
 if(!depth)return;
 for(int i=0;i<3;i++){
  float at=i?g.span(.35,.9):1;
  branch(m,g,quad(p,bend,end,at),unit(d+g.v()*(i?1.05f:.35f)+Y*.18f),len*g.span(.6,.8),r*(i?.42f:.62f),depth-1);
 }
}
// A nine-storey panel block: seamed wall, windows standing proud of it and a few glazed balconies.
inline void block(Mesh& m,V p,V right,int bays,unsigned seed){
 V out=cross(Y,right);
 float w=bays*3.2f;RNG g{seed};
 auto slab=[&](int mat,float x,float y,float depth,V half,V c){
  V at=p+right*x+Y*y+out*depth;
  box(m,mat,at,V(abs(right.x)*half.x+abs(out.x)*half.z,half.y,abs(right.z)*half.x+abs(out.z)*half.z),c);
 };
 slab(FACADE,w*.5f,13.5f,-3,{w*.5f,13.5f,3},V(.34,.33,.29));
 slab(CONCRETE,w*.5f,27.3f,-3,{w*.5f+.2f,.3f,3.2f},V(.16,.155,.15));
 for(int f=0;f<9;f++)for(int b=0;b<bays;b++){
  float x=3.2f*b+1.6f,y=3*f+1.6f;
  bool balcony=b%3==1&&f>0;
  V warm=g.r()>.93f?V(.9,.55,.2):V(0.f);
  slab(CONCRETE,x,y,.04f,{.82f,.85f,.04f},V(.42,.41,.38)*g.span(.6,1));
  slab(GLASS,x-.36f,y,.09f,{.31f,.74f,.02f},warm);
  slab(GLASS,x+.36f,y,.09f,{.31f,.74f,.02f},warm);
  if(balcony){
   V paint=mix(V(.3,.31,.3),g.r()>.5f?V(.12,.19,.24):V(.33,.22,.1),g.r()*.8f);
   slab(PAINT,x,y-.75f,.5f,{1.3f,.55f,.5f},paint);
   if(g.r()>.45f)slab(GLASS,x,y+.4f,.92f,{1.28f,.55f,.03f},0.f);
  }
 }
}
inline void garages(Mesh& m){
 RNG g{41};
 const V paints[]={{.085,.15,.2},{.11,.16,.1},{.24,.085,.05},{.2,.19,.165},{.09,.095,.1},{.17,.12,.07}};
 for(int s:{-1,1})for(int i=0;i<9;i++){
  float z=i*3.05f-1.2f+(s>0?.7f:0),h=2.3f+.22f*g.r(),x=s*3.1f;
  V brick=V(.2,.09,.055)*g.span(.7,1.1),paint=paints[int(g.r()*5.99f)];
  box(m,BRICK,{x+s*1.7f,h*.5f,z+1.5f},{1.5f,h*.5f,1.52f},brick);
  for(float edge:{.13f,2.92f})box(m,BRICK,{x+s*.1f,h*.5f,z+edge},{.12f,h*.5f,.13f},brick);
  box(m,BRICK,{x+s*.1f,h-.14f,z+1.52f},{.12f,.14f,1.27f},brick*.85f);
  for(float leaf:{.89f,2.16f}){
   box(m,PAINT,{x+s*.15f,(h-.28f)*.5f+.02f,z+leaf},{.04f,(h-.28f)*.5f-.02f,.62f},paint*g.span(.85,1.1));
   for(float y:{.12f,.95f,h-.42f})box(m,PAINT,{x+s*.1f,y,z+leaf},{.018f,.035f,.6f},paint*.8f);
   for(float off:{-.59f,.59f})box(m,PAINT,{x+s*.1f,(h-.28f)*.5f,z+leaf+off},{.018f,(h-.3f)*.5f,.03f},paint*.8f);
  }
  for(float y:{.4f,h-.7f})for(float at:{.29f,2.76f})rod(m,STEEL,{x+s*.06f,y,z+at},{x+s*.06f,y+.16f,z+at},.025f,.025f,V(.05,.035,.025));
  box(m,STEEL,{x+s*.07f,1.08f,z+1.52f},{.025f,.05f,.14f},V(.06,.045,.035));
  box(m,CONCRETE,{x+s*1.55f,h+.07f,z+1.52f},{1.72f,.07f,1.56f},V(.11,.105,.1)*g.span(.8,1.2));
  rod(m,STEEL,{x+s*.02f,h+.02f,z+2.9f},{x+s*.02f,.12f,z+2.93f},.035f,.035f,V(.13,.11,.09));
 }
}
inline Mesh yard(){
 Mesh m;RNG g{9};
 m.grid(GROUND,260,420,[&](float u,float v){V p((u-.5f)*60,0,-1+100*v*v);return Vertex{p,V(.075,.072,.07),p,Y};});
 garages(m);
 block(m,{-27,0,52},X,8,3);
 block(m,{3,0,66},X,9,5);
 block(m,{-17,0,20},Z,6,7);
 block(m,{19,0,49},-Z,6,11);
 for(auto [x,z,h]:{array<float,3>{-5.6f,9,2.4f},{5.4f,13,2.1f},{-4.9f,21,2.3f},{-2.6f,33,2.0f},{6.5f,27,2.6f},{1.8f,41,2.2f},{5.8f,7,1.7f}})
  branch(m,g,{x,0,z},Y,h,.028f*h*h,6);
 for(float z:{15.f,34.f}){
  rod(m,CONCRETE,{-2.85f,0,z},{-2.85f,6.2f,z},.11f,.075f,V(.2,.195,.18),12);
  for(float y:{6.1f,5.8f})m.tube(CORD,40,4,[&](float u){return V(-2.85f+6*u,y-.5f*sin(PI*u),z+22*u);},V(.01f),.008f);
 }
 for(int i=0;i<900;i++){
  float s=g.r()>.5f?1.f:-1.f,w=p4(g.r());
  V p(s*(3.02f-w*2.4f),0,g.span(.4,22));float r=g.span(.006,.03)*(1-.6f*w);
  pad(m,CONCRETE,p+Y*r*.4f,{r*1.4f,r*.7f,r},V(.1,.085,.065)*g.span(.4,1.5),.8f,ry(g.r()*TAU),7);
 }
 // A spent tyre and a rusted drum against the right wall.
 m.tube(GEAR,40,14,[&](float u){float a=u*TAU;return V(2.82f+.06f*cos(a),.33f+.31f*sin(a),5.2f+.31f*cos(a));},V(.012f),.09f);
 rod(m,STEEL,{2.55f,0,7.4f},{2.55f,.88f,7.4f},.29f,.29f,V(.17,.07,.035),28);
 for(float y:{.02f,.3f,.6f,.87f})m.tube(STEEL,36,6,[&](float u){return V(2.55f+.295f*cos(u*TAU),y,7.4f+.295f*sin(u*TAU));},V(.1,.045,.025),.016f);
 return m;
}
// The bell: 37 sagging cords and shorter arcs on a flexing ellipsoid, hung as a camouflage net.
inline void net(Mesh& m,float pulse){
 const V c(1.95f,2.72f,9.2f),r=V(1.3f,.3f,1.5f)*V(1-.03f*pulse,1+.3f*pulse,1-.03f*pulse);
 auto top=[&](float u,float a){
  float q=u*1.75f;V p=c+V(cos(a)*sin(q),cos(q),sin(a)*sin(q))*r;
  return p+V(.04f*sin(a*5),.09f*sin(a*4)+.05f*sin(a*9+u*13),.02f*cos(a*8))*ss(.4,1,u);
 };
 RNG g{827};
 for(int i=0;i<37;i++){
  float a=TAU*(i+.19f*g.s())/37;
  V end=top(1,a),anchor(cos(a)>0?3.05f:.55f,cos(a)>0?2.45f:2.62f,9.2f+1.7f*sin(a));
  m.tube(CORD,18,4,[&](float s){return top(s,a+.07f*sin(4*s+i)*s);},V(.06,.065,.035),.0085f);
  m.tube(CORD,9,4,[&](float s){return quad(end,mix(end,anchor,.45f)-Y*.14f,anchor,s);},V(.05,.055,.03),.007f);
  for(int k=0;k<11;k++){
   float u=g.span(.08,1.04);V p=top(u,a+g.s()*.09f);
   pad(m,CAMO,p-Y*g.r()*.04f,{g.span(.04,.1),.006f,g.span(.02,.06)},V(1.f),.9f,ry(g.r()*TAU)*rz(g.s()*.7f)*rx(g.s()*.7f),6);
  }
 }
 for(int i=0;i<18;i++){
  float k=g.r(),p=g.r()*TAU,e=g.span(.67,5.63);
  m.tube(CORD,44,4,[&](float u){return top(k+.05f*sin(u*11+p),p+e*u);},V(.06,.065,.035),.006f);
 }
 for(float z:{7.5f,10.9f})rod(m,STEEL,{.55f,0,z},{.55f,2.66f,z},.028f,.028f,V(.06,.05,.04));
 rod(m,CORD,{.55f,2.62f,7.5f},{.55f,2.62f,10.9f},.012f,.012f,V(.05,.05,.03));
}
// The senior man at the checkpoint. `offer` reaches out for papers; boots never move.
inline void soldier(Mesh& m,V at,float t,float offer){
 size_t first=m.v.size();
 const V white(1.f),black(.011,.012,.012),glove(.018,.017,.014),olive(.07,.075,.042),gun(.022,.023,.025);
 const float breath=.006f*sin(t*19),shift=.014f*sin(t*5+1);
 for(float s:{-1.f,1.f}){
  V toe=unit(V(s*.2f,0,-1)),ankle(s*.15f,.13f,.015f);
  Axes a=look(toe);
  pad(m,GEAR,ankle+toe*.065f+V(0,-.108f,0),{.07f,.022f,.15f},black*.6f,.45f,a);
  pad(m,GEAR,ankle+toe*.075f+V(0,-.063f,0),{.062f,.052f,.135f},glove,.7f,a);
  limb(m,GEAR,{ankle-Y*.07f,ankle+Y*.05f,ankle+Y*.14f},{.066f,.058f,.064f},glove);
  V knee(s*.135f+shift*.5f,.54f,s*.012f-.012f),hip(s*.105f+shift,.96f,.005f);
  limb(m,CAMO,{ankle+Y*.1f,ankle+Y*.17f,mix(ankle,knee,.55f),knee,mix(knee,hip,.5f),hip},
   {.064f,.092f,.068f,V(.072,.078,1),.093f,V(.108,.115,1)},white);
  pad(m,GEAR,knee+V(0,.005f,-.062f),{.058f,.085f,.032f},olive,.55f);
  pad(m,CAMO,V(s*.215f+shift,.71f,.0f),{.035f,.105f,.072f},white,.4f);
 }
 V hips(shift,0,0);
 limb(m,CAMO,{hips+V(0,.89f,0),hips+V(0,.99f,0),hips+V(0,1.09f,0)},{V(.15,.1,1),V(.18,.122,1),V(.158,.11,1)},white,Z,36);
 limb(m,CAMO,{hips+V(0,1.05f,0),V(shift*.7f,1.2f,0),V(shift*.4f,1.38f+breath,0),V(0,1.5f+breath,.006f),V(0,1.565f,.01f)},
  {V(.158,.11,1),V(.17,.118,1),V(.205,.128,1),V(.2,.105,1),V(.075,.07,1)},white,Z,40);
 pad(m,GEAR,hips+V(0,1.055f,0),{.182f,.03f,.126f},glove,.6f);
 pad(m,GEAR,V(shift*.5f,1.3f+breath,-.098f),{.148f,.17f,.055f},olive,.45f);
 pad(m,GEAR,V(shift*.5f,1.3f+breath,.098f),{.15f,.18f,.05f},olive,.45f);
 for(float x:{-.096f,0.f,.096f}){
  pad(m,GEAR,V(x+shift*.6f,1.19f,-.165f),{.043f,.082f,.028f},olive*.85f,.3f);
  pad(m,GEAR,V(x+shift*.6f,1.25f,-.188f),{.043f,.022f,.01f},olive*.6f,.4f);
 }
 for(float y:{1.365f,1.4f,1.435f})pad(m,GEAR,V(0,y+breath,-.151f),{.118f,.008f,.008f},olive*.7f,.5f);
 for(float s:{-1.f,1.f}){
  m.tube(GEAR,16,10,[&](float u){return quad(V(s*.11f,1.41f,-.135f),V(s*.125f,1.62f+breath,.0f),V(s*.11f,1.41f,.135f),u);},olive,.028f);
  pad(m,GEAR,hips+V(s*.17f,1.13f,-.04f),{.04f,.072f,.062f},olive*.8f,.35f);
 }
 pad(m,GEAR,V(.105f,1.45f+breath,-.152f),{.028f,.045f,.022f},black,.3f);
 rod(m,STEEL,V(.105f,1.49f,-.155f),V(.108f,1.68f,-.14f),.006f,.003f,gun);
 // Rifle held low across the body; the left hand stays on the grip.
 V butt(.2f,1.37f,-.2f),muzzle(-.34f,.8f,-.24f),d=unit(muzzle-butt);
 Axes ra=look(d,Y);
 pad(m,STEEL,butt+d*.09f,{.022f,.05f,.11f},gun,.4f,ra);
 pad(m,STEEL,butt+d*.33f,{.03f,.042f,.15f},gun,.25f,ra);
 pad(m,STEEL,butt+d*.55f,{.028f,.028f,.09f},V(.07,.035,.018),.4f,ra);
 rod(m,STEEL,butt+d*.6f,muzzle,.013f,.011f,gun);
 rod(m,STEEL,butt+d*.6f+ra.y*.032f,butt+d*.72f+ra.y*.032f,.008f,.008f,gun);
 limb(m,STEEL,{butt+d*.37f-ra.y*.03f,butt+d*.4f-ra.y*.11f,butt+d*.46f-ra.y*.18f},{V(.015,.034,1),V(.015,.033,1),V(.015,.03,1)},gun,X,10);
 rod(m,STEEL,butt+d*.25f-ra.y*.02f,butt+d*.21f-ra.y*.11f,.02f,.016f,gun);
 m.tube(GEAR,24,6,[&](float u){return quad(butt+d*.04f,V(.3f,1.6f,.02f),V(-.08f,1.5f,.11f),u);},black,.013f);
 auto hand=[&](V wrist,V dir,V side,float open){
  dir=unit(dir);side=unit(side-dir*dot(side,dir));V palm=cross(dir,side);
  Axes a{side,palm,dir};
  pad(m,GEAR,wrist+dir*.045f,{.043f,.022f,.052f},glove,.6f,a);
  for(int f=0;f<4;f++){
   V k=wrist+dir*.085f+side*((f-1.5f)*.021f),mid=k+dir*.038f-palm*(.008f+.026f*(1-open));
   V tip=mid+unit(dir*(open*1.3f-.3f)-palm*(1-open*.8f))*.033f;
   m.tube(GEAR,8,8,[&](float u){return quad(k,mid,tip,u);},glove,.0115f,.0085f);
  }
  m.tube(GEAR,8,8,[&](float u){return quad(wrist+side*.025f+dir*.02f,wrist+side*.065f+dir*.045f,wrist+side*.06f+dir*.09f,u);},glove,.016f,.01f);
 };
 for(float s:{-1.f,1.f}){
  V shoulder(s*.212f,1.455f+breath,.005f),elbow(s*.305f,1.18f,.02f),wrist(.075f,1.11f,-.225f);
  if(s<0){
   elbow=mix(V(-.31f,1.17f,.01f),V(-.36f,1.19f,-.1f),offer);
   wrist=mix(V(-.315f,.91f,-.035f),V(-.4f,1.2f,-.4f),offer);
  }else elbow=V(.31f,1.19f,-.02f);
  limb(m,CAMO,{shoulder+V(-s*.06f,.02f,0),shoulder,mix(shoulder,elbow,.55f),elbow,mix(elbow,wrist,.45f),wrist},
   {.07f,.088f,.064f,.057f,.056f,.034f},white);
  pad(m,GEAR,shoulder+V(s*.075f,-.09f,0),{.016f,.045f,.042f},V(.11,.1,.055),.3f);
  if(s<0)hand(wrist,mix(V(.02,-1,-.12),V(-.3,.1,-.9),offer),mix(V(0,0,-1),V(-.2,1,0),offer),.35f+.6f*offer);
  else hand(wrist,V(-.75,-.45,-.1),V(0,1,0),.05f);
 }
 limb(m,SKIN,{V(0,1.54f,.012f),V(0,1.6f,.01f),V(0,1.66f,.002f)},{.058f,.052f,.055f},black);
 V head(0,1.692f,-.004f);
 pad(m,SKIN,head,{.082f,.112f,.094f},black,.95f,{},36);
 pad(m,SKIN,head+V(0,.012f,-.072f),{.062f,.023f,.026f},V(.27,.15,.1),.75f);
 for(float s:{-1.f,1.f})pad(m,SKIN,head+V(s*.028f,.014f,-.096f),{.011f,.0055f,.004f},V(.02,.012,.008),1);
 pad(m,SKIN,head+V(0,-.012f,-.092f),{.013f,.03f,.014f},black*1.6f,.8f);
 pad(m,SKIN,head+V(0,.031f,-.09f),{.06f,.007f,.012f},black,.6f);
 m.globe(GEAR,48,24,[&](V q,float,float){
  V p=head+V(0,.04f,.006f)+V(q.x*.122f,(q.y>0?q.y*.115f:q.y*.03f),q.z*.134f);
  if(q.y<0&&q.z>0)p.y-=.035f*q.z*up(-q.y*3);
  return Vertex{p,V(.075,.085,.045),p};
 });
 m.tube(GEAR,48,7,[&](float u){float a=u*TAU;return head+V(.123f*cos(a),.04f-.022f*up(sin(a)),.006f+.135f*sin(a));},olive*.6f,.008f);
 for(float s:{-1.f,1.f})m.tube(GEAR,12,6,[&](float u){return quad(head+V(s*.096f,.04f,-.01f),head+V(s*.082f,-.075f,-.05f),head+V(0,-.11f,-.064f),u);},glove,.007f);
 for(size_t i=first;i<m.v.size();i++){m.v[i].uv=m.v[i].p;m.v[i].p+=at;}
}

struct Light{
 Shadow key,dome;
 explicit Light(const Mesh& m):key(sun,{0,1,10},30,2200),dome(unit(V(.04,1,.06)),{0,1,10},30,1600){
  key.paint(m,1,CORD);dome.paint(m,1,CORD);
 }
};
inline V bump(V n,V p,float scale,float amp){
 p*=scale;float c=noise3(p);
 return unit(n+V(noise3(p+X*.25f)-c,noise3(p+Y*.25f)-c,noise3(p+Z*.25f)-c)*amp);
}
inline V haze(V c,V p,V eye){
 V d=p-eye;float dist=length(d);
 return mix(c,sky(unit(V(d.x,up(d.y)*.3f+.02f,d.z))),1-expf(-up(dist-6)*.0085f));
}
// Everything except the ground, whose reflection needs the rendered mirror image.
inline V shade(Vertex b,int mat,V eye,const Light& l){
 V view=unit(eye-b.p),n=b.n,p=b.p,q=b.uv,c=b.c;
 if(dot(n,view)<0)n=-n;
 float gloss=.04f,tight=24;
 if(mat==BRICK){
  float row=floorf(q.y/.075f),along=(abs(n.x)>.5f?q.z:q.x)/.25f+.5f*fmodf(row,2);
  float mortar=max(ss(.38,.47,abs(frac(q.y/.075f)-.5f)),ss(.45,.49,abs(frac(along)-.5f)));
  c*=.75f+.5f*randf(unsigned(int(floorf(along))*73+int(row)*911));
  c=mix(c,V(.24,.22,.19),mortar);
  c=mix(c,V(.42,.39,.34),ss(.28,.5,fbm3(q*1.7f,4))*.8f);
  n=bump(n,q,45,.5f);
 }else if(mat==PAINT){
  float wear=fbm3(q*V(5,2.2f,5),5,.6f)+.6f*ss(.6,0,q.y);
  float streak=noise3(q*V(23,.7f,23));
  c*=.85f+.22f*noise3(q*2.3f)+.12f*streak;
  c=mix(c,V(.16,.055,.018)*(.6f+noise3(q*40)*.5f),ss(.34,.52,wear));
  n=bump(n,q,28,.16f+.3f*ss(.34,.52,wear));gloss=.09f;
 }else if(mat==CONCRETE||mat==FACADE){
  if(mat==FACADE){
   float along=abs(n.x)>.5f?q.z:q.x;
   float seam=max(ss(.47,.5,abs(frac(along/3.2f)-.5f)),ss(.475,.5,abs(frac(q.y/3+.5f)-.5f)));
   c*=1-.45f*seam;
   c*=.82f+.2f*noise(along*3.1f,q.y*.16f)+.14f*fbm(along*.35f,q.y*.35f,3);
  }else c*=.75f+.35f*fbm3(q*9,4);
  n=bump(n,q,60,.35f);
 }else if(mat==GLASS){
  V r=reflect(-view,n);
  float inner=.5f+.5f*noise3(q*1.7f);
  return haze(V(.018,.022,.028)*inner+sky(r)*(.1f+.5f*p4(1-up(dot(n,view))))+b.c*.7f,p,eye);
 }else if(mat==BARK){
  c*=.7f+.6f*noise3(q*V(40,9,40));
 }else if(mat==CAMO){
  V cell(floorf(q.x*130)/130,floorf(q.y*130)/130,floorf(q.z*130)/130);
  float a=fbm3(cell*17,3),d=fbm3(cell*23+V(7,3,1),3);
  c=V(.105,.115,.062);
  if(a>.16f)c=V(.23,.215,.13);
  if(d>.2f)c=V(.04,.052,.028);
  if(a<-.3f)c=V(.12,.082,.045);
  c*=b.c*(.88f+.2f*noise3(q*350));
  n=bump(bump(n,q*V(1,2.6f,1),17,.85f),q,330,.12f);
 }else if(mat==GEAR){
  c*=.75f+.3f*noise3(q*90)+.2f*noise3(q*11);
  n=bump(bump(n,q,28,.35f),q,420,.2f);gloss=.035f;
 }else if(mat==SKIN){
  c*=.88f+.2f*noise3(q*160);n=bump(n,q,190,.18f);
  if(lum(b.c)<.03f)n=bump(n,q*V(1,3,1),70,.35f);
 }else if(mat==STEEL){
  c=mix(c,V(.14,.05,.016),ss(.18,.45,fbm3(q*14,4)));gloss=.14f;tight=40;n=bump(n,q,70,.15f);
 }else if(mat==CORD)gloss=0;
 float kv=l.dome.test(p+n*.025f,11,2.5f),key=l.key.test(p+n*.012f,11,3);
 float ao=mix(.3f,1.f,kv);
 if(abs(p.x)<3.05f&&p.z<27)ao*=mix(.5f,1.f,ss(0,.5,p.y));
 V amb=mix(V(.2,.175,.15),V(.6,.66,.74),.5f+.5f*n.y)*ao;
 V col=c*(amb*1.55f+V(.85,.82,.76)*up(dot(n,sun))*key);
 V h=unit(view+sun),r=reflect(-view,n);
 col+=(V(powf(up(dot(n,h)),tight)*key*2)+sky(r)*(p4(1-up(dot(n,view)))*ao*2.2f))*V(1,1.02,1.06)*gloss;
 return haze(col,p,eye);
}
