import * as T from 'three'
import { atmosphere, model, pack, shared, texture } from './assets.ts'
import type { City } from './city.ts'

interface Placement {
  x: number
  z: number
  matrix: T.Matrix4
  spec: number[]
  radius?: number
}
interface TreeInstance {
  source: Placement
  hue: number
  variant: number
}

const vertexShader = `
  uniform float time;
  attribute float part;
  attribute vec4 lightSeed;
  attribute vec2 crown;
  varying vec2 shade;
  varying vec2 st;
  varying vec3 world, localPos, lightDir;
  flat varying vec4 seed;
  flat varying float surface;
  void main() {
    st = uv;
    seed = lightSeed;
    shade = crown;
    localPos = position;
    surface = part;
    // Tightly planted urban trees use a flush grate. The widely spaced
    // promenade trees have their own bed, occupying the same draw call.
    bool raised = mod(floor(seed.w), 2.) > .5;
    float species=floor(seed.w*.5);
    bool pine=species==2.;
    bool maple=species==3.;
    if ((part == 2. && raised) || (part >= 3. && !raised)) {
      gl_Position = vec4(2.,2.,2.,1.);
      return;
    }
    mat3 orientation = mat3(instanceMatrix);
    vec3 shape = position;
    // Widen the outer cast-iron ring without opening a gap at the trunk.
    if(part==2.)shape.xz*=mix(1.,1.48,smoothstep(.21,.54,length(position.xz)));
    if(part<=1.){
      // Keep the stem and its branches continuous while opening, leaning
      // and rounding the crown independently for each tree in a row.
      float v=fract(seed.w*37.);
      float top=smoothstep(1.2,6.25,position.y);
      float lift=smoothstep(.8,3.1,position.y);
      float stretch=fract(seed.w*19.92);
      float side=fract(seed.w*61.3);
      float spread=.78+.414*v+.144*top*cos(seed.w*87.);
      float taper=species==1.?1.02-.24*top:1.;
      shape.xz*=mix(vec2(1.),vec2(1.15-.31*side,.89+.22*side)*spread*taper,lift);
      // Give one side of each crown a stronger leader. Apply the same
      // continuous growth field to the branches and their terminal sprays.
      vec2 reach=fract(seed.w*vec2(23.8,42.27))-.5;
      float leader=dot(shape.xz,reach);
      shape.y+=lift*(leader*(maple?.59:.39)+.118*shape.x*shape.z);
      shape.xz+=lift*leader*vec2(reach.y,-reach.x)*.48;
      shape.xz+=lift*.078*sin(position.y*vec2(2.18,1.65)+reach*9.1);
      shape.z+=top*(1.-2.*fract(seed.w*14.9))*(pine?.99:.74);
      shape.x+=lift*(.46-v)*(maple?1.27:.81);
      shape.y*=1.+lift*.258*(.5-stretch)+(pine?.021:.047)*top*shape.x;
      // Offset individual sprays at the branch tips. Ease out near the
      // street clearance limit so dense outer leaves don't form flat walls.
      if(part==1.){
        shape.y+=(pine?.38:.29)*(shade.y-.5)*shade.x;
        if(fract(seed.w*19.+shade.y*7.)<.5)st.x=1.-st.x;
      }
      float r=length(orientation*vec3(shape.x,0.,shape.z));
      float excess=max(0.,r-2.68);
      shape.xz*=1.-excess*excess/(max(.001,r)*(.76+excess));
    }
    vec3 p = (instanceMatrix * vec4(shape,1.)).xyz;
    vec3 n = normal;
    if (part == 1. || part == 4.) {
      // Shade the curved canopy, with the leaf normals adding small detail.
      float middle=part==4.?.44:pine?3.38:maple?3.27:species==1.?5.16:4.35;
      vec3 radial=normalize(position-vec3(0.,middle,0.));
      n=normalize(radial+normal*.47*sign(dot(normal,radial)));
      float wind=sin(time*1.1+p.z*.54)*.007+sin(time*2.9+p.x*3.1+p.y*2.8)*.0016;
      p.xz += position.y * vec2(wind, .005*cos(time*.95+p.x*.81));
    }
    lightDir = normalize(orientation * n);
    world = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
  }
`

