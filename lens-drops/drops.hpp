// Rain on the lens. The study's Bell::Air, moved from a diving bell to two beads of water on glass:
// screen-height units, Y up, glass at z=0, domes towards the camera.
#pragma once
#include "yard.hpp"

struct Water{
 V roofAt,roofR,bodyAt,bodyR;
 float give,pulse;
 // The carried bead creeps down to the resting one in stick-slip steps, then hands over its volume.
 explicit Water(float t){
  float dock=ss(.023,.644,t);give=ss(.639,.793,t);
  pulse=sin(41*(t-.627f))*window(.62f,.69f,.75f,1.035f,t);
  float step=dock*5,crawl=(floorf(step)+ss(.45,1,frac(step)))/5;
  V roof(.098,.09,.036),carried(.072,.085,.032),rest(.5,.075,0),start(.625,.4,0);
  float total=roof.x*roof.y*roof.z+give*(carried.x*carried.y*carried.z);
  float scale=cbrtf(total/(roof.x*roof.y*roof.z)),lift=1+.12f*give+.13f*pulse;
  roofR=roof*V(1/sqrt(lift),lift,1/sqrt(lift))*scale;
  roofAt=rest+V(0,-.028f*ss(.766,.998,t)-.008f*pulse,0);
  V pos=mix(start,rest+V(.045f,.196f,0),crawl);
  pos.x+=.012f*sin(crawl*17);
  bodyAt=mix(pos,roofAt+V(.012f,.04f,0),ss(.645,.8,t)*.97f);
  bodyR=carried*cbrtf(max(.0001f,1-give));
 }
 float ball(V x,V c,V r)const{
  // Edges wander a little, as a bead pinned to imperfect glass.
  V q=(x-c)/r;float a=atan2f(q.y,q.x);
  float rim=min(1.f,norm2(V(q.x,q.y,0)));
  return (length(q)-1-rim*(.035f*sin(3*a+c.y*9)+.02f*sin(5*a+1.7f)))*r.z;
 }
 float field(V x)const{
  float d=ball(x,roofAt,roofR);if(give>=.999f)return d;
  return -smoother(-d,-ball(x,bodyAt,bodyR),.05f*(1-give)+.014f);
 }
 V normal(V x)const{
  const float k=.001f;
  return unit(V(field(x+X*k)-field(x-X*k),field(x+Y*k)-field(x-Y*k),field(x+Z*k)-field(x-Z*k)));
 }
 bool trace(V eye,V d,V& q)const{
  float z=(eye.z-.08f)/-d.z;
  for(int i=0;i<28;i++){
   q=eye+d*z;float h=field(q);
   if(h<.0007f)return q.z>0;
   z+=h;
  }
  return false;
 }
};
// What the silver rim mirrors: bright breaks overhead and bare dark branches.
inline V around(V d){
 float fine=.4f*noise(d.x*19,d.y*17+d.z*11);
 float twigs=ss(-.2,.14,fbm(5*d.x+2*d.z,3*d.y+7*d.z,4)+fine);
 return mix(V(.025,.03,.028),mix(V(.1,.11,.1),V(1.5,1.62,1.72),twigs),ss(-.3,.75,d.y));
}
// Trail left by the carried bead and older spots, each a small inverted image.
inline void beads(Frame& film,const Frame& src,float t){
 RNG g{77};int H=film.h,W=film.w;
 for(int i=0;i<95;i++){
  float u=g.span(-.86,.86),v=g.span(-.48,.48),r=.0025f+.014f*p4(g.r());
  if(i<22){
   float k=i/22.f;if(k>ss(.023,.644,t))continue;
   u=mix(.625f,.535f,k)+.012f*sin(k*17)+g.s()*.012f;v=mix(.4f,.23f,k);r=g.span(.0025,.0075);
  }
  float cx=W*.5f+u*H,cy=H*.5f-v*H,rad=r*H;
  for(int y=max(0,int(cy-rad*1.3f));y<min(H,int(cy+rad*1.3f)+1);y++)for(int x=max(0,int(cx-rad));x<min(W,int(cx+rad)+1);x++){
   float a=(x-cx)/rad,b=(y-cy)/(rad*1.2f),q=a*a+b*b;if(q>1)continue;
   V c=src.sample(cx-a*rad*5,cy-b*rad*5)*(1-.6f*p4(q))+V(.55,.6,.66)*gauss((a+.3f)*4)*gauss((b+.4f)*4);
   film(x,y)=mix(film(x,y),c,ss(1,.6,q)*.9f);
  }
 }
}
inline void rain(Frame& film,float t){
 Frame clean=film;
 beads(film,clean,t);
 if(control)return;
 Water water(t);
 Frame soft=clean;soft.blur(max(1,film.w/640),2);
 int W=film.w,H=film.h;V eye(0,0,3);
 rows(H,[&](int j){
  for(int i=0;i<W;i++){
   V sum;int hits=0;
   for(int k=0;k<4;k++){
    float u=(i+.25f+.5f*(k&1)-W*.5f)/H,v=(H*.5f-j-.25f-.5f*(k>>1))/H;
    V d=unit(V(u,v,0)-eye),q;
    if(u<.2f||!water.trace(eye,d,q))continue;
    V n=water.normal(q),r=reflect(d,n);float angle=up(-dot(d,n));
    V silver=around(r)*V(.9,.99,1.12)+V(.04,.046,.056),col=silver;
    float c=1-1.3333f*1.3333f*(1-angle*angle);
    if(c>0){
     V dir=d*1.3333f+n*(1.3333f*angle-sqrt(c));
     // The study's bubble spreads rays; a bead on glass gathers them, so the deflection is mirrored.
     V at=q-(dir-d*1.3333f)*2.4f;
     V inside=soft.sample(W*.5f+at.x*H,H*.5f-at.y*H)*V(1.1,1.15,1.22);
     col=mix(inside,silver,.06f+.94f*p4(1-sqrt(c)));
    }
    col+=V(.83,1,1.18)*.9f*p32(up(dot(r,unit(V(-.4,.75,.55)))));
    sum+=col;hits++;
   }
   if(hits)film(i,j)=film(i,j)*(1-hits*.25f)+sum*.25f;
  }
 });
}
