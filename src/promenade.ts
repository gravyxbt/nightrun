import * as T from 'three'
import { atmosphere, pack, shared, uTime } from './assets.ts'
import type { City } from './city.ts'
import { clearance, HW, rng, type Point } from './world.ts'

const parts = [
  'Coat',
  'Facing',
  'Trouser',
  'Sneaker',
  'Sole',
  'Dermis',
  'Hair',
  'Stitch',
  'Silk',
  'Gore',
  'Steel',
  'Phone',
  'Scarf',
  'Bag',
  'Contact',
  'Cup',
]
const colors = [0x27425a, 0xb34239, 0x1f2338, 0x526871, 0xb89b75, 0x265049, 0x84627e, 0xbebcc1, 0xbf7933]
const covers = [0xc03243, 0x173669, 0xc7842f, 0x156265, 0x533661, 0x272738]
const vertexShader = `
attribute float part;
attribute vec4 outfit, accent, idle;
attribute vec2 rig;
varying vec3 world, normalW, local;
flat varying vec4 fabric, silk;
flat varying float surface;
uniform float pose;
mat2 rotate2(float a){
  float c=cos(a),s=sin(a);
  return mat2(c,s,-s,c);
}
void main(){
  vec3 p=position,n=normal;
  float joint=rig.x,hand=rig.y/255.;
  float action=idle.x,shift=idle.y;
  float variant=fract(outfit.w*.794);
  // Joint 1 is the complete head, 2 and 3 are the sleeves and hands.
  // Props share the wrist transforms. A few people travel without a bag.
  if((joint==5.&&variant<.34)||(joint==8.&&variant>.59)){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  if(joint==0.&&part<2.){
    p.y+=(variant-.46)*.234*(1.-smoothstep(.81,1.086,p.y));
    p.x*=.944+.119*fract(outfit.w*1.564);
  }
  if(joint==1.){
    vec3 pivot=vec3(0.,1.5,.058);
    mat2 yaw=rotate2(idle.z),nod=rotate2(idle.w);
    p-=pivot;
    p.yz=nod*p.yz;
    p.xz=yaw*p.xz;
    n.yz=nod*n.yz;
    n.xz=yaw*n.xz;
    p+=pivot;
  }else if(pose==0.){
    // Raise the umbrella by the grip, pivot its ribs as a unit and let
    // the free bag trail the arm a little as weight changes feet.
    if(joint==4.){
      vec2 grip=vec2(-.194,1.21);
      mat2 tilt=rotate2(-.071*action+.017*shift);
      p.xy=grip+tilt*(p.xy-grip);
      n.xy=tilt*n.xy;
    }
    if(joint==4.||joint==2.) p.y+=hand*.058*action;
    if(joint==5.||joint==3.) p.z+=hand*shift*.036;
  }else if(pose==1.&&(joint==2.||joint==3.||joint==6.)){
    // Reader brings the screen closer. The cuffs track the handset.
    vec2 grip=vec2(1.26,.29);
    mat2 lift=rotate2(-.181*action*hand);
    p.yz=grip+lift*(p.yz-grip);
    n.yz=lift*n.yz;
    p+=hand*vec3(.014*shift,.068*action,-.024*action);
  }else if(pose==2.&&(joint==3.||joint==7.)){
    // A short sip: elbow comes forward, wrist moves toward the chin.
    float elbow=(1.-smoothstep(1.124,1.34,position.y))*(1.-hand);
    vec2 grip=vec2(1.285,.289);
    mat2 tip=rotate2(-.307*action*hand);
    p.yz=grip+tip*(p.yz-grip);
    n.yz=tip*n.yz;
    p+=action*(hand*vec3(-.117,.169,-.075)+elbow*vec3(-.018,.081,.092));
  }
  // Hips and shoulders counterbalance. Soles and the contact patch stay put.
  p.x+=(.023*shift+.026*(variant-.5))*smoothstep(.22,1.28,p.y);
  p.y+=.004*idle.w*smoothstep(.88,1.24,p.y);
  float handed=variant<.48?-1.:1.;
  p.x*=handed;
  n.x*=handed;
  surface=part;
  local=position;
  fabric=outfit;
  silk=accent;
  world=(instanceMatrix*vec4(p,1.)).xyz;
  normalW=mat3(instanceMatrix)*n*handed;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}
`
const fragmentShader =
  atmosphere +
  `
varying vec3 world,normalW,local;
flat varying vec4 fabric,silk;
flat varying float surface;
uniform float reach;
uniform float pose;
void main(){
  float d=length(world.xz-driver.xy);
  float fade=1.-smoothstep(reach-14.,reach-1.,d);
  if(surface==14.){
    float shadow=exp(-dot(local.xz,local.xz)*11.)*.62;
    shadow+=exp(-square((abs(local.x)-.12)*9.)-square(local.z*5.))*.34;
    gl_FragColor=vec4(.009,.012,.022,shadow*fade);
    return;
  }
  if(fade<.998 && hash(floor(gl_FragCoord.xy))>fade)discard;
  vec3 n=normalize(normalW)*(gl_FrontFacing?1.:-1.);
  vec3 eye=normalize(cameraPosition-world);
  float edge=square(1.-sat(dot(n,eye)));
  vec3 pool=streetLight(world).rgb;
  float up=sat(.5+.5*n.y);
  vec3 light=vec3(.227,.247,.309)+up*vec3(.276,.291,.321)+pool*(.472+.401*up);
  light+=vec3(.297,.042,.111)*max(0.,-n.x)+vec3(.07,.145,.262)*max(0.,n.x);
  light+=vec3(.328,.316,.282)*max(0.,n.z)*up;
  float t=surface;
  vec3 cloth=fabric.rgb;
  vec3 color=cloth;
  float gloss=.075;
  if(t==0.&&fract(fabric.w*.427)>.615){
    float seam=smoothstep(1.254,1.271,local.y+.12*abs(local.x));
    color=mix(cloth,mix(cloth*.38,silk.rgb*.59,.36),seam);
  }
  if(t==1.)color=cloth*.57;
  else if(t==2.)color=mix(vec3(.071,.082,.116),vec3(.191,.245,.317),fract(fabric.w*.9));
  else if(t==3.)color=vec3(.064,.067,.096);
  else if(t==4.)color=vec3(.57,.563,.552);
  else if(t==5.)color=mix(vec3(.429,.242,.173),vec3(.853,.589,.432),silk.w);
  else if(t==6.)color=mix(vec3(.052,.037,.048),vec3(.192,.118,.079),fract(fabric.w));
  else if(t==7.)color=vec3(.84,.796,.733);
  else if(t==8.||t==9.){
    color=silk.rgb*(t==9.?.81:1.);
    gloss=.24;
  }else if(t==10.){color=vec3(.384,.409,.461);gloss=.47;}
  else if(t==11.)color=vec3(.421,1.082,1.44);
  else if(t==12.)color=silk.rgb*.58;
  else if(t==13.)color=vec3(.148,.104,.096);
  else if(t==15.)color=vec3(.834,.732,.536);
  if(pose==0.&&local.y<1.82) light*=.73;
  if(pose==1.){
    vec3 toPhone=local-vec3(0.,1.335,.28);
    light+=vec3(.176,.544,.88)*exp(-dot(toPhone,toPhone)*12.5);
  }
  vec3 c=color*light;
  // Rim lighting from the shopfront and soft contact under the collar.
  float sh=smoothstep(1.33,1.48,local.y)*(1.-smoothstep(1.48,1.56,local.y));
  c*=1.-.41*sh;
  c+=vec3(.119,.169,.247)*edge*up;
  if(t==0.||t==2.) {
    float crease=sin(local.y*49.+local.x*7.+local.z*12.);
    c*=.931+.027*crease+.011*sin(68.*local.x+local.y*6.);
  }
  c+=gloss*(.29+edge)*(pool+vec3(.13,.17,.3));
  c+=gloss*vec3(.61,.737,.93)*pow(sat(dot(reflect(-eye,n),normalize(vec3(.52,.79,.3)))),24.);
  c*=mix(.44,1.,smoothstep(.009,.37,local.y));
  gl_FragColor=vec4(fogged(c,world),1.);
}
`
interface Patron extends Point {
  matrix: T.Matrix4
  outfit: number[]
  silk: number[]
}
const capacity = 32
function batch(scene: T.Scene, model: T.Group, name: string, pose: number, reach: T.IUniform<number>) {
  const geometry = pack(model.getObjectByName(name)!, parts)
  const bindings = new Uint8Array(2 * geometry.getAttribute('position').count)
  let offset = 0
  model.getObjectByName(name)!.traverse((child) => {
    if (!(child instanceof T.Mesh)) return
    const encoded = child.geometry.getAttribute('_bind')
    for (let i = 0; i < encoded.count; i++) {
      const value = encoded.getX(i)
      bindings[offset++] = value >> 8
      bindings[offset++] = value & 255
    }
  })
  geometry.setAttribute('rig', new T.Uint8BufferAttribute(bindings, 2))
  const idle = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  geometry.setAttribute('idle', idle)
  const outfit = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  const accent = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  geometry.setAttribute('outfit', outfit)
  geometry.setAttribute('accent', accent)
  const shader = new T.ShaderMaterial({
    uniforms: { ...shared, reach, pose: { value: pose } },
    vertexShader,
    fragmentShader,
    side: T.DoubleSide,
    blending: T.CustomBlending,
    blendSrc: T.SrcAlphaFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    blendSrcAlpha: T.OneFactor,
  })
  const mesh = new T.InstancedMesh(geometry, shader, capacity)
  mesh.name = 'Promenade ' + name
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.renderOrder = 2
  // The mirrored camera copies the main camera's layers. Exclude figures
  // from all six low-resolution faces of the vehicle reflection probe.
  mesh.layers.set(1)
  for (const attr of [outfit, accent, idle, mesh.instanceMatrix]) attr.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  return { mesh, accent, outfit, idle, pose, data: [] as Patron[] }
}

