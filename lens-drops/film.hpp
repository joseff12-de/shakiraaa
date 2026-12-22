// Numeric, noise, frame and Study base adapted from Night Shift Style Auditions 12, scene.hpp.
#pragma once
#include <algorithm>
#include <array>
#include <bit>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstdio>
#include <cstring>
#include <memory>
#include <string>
#include <vector>
using std::min;
using std::max;
using std::abs;
using std::vector;
using std::sqrt;
using std::sin;
using std::cos;
constexpr float PI=3.141592653589793f, TAU=2*PI;
const bool control = std::getenv("STUDY_CONTROL") != nullptr;
inline float sq(float v) {return v*v;}
inline float cube(float v) {return v*v*v;}
inline float clip(float a,float lo=0,float hi=1) {return max(lo,min(a,hi));}
inline float sat(float a) {return clip(a);}
inline float soft(float t) { t=sat(t);return t*t*(3-2*t); }
inline float ss(float a,float b,float t) {return soft((t-a)/(b-a));}
inline float frac(float x) {return x-floorf(x);}
inline float gauss(float x) {return expf(-x*x);}
inline float smoother(float a,float b,float radius) {return max(a,b)+.25f*sq(max(0.f,radius-abs(a-b)))/radius;}
struct V {
    float x=0,y=0,z=0;
    constexpr V()=default;
    constexpr V(float f):x(f),y(f),z(f){}
    constexpr V(float a,float b,float c):x(a),y(b),z(c){}
    V operator+(V b)const{return V(x+b.x,y+b.y,z+b.z);}
    V operator-(V b)const{return V(x-b.x,y-b.y,z-b.z);}
    V operator-()const{return V(-x,-y,-z);}
    V operator*(float b)const{return V(x*b,y*b,z*b);}
    V operator*(V b)const{return V(x*b.x,y*b.y,z*b.z);}
    V operator/(float b)const{return *this*(1/b);}
    V operator/(V b)const{return V(x/b.x,y/b.y,z/b.z);}
    void operator+=(V b){*this=*this+b;}
    void operator-=(V b){*this=*this-b;}
    void operator*=(float b){*this=*this*b;}
    void operator*=(V b){*this=*this*b;}
};
inline float dot(V a,V b) {return a.x*b.x+a.y*b.y+a.z*b.z;}
inline V cross(V a,V b) {return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
inline float norm2(V a){return dot(a,a);}
inline float length(V a){return sqrt(norm2(a));}
inline V unit(V a){return a*(1.f/sqrt(max(1e-20f,norm2(a))));}
inline V operator*(float a,V b){return b*a;}
inline float lum(V a){return .24f*a.x+.66f*a.y+.10f*a.z;}
inline V vmax(V a,V b){return V(max(a.x,b.x),max(a.y,b.y),max(a.z,b.z));}
inline V vmin(V a,V b){return V(min(a.x,b.x),min(a.y,b.y),min(a.z,b.z));}
inline V root(V a){return V(sqrt(a.x),sqrt(a.y),sqrt(a.z));}
inline V swizzle(V a){return V(a.y,a.z,a.x);}
inline V vecexp(V a){return V(expf(a.x),expf(a.y),expf(a.z));}
template<typename T> inline T mix(T a,T b,float t){return a+(b-a)*t;}
inline unsigned hash32(unsigned x) {
    x ^= x>>16; x *= 0x7feb352d; x ^= x>>15; x*=0x846ca68b; x^=x>>16;return x;
}
inline float randf(unsigned x){return float(hash32(x)>>8)*(1.f/16777216.f);}
struct RNG{
    uint32_t state;
    float r(){state+=0x9e3779b9; return randf(state);}
    float s(){return 2*r()-1;}
    float span(float a,float b){return mix(a,b,r());}
    V v(){return V(s(),s(),s());}
};
static float nt[512*512];
inline void initNoise(){for(int i=0;i<512*512;++i)nt[i]=2*randf(i+1918)-1;}
inline float ni(int ix,int iy){return nt[(ix&511)+(iy&511)*512];}
inline float noise(float x,float y){
    int ix=floorf(x),iy=floorf(y); x-=ix;y-=iy;
    x=x*x*(3.f-2.f*x); y=y*y*(3.f-2.f*y);
    return mix(mix(ni(ix,iy),ni(ix+1,iy),x),mix(ni(ix,iy+1),ni(ix+1,iy+1),x),y);
}
inline float noise3(float x,float y,float z){
    int iz=floorf(z);
    z-=iz;
    return mix(noise(x+iz*31,y+iz*23),noise(x+iz*31+31,y+iz*23+23),z*z*(3-2*z));
}
inline float noise3(V p){return noise3(p.x,p.y,p.z);}
inline float fbm(float x,float y,int octaves=5,float decay=.51f){
    float s=0,w=1;
    for(int i=0;i<octaves;++i){
        s+=w*noise(x,y);
        float u=x*1.62f-y*1.23f+15.24f;
        y=x*1.23f+y*1.62f+2.95f;x=u;w*=decay;
    }
    return s;
}
inline float fbm3(V p,int octaves=4,float decay=.51f){
    float s=0,w=1;
    for(int i=0;i<octaves;++i){
        s+=w*noise3(p);
        p=swizzle(p)*2.078f+V(22.58f,12.03f,6.58f);w*=decay;
    }
    return s;
}
inline V rgb(unsigned c){return V((c>>16)&255,(c>>8)&255,c&255)/255.f;}
struct Frame {
    int w,h;
    vector<V> px;
    Frame():w(0),h(0){}
    Frame(int w_, int h_,V base=0):w(w_),h(h_),px(w*h,base){}
    V& operator()(int x,int y){return px[x+y*w];}
    V at(int x,int y) const{return px[max(0,min(w-1,x))+w*max(0,min(h-1,y))];}
    V sample(float x,float y) const{
        x=clip(x,0,w-1.001f); y=clip(y,0,h-1.001f);
        int ix=x,iy=y;const V* p=&px[ix+iy*w];
        return mix(mix(p[0],p[1],x-ix),mix(p[w],p[w+1],x-ix),y-iy);
    }
    Frame half() const{
        Frame r(w/2,h/2);
        for(int y=0;y<r.h;++y)for(int x=0;x<r.w;++x){
            auto p=&px[2*x+2*y*w];r(x,y)=(p[0]+p[1]+p[w]+p[w+1])*.25f;
        }return r;
    }
    void blur(int radius, int repeats=1){
        Frame t(w,h);
        for(int k=0;k<repeats;++k){
            float gain=1.f/(radius*2+1);
            for(int y=0;y<h;++y){
                V s=0;
                for(int x=-radius;x<=radius;++x)s+=at(x,y);
                for(int x=0;x<w;++x){t(x,y)=s*gain;s+=at(x+radius+1,y)-at(x-radius,y);}
            }
            for(int x=0;x<w;++x){
                V s=0;
                for(int y=-radius;y<=radius;++y)s+=t.at(x,y);
                for(int y=0;y<h;++y){(*this)(x,y)=s*gain;s+=t.at(x,y+radius+1)-t.at(x,y-radius);}
            }
        }
    }
    void write(float dither=.0039f,int seed=0)const{
        vector<unsigned char> out(w*h*3);
        for(int i=0;i<w*h;++i){
            V c=px[i]+V((randf(unsigned(i)+unsigned(seed)*19432811u)-.5f)*dither+.5f/255);
            out[i*3]=sat(c.x)*255;out[i*3+1]=sat(c.y)*255;out[i*3+2]=sat(c.z)*255;
        }
        if(fwrite(out.data(),1,out.size(),stdout)!=out.size())std::exit(2);
    }
};
struct Study {
    int W,H;
    Study(int w,int h):W(w),H(h){}
    virtual ~Study()=default;
    virtual void draw(int i)=0;
};
#include <functional>
#include <utility>
using std::array;
using std::pow;
constexpr V X(1,0,0),Y(0,1,0),Z(0,0,1);
inline float bell(float a,float w){return gauss(a/w);}
inline float window(float a,float b,float c,float d,float t){return ss(a,b,t)*ss(d,c,t);}
inline float up(float x){return max(0.f,x);}
inline float p4(float x){return sq(sq(x));}
inline float p8(float x){return sq(p4(x));}
inline float p16(float x){return sq(p8(x));}
inline float p32(float x){return sq(p16(x));}
inline V reflect(V i,V n){return i-2*dot(i,n)*n;}
inline V refract(V i,V n,float eta){
 float a=dot(i,n),k=1-eta*eta*(1-a*a);
 return k>0?eta*i-(eta*a+sqrt(k))*n:reflect(i,n);
}
inline V linear(unsigned c){return rgb(c)*rgb(c);}
inline float sp(float x,float k){return copysignf(powf(abs(x),k),x);}
inline V perp(V v){return unit(cross(abs(v.y)<.85f?Y:X,v));}
template<typename T> T quad(T a,T b,T c,float u){return mix(mix(a,b,u),mix(b,c,u),u);}
template<typename T> T bez(T a,T b,T c,T d,float u){return mix(quad(a,b,c,u),quad(b,c,d,u),u);}
template<typename T> T cat(T a,T b,T c,T d,float u){return b+((c-a)+((a*2.f-b*5.f+c*4.f-d)+((b-c)*3.f+d-a)*u)*u)*(u*.5f);}
template<typename T> T path(const vector<T>& p,float t){
 float k=sat(t)*(p.size()-1);int i=min(int(p.size())-2,(int)k);
 return cat(p[max(0,i-1)],p[i],p[i+1],p[min(i+2,(int)p.size()-1)],k-i);
}
struct Axes{
 V x=X,y=Y,z=Z;
 V operator*(V a)const{return x*a.x+y*a.y+z*a.z;}
 Axes operator*(Axes a)const{return {*this*a.x,*this*a.y,*this*a.z};}
 V inv(V a)const{return {dot(a,x),dot(a,y),dot(a,z)};}
};
Axes rx(float a){float c=cos(a),s=sin(a);return {X,{0,c,s},{0,-s,c}};}
Axes ry(float a){float c=cos(a),s=sin(a);return {{c,0,-s},Y,{s,0,c}};}
Axes rz(float a){float c=cos(a),s=sin(a);return {{c,s,0},{-s,c,0},Z};}
Axes look(V d,V v=Y){d=unit(d);V r=unit(cross(v,d));return {r,cross(d,r),d};}
struct Lens{
 V pos;Axes a;float f,cx,cy;
 Lens(V eye,V target,float w,float h,float focal,V up=Y):pos(eye),a(look(target-eye,up)),f(focal),cx(.5f*w-.5f),cy(.5f*h-.5f){}
 V local(V p)const{return a.inv(p-pos);}
 V proj(V p)const{p=local(p);float q=p.z>.00001f?1/p.z:-1.f;return {cx+p.x*f*q,cy-p.y*f*q,q};}
 V operator()(V p)const{return proj(p);}
 V ray(float x,float y)const{return a*V((x-cx)/f,(cy-y)/f,1);}
};
struct Vertex{V p,c={},uv={},n={};};
struct Tri{int a,b,c,mat;};
struct Mesh{
 vector<Vertex> v;
 vector<Tri> t;
 template<typename F> void grid(int m,int nx,int ny,F make,bool wu=false,bool wv=false){
  int b=v.size(),r=nx+1;
  for(int j=0;j<=ny;j++)for(int i=0;i<=nx;i++)v.push_back(make(float(i)/nx,float(j)/ny));
  for(int j=0;j<=ny;j++)for(int i=0;i<=nx;i++){
   int a=b+j*r+i;
   if(norm2(v[a].n)<1.e-14f){
    int h=i==nx?(wu?1-nx:0):1,l=i==0?(wu?nx-1:0):-1;
    int k=j==ny?(wv?1-ny:0):1,g=j==0?(wv?ny-1:0):-1;
    V dx=v[a+h].p-v[a+l].p,dy=v[a+k*r].p-v[a+g*r].p;
    if(norm2(dx)<1.e-15f){int a2=a+(j? -r:r);dx=v[a2+h].p-v[a2+l].p;}
    v[a].n=unit(cross(dx,dy));
   }
   if(i<nx&&j<ny){t.push_back({a,a+1,a+r,m});t.push_back({a+r,a+r+1,a+1,m});}
  }
 }
 template<typename F> void globe(int m,int nx,int ny,F gen){
  grid(m,nx,ny,[&](float u,float b){
   float phi=TAU*u,theta=PI*(b-.5f),r=max(.00001f,cos(theta));
   return gen(V(cos(phi)*r,sin(theta),sin(phi)*r),u,b);
  },true);
 }
 void oval(int m,V p,V r,V c,Axes a={},int n=20){
  globe(m,n,max(4,n/2),[&](V q,float u,float f){return Vertex{p+a*(q*r),c,q,a*unit(q/r)};});
 }
 struct Node{V p,r,c;};
 template<typename F> void loft(int m,int n,int s,F gen,V hint=Y){
  vector<Axes> a(n+1);vector<Node> z;z.reserve(n+1);
  for(int j=0;j<=n;j++)z.push_back(gen(float(j)/n));
  for(int j=0;j<=n;j++){
   V d=unit(z[min(n,j+1)].p-z[max(0,j-1)].p);
   if(abs(dot(hint,d))>.95f)hint=perp(d);
   a[j]=look(d,hint);hint=a[j].y;
  }
  grid(m,s,n,[&](float u,float b){
   int j=int(n*b+.5f);V w(cos(TAU*u),sin(TAU*u),0);
   return Vertex{z[j].p+a[j]*(w*z[j].r),z[j].c,{w.x,w.y,b}};
  },true);
 }
 template<typename F> void tube(int m,int n,int s,F curve,V c,float r,float e=-1,V hint=Y){
  loft(m,n,s,[&](float b){return Node{curve(b),mix(r,e<0?r:e,b),c};},hint);
 }
 void strut(int m,V a,V b,float r,float e,V col,int s=8){
  tube(m,1,s,[&](float u){return mix(a,b,u);},col,r,e);
 }
};
struct Sample{float z=0,u=0,v=0;int k=-1;};
struct Buffer{
 int w,h;vector<Sample> q;
 Buffer(int w,int h):w(w),h(h),q(w*h){}
 Sample at(int x,int y)const{return q[std::clamp(x,0,w-1)+std::clamp(y,0,h-1)*w];}
 template<bool parallel=false,class F>void paint(const Mesh& mesh,const F& project,int first=0,int end=9999){
  vector<V> pts;pts.reserve(mesh.v.size());for(auto &p:mesh.v)pts.push_back(project(p.p));
  for(int k=0;k<(int)mesh.t.size();++k){
   auto f=mesh.t[k];if(f.mat<first||f.mat>end)continue;
   V a=pts[f.a],b=pts[f.b],c=pts[f.c];
   if(min({a.z,b.z,c.z})<=0)continue;
   int l=max(0,int(ceilf(min({a.x,b.x,c.x})))),r=min(w-1,int(floorf(max({a.x,b.x,c.x}))));
   int t=max(0,int(ceilf(min({a.y,b.y,c.y})))),d=min(h-1,int(floorf(max({a.y,b.y,c.y}))));
   if(l>r||d<t)continue;
   b-=a;c-=a;float det=b.x*c.y-b.y*c.x;if(abs(det)<1.e-10f)continue;
   float ux=c.y/det,uy=-c.x/det,vx=-b.y/det,vy=b.x/det;
   for(int y=t;y<=d;y++){
    float du=uy*(y-a.y),dv=vy*(y-a.y);
    int left=l,right=r;
    if(r-l>20&&d-t>8){
     float mi=l,ma=r;
     auto edge=[&](float m,float z){if(m>1.e-7f)mi=max(mi,a.x-z/m-.002f);if(m<-1.e-7f)ma=min(ma,a.x-z/m+.002f);};
     edge(ux,du);edge(vx,dv);edge(-ux-vx,1-du-dv);
     if(mi>ma)continue;left=int(mi);right=min(r,int(ma)+1);
    }
    for(int x=left;x<=right;x++){
     float u=ux*(x-a.x)+du,v=vx*(x-a.x)+dv;
     if(min(u,v)<-.00007f||u+v>1.00007f)continue;
     float z=a.z+u*b.z+v*c.z;
     auto &p=q[y*w+x];if(z<=p.z)continue;
     if constexpr(parallel)p={z,u,v,k};
     else p={z,u*(a.z+b.z)/z,v*(a.z+c.z)/z,k};
    }
   }
  }
 }
 static Vertex get(const Mesh& m,Sample s){
  auto f=m.t[s.k];const auto &a=m.v[f.a],&b=m.v[f.b],&c=m.v[f.c];
  auto interp=[&](V i,V j,V k){return i+(j-i)*s.u+(k-i)*s.v;};
  return {interp(a.p,b.p,c.p),interp(a.c,b.c,c.c),interp(a.uv,b.uv,c.uv),unit(interp(a.n,b.n,c.n))};
 }
};
constexpr V taps[]={{.014f,-.131f,0},{.23f,.29f,0},{-.454f,.076f,0},{.375f,-.4f,0},{-.125f,.55f,0},{-.348f,-.57f,0},{.713f,.235f,0},{-.696f,.433f,0},{.296f,-.795f,0},{.386f,.772f,0},{-.91f,-.28f,0},{.97f,-.154f,0}};
struct Shadow{
 Axes a;V cen;float scale,side;Buffer map;
 Shadow(V sun,V center,float span,int width):a(look(sun)),cen(center),scale(width/span),side(width*.5f),map(width,width){}
 V project(V p)const{V q=a.inv(p-cen)*scale;return {side+q.x,side+q.y,10000.f+q.z};}
 void paint(const Mesh& m,int first=0,int end=9999){map.paint<true>(m,[&](V p){return project(p);},first,end);}
 float test(V p,float r=1.f,float bias=1.f)const{
  V b=project(p);float sum=0;
  for(V t:taps){V q=b+t*r;
   int x=floorf(q.x),y=floorf(q.y);if(x<0||x>=map.w-1||y<0||y>=map.h-1)continue;
   const Sample* z=&map.q[x+y*map.w];float c=q.z+bias;
   sum+=mix(mix(float(z[0].z>c),float(z[1].z>c),q.x-x),mix(float(z[map.w].z>c),float(z[map.w+1].z>c),q.x-x),q.y-y);
  }
  return 1-sum/12.f;
 }
};
inline V stock(V c){
 c=vmax(0,c);c=(c*(c*2.05f+V(.118f)))/(c*(c*2.09f+V(.77f))+V(.205f));
 return root(c);
}
void print(Frame &film,float bloom=.15f,float vign=.27f,float exp=1,float grain=.012f,int seed=0){
 int w=film.w,h=film.h;
 auto a=film.half();a.blur(max(1,w/520),2);
 auto b=a.half();b.blur(max(1,w/174),2);
 auto c=b.half();c.blur(max(1,w/68),2);
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){
  V& v=film(x,y);float u=x+.5f,f=y+.5f;
  float d=(sq(u/w-.5f)+sq(f/h*.67f-.335f))*2;
  V fog=a.sample(.5f*u-.5f,.5f*f-.5f)*.32f+b.sample(.25f*u-.5f,.25f*f-.5f)*.36f+c.sample(.125f*u-.5f,.125f*f-.5f)*.32f;
  v=stock((v+fog*bloom)*exp*(1-vign*d));
 }
 film.write(grain,seed);
}
inline void spot(Frame& m,float x,float y,float r,V c,float a=1,bool add=false){
 if(r<.18f)return;
 int x0=max(0,int(x-r)),x1=min(m.w-1,int(x+r)),y0=max(0,int(y-r)),y1=min(m.h-1,int(y+r));
 float s=1/sq(r);
 for(int j=y0;j<=y1;j++)for(int i=x0;i<=x1;i++){float w=sat(1-s*(sq(i-x)+sq(j-y)))*a;if(add)m(i,j)+=c*w;else m(i,j)=mix(m(i,j),c,w);}
}