const fragmentShader =
  atmosphere +
  `
  uniform sampler2D sprays;
  varying vec2 shade;
  varying vec2 st;
  varying vec3 world, localPos, lightDir;
  flat varying vec4 seed;
  flat varying float surface;
  void main() {
    if(blocksDriver(world))discard;
    vec4 spray=vec4(0.);
    if(surface==1.||surface==4.){
      spray=texture2D(sprays,st,-.16);
      if(spray.a<.327+.106*shade.y)discard;
    }
    vec3 n=normalize(lightDir);
    vec3 c;
    vec3 toSpire=vec3(-24.6,26.,-132.)-world;
    float plaza=1.-smoothstep(17.,72.,length(toSpire.xz));
    float tower=plaza*(.26+.74*sat(dot(n,normalize(toSpire))));
    float species=floor(seed.w*.5);
    bool pine=species==2.;
    float raised=mod(floor(seed.w),2.);
    float variety=fract(seed.w);
    float sky=sat(.44+.42*n.y+.14*n.x);
    vec3 street=streetLight(world).rgb;
    float beam=headlights(atCar(world))*(1.-smoothstep(1.,3.6,world.y));
    // Warm below the low branches, cool on the sky-facing edges. Bronze
    // ginkgo and evergreen groups pick up the same nearby signs and lamps.
    vec3 uplight=mix(vec3(1.,.46,.146),vec3(.54,.772,1.),step(.66,variety));
    uplight=mix(uplight,vec3(1.,.326,.125),plaza);
    float foot=max(plaza,raised)*(.72+.28*variety);
    float west=sat(dot(n,vec3(-.963,.255,.073)));
    float moon=sat(dot(n,vec3(-.021,.282,-.959)));
    if(surface==1.||surface==4.){
      bool low=surface==4.;
      float l=spray.g;
      float warm=sat(variety*.85+shade.y*.21);
      vec3 pigment=mix(vec3(.28,.93,.75),vec3(.84,1.16,.43),warm);
      if(!low){
        if(pine)pigment=mix(vec3(.239,.811,.659),vec3(.516,1.01,.662),warm);
        if(species==1.)pigment=mix(vec3(.728,1.05,.546),vec3(1.69,1.135,.345),warm);
        if(species==3.)pigment=mix(vec3(1.48,.207,.248),vec3(1.76,.759,.18),warm);
      }
      // The second UV channel carries occlusion baked from each crown's
      // actual leaf positions. Silhouette tips catch wetter, brighter light.
      float ao=low?.72:mix(.24,1.,smoothstep(.346,.936,shade.x));
      float exposed=sat((shade.x-.45)*1.89);
      vec3 v=normalize(cameraPosition-world);
      float rim=1.-abs(dot(n,v));
      float tip=smoothstep(.35,.69,l);
      float back=sat(dot(-v,normalize(toSpire)))*plaza;
      float skyRim=sat(-dot(v,vec3(-.021,.282,-.959)));
      vec3 leaf=pigment*l*(.78+.46*shade.y);
      vec3 key=vec3(.18,.252,.414)*moon+vec3(.37,.152,.113)*west;
      vec3 fill=street*(.256+.406*sky)+seed.rgb*.096;
      vec3 spot=vec3(.792,.341,.126)*tower;
      float bounce=low?.46:sat(-n.y+.18)*sat(1.82-.27*localPos.y);
      vec3 under=uplight*foot*bounce*(pine?.63:.82);
      c=vec3(.009,.016,.035)+leaf*(.096+.378*sky+key*.91+fill*.81+spot*.67+under*.85)*ao;
      // Thin leaf edges transmit the tower and sky behind them. Broad,
      // broken specular glints remain visible on the inward-facing side.
      vec3 through=vec3(.36,.585,.89)*skyRim*sky+vec3(1.,.451,.143)*back;
      c+=leaf*through*(.05+.39*rim*rim)*(.24+.76*exposed);
      vec3 wet=sky*vec3(.105,.176,.303)+.35*spot+.32*fill+.26*under;
      c+=wet*(.062+.33*tip+.28*rim*rim)*(.25+exposed);
      c+=l*(.31*spot+.23*fill+.17*under)*ao;
      c*=vec3(.871,.914,.994);
      if(low)c*=.41+.43*smoothstep(.43,.95,localPos.y);
    }else if(surface==0.){
      float grain=hash(floor(localPos.xz*94.+.49*floor(localPos.y*8.)));
      float fibre=.72+.28*grain;
      float edge=1.-abs(dot(n,normalize(cameraPosition-world)));
      float ao=.26+.74*smoothstep(.34,.968,shade.x);
      float stem=1.-smoothstep(1.,3.57,localPos.y);
      c=vec3(.113,.076,.056)*(.53+.62*sky);
      c+=vec3(.124,.176,.269)*moon*edge+vec3(.118,.061,.038)*west;
      c+=street*.18+seed.rgb*.039+vec3(.247,.103,.037)*tower;
      float hot=1./(1.+.52*square(max(0.,localPos.y-.69)));
      c+=uplight*foot*hot*(.17+.23*edge);
      c*=fibre*(.23+.77*smoothstep(0.,.65,localPos.y))*mix(ao,1.,stem);
      c+=vec3(.137,.163,.208)*square(edge)*grain*sky;
    }else if(surface==2.){
      float r=length(localPos.xz);
      float a=atan(localPos.z,localPos.x);
      float slots=sin(a*32.);
      float slit=.5+.5*slots/(1.+fwidth(slots));
      float ring=smoothstep(.487,.498,r)*(1.-smoothstep(.533,.554,r));
      float frame=1.-smoothstep(.009,.018,abs(r-.348));
      float metal=max(frame,ring);
      c=vec3(.016,.021,.033)+slit*vec3(.052,.063,.081);
      c+=metal*(vec3(.142,.166,.201)+street*.26)+street*.046;
      c*=.39+.61*smoothstep(.179,.356,r);
      float lip=smoothstep(.026,.054,localPos.y);
      c+=lip*(.045+street*.16)*(.39+.61*west);
      c*=1.-.38*(1.-lip)*smoothstep(.46,.485,r);
    }else{
      float h=localPos.y;
      float inset=1.-smoothstep(.831,.913,length(localPos.xz));
      float band=1.-smoothstep(.017,.033,abs(h-.312));
      c=vec3(.127,.149,.227)*(.41+.79*sky)+street*.13;
      c+=vec3(.104,.129,.151)*step(.378,h);
      c*=smoothstep(.0,.16,h)*.69+.31;
      c+=uplight*(1.03*band+.157*exp(-13.*abs(h-.312)));
      c=mix(c,vec3(.043,.032,.044),inset);
    }
    c+=vec3(.21,.29,.4)*beam;
    gl_FragColor = vec4(fogged(c,world),1.);
  }
`