// The event length, rest interval, look direction and phase are independent.
// Evaluate these envelopes once per visible person, including for the mirror.
function pulse(t: number, width: number) {
  const x = Math.min(1, Math.abs(t) / width)
  return 1 - x * x * (3 - 2 * x)
}
function gesture(data: T.InstancedBufferAttribute, i: number, pose: number, seed: number, distance: number) {
  const t = uTime.value + seed * 7.19
  const intensity = 1 - T.MathUtils.smoothstep(distance, 27, 62)
  const cycle = 8.1 + pose * 1.23 + 4.9 * (seed % 1)
  const phase = t % cycle
  const hold = pose === 2 ? 0.49 : 0.99
  const lift = pulse(Math.max(0, Math.abs(phase - 2.4) - hold), pose === 2 ? 0.96 : 1.43)
  const glance = pulse(((t + 3.4) % (6.41 + seed * 0.28)) - 2.3, 1.45)
  const shift = 0.71 * Math.sin(0.85 * t) + 0.29 * Math.sin(0.319 * t + seed)
  const sign = seed % 2 > 1 ? -1 : 1
  let yaw = 0.113 * shift + 0.345 * glance * sign
  let nod = 0.069 * Math.sin(1.83 * t) * glance
  if (pose === 1) nod += 0.062 * lift - 0.288 * glance
  if (pose === 2) {
    yaw = yaw * (1 - lift) - 0.147 * lift
    nod += 0.066 * lift
  }
  data.setXYZW(i, lift * intensity, shift * intensity, yaw * intensity, nod * intensity)
}

