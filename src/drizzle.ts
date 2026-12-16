import * as T from 'three'
import { lighting, shared } from './assets.ts'

// A sparse curtain of rain catches light from the lamps. Positions wrap in
// world space around the eye, so drops do not follow the car during a drift.
// The visible streak is the drop's path relative to the moving camera over
// one short shutter interval, projected to the sensor in the vertex shader.
const vertex =
  lighting +
  `
uniform vec2 velocity;
uniform float pixelAngle;
varying vec2 v;
varying vec3 tint;
void main(){
  float i=float(gl_InstanceID);
  vec3 seed=vec3(hash(vec2(i,1.)),hash(vec2(i,2.)),hash(vec2(i,3.)));
  float size=hash(vec2(i,17.));
  float gust=sin(time*.47+seed.y*4.1);
  vec3 fall=vec3(.78,-4.5-size*3.3,.31);
  vec2 origin=cameraPosition.xz;
  vec3 p=seed*vec3(34.,12.,34.)+time*fall;
  p.x+=gust*.61;
  p.xz=origin+mod(p.xz-origin+17.,34.)-17.;
  p.y=mod(p.y,12.);
  vec4 eye=viewMatrix*vec4(p,1.);
  float d=length(eye.xyz);
  float coverage=smoothstep(1.2,3.7,d)*(1.-smoothstep(9.,17.,d))*smoothstep(.15,1.68,-eye.z);
  if(coverage<.001) {
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  vec3 rel=mat3(viewMatrix)*(fall-vec3(velocity.x,0.,velocity.y));
  vec2 dv=rel.xy+eye.xy*rel.z/max(.25,-eye.z);
  float len=max(.0001,length(dv));
  vec2 axis=dv/len;
  float speed=sat(motion.z*.023);
  float halfSpan=clamp((.0028+.0025*size+.003*speed)*len,.011,.354);
  float width=min(.016,max(.004+size*.002,pixelAngle*(-eye.z)*.76));
  v=position.xy;
  eye.xy+=v.y*halfSpan*axis+v.x*width*vec2(axis.y,-axis.x);
  gl_Position=projectionMatrix*eye;
  vec3 light=textureLod(streetLightMap,p.xz/2304.+.5,0.).rgb;
  float lamp=headlights(atCar(p))*(1.-smoothstep(.3,1.78,p.y));
  tint=(vec3(.165,.221,.32)+light*.65+vec3(.74,.84,1.)*lamp)
      *coverage*(.072+.148*size*size+.116*speed);
  tint*=smoothstep(.05,.43,p.y)*(1.-smoothstep(9.,12.,p.y));
}`
const fragment = `
varying vec2 v;
varying vec3 tint;
void main(){
  float drop=(1.-abs(v.x))*(1.-v.y*v.y)*(.9+.37*v.y);
  gl_FragColor=vec4(tint*drop,0.);
}`
export class Drizzle {
  mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private velocity = new T.Vector2()
  private pixelAngle = { value: 0.001 }
  constructor() {
    const g = new T.InstancedBufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 2, 3, 0])
    g.instanceCount = 2304
    const m = new T.ShaderMaterial({
      uniforms: { ...shared, velocity: { value: this.velocity }, pixelAngle: this.pixelAngle },
      vertexShader: vertex,
      fragmentShader: fragment,
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      premultipliedAlpha: true,
    })
    this.mesh = new T.Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
  }
  update(vx: number, vz: number, h: number, fast: boolean) {
    this.velocity.set(vx, vz)
    this.pixelAngle.value = 1 / h
    this.mesh.geometry.instanceCount = fast ? 1024 : 2304
  }
}
