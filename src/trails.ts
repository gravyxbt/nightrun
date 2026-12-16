import * as T from 'three'
import { uDriver, uMotion, uStreetLight } from './assets.ts'
import type { Car } from './physics.ts'

const PARTICLES = 2048
const MARKS = 480
const TRACK_LIFE = 7.5
const RAND = () => Math.random()
const SAT = (v: number) => Math.max(0, Math.min(v, 1))

// Shared, tileable noise. Mipmaps keep distant rubber and spray from sparkling.
function grain() {
  const data = new Uint8Array(128 * 128)
  let seed = 13
  for (let i = 0; i < data.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223
    data[i] = seed >>> 24
  }
  const texture = new T.DataTexture(data, 128, 128, T.RedFormat)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = texture.needsUpdate = true
  return texture
}

// Mist, smoke, sparks and droplets share a premultiplied batch. Each particle
// carries its birth time so it can coast independently of the car and camera.
const particleVertex = `
uniform float clock,power;
uniform vec2 driverVelocity;
uniform vec4 driver,motion;
uniform sampler2D streetLightMap;
attribute vec3 origin, velocity;
attribute vec4 life;
varying vec2 coord;
varying vec4 state;
varying float height;
varying vec3 light;
void main(){
  float t=clock-life.x, age=t/life.y, kind=life.z, seed=life.w;
  coord=position.xy;
  state=vec4(age,kind,seed,1.);
  if(t<0.||age>=1.||life.y<=0.){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  bool mote=kind>1.5, spark=kind==2., smoke=kind==1.;
  float drag=mote?1.4:3.4;
  vec3 p=origin+velocity*(1.-exp(-t*drag))/drag;
  vec3 dir=velocity*exp(-t*drag);
  if(mote){
    // A ballistic arc followed by one much shorter ricochet on the street.
    float g=9.81;
    float hit=(velocity.y+sqrt(velocity.y*velocity.y+2.*g*origin.y))/g;
    float up=velocity.y;
    p.y=origin.y;
    float flight=t;
    if(spark&&t>hit){
      flight=t-hit;
      up=(g*hit-velocity.y)*.38;
      p.y=.012;
    }
    p.y+=flight*(up-.5*g*flight);
    dir.y=up-g*flight;
    state.w=smoothstep(-.01,.024,p.y);
  }else{
    p.y+=t*(smoke?.42:.04);
  }
  vec4 v=modelViewMatrix*vec4(p,1.);
  // Reflected tail lights and exhaust illuminate the spray as it passes.
  vec2 rel=p.xz-driver.xy;
  vec2 local=vec2(abs(dot(rel,driver.wz))-.76,dot(rel,vec2(-driver.z,driver.w))-2.4);
  vec2 q=local*vec2(2.15,1.27);
  float falloff=1./(1.+dot(q,q)+p.y*p.y*.54);
  vec3 street=textureLod(streetLightMap,p.xz/2304.+.5,0.).rgb;
  light=mix(vec3(.231,.295,.389),vec3(.604,.712,.814),seed)+street*.33;
  // The spray scatters the sky and the opposing storefront as well as
  // the taillights. Only droplets immediately behind a lamp take its hue.
  light+=falloff*(vec3(.316,.053,.073)*(.65+.62*motion.x)*(1.-.78*power)+vec3(.01,.36,.71)*power);
  if(mote&&!spark)light+=vec3(.16,.22,.29)*smoothstep(.4,.97,seed);
  // Keep the exhaust visible when boost lights a dense, lingering drift cloud.
  if(smoke){
    light*=1.-power*falloff*.52;
    // Smoke gathers behind the axle. Let the diffuser split it into
    // separate wakes instead of a veil across the number plate.
    state.w*=.29+.71*smoothstep(-.323,.21,local.x+max(0.,local.y)*.18);
    state.w*=.59+.41*smoothstep(.04,.95,local.y);
  }
  height=p.y;
  if(mote){
    // The lens moves with the car. For droplets kicked forward by the
    // tread but already slowing down, the apparent direction is backwards.
    vec3 relative=dir-vec3(driverVelocity.x,0.,driverVelocity.y);
    vec3 dv=(modelViewMatrix*vec4(relative,0.)).xyz;
    vec2 path=dv.xy+v.xy*dv.z/max(.1,-v.z);
    float len=length(path);
    vec2 axis=len>.001?path/len:vec2(0.,1.);
    float w=(spark?.013:.0058)*(.48+.97*seed);
    float stretch=spark?.014:.00032+.00127*fract(seed*13.9);
    v.xy+=axis*coord.y*min(.27,w+stretch*len)+vec2(axis.y,-axis.x)*coord.x*w;
  }else{
    float radius=(.137+age*(smoke?2.31:1.04))*(.75+.55*seed);
    vec2 offset=coord*radius*vec2(smoke?1.13:1.31,smoke?.79:.75);
    v.xy+=offset;
    height+=dot(offset,viewMatrix[1].xy);
    // Rotate the density field inside each expanding billow, keeping the
    // silhouette and the road clipping plane fixed in view space.
    float angle=seed*6.28+age*(seed-.5)*4.3;
    float c=cos(angle),s=sin(angle);
    coord=mat2(c,s,-s,c)*coord;
  }
  state.w*=smoothstep(.85,2.95,-v.z)*(1.-smoothstep(45.,75.,-v.z));
  gl_Position=projectionMatrix*v;
}
`

