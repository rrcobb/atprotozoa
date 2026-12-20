#version 300 es
precision highp float;
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 material;
uniform vec3 eye;
uniform mat3 camera;
uniform vec2 lens;
uniform vec2 uvOffset;
out vec3 P,N;
out vec2 uv,mat;
void main(){
  vec3 p=(pos-eye)*camera;
  gl_Position=vec4(p.xy/lens,p.z*1.000003-.16,p.z);
  P=pos; N=normal; mat=material;
  uv=pos.xz+uvOffset;
}