export class Promenade {
  private reach = { value: 72 }
  private batches: ReturnType<typeof batch>[]
  constructor(scene: T.Scene, city: City, model: T.Group) {
    this.batches = ['Parasol', 'Message', 'Coffee'].map((name, i) => batch(scene, model, name, i, this.reach))
    const random = rng(419233)
    const sample = (palette: number[], w: number) => {
      const c = palette[Math.floor(random() * palette.length)]
      return [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, w]
    }
    // Spatial hash of furniture and pedestrians. All placements are
    // stationary and lie beyond the continuous sidewalk collision barrier.
    const taken = new Map<number, { x: number; z: number; r: number }[]>()
    const cell = (x: number, z: number) => Math.floor(x / 4) + 2048 * Math.floor(z / 4)
    function reserve(x: number, z: number, r: number) {
      const key = cell(x, z)
      const items = taken.get(key) ?? []
      items.push({ x, z, r })
      taken.set(key, items)
    }
    const sizes = {
      Bench: 1.26,
      Kiosk: 0.79,
      Vending: 0.83,
      StreetPost: 0.37,
      Cabinet: 0.88,
      CycleStand: 1.37,
      Menu: 0.61,
      Tree: 1.01,
      Bollard: 0.29,
      Lamp: 0.37,
      Crosslight: 0.32,
    }
    for (const [name, r] of Object.entries(sizes)) for (const p of city.list[name].data) reserve(p.x, p.z, r)
    for (const p of city.list.LanternShop.data) {
      const m = p.matrix.elements
      for (const a of [-6.75, -2.25, 2.25, 6.75])
        reserve(p.x + m[0] * a + m[8] * 0.93, p.z + m[2] * a + m[10] * 0.93, 0.28)
    }
    function clear(x: number, z: number, r: number) {
      if (clearance({ x, z }) < HW + 1.72) return false
      const key = cell(x, z)
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const occupied = taken.get(key + i + j * 2048)
          if (occupied?.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < (r + q.r) ** 2)) return false
        }
      return true
    }
    const add = (x: number, z: number, rot: number, pose: number) => {
      const radius = pose === 0 ? 0.815 : 0.429
      if (!clear(x, z, radius)) return
      reserve(x, z, radius)
      const scale = 0.916 + 0.112 * random()
      const matrix = new T.Matrix4().makeRotationY(rot).scale(new T.Vector3(scale, scale, scale))
      matrix.setPosition(x, 0.13, z)
      this.batches[pose].data.push({
        x,
        z,
        matrix,
        outfit: sample(colors, random() * 12),
        silk: sample(covers, random()),
      })
    }
    // Small groups beside open restaurants, kiosks and awnings. Pairs face
    // one another across the shopfront, phone readers stand independently.
    const group = (x: number, z: number, a: number, pair: boolean, first: number) => {
      const yaw = a + (random() - 0.5) * 0.68
      const turn = pair ? 1.28 : first === 2 ? 1.18 : first === 0 ? 0.77 : -0.52
      add(x, z, yaw + turn, first)
      if (pair) {
        const gap = 1.36 + 0.27 * random()
        add(x + Math.cos(a) * gap, z - Math.sin(a) * gap, a - 1.42 - random() * 0.205, first === 0 ? 2 : 0)
      }
    }
    // The opening avenue and plaza have deliberately uneven gaps.
    for (const [x, z, pose, n] of [
      [-12.39, 58, 0, 2],
      [12.4, 53.7, 1, 1],
      [-12.37, 40, 2, 1],
      [-12.35, 45.8, 0, 1],
      [12.42, 33, 0, 2],
      [-12.4, 22, 1, 1],
      [12.37, 74, 2, 2],
      [-12.41, 84, 1, 1],
      [-15.74, -149, 0, 2],
      [-15.89, -136, 1, 1],
      [-15.44, -116, 2, 2],
      [-15.31, -89, 0, 2],
      [-15.45, -61, 1, 1],
      [-15.33, -33, 0, 2],
    ])
      group(x, z, (-Math.sign(x) * Math.PI) / 2, n === 2, pose)
    for (const q of city.list.ShopFrame.data) {
      const d = Math.max(Math.abs(q.x), Math.abs(q.z))
      if (d > 735 || q.spec[2] >= 128 || (Math.abs(q.x) < 15 && q.z > 0 && q.z < 95)) continue
      if (random() > (d < 295 ? 0.47 : 0.234)) continue
      const m = q.matrix.elements
      const offset = (random() < 0.5 ? -1 : 1) * (2.2 + random() * 2.3)
      const depth = 1.195 + random() * 0.306
      const x = q.x + m[0] * offset + m[8] * depth,
        z = q.z + m[2] * offset + m[10] * depth
      group(x, z, Math.atan2(m[8], m[10]), random() < 0.392, Math.floor(random() * 3))
    }
  }
  select(car: Point, camera: T.PerspectiveCamera, range: number) {
    const m = camera.matrixWorld.elements
    const slope =
      Math.tan((camera.fov * Math.PI) / 360) * camera.aspect * (camera.view?.enabled ? 1.84 : 1.09)
    this.reach.value = 73 * range
    for (const b of this.batches) {
      let i = 0
      for (const p of b.data) {
        if ((p.x - car.x) ** 2 + (p.z - car.z) ** 2 > this.reach.value ** 2) continue
        const x = p.x - camera.position.x,
          z = p.z - camera.position.z
        if (Math.abs(x * m[10] - z * m[8]) > 3.2 - (x * m[8] + z * m[10]) * slope) continue
        gesture(b.idle, i, b.pose, p.outfit[3], Math.hypot(x, z))
        b.mesh.setMatrixAt(i, p.matrix)
        b.outfit.array.set(p.outfit, i * 4)
        b.accent.array.set(p.silk, i * 4)
        if (++i >= capacity) break
      }
      b.mesh.count = i
      if (i)
        for (const attr of [b.mesh.instanceMatrix, b.outfit, b.accent, b.idle]) {
          attr.clearUpdateRanges()
          attr.addUpdateRange(0, i * attr.itemSize)
          attr.needsUpdate = true
        }
    }
  }
}
