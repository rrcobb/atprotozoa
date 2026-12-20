#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 P,N;
in vec2 uv,mat;
out vec4 color;
uniform vec3 eye,sun,lightCenter;
uniform mat3 light;
uniform sampler2DShadow nearDepth,farDepth;
uniform sampler2D slab,veins,frost,orbit;
uniform vec4 photoUV;
uniform vec2 screen;
uniform float grain;

float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 f=fract(p),i=floor(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float occlusion(sampler2DShadow depth,vec3 q,float inv,float bias,float fallback){
  vec2 a=q.xy*inv;
  float d=max(abs(a.x),abs(a.y));
  if(d>=1.)return fallback;
  vec3 coord=vec3(a*.5+.5,.5-(q.z+bias)/8192.);
  float s=texture(depth,coord);
  return mix(s,fallback,smoothstep(.82,1.,d));
}

void main(){
  vec3 n=normalize(N);
  vec3 view=eye-P;
  float distance=length(view);
  view/=distance;
  if(dot(n,view)<0.&&mat.y>0.)n=-n;
  vec3 q=(P-lightCenter)*light;
  float shadow=occlusion(farDepth,q,1./1650.,1.6,1.);
  shadow=occlusion(nearDepth,q,1./55.,.065,shadow);
  // Scans provide small-scale slopes only. Break up their tiling in two
  // different orientations, with local warps and a banded ice matrix.
  float warp=noise(uv*.018)+.3*noise(uv*.077)+.05*noise(uv*.47);
  vec2 skew=uv+vec2(.43,.86)*warp+P.y*vec2(.31,-.177);
  vec2 tex=skew*.069;
  vec3 slabA=texture(slab,tex).xyz*2.-1.;
  vec3 frostA=texture(frost,mat2(.8,-.6,.6,.8)*skew*.31).xyz*2.-1.;
  vec3 micro=texture(frost,skew*1.5).xyz*2.-1.;
  float detail=texture(veins,tex).g;
  float stripe=texture(veins,skew*.011).g;
  vec2 chip=texture(slab,vec2(P.y*.23+uv.x*.35,uv.y*.41-P.y*.16)).rg*2.-1.;
  float cracks=1.-smoothstep(.15,.46,detail);
  float flatness=smoothstep(.3,1.,n.y);
  float exposed=smoothstep(.3,.8,noise(uv*.25+warp*.55)+.45*(1.-flatness));
  float salt=1.-smoothstep(.04,.34,abs(noise(uv*.023+warp*.036)-.43)*3.5);
  float red=smoothstep(.5,.95,noise(uv*.006)+.32*noise(uv*.91)-.11)*salt;
  vec4 photo=texture(orbit,clamp(photoUV.xy+P.xz*photoUV.zw,vec2(0.),vec2(1.)));
  vec2 border=abs(photoUV.xy+P.xz*photoUV.zw-.5);
  float cover=photo.a*(1.-smoothstep(.475,.5,max(border.x,border.y)));
  float albedo=mix(1.,.68+photo.r*.62,cover);
  // Branching tensile fractures, expressed as level sets of warped noise.
  // The smoothstep width grows with the footprint to avoid distant aliasing.
  vec2 seamUV=skew+vec2(.25*noise(skew*1.7),.18*noise(skew*2.6));
  float tensile=noise(seamUV*vec2(.096,.20))+.057*noise(seamUV*2.3)-.49;
  float seam=abs(tensile);
  float pixel=clamp(fwidth(tensile),.0002,.21);
  float line=(1.-smoothstep(.001,.004+pixel,seam))*.009/(.009+pixel);
  float halo=(1.-smoothstep(.001,.035,seam))*.037/(.037+pixel);
  float rock=step(.5,mat.y);
  float cap=step(1.5,mat.y);
  vec2 bump=(slabA.xy*.79+chip*.35)*(.55+exposed)+(.35*frostA.xy+micro.xy*.26)*(1.-.49*exposed);
  vec2 slope=vec2(uv.x*.21+uv.y*.12,P.y*.53+uv.y*.04);
  vec3 cuts=texture(slab,slope).rgb*2.-1.;
  float bands=texture(veins,vec2((uv.x+uv.y)*.11,P.y*.63+warp*.34)).r;
  float face=clamp(1.-flatness+rock*.68,0.,1.);
  bump+=cuts.xy*.57*face;
  vec3 perturbed=normalize(n+vec3(bump.x,-.13*length(bump),-bump.y));
  float ao=mat.x*(1.-.55*cracks);
  float snow=clamp((.3+.60*flatness)+.18*warp-.51*exposed-.25*rock+.39*cap,0.,1.);
  vec3 ice=mix(vec3(.078,.205,.273),vec3(.82,.86,.89),snow);
  ice=mix(ice,vec3(.41,.195,.10),red*.83);
  ice*=albedo*clamp(.29+.83*detail+.42*stripe,.25,1.37);
  ice*=mix(1.,clamp(bands*1.87,.37,1.38),face);
  ice=mix(ice,vec3(.035,.14,.22),(line*.79+halo*.21)*(.48+.51*exposed));
  // A low direct beam, blue bounce in shadow and forward scattering on edges.
  float nl=dot(perturbed,sun);
  float nv=clamp(dot(view,perturbed),0.,1.);
  float shine=max(0.,dot(perturbed,normalize(view+sun)));
  float glint=pow(shine,160.)*.66+pow(shine,1200.)*2.8;
  float fres=pow(1.-nv,4.);
  float lightFacing=clamp(dot(n,sun)*2.6+.53,0.,1.);
  float diffuse=max(0.,nl)*shadow*lightFacing;
  vec3 lit=ice*(vec3(1.53,1.32,1.12)*diffuse*1.28+vec3(.031,.074,.14)*(.52+.45*flatness)*ao);
  lit+=vec3(.037,.072,.119)*(1.-snow)*(.4+.6*shadow)*ao;
  lit+=vec3(.98,.92,.8)*glint*shadow*lightFacing*(.2+fres+exposed*.55);
  lit+=vec3(.042,.059,.083)*fres*ao;
  lit*=mix(.69,1.,ao);
  // Limited sensor contrast in the distance, no atmospheric sky or fog.
  lit=mix(lit,vec3(.19,.245,.30),.21*smoothstep(120.,3800.,distance));
  vec3 rgb=pow(clamp(lit*1.24/(.90+lit*.62),0.,1.),vec3(.51));
  rgb*=1.-.18*dot(gl_FragCoord.xy/screen-.5,gl_FragCoord.xy/screen-.5);
  rgb+=grain*(hash(gl_FragCoord.xy)-.5);
  color=vec4(rgb,1.);
}
