export const vertexShader = `
varying vec3 n, eye, local;
void main(){
  vec4 p = modelViewMatrix * vec4(position, 1.);
  n = normalMatrix * normal;
  eye = -p.xyz;
  local = position;
  gl_Position = projectionMatrix * p;
}`
export const fragmentShader = `
varying vec3 n, eye, local;
uniform vec3 tint;
uniform float phase;
float strip(float position, float width){
  return 1. - smoothstep(0.,width,abs(position));
}
void main(){
  vec3 N = normalize(n);
  vec3 V = normalize(eye);
  vec3 R = reflect(-V, N);
  float edge = pow(1.-max(0.,dot(N,V)),2.);
  float y = R.y + .22 * R.x + .14 * sin(R.x*4.+phase+local.y);
  float glint = strip(y-.62,.32) + strip(y+.35,.085) + strip(R.x-.72,.13);
  float softbox = smoothstep(-.28,.66,y) * .66 + strip(y+.80,.24)*.45;
  float grain = fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  #ifdef MIDNIGHT
  vec3 base = mix(vec3(.012,.037,.091),tint,.27 + .3*sin(phase + local.y*1.6)+.16*R.z);
  vec3 color = mix(base,vec3(.58,.81,1.),softbox);
  #else
  vec3 base = mix(vec3(.046,.036,.111),tint,.27 + .3*sin(phase + local.y*1.6)+.16*R.z);
  vec3 color = mix(base,vec3(.73,.74,.95),softbox);
  #endif
  color += tint * edge * .58 + vec3(.91,.92,1.) * glint * .77;
  #ifdef MIDNIGHT
  color += vec3(1.,.4,.08) * (strip(y-.15,.025) + edge * max(0.,-R.y));
  #else
  color += strip(y-.15,.025) * vec3(.6,.52,.87);
  #endif
  color *= .86 + .14*local.y;
  gl_FragColor = vec4(color + (grain-.5)*.026,1.);
}`