const particleFragment = `
uniform sampler2D grain;
float square(float x){return x*x;}
varying vec2 coord;
varying vec4 state;
varying float height;
varying vec3 light;
void main(){
  float age=state.x, kind=state.y, seed=state.z;
  float radius=dot(coord,coord);
  if(radius>1.)discard;
  float fade=(1.-age)*state.w;
  if(kind>1.5){
    vec3 color=light*(.29+1.74*seed*seed);
    if(kind==2.){
      float heat=clamp(.53+seed*.59-age*.94+coord.y*.27,0.,1.);
      color=mix(vec3(2.65,.105,.012),vec3(4.3,2.43,.68),heat*heat);
    }
    float shine=fade*(1.-radius)*(.78+.44*coord.y);
    if(kind>2.5){
      // Small specular points on the illuminated edge of a water droplet
      // stretch along its path. Keep a dark refracted core between glints.
      float rim=exp(-square((abs(coord.x)-.48)*4.8));
      float glint=exp(-square((coord.y-.31)*3.9)-square((coord.x-.14)*3.3));
      color*=.72+.54*rim+1.26*glint;
    }
    gl_FragColor=vec4(color*shine,shine*(kind==2.?0.:.54));
  }else{
    vec2 uv=coord*(.83+.37*fract(seed*13.3))+vec2(seed*29.,seed*51.-age*.39);
    float coarse=texture2D(grain,uv*.024).r;
    float fine=texture2D(grain,uv*.127+coarse*.025).r;
    float density=smoothstep(.335,.776,coarse*.53+fine*.47);
    if(kind<.5){
      float fleck=texture2D(grain,uv*vec2(.558,.36)+fine*.041).r;
      density*=.61+.69*smoothstep(.2,.74,fleck);
    }
    float edge=max(0.,1.-radius);
    float opacity=edge*edge*fade*smoothstep(.012,.082,height)*(.08+1.75*density)*smoothstep(.0,.61,edge);
    float alpha=min(.69,opacity*(kind==1.?.49:.475));
    gl_FragColor=vec4(light*alpha*(.79+.34*fine),alpha);
  }
}
`

