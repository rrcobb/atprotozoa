#version 300 es
precision highp float;
in vec2 v;
out vec4 color;
uniform mat3 camera;
uniform vec2 lens;
uniform vec3 sun,jupiter,axis;
uniform sampler2D clouds;
float hash(vec3 p){
 p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);
}
float stars(vec3 p,float size){
  vec3 q=floor(p);
  float a=hash(q);
  if(a<.962)return 0.;
  float d=length(fract(p)-.5);
  return pow((a-.962)/.038,3.)*(1.-smoothstep(.0,size,d));
}
void main(){
  const float PI=3.141592654;
  vec3 ray=normalize(camera*vec3(v*lens,1.));
  float S=stars(ray*88.,.19)+stars(ray*213.,.28)*.58;
  vec3 rgb=vec3(.009,.014,.023)+S*vec3(.65,.7,.77);
  float d=length(ray-sun);
  rgb+=vec3(1.,.86,.69)*(.00054/max(.00016,d*d)+.47*exp(-d*68.));
  // Jovian angular radius at Europa's orbital distance. Project a sphere
  // against the line to Jupiter. Use its approximate pole, and a fixed
  // rotation of the Cassini cloud mosaic (not current weather).
  float radius=.1065;
  float mu=dot(ray,jupiter);
  float disc=(1.-mu*mu)/(radius*radius);
  if(mu>0. && disc<1.012){
    vec3 n=normalize((mu-sqrt(max(0.,1.-disc))*radius)*ray-jupiter);
    vec3 east=normalize(cross(axis,jupiter));
    vec3 north=normalize(cross(jupiter,east));
    vec2 st=vec2(.435+atan(dot(n,east),-dot(n,jupiter))/(2.*PI),.5-asin(clamp(dot(n,north),-1.,1.))/PI);
    vec3 bands=textureLod(clouds,st,.2).rgb;
    float diffuse=dot(sun,n);
    float phase=smoothstep(-.12,.12,diffuse);
    float limb=sqrt(max(0.,1.-disc));
    vec3 cloud=bands*vec3(1.16,1.03,.93)*(.05+phase*pow(max(.0,diffuse),.32))*(.59+.42*sqrt(limb));
    cloud+=vec3(.22,.27,.33)*pow(1.-limb,5.)*phase;
    rgb=mix(rgb,cloud,1.-smoothstep(.988,1.012,disc));
  }
  color=vec4(rgb,1.);
}
