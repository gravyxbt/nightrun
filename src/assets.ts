import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

declare global {
  interface Window {
    nightrunFiles?: Record<string, string>
  }
}

const file = (path: string) => window.nightrunFiles?.[path] ?? './' + path
const modelLoader = new GLTFLoader()
const texLoader = new T.TextureLoader()
export async function model(name: string) {
  return (await modelLoader.loadAsync(file('models/' + name + '.glb'))).scene
}
export async function texture(name: string) {
  const tex = await texLoader.loadAsync(file('textures/' + name + '.webp'))
  tex.anisotropy = 4
  return tex
}

// Blender exports a mesh per material. Pack surfaces into a single indexed
// geometry per kit piece, retaining the material number for our shaders.
export function pack(group: T.Object3D, names: string[]) {
  const pos: number[] = [],
    normals: number[] = [],
    surfaces: number[] = [],
    index: number[] = []
  group.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return
    const g = obj.geometry as T.BufferGeometry
    const offset = pos.length / 3
    const n = names.indexOf(obj.material.name)
    if (n < 0) console.warn('Unknown material', obj.material.name)
    const p = g.getAttribute('position'),
      normal = g.getAttribute('normal')
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i))
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      surfaces.push(n)
    }
    const idx = g.getIndex()
    for (let i = 0; i < (idx?.count ?? p.count); i++) index.push(offset + (idx?.getX(i) ?? i))
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('part', new T.Float32BufferAttribute(surfaces, 1))
  geometry.setIndex(index)
  return geometry
}

export function solid(hex: number) {
  return new T.Vector3((hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255)
}
export const uTime = { value: 0 }
export const uDriver = { value: new T.Vector4() }
export const uMotion = { value: new T.Vector4() }
export const uStreetLight = { value: null as T.DataTexture | null }
export const shared = { time: uTime, driver: uDriver, motion: uMotion, streetLightMap: uStreetLight }
export const lighting = `
uniform float time;
uniform vec4 driver; // x, z, sin(yaw), cos(yaw)
uniform vec4 motion; // brake, nitro, speed, reverse
uniform sampler2D streetLightMap;
vec4 streetLight(vec3 p){return texture2D(streetLightMap,p.xz/2304.+.5);}
float peak(vec3 c){return max(c.r,max(c.g,c.b));}
float square(float x){return x*x;}
float sat(float x){ return clamp(x,0.,1.); }
float hash(vec2 a){
  vec3 p=fract(a.xyx*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
vec2 atCar(vec3 p) {
  vec2 disp=p.xz-driver.xy;
  return vec2(dot(disp,driver.wz),dot(disp,vec2(-driver.z,driver.w)));
}
float headlights(vec2 p){
  float d=-p.y-1.88;
  if(d<=0.||d>=63.)return 0.;
  // Projector cutoffs diverge slightly. On left-hand roads the kerb-side
  // lamp throws a little farther so the edge is visible through turns.
  float x=abs(p.x);
  float reach=54.5-6.*smoothstep(-2.,2.,p.x);
  float width=.36+d*.091;
  float hotspot=exp(-square((x-.745-.052*d)/width));
  float spill=exp(-square((x-.69)/(.66+d*.254)));
  float beam=(.73*hotspot+.27*spill)*smoothstep(.04,1.44,d);
  return beam*(1.-smoothstep(11.,reach,d))*(.69+.29*smoothstep(4.,15.,d));
}
`

export const atmosphere =
  lighting +
  `
// Dissolve objects between the bumper and the chase camera. Keep them
// intact for the reflected view, the hood, and the environment probe.
bool blocksDriver(vec3 p){
  vec2 eye=driver.xy-cameraPosition.xz;
  float len=length(eye);
  if(cameraPosition.y<1.26||len<2.7)return false;
  vec2 rel=p.xz-cameraPosition.xz;
  float along=dot(rel,eye)/len;
  if(along>=len-.8||along<0.)return false;
  vec3 mid=mix(cameraPosition,vec3(driver.x,.76,driver.y),along/len);
  float cover=length((p-mid)*vec3(1.,1.2,1.));
  float radius=1.21+along/len*1.1;
  return smoothstep(radius*.8,radius,cover)<hash(floor(gl_FragCoord.xy));
}
vec3 fogged(vec3 c,vec3 p) {
  vec3 diff=p-cameraPosition;
  float d=length(diff);
  vec3 ray=diff/max(d,.001);
  // Low-lying haze is denser along the quay and thins over high floors.
  // The western sunset and cooler open water follow the panorama's azimuth.
  float west=sat(-ray.x*.85+.13);
  float north=sat(-ray.z);
  vec3 horizon=vec3(.267,.316,.526)+vec3(.126,.028,.041)*north+
               vec3(.294,.092,.054)*west;
  float aerial=1.-.26*smoothstep(7.,128.,p.y);
  float t=1.-exp(-d*.00255*aerial);
  vec3 fog=mix(vec3(.164,.205,.393)+vec3(.064,.011,.056)*north,horizon,sat(d*.00194));
  fog+=vec3(.064,.056,.089)*smoothstep(.968,1.,dot(ray,vec3(-.021,.282,-.959)));
  return mix(c,fog,t);
}
`