// Thin fans of water thrown off the tread. A pair of crossed, curved
// surfaces per contact patch keeps the near wake visible in a side pan.
// The ballistic droplets in the particle batch separate from this sheet.
const fanVertex = `
uniform vec4 driver,motion;
uniform vec3 wake; // amount, lateral travel per metre, water travel
varying vec4 sprayUV;
varying vec2 road;
void main() {
  float t=position.x;
  float across=position.y;
  float side=sign(position.z);
  float front=step(2.5,abs(position.z));
  float high=mod(abs(position.z)-1.,2.);
  float reach=mix(2.12+1.87*wake.x,1.71,front)*t;
  float pressure=sin(4.8*wake.z+8.*t+side*11.)*.082+cos(3.*wake.z+13.*t+side)*.061;
  float width=.17+t*(.54+.52*wake.x+pressure*.8)*mix(1.,.41,front);
  float lift=.053+(.25+.681*wake.x+pressure)*t*(2.-t)*mix(1.,.31,front);
  float x=side*(.868+(.084+.154*wake.x)*reach)+wake.y*reach*.74;
  x+=across*width*mix(1.,.43,high)+side*t*pressure;
  float load=clamp(1.+side*wake.y*.78,.55,1.21);
  float y=lift*load*mix(.43+.26*side*across,.81+.78*across,high)+.025;
  float z=mix(1.435,-1.28,front)+reach+abs(across)*.08;
  road=driver.xy+driver.wz*x+vec2(-driver.z,driver.w)*z;
  sprayUV=vec4(across,t,side,high+front*2.);
  gl_Position=projectionMatrix*viewMatrix*vec4(road.x,y,road.y,1.);
}`
const fanFragment = `
uniform vec3 wake;
uniform vec4 motion;
uniform sampler2D grain,streetLightMap;
varying vec4 sprayUV;
varying vec2 road;
void main() {
  vec2 st=sprayUV.xy;
  float high=mod(sprayUV.w,2.);
  float front=step(1.5,sprayUV.w);
  float lane=st.x+.112*sin(5.*st.y+sprayUV.z*6.)+high*13.+sprayUV.z*29.;
  float flow=st.y-wake.z;
  float wind=texture2D(grain,vec2(lane*.049,flow*.075)).r;
  float strand=texture2D(grain,vec2(lane*.179+.025*wind,flow*.215)).r;
  float filament=texture2D(grain,vec2(.457*lane+.034*wind,.58*flow)).r;
  float border=1.-smoothstep(.21,.997,abs(st.x)+.52*(wind-.39));
  float taper=smoothstep(.009,.203,st.y)*(1.-smoothstep(.34,1.,st.y));
  float column=smoothstep(.31,.724,.32*strand+.41*wind+.27*filament);
  float pulse=.953+.101*sin(wake.z*3.2+sprayUV.z*1.7-st.y*4.);
  pulse*=clamp(1.+sprayUV.z*wake.y*1.15,.41,1.08);
  // Gaps in the water let the road's reflected signs show through. The
  // fastest, densest streaks stay at the outside of the tire shoulder.
  float tears=smoothstep(.21,.67,.47*wind+.28*strand+.25*filament);
  float sprayGrain=texture2D(grain,vec2(lane*.731+.042*strand,.313*flow)).r;
  float amount=wake.x*border*taper*(.067+.657*column)*(.84+.16*high)*mix(1.,.45,front)*pulse;
  amount*=.52+.56*tears;
  amount*=.65+.79*smoothstep(.24,.83,sprayGrain);
  amount*=1.-.35*motion.y*(1.-smoothstep(.18,.64,st.y));
  vec3 light=vec3(.53,.638,.742)+texture2D(streetLightMap,road/2304.+.5).rgb*.32;
  float lamp=exp(-15.*(st.y-.27)*(st.y-.27));
  light+=mix(vec3(.222,.022,.038)*(.59+.31*motion.x),vec3(.031,.146,.259),motion.y)*lamp*(1.-front);
  light+=vec3(.27,.33,.38)*smoothstep(.57,.867,filament)*strand;
  light+=vec3(.44,.51,.57)*smoothstep(.75,.96,sprayGrain)*tears;
  gl_FragColor=vec4(light*amount,amount);
}`
function waterFans() {
  const p: number[] = [],
    triangles: number[] = []
  for (const side of [-4, -3, -2, -1, 1, 2, 3, 4]) {
    for (let i = 0; i <= 16; i++) {
      const offset = p.length / 3
      for (let y = 0; y <= 4; y++) {
        p.push(i / 16, y * 0.5 - 1, side)
        if (!i || !y) continue
        const n = offset + y
        triangles.push(n - 6, n - 5, n, n - 6, n, n - 1)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  geo.setIndex(triangles)
  return geo
}

const markVertex = `
uniform float clock;
attribute vec3 mark;
varying vec3 stripe;
varying vec2 road;
void main(){
  stripe=vec3(mark.xy,clock-mark.z);
  road=position.xz;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}
`
const markFragment = `
uniform sampler2D grain;
varying vec3 stripe;
varying vec2 road;
void main(){
  float u=abs(stripe.x);
  float grit=texture2D(grain,road*.29).r;
  float water=texture2D(grain,road*.034).r;
  float width=max(.012,fwidth(u));
  float edge=1.-smoothstep(.646-width,1.,u+.213*(grit-.5));
  float groove=1.-smoothstep(.012,.048+width,min(abs(u-.473),abs(u-.147)));
  float age=1.-smoothstep(1.53,${TRACK_LIFE.toFixed(1)},stripe.z);
  float rubber=.764-.242*groove+.31*(grit-.5)+.21*(water-.5);
  // A glint forms along the narrow ridge of water squeezed from the tread.
  float bead=(1.-smoothstep(.01,.053+width,abs(u-.856+.045*grit)));
  vec3 color=vec3(.011,.013,.021)+vec3(.164,.192,.243)*bead*grit*age;
  gl_FragColor=vec4(color,edge*age*sqrt(stripe.y)*min(1.,rubber));
}
`

// Volumetric jets, luminous pipe mouths and the pool of light below the
// diffuser share one draw call. The outer pipes sit further into the bumper.
const flameVertex = `
uniform float clock, power;
uniform vec4 motion;
uniform vec2 exhaust; // normalized rpm, lateral jet deflection
varying vec2 coord;
flat varying float kind, phase, pulse;
varying vec3 jet;
flat varying vec3 eye;
varying vec2 road;
void main(){
  coord=uv;
  kind=position.y;
  // Different beat lengths stop the four tips from pulsing in lockstep.
  float pipe=position.x;
  phase=clock*(17.+pipe*3.7)+pipe*23.;
  pulse=sin(phase)*.68+.32*cos(phase*2.41+pipe*6.);
  float rush=smoothstep(4.,52.,motion.z);
  float beat=sin(6.8*clock+sign(pipe)*1.27);
  float size=.39+.677*rush+.17*exhaust.x+(.149+.157*rush)*pulse+(.064+.074*rush)*beat;
  size*=abs(pipe)>.7?.895:1.09;
  vec3 mouth=vec3(position.x,.218,abs(position.x)>.7?2.34:2.373);
  vec4 view=modelViewMatrix*vec4(mouth,1.);
  if(kind<.5){
    // Transform the camera into a unit fire volume. The entire volume
    // shears with crosswind rather than rotating to face the camera.
    vec2 lean=vec2(exhaust.y+.036*pipe,.041+.038*pulse);
    float span=max(.012,size*power);
    vec3 box=vec3(.127,.166,span);
    vec3 origin=-transpose(mat3(modelViewMatrix))*modelViewMatrix[3].xyz-mouth;
    eye=vec3(origin.xy-origin.z*lean,origin.z)/box;
    jet=vec3(uv,position.z);
    vec3 offset=box*jet;
    offset.xy+=lean*offset.z;
    view=modelViewMatrix*vec4(mouth+offset,1.);
  }else if(kind<1.5){
    view.xy+=uv*.112;
  }else{
    float depth=(uv.y*1.13+.48)*(.57+.481*rush);
    vec4 world=modelMatrix*vec4(mouth+vec3(uv.x*.5+depth*exhaust.y,0.,depth),1.);
    world.y=.025;
    road=world.xz;
    view=viewMatrix*world;
  }
  gl_Position=projectionMatrix*view;
}
`

const flameFragment = `
uniform float power;
uniform sampler2D grain;
varying vec2 coord;
flat varying float kind, phase, pulse;
varying vec3 jet;
flat varying vec3 eye;
varying vec2 road;
void main(){
  float x=coord.x,y=coord.y;
  vec3 color;
  if(kind<.5){
    if(!gl_FrontFacing)discard;
    // Each fragment is the entry point of a ray through one exhaust plume.
    // Integrate radiance to the opposite face. Sampling in this coordinate
    // frame gives a stable, round flame at chase and broadside angles.
    vec3 rd=normalize(jet-eye);
    vec3 end=mix(vec3(-1.,-1.,0.),vec3(1.),step(vec3(0.),rd));
    vec3 crossing=abs(end-jet)/max(abs(rd),vec3(.00001));
    float path=max(0.,min(crossing.x,min(crossing.y,crossing.z)));
    vec3 delta=rd*(path/12.);
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
    vec3 p=jet+delta*(.34+.32*jitter);
    vec3 integral=vec3(0.);
    for(int i=0;i<12;i++){
      float z=p.z;
      float flow=z-.058*phase;
      vec2 spiral=vec2(cos(11.*z-phase),sin(14.7*z-phase*.71));
      float eddy=textureLod(grain,vec2(flow*.054,p.x*.019+p.y*.028+phase*.003),0.).r-.5;
      float fine=textureLod(grain,vec2(p.y*.043-p.x*.035+phase*.002,flow*.108),0.).r-.5;
      vec2 q=p.xy-z*(.169*spiral+vec2(eddy*.311,fine*.293));
      float radius=length(q);
      float r=radius+(eddy+.51*fine)*(.043+.324*z);
      float cell=.5+.5*sin(27.*z-.28*phase+eddy*1.63);
      float width=.424-.187*z+.068*cell+.073*sin(z*20.-.26*phase);
      float core=(1.-smoothstep(.023,.213,r-.119*cell+.28*z))*(1.-smoothstep(.16,.44,z));
      float gas=1.-smoothstep(.04,width,r+.094*z);
      float sheath=1.-smoothstep(.003,.084,abs(r-width*.753));
      float knots=sin(20.*z-.7*phase+2.8*eddy)+.39*fine;
      float mixAir=mix(.72+.31*cell,.018+1.46*smoothstep(-.28,.54,knots),smoothstep(.15,.49,z));
      float endFade=(1.-smoothstep(.39,.981,z+.16*eddy))*(1.-smoothstep(.56,.87,radius));
      integral+=vec3(core,gas,.66*sheath+.207*exp(-radius*radius*5.))*endFade*mixAir;
      p+=delta;
    }
    integral*=path*(1.+.56*abs(rd.z))*(1.+.22*pulse)/12.;
    color=vec3(5.36,6.24,6.57)*integral.x+vec3(.025,1.134,3.76)*integral.y
      +mix(vec3(.092,.65,1.77),vec3(.58,.27,1.31),smoothstep(.26,.78,jet.z))*integral.z;
  }else{
    float r=dot(coord,coord);
    if(kind<1.5)color=vec3(.025,.26,.94)*exp(-5.*r)+vec3(1.98,2.74,3.)*exp(-19.*r);
    else{
      float wet=texture2D(grain,road*.22).r+texture2D(grain,road*.067).r-1.;
      float glint=abs(x+.12*wet)-.18;
      float reflection=exp(-glint*glint*62.-y*y*7.)*max(0.,.47+wet*1.25);
      color=vec3(.011,.081,.326)*exp(-4.6*r)*(1.+.79*wet)+vec3(.06,.317,.653)*reflection;
      color*=.82+.14*pulse;
    }
  }
  // Bright jets move with the car, but their reflection moves with the road.
  float coverage=kind>1.5?0.:smoothstep(.054,.89,color.g+color.b*.236);
  gl_FragColor=vec4(color*power,coverage*power);
}
`

function quads(count: number) {
  const indices = new Uint16Array(count * 6)
  for (let i = 0; i < count; i++) {
    const n = i * 4
    indices.set([n, n + 1, n + 2, n, n + 2, n + 3], 6 * i)
  }
  return new T.BufferAttribute(indices, 1)
}

function flames() {
  const geometry = new T.BufferGeometry()
  const vertices: number[] = [],
    uv: number[] = []
  for (const side of [-1, 1]) {
    for (const tip of [0.588, 0.763]) {
      // Six outward-facing proxy faces, followed by a small hot mouth.
      // Position encodes pipe centre, material and longitudinal fraction.
      for (const face of [
        [0, 2, 3, 1],
        [4, 5, 7, 6],
        [0, 4, 6, 2],
        [1, 3, 7, 5],
        [0, 1, 5, 4],
        [2, 6, 7, 3],
      ]) {
        for (const i of face) {
          vertices.push(side * tip, 0, i >> 2)
          uv.push((i & 1) * 2 - 1, (i & 2) - 1)
        }
      }
      for (let i = 0; i < 4; i++) vertices.push(side * tip, 1, 0)
      uv.push(-1, -1, 1, -1, 1, 1, -1, 1)
    }
    for (let i = 0; i < 4; i++) vertices.push(side * 0.675, 2, 0)
    uv.push(-1, -1, 1, -1, 1, 1, -1, 1)
  }
  geometry.setIndex(quads(vertices.length / 12))
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  return geometry
}

export class Trails {
  readonly group = new T.Group()
  private clock = { value: 0 }
  private power = { value: 0 }
  private driverVelocity = { value: new T.Vector2() }
  private exhaust = { value: new T.Vector2() }
  private wake = { value: new T.Vector3() }
  private fans: T.Mesh
  private jets: T.Mesh
  private particles: T.Mesh<T.InstancedBufferGeometry>
  private stripes: T.Mesh
  private cloud = new T.InstancedInterleavedBuffer(new Float32Array(PARTICLES * 10), 10)
  private rubber = new T.InterleavedBuffer(new Float32Array(MARKS * 8 * 6), 6)
  private particleCount = 0
  private markCount = 0
  private lastImpact = -1
  private lastMark = -10
  private lastParticle = -10
  private previousX = Infinity
  private previousZ = 0
  private previousYaw = 0
  private previousTrackX = 0
  private previousTrackZ = 0
  private previousTime = 0
  private previousIntensity = 0
  private lastVX = 0
  private lastVZ = 0
  private spray = 0
  private vehicleSpray = new WeakMap<object, number>()

  constructor() {
    const geo = new T.InstancedBufferGeometry()
    geo.setIndex(quads(1))
    geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    this.cloud.setUsage(T.DynamicDrawUsage)
    geo.setAttribute('origin', new T.InterleavedBufferAttribute(this.cloud, 3, 0))
    geo.setAttribute('velocity', new T.InterleavedBufferAttribute(this.cloud, 3, 3))
    geo.setAttribute('life', new T.InterleavedBufferAttribute(this.cloud, 4, 6))
    const uniforms = {
      clock: this.clock,
      power: this.power,
      driverVelocity: this.driverVelocity,
      exhaust: this.exhaust,
      wake: this.wake,
      driver: uDriver,
      motion: uMotion,
      streetLightMap: uStreetLight,
      grain: { value: grain() },
    }
    this.particles = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms,
        vertexShader: particleVertex,
        fragmentShader: particleFragment,
        transparent: true,
        depthWrite: false,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        // Water travels with the wheel at first. Subtract its opacity
        // from background coverage so the camera won't streak it twice.
        blendSrcAlpha: T.ZeroFactor,
      }),
    )

    const marks = new T.BufferGeometry()
    this.rubber.setUsage(T.DynamicDrawUsage)
    marks.setIndex(quads(MARKS * 2))
    marks.setAttribute('position', new T.InterleavedBufferAttribute(this.rubber, 3, 0))
    marks.setAttribute('mark', new T.InterleavedBufferAttribute(this.rubber, 3, 3))
    this.stripes = new T.Mesh(
      marks,
      new T.ShaderMaterial({
        uniforms,
        vertexShader: markVertex,
        fragmentShader: markFragment,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        forceSinglePass: true,
      }),
    )
    this.jets = new T.Mesh(
      flames(),
      new T.ShaderMaterial({
        uniforms,
        vertexShader: flameVertex,
        fragmentShader: flameFragment,
        transparent: true,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneFactor,
        blendSrcAlpha: T.ZeroFactor,
        blendDstAlpha: T.OneMinusSrcAlphaFactor,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
      }),
    )
    this.fans = new T.Mesh(
      waterFans(),
      new T.ShaderMaterial({
        uniforms,
        vertexShader: fanVertex,
        fragmentShader: fanFragment,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        forceSinglePass: true,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        blendSrcAlpha: T.ZeroFactor,
      }),
    )
    this.group.add(this.stripes, this.fans, this.particles, this.jets)
    this.group.children.forEach((mesh, i) => {
      mesh.frustumCulled = false
      mesh.renderOrder = i + 1
    })
    this.reset()
  }

  reset() {
    this.clock.value = this.spray = this.power.value = this.markCount = this.particleCount = 0
    this.lastMark = this.lastParticle = -10
    this.lastImpact = -1
    this.previousX = Infinity
    this.previousIntensity = this.lastVX = this.lastVZ = 0
    this.particles.geometry.instanceCount = 0
    this.stripes.geometry.setDrawRange(0, 0)
    this.wake.value.set(0, 0, 0)
    this.fans.visible = this.particles.visible = this.stripes.visible = this.jets.visible = false
  }

  private emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    kind: number,
    delay = 0,
  ) {
    const i = (this.particleCount++ % PARTICLES) * 10
    const a = this.cloud.array
    a[i] = x
    a[i + 1] = y
    a[i + 2] = z
    a[i + 3] = vx
    a[i + 4] = vy
    a[i + 5] = vz
    a[i + 6] = this.clock.value - delay
    a[i + 7] = life
    a[i + 8] = kind
    a[i + 9] = RAND()
    this.lastParticle = this.clock.value
  }

  private upload(first: number) {
    // An impact and spray may both append data before the next render.
    const start = first % PARTICLES
    const count = this.particleCount - first
    const contiguous = Math.min(count, PARTICLES - start)
    this.cloud.addUpdateRange(start * 10, contiguous * 10)
    if (contiguous < count) this.cloud.addUpdateRange(0, (count - contiguous) * 10)
    this.particles.geometry.instanceCount = Math.min(PARTICLES, this.particleCount)
    this.particles.visible = true
    this.cloud.needsUpdate = true
  }

  impact(car: Car, speed: number) {
    if (speed < 5 || this.clock.value - this.lastImpact < 0.18) return
    this.lastImpact = this.clock.value
    const strength = Math.min(1, speed / 22)
    const sin = Math.sin(car.yaw),
      cos = Math.cos(car.yaw)
    // The component lost since the last frame estimates the contact normal.
    // Emit a fan from that edge of the car, opposite its motion along the wall.
    let nx = this.lastVX - car.vx,
      nz = this.lastVZ - car.vz
    const length = Math.hypot(nx, nz)
    if (length < 1 || !Number.isFinite(this.previousX)) {
      nx = sin
      nz = -cos
    } else {
      nx /= length
      nz /= length
    }
    const across = nx * cos + nz * sin,
      back = nz * cos - nx * sin
    const sideHit = Math.abs(across) > Math.abs(back)
    const tangent = car.vz * nx - car.vx * nz
    const first = this.particleCount
    for (let i = 0; i < 9 + 49 * strength; i++) {
      const x = sideHit ? Math.sign(across) * 1.02 : across + (RAND() - 0.5) * 1.15
      const z = sideHit ? back * 1.6 + (RAND() - 0.5) * 2.1 : Math.sign(back) * 2.36
      const scatter = (RAND() - 0.5) * (6 + 20 * strength) - tangent * 0.29
      const rebound = (RAND() * 9 - 1) * strength
      this.emit(
        car.x + cos * x - sin * z,
        0.12 + RAND() * 0.27,
        car.z + sin * x + cos * z,
        car.vx * 0.6 - rebound * nx - scatter * nz,
        (RAND() * 4.7 - 1.32) * strength,
        car.vz * 0.6 - rebound * nz + scatter * nx,
        0.22 + RAND() * 0.56,
        2,
      )
    }
    this.upload(first)
  }

  private mark(car: Car, intensity: number) {
    // Sweep the actual rear contact patch across the road. During a slide
    // the rear axle travels at an angle to the body, so a simple strip
    // parallel to the axle would collapse precisely at high slip.
    const rearX = car.x - 1.39 * Math.sin(car.yaw)
    const rearZ = car.z + 1.39 * Math.cos(car.yaw)
    const dx = rearX - this.previousX
    const dz = rearZ - this.previousZ
    const distance = Math.hypot(dx, dz)
    if (distance < 0.27) return
    const across = dx * Math.cos(car.yaw) + dz * Math.sin(car.yaw)
    const forward = dx * Math.sin(car.yaw) - dz * Math.cos(car.yaw)
    const slip = Number.isFinite(distance)
      ? Math.atan2(across * (forward < 0 ? -1 : 1), Math.max(0.08, Math.abs(forward)))
      : 0
    const halfWidth = 0.163 + 0.043 * Math.abs(Math.sin(slip))
    const trackX = halfWidth * Math.cos(car.yaw + slip)
    const trackZ = halfWidth * Math.sin(car.yaw + slip)
    if ((intensity > 0 || this.previousIntensity > 0) && distance < 9) {
      const start = (this.markCount++ % MARKS) * 48
      let i = start
      const data = this.rubber.array
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const old = k < 2,
            u = k === 0 || k === 3 ? -1 : 1
          const yaw = old ? this.previousYaw : car.yaw
          const x = side * 0.865
          data[i++] =
            (old ? this.previousX : rearX) + x * Math.cos(yaw) + u * (old ? this.previousTrackX : trackX)
          data[i++] = 0.021
          data[i++] =
            (old ? this.previousZ : rearZ) + x * Math.sin(yaw) + u * (old ? this.previousTrackZ : trackZ)
          data[i++] = u
          data[i++] = old ? this.previousIntensity : intensity
          data[i++] = old ? this.previousTime : this.clock.value
        }
      }
      this.rubber.addUpdateRange(start, 48)
      this.rubber.needsUpdate = true
      this.stripes.geometry.setDrawRange(0, 12 * Math.min(MARKS, this.markCount))
      this.lastMark = this.clock.value
    }
    this.previousX = rearX
    this.previousZ = rearZ
    this.previousTrackX = trackX
    this.previousTrackZ = trackZ
    this.previousTime = this.clock.value
    this.previousYaw = car.yaw
    this.previousIntensity = intensity
  }

  update(car: Car, dt: number, nearby: { x: number; z: number; yaw: number; speed?: number }[] = []) {
    this.driverVelocity.value.set(car.vx, car.vz)
    // Other cars trail a much thinner veil of mist. Use their simulation
    // velocity and fade at low speed instead of emitting at a stoplight.
    if (dt > 0) {
      const first = this.particleCount
      for (let i = 0; i < Math.min(nearby.length, 7); i++) {
        const t = nearby[i],
          speed = t.speed ?? 0
        if (speed < 5 || (t.x - car.x) ** 2 + (t.z - car.z) ** 2 > 52 * 52) continue
        const step = 9 + SAT((speed - 5) / 20) * 22
        const phase = (this.vehicleSpray.get(t) ?? RAND()) + dt * step
        this.vehicleSpray.set(t, phase % 1)
        if (phase < 1) continue
        const sin = Math.sin(t.yaw),
          cos = Math.cos(t.yaw)
        for (const side of [-1, 1]) {
          const tail = 1.62 + RAND() * 0.49,
            width = side * (0.75 + RAND() * 0.27)
          const scatter = side * (0.38 + RAND() * 0.75)
          this.emit(
            t.x + width * cos - tail * sin,
            0.082,
            t.z + width * sin + tail * cos,
            speed * sin * 0.22 + cos * scatter,
            0.63 + RAND() * 1.17,
            -speed * cos * 0.22 + sin * scatter,
            0.15 + SAT((speed - 5) / 18) * 0.24,
            0,
          )
        }
      }
      if (first !== this.particleCount) this.upload(first)
    }
    this.clock.value += dt
    const jetRate = car.boostFlow > this.power.value ? 42 : 21
    this.power.value += (car.boostFlow - this.power.value) * (1 - Math.exp(-dt * jetRate))
    this.jets.visible = this.power.value > 0.015
    if (this.jets.visible) {
      const crosswind = car.vx * Math.cos(car.yaw) + car.vz * Math.sin(car.yaw) - 2.36 * car.yawRate
      this.exhaust.value.set(car.rpm / 8000, -0.16 * Math.tanh(crosswind / 14))
      this.jets.position.set(car.x, 0.015, car.z)
      this.jets.rotation.set(car.pitch, -car.yaw, car.roll, 'YXZ')
    }
    const speed = car.speed,
      skid = SAT((car.rearSlip - 0.26) / 0.53)
    this.mark(car, skid)
    this.stripes.visible = this.clock.value < this.lastMark + TRACK_LIFE
    this.lastVX = car.vx
    this.lastVZ = car.vz
    const wet = SAT((speed - 7) / 24)
    // Meter the flow by distance travelled so pause, slow turns and high
    // speed all retain the same apparent droplet spacing.
    const wash = SAT((car.forwardSpeed - 11) / 17)
    const wake = this.wake.value
    const rearSlip = car.vx * Math.cos(car.yaw) + car.vz * Math.sin(car.yaw) - 1.39 * car.yawRate
    wake.x = wash * (0.73 + 0.27 * wet)
    wake.y = 0.66 * Math.tanh(rearSlip / 15)
    wake.z = (wake.z + dt * speed * 0.118) % 1000
    this.fans.visible = wake.x > 0.001
    const rate = (14 + speed * 2.4) * wet + 76 * skid
    this.spray += dt * rate
    const count = Math.min(18, Math.floor(this.spray))
    this.spray %= 1
    if (count > 0) {
      const first = this.particleCount
      const direction = Math.sign(car.forwardSpeed)
      // Sample both rear patches at the actual time of emission, including
      // rotation. Keep the spray continuous even at low frame rates.
      for (let i = 0; i < count; i++) {
        const delay = (this.spray + i) / rate
        const yaw = car.yaw - car.yawRate * delay
        const sin = Math.sin(yaw),
          cos = Math.cos(yaw)
        // Water thrown sideways by the sliding rear axle carries momentum
        // into the outside of the bend. Smoke rolls up in the same wake.
        const slide = car.vx * cos + car.vz * sin - 1.39 * car.yawRate
        const sweep = 4.3 * Math.tanh(slide / 13)
        for (const side of [-1, 1]) {
          const width = side * (0.75 + RAND() * 0.26)
          const rear = 1.39 + direction * RAND() * 0.26
          const x = car.x - delay * car.vx + width * cos - rear * sin
          const z = car.z - delay * car.vz + width * sin + rear * cos
          const load = Math.tanh(slide / 12) * side * skid
          const outward = (0.7 + RAND() * (1.5 + wet * 2.72)) * side + sweep * (1 - 0.42 * skid)
          const smoke = RAND() < skid * (0.66 + 0.26 * load)
          const carry = (smoke ? 0.35 : 0.326 + wash * 0.149) + RAND() * 0.21
          const lift =
            (smoke ? 2.49 + 0.39 * Math.max(0, side * sweep) : 2.34 + 2.05 * wash) *
            (1 + 0.32 * Math.min(0, load))
          this.emit(
            x,
            0.085,
            z,
            car.vx * carry + cos * outward,
            0.76 + RAND() * lift,
            car.vz * carry + sin * outward,
            smoke ? 0.58 + RAND() * 0.4 : 0.31 + RAND() * 0.17,
            smoke ? 1 : 0,
            delay,
          )
          const drops = Math.floor(RAND() + wet * (2.2 + 1.34 * wash) + skid * 1.63)
          for (let j = 0; j < drops; j++) {
            const spray = outward * 0.84 + side * (0.48 + RAND() * (1.2 + 3.9 * wet))
            const portion = 0.12 + 0.52 * RAND() + 0.146 * wash
            const lag = delay + RAND() / rate
            this.emit(
              x - car.vx * (lag - delay),
              0.038 + RAND() * 0.1,
              z - car.vz * (lag - delay),
              car.vx * portion + cos * spray,
              0.6 + RAND() * (1.44 + wet * 2.16 + skid * 1.39 + 3.63 * wash),
              car.vz * portion + sin * spray,
              0.122 + RAND() * 0.213,
              3,
              lag,
            )
          }
        }
      }
      this.upload(first)
    }
    this.particles.visible = this.clock.value < this.lastParticle + 1
  }
}