// Keep the exact same order as pack() when adding the Blender UV attribute.
// A single geometry per variant lets wood, grate and leaf cards share a draw.
function treeMesh(root: T.Object3D, shader: T.ShaderMaterial, capacity: number) {
  const geometry = pack(root, ['Bark', 'Leaf spray', 'Tree grate', 'Planter', 'Shrub'])
  // Place the two alternative bases at opposite ends of the near mesh.
  // A grove with a single paving treatment submits only its own geometry.
  let grateCount = 0
  let bedCount = 0
  if (!root.name.endsWith('Far')) {
    const index = geometry.getIndex()!
    const part = geometry.getAttribute('part')
    const grate: number[] = [],
      tree: number[] = [],
      bed: number[] = []
    for (let i = 0; i < index.count; i++) {
      const vertex = index.getX(i)
      const material = part.getX(vertex)
      const section = material === 2 ? grate : material < 2 ? tree : bed
      section.push(vertex)
    }
    geometry.setIndex(grate.concat(tree, bed))
    grateCount = grate.length
    bedCount = bed.length
  }
  const uv: number[] = []
  const crown: number[] = []
  root.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return
    const source = obj.geometry.getAttribute('uv')
    const shade = obj.geometry.getAttribute('uv1')
    for (let i = 0; i < source.count; i++) {
      uv.push(source.getX(i), source.getY(i))
      // GLB's conversion to top-left UVs inverted the stored hue.
      crown.push(shade.getX(i), 1 - shade.getY(i))
    }
  })
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('crown', new T.Float32BufferAttribute(crown, 2))
  const seed = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  seed.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('lightSeed', seed)
  const mesh = new T.InstancedMesh(geometry, shader, capacity)
  mesh.name = root.name
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.count = 0
  const behind: TreeInstance[] = []
  return { mesh, seed, behind, visible: 0, total: 0, grateCount, bedCount, bases: 0 }
}

type TreeBatch = ReturnType<typeof treeMesh>

const lights = [
  [0.68, 0.08, 0.34],
  [0.09, 0.68, 0.81],
  [0.62, 0.15, 0.09],
  [0.38, 0.12, 0.79],
  [0.74, 0.31, 0.16],
  [0.09, 0.67, 0.49],
  [0.64, 0.09, 0.31],
  [0.14, 0.29, 0.81],
]
const species = ['Zelkova', 'Ginkgo', 'Matsu', 'Momiji']
// The avenue is a single, intentionally planted garden. Pair low cloud
// pines and red maples with taller leaders behind them at the double rows.
const towerGarden = [3, 1, 2, 0, 1, 3, 0, 2, 1, 3, 0, 2, 3, 1, 2, 1, 3, 0, 2, 1, 3, 0, 2, 1, 3, 2, 0]

