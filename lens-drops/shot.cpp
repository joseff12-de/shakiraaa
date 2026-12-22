// shot <width> <height> <first> <count>: writes raw RGB24 frames of the six-second take to stdout.
#include "drops.hpp"

struct Shot{
 const V post{-.42f,0,5.7f};
 int W,H;Mesh still;
 Shot(int w,int h):W(w),H(h),still(yard()){}
 void draw(int f){
  float t=f/143.f;
  // Walk up, plant the feet at 64%, then only breathe.
  float walk=ss(-.25,.66,t),z=2.7f*walk-.34f,moving=ss(.67,.5,t),step=PI*z/.72f;
  V eye(.025f*sin(step)*moving,1.4f+.035f*(abs(sin(step))-.6f)*moving+.004f*sin(t*21),z);
  V target=eye+V(.01f*sin(t*11)+.02f*sin(step)*moving,-.05f+.012f*sin(2*step+1)*moving,1);
  float roll=.014f*sin(step)*moving;
  int w=W*2,h=H*2;
  Lens lens(eye,target,w,h,w/2.6f,unit(V(roll,1,0)));
  Mesh m=still;
  float pulse=Water(t).pulse;
  net(m,pulse);
  soldier(m,post,t,ss(.766,.9,t));
  Light light(m);
  // Planar reflection for the wet ground, at output resolution.
  Lens half(eye,target,W,H,W/2.6f,unit(V(roll,1,0)));
  Buffer mz(W,H);mz.paint(m,[&](V p){return half(V(p.x,-p.y,p.z));},1);
  Frame mirror(W,H);
  rows(H,[&](int y){
   for(int x=0;x<W;x++){
    auto s=mz.at(x,y);
    if(s.k<0){V d=half.ray(x,y);mirror(x,y)=sky(unit(V(d.x,-d.y,d.z)));continue;}
    auto b=Buffer::get(m,s);V image=b.p;image.y=-image.y;
    mirror(x,y)=shade(b,m.t[s.k].mat,V(eye.x,eye.y,eye.z),light);
   }
  });
  Frame rough=mirror;rough.blur(max(1,W/160),2);
  Buffer zb(w,h);zb.paint(m,lens);
  Frame back(w,h);
  rows(h,[&](int y){
   for(int x=0;x<w;x++){
    auto s=zb.at(x,y);
    if(s.k<0){back(x,y)=sky(unit(lens.ray(x,y)));continue;}
    auto b=Buffer::get(m,s);
    back(x,y)=m.t[s.k].mat==GROUND?ground(b.p,eye,t,x*.5f,y*.5f,mirror,rough,light):shade(b,m.t[s.k].mat,eye,light);
   }
  });
  streaks(back,zb,lens,t);
  Frame film(W,H);
  // Wide bodycam glass: barrel distortion with a little colour fringing.
  rows(H,[&](int j){
   for(int i=0;i<W;i++){
    V c;
    for(int k=0;k<4;k++){
     float u=(i+.25f+.5f*(k&1)-W*.5f)/H,v=(j+.25f+.5f*(k>>1)-H*.5f)/H,r2=u*u+v*v;
     auto at=[&](float bend){float g=(1+bend*r2)/(1+bend*1.04f)*w/float(W)*H;return back.sample(w*.5f+u*g-.5f,h*.5f+v*g-.5f);};
     c+=V(at(.312f).x,at(.3f).y,at(.288f).z);
    }
    film(i,j)=c*.25f;
   }
  });
  rain(film,t);
  Frame soft=film;soft.blur(max(1,W/900),1);
  for(int i=0;i<W*H;i++)film.px[i]=mix(film.px[i],soft.px[i],.45f);
  // Auto exposure settles after the walk stops.
  print(film,.11f,.55f,1.16f-.1f*ss(.55,.8,t),.04f,f+1);
 }
 V ground(V p,V eye,float t,float sx,float sy,const Frame& mirror,const Frame& rough,const Light& light){
  V view=unit(eye-p);float dist=length(eye-p);
  float pool=ss(.02,.2,fbm(p.x*.62f+3,p.z*.3f,4)-.12f*abs(p.x));
  float grit=noise(p.x*85,p.z*85),stone=noise(p.x*27,p.z*27),patch=fbm(p.x*1.4f,p.z*.9f,4);
  float crack=ss(.022,.004,abs(fbm(p.x*.9f+9,p.z*.6f,5)))*ss(-.1,.3,noise(p.x*.4f,p.z*.3f));
  V albedo=V(.082,.078,.073)*(1+.4f*patch+(.5f*grit+.35f*stone)*ss(18,3,dist))*(1-.65f*crack);
  V n=unit(V(noise(p.x*60,p.z*60)*.22f,1,noise(p.x*60+7,p.z*60)*.22f));
  // Ripples from drops striking the standing water.
  float wave=0;V slope;
  for(int layer=0;layer<2;layer++){
   float cx=p.x*3.2f+layer*.5f,cz=p.z*3.2f+layer*.37f,ix=floorf(cx),iz=floorf(cz);
   unsigned id=unsigned(int(ix)*92821+int(iz)*68917+layer);
   float age=frac(t*9+randf(id));
   V d(cx-ix-.3f-.4f*randf(id+1),0,cz-iz-.3f-.4f*randf(id+2));
   float r=length(d),ring=gauss((r-age*.45f)*24)*(1-age);
   wave+=ring;slope+=d*(ring*sin((r-age*.45f)*60)/max(.01f,r));
  }
  float kv=light.dome.test(p+Y*.03f,12,2.5f),key=light.key.test(p+Y*.01f,12,3);
  float wall=mix(.45f,1.f,ss(0,.8,3.1f-abs(p.x)));
  float ao=mix(.25f,1.f,kv)*(p.z<27?wall:1);
  for(float s:{-.15f,.15f})ao*=1-.6f*gauss(length(V((p.x-post.x-s)*1.5f,0,p.z-post.z+.05f))*7);
  V col=albedo*mix(1.f,.45f,pool)*(V(.6,.66,.74)*ao*1.5f+V(.85,.82,.76)*up(dot(n,sun))*key);
  float fres=.02f+.98f*powf(1-up(view.y),5);
  float bend=mirror.w*.012f;
  V wet=rough.sample(sx+n.x*bend*9/(1+dist*.3f),sy+n.z*bend*9/(1+dist*.3f));
  V glass=mirror.sample(sx+slope.x*bend*2+.6f*noise(p.x*7,p.z*7),sy+slope.z*bend*2);
  V shine=mix(wet*(.07f+.5f*fres)*(1+.6f*grit),glass*(.16f+.84f*fres),pool);
  col=col*(1-fres*pool)+shine*(p.z<27?mix(.7f,1.f,wall):1)+V(.12f)*wave*pool*sky(Y);
  return haze(col,p,eye);
 }
 void streaks(Frame& back,const Buffer& zb,const Lens& lens,float t){
  RNG g{121};
  for(int i=0;i<2600;i++){
   V p(g.span(-4,4),0,g.span(.6,14));
   p.y=4*frac(g.r()-t*6*1.75f);
   V a=lens(p),b=lens(p+V(.012f,.17f,0));
   if(a.z<=0||b.z<=0)continue;
   float alpha=.022f+.04f*g.r(),r=max(.9f,.0007f*lens.f*a.z);
   int steps=2+int(min(400.f,std::hypot(b.x-a.x,b.y-a.y))/(r*.7f));
   for(int k=0;k<steps;k++){
    float u=float(k)/(steps-1),x=mix(a.x,b.x,u),y=mix(a.y,b.y,u),q=mix(a.z,b.z,u);
    if(x<0||y<0||x>=back.w||y>=back.h||q<zb.at(x,y).z)continue;
    spot(back,x,y,r,V(.82,.86,.92),alpha);
   }
  }
 }
};
int main(int argc,char** argv){
 if(argc!=5)return 1;
 initNoise();
 Shot shot(atoi(argv[1]),atoi(argv[2]));
 int first=atoi(argv[3]),n=atoi(argv[4]);
 for(int f=first;f<first+n;f++)shot.draw(f);
}