export class Trees {
  private batches: TreeBatch[]
  private instances: TreeInstance[]
  private lastX = Infinity
  private lastZ = Infinity
  private lastRange = 0
  private eye = new T.Vector3()
  private axis = new T.Vector3()
  private half = -1

  static load() {
    return Promise.all([model('trees'), texture('foliage')])
  }

  constructor(scene: T.Scene, placements: Placement[], kit: T.Group, sprays: T.Texture) {
    // The Blender GLB uses top-left texture coordinates.
    sprays.flipY = false
    sprays.anisotropy = 2
    const shader = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: T.DoubleSide,
      uniforms: { ...shared, sprays: { value: sprays } },
    })
    const garden = placements
      .filter((p) => p.x > -21 && p.x < 0 && p.z < 0 && p.z > -180)
      .sort((a, b) => b.z - a.z)
    const speciesByTree = new Map(garden.map((p, i) => [p, towerGarden[i % towerGarden.length]]))
    this.instances = placements.map((source) => {
      const n = Math.sin(source.x * 1.732 + source.z * 0.73) * 3456.789
      const promenade = Math.max(Math.abs(source.x), Math.abs(source.z)) > 795
      source.radius = 3.8 * source.matrix.elements[5]
      const pick = Math.abs(Math.floor(n)) % 10
      const variant = speciesByTree.get(source) ?? (pick < 4 ? 0 : pick < 6 ? 1 : pick < 9 ? 2 : 3)
      // The integer pairs encode species and planter type. The fractional
      // part controls fall color, skew and taper independently per instance.
      const hue = n - Math.floor(n) + Number(promenade) + 2 * variant
      return { source, hue, variant }
    })
    this.batches = [...species, ...species.map((s) => s + 'Far')].map((name, i) => {
      const batch = treeMesh(kit.getObjectByName(name)!, shader, i < species.length ? 192 : 512)
      scene.add(batch.mesh)
      return batch
    })
  }

  private put(batch: TreeBatch, { source, hue }: TreeInstance) {
    const { mesh, seed } = batch
    if (mesh.count >= seed.count) return
    batch.bases |= 1 << (Math.floor(hue) & 1)
    const j = mesh.count++
    mesh.setMatrixAt(j, source.matrix)
    const color = lights[source.spec[2] & 7]
    seed.setXYZW(j, color[0], color[1], color[2], hue)
  }

  // The forward view and road reflections use the first portion of each
  // buffer. Retain the rest for all-around environment captures on the car.
  forProbe(probe: boolean) {
    for (const batch of this.batches) {
      batch.mesh.count = probe ? batch.total : batch.visible
      batch.mesh.visible = batch.mesh.count > 0
    }
  }

  select(p: { x: number; z: number }, range: number, cone?: City['cone']) {
    const sameView =
      !cone || (this.half === cone.half && this.eye.equals(cone.eye) && this.axis.equals(cone.axis))
    if (sameView && range === this.lastRange && (p.x - this.lastX) ** 2 + (p.z - this.lastZ) ** 2 < 36) return
    if (cone) {
      this.half = cone.half
      this.eye.copy(cone.eye)
      this.axis.copy(cone.axis)
    }
    this.lastX = p.x
    this.lastZ = p.z
    this.lastRange = range
    const nearSq = (68 * range) ** 2
    const farSq = (205 * range) ** 2
    for (const batch of this.batches) {
      batch.mesh.count = 0
      batch.bases = 0
      batch.behind.length = 0
    }
    for (const item of this.instances) {
      const { source, variant } = item
      const d = (p.x - source.x) ** 2 + (p.z - source.z) ** 2
      if (d > farSq) continue
      const batch = this.batches[variant + (d > nearSq ? species.length : 0)]
      if (cone && !cone.sees(source)) batch.behind.push(item)
      else this.put(batch, item)
    }
    for (const batch of this.batches) {
      const { mesh, seed } = batch
      batch.visible = mesh.count
      for (const item of batch.behind) this.put(batch, item)
      batch.total = mesh.count
      if (!mesh.count) continue
      if (batch.grateCount) {
        const start = batch.bases === 2 ? batch.grateCount : 0
        const end = mesh.geometry.getIndex()!.count - (batch.bases === 1 ? batch.bedCount : 0)
        mesh.geometry.setDrawRange(start, end - start)
      }
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, 16 * mesh.count)
      seed.clearUpdateRanges()
      seed.addUpdateRange(0, 4 * mesh.count)
      mesh.instanceMatrix.needsUpdate = true
      seed.needsUpdate = true
      mesh.count = batch.visible
    }
  }
}
