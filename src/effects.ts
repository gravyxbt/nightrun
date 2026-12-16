import * as T from 'three'
import type { RoadUser, LightSource } from './city.ts'
import type { Car } from './physics.ts'
import type { Race, RaceRoute } from './races.ts'
import { distance, Path, type Point } from './world.ts'
import { uTime } from './assets.ts'

// Depth-tested camera-facing halos. A zero axis marks an omnidirectional
// source, otherwise the optical flare follows the lamp's facing direction.
export class Halos {
  private geometry = new T.InstancedBufferGeometry()
  private centers = new T.InstancedBufferAttribute(new Float32Array(2000 * 4), 4)
  private colors = new T.InstancedBufferAttribute(new Float32Array(2000 * 3), 3)
  private axes = new T.InstancedBufferAttribute(new Float32Array(2000 * 2), 2)
  private count = 0
  private staticCount = 0
  mesh: T.Mesh
  nearby: LightSource[] = []
  last: Point = { x: 1e4, z: 1e4 }
  constructor() {
    const plane = new T.PlaneGeometry(1, 1)
    this.geometry.index = plane.index
    this.geometry.setAttribute('position', plane.attributes.position)
    this.geometry.setAttribute('centerSize', this.centers)
    this.geometry.setAttribute('tint', this.colors)
    this.geometry.setAttribute('axis', this.axes)
    for (const attr of [this.centers, this.colors, this.axes]) attr.setUsage(T.DynamicDrawUsage)
    this.mesh = new T.Mesh(
      this.geometry,
      new T.ShaderMaterial({
        depthTest: true,
        depthWrite: false,
        transparent: true,
        blending: T.AdditiveBlending,
        // Radiance is already premultiplied. Leave the car coverage mask
        // alone, even at the transparent edges of the flare.
        premultipliedAlpha: true,
        vertexShader: `
        attribute vec4 centerSize;
        attribute vec3 tint;
        attribute vec2 axis;
        varying vec2 st;
        varying vec3 color;
        varying float flare;
        void main(){
          st=position.xy*2.;
          vec4 p=viewMatrix*vec4(centerSize.xyz,1.);
          float size=centerSize.w;
          float d=length(p.xyz);
          float amount=smoothstep(.8,2.8,-p.z)*(1.-smoothstep(106.,205.,d));
          if(dot(axis,axis)>.5){
            float facing=dot(axis,cameraPosition.xz-centerSize.xz)/max(.1,d);
            amount*=smoothstep(-.19,.54,facing)*(.51+.49*max(0.,facing));
          }
          if(amount<=0.){
            gl_Position=vec4(2.,2.,2.,1.);
            return;
          }
          color=tint*amount;
          flare=smoothstep(.18,.69,max(tint.r,max(tint.g,tint.b)));
          // Bias towards the eye along the sight line to keep the projected
          // centre registered to the lamp even at the edge of a wide lens.
          p.xyz*=1.-min(.18,size*.038)/d;
          p.xy+=position.xy*min(size,.57*d);
          gl_Position=projectionMatrix*p;
        }`,
        fragmentShader: `
        varying vec2 st;
        varying vec3 color;
        varying float flare;
        void main(){
          float r2=dot(st,st);
          float veil=.73*exp(-sqrt(r2)*4.71)+.39*exp(-r2*63.);
          float streak=exp(-abs(st.y)*74.-abs(st.x)*3.9);
          float alpha=(veil+.55*flare*streak)*(1.-smoothstep(.59,1.,r2));
          gl_FragColor=vec4(color*alpha,0.);
        }`,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
  }
  private add(x: number, y: number, z: number, hex: number, size: number, strength: number, dx = 0, dz = 0) {
    if (this.count === this.centers.count) return
    const i = this.count++
    this.axes.setXY(i, dx, dz)
    this.centers.setXYZW(i, x, y, z, size)
    this.colors.setXYZ(
      i,
      ((hex >> 16) * strength) / 255,
      (((hex >> 8) & 255) * strength) / 255,
      ((hex & 255) * strength) / 255,
    )
  }
  update(car: Car, all: LightSource[], traffic: RoadUser[]) {
    const reload = distance(this.last, car) > 18
    if (reload) {
      this.last = { x: car.x, z: car.z }
      this.nearby = all.filter((light) => distance(car, light) < 234)
      this.count = 0
      for (const { x, y, z, color, size, strength } of this.nearby) this.add(x, y, z, color, size, strength)
      this.staticCount = this.count
    }
    this.count = this.staticCount
    for (const a of traffic) {
      const sin = Math.sin(a.yaw),
        cos = Math.cos(a.yaw)
      const end = a.kind === 1 ? 2.19 : 2.29
      for (const s of [-0.61, 0.61]) {
        const x = a.x + cos * s,
          z = a.z + sin * s
        this.add(x + sin * end, 0.69, z - cos * end, 0xb8d9ff, 3.53, 0.62, sin, -cos)
        this.add(x - sin * end, 0.75, z + cos * end, 0xff0926, 2.49, a.braking ? 1.08 : 0.53, -sin, cos)
      }
    }
    const co = Math.cos(car.yaw),
      si = Math.sin(car.yaw)
    for (const k of [-1, 1]) {
      for (const s of [0.519 * k, 0.787 * k]) {
        const back = Math.abs(s) > 0.6 ? 2.324 : 2.376
        this.add(
          car.x + co * s - si * back,
          0.84 - car.pitch * back + car.roll * s,
          car.z + si * s + co * back,
          0xff001b,
          1.41,
          car.braking ? 0.46 : 0.14,
          -si,
          co,
        )
      }
      this.add(
        car.x + co * k * 0.68 + si * 2.37,
        0.63 - car.pitch * 2.27 + car.roll * k * 0.68,
        car.z + si * k * 0.68 - co * 2.37,
        0x92cfff,
        1.29,
        0.63,
        si,
        -co,
      )
    }
    this.geometry.instanceCount = this.count
    const start = reload ? 0 : this.staticCount
    for (const attr of [this.centers, this.colors, this.axes]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(start * attr.itemSize, (this.count - start) * attr.itemSize)
      attr.needsUpdate = true
    }
  }
}

// Both fabric panels, LED masts and the road projection share a single draw.
// UV.x runs inwards on each flag so both sets of arrows point into the gate.
function checkpoint(finish: T.IUniform<number>) {
  const geometry = new T.BufferGeometry()
  const pos: number[] = [],
    uv: number[] = [],
    parts: number[] = [],
    indices: number[] = []
  function grid(part: number, columns: number, rows: number, point: (u: number, v: number) => number[]) {
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= columns; col++) {
        const u = col / columns,
          v = row / rows
        const i = parts.length
        pos.push(...point(u, v))
        uv.push(u, v)
        parts.push(part)
        if (row && col) {
          const prev = i - columns - 1
          indices.push(prev - 1, prev, i, prev - 1, i, i - 1)
        }
      }
    }
  }
  const pole = 9.66
  for (const s of [-1, 1]) {
    grid(0, 10, 16, (u, v) => [
      s * (pole - u * (1.14 + 0.34 * v)),
      0.84 + 5.72 * v + u * (0.51 - 0.76 * v),
      -u * 0.32,
    ])
    grid(1, 1, 1, (u, v) => [s * (pole + (u - 0.5) * 2.4), 7.25 * v, 0.05])
  }
  grid(2, 1, 1, (u, v) => [pole * (2 * u - 1), 0.034, (v - 0.5) * 1.68])
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('part', new T.Float32BufferAttribute(parts, 1))
  return new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: { time: uTime, finish },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
        uniform float time;
        attribute float part;
        varying vec2 st;
        flat varying float layer;
        varying float fold,depth;
        void main(){
          st=uv;
          layer=part;
          vec3 p=position;
          float wave=uv.x*7.-time*3.3+uv.y*5.+sign(p.x);
          fold=cos(wave)*uv.x;
          if(part==0.){
            p.z+=uv.x*(.107*sin(wave)+.057*sin(wave*1.73));
            p.y+=uv.x*.03*cos(wave);
          }
          vec4 v=modelViewMatrix*vec4(p,1.);
          depth=-v.z;
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader: `
        uniform float time,finish;
        varying vec2 st;
        flat varying float layer;
        varying float fold,depth;
        float band(float x,float width){
          float aa=max(fwidth(x)*.55,.0001);
          return 1.-smoothstep(width-aa,width+aa,abs(x));
        }
        float checks(vec2 p){
          vec2 footprint=fwidth(p);
          vec2 tile=1.-2.*mod(floor(p),2.);
          float coverage=1.-smoothstep(.32,1.,max(footprint.x,footprint.y));
          return .5+.5*tile.x*tile.y*coverage;
        }
        void main(){
          vec3 cyan=vec3(.018,1.02,1.4),pink=vec3(1.54,.015,.26);
          vec3 accent=mix(cyan,pink,finish);
          vec3 c;
          float a=0.;
          float u=st.x,v=st.y;
          float visible=smoothstep(1.1,4.,depth)*(1.-smoothstep(172.,245.,depth));
          if(layer==0.){
            float slash=v-.094*u;
            c=mix(vec3(.018,.026,.083),accent*.31,v*v);
            c+=accent*(.12*exp(-u*5.)+.13*exp((u-1.)*7.));
            float graphic=band(slash-.84,.053)+band(slash-.747,.015)+band(slash-.704,.008);
            c=mix(c,pink,min(1.,graphic));
            c=mix(c,accent,band(slash-.083,.035)+band(slash-.16,.008));
            float arrow=u+abs(v-.428)*2.35;
            float chevrons=(band(arrow-.534,.096)+band(arrow-.89,.096))*band(v-.428,.154);
            c=mix(c,vec3(.69,1.22,1.47),chevrons);
            if(finish>.5){
              float check=checks(vec2(u*4.,v*17.));
              c=mix(c,mix(vec3(.018,.021,.049),vec3(1.18),check),band(slash-.417,.24));
            }
            c*=.92+.16*fold;
            a=.96;
            c*=a;
          }else if(layer==1.){
            float r=abs(2.*u-1.);
            float led=band(2.*u-1.,.043);
            float pulse=exp(-pow(abs(fract(v-time*.53)-.49)*6.,2.));
            float base=exp(-v*18.);
            c=accent*(exp(-r*5.)*(.41+.31*pulse+1.61*base)+led*1.42);
            c+=vec3(.54,.67,.75)*led;
            c*=1.-smoothstep(.897,1.,v);
          }else{
            if(cameraPosition.y<0.)discard;
            float r=abs(2.*v-1.);
            float beam=band(2.*v-1.,.104)+.42*exp(-r*4.);
            float dash=band(fract(u*32.)-.5,.25)*band(r-.44,.064);
            c=accent*(beam+.61*dash)*(.52+.43*pow(abs(2.*u-1.),3.));
            if(finish>.5){
              float check=checks(vec2(u*38.,v*3.));
              c=vec3(.85,.89,.95)*check+pink*band(r-.93,.07);
              a=.68;
            }
          }
          gl_FragColor=vec4(c,a)*visible;
        }`,
    }),
  )
}

export class Guidance {
  group = new T.Group()
  gate = new T.Group()
  road: T.Mesh
  route?: RaceRoute
  offset = { value: 0 }
  end = { value: 0 }
  braking = { value: 0 }
  private finish = { value: 0 }
  constructor() {
    this.gate.add(checkpoint(this.finish))
    this.group.add(this.gate)
    this.road = new T.Mesh(
      new T.BufferGeometry(),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
        uniforms: { offset: this.offset, end: this.end, time: uTime, braking: this.braking },
        vertexShader: `
        attribute float at;
        uniform float offset,end,time;
        varying float alpha;
        void main(){
          float d=distance(position,cameraPosition);
          alpha=smoothstep(offset-13.,offset+3.,at)*(1.-smoothstep(end+10.,end+70.,at));
          alpha*=smoothstep(8.,19.,d)*(1.-smoothstep(103.,174.,d))*(.61+.19*sin(at*.16-time*3.));
          if(cameraPosition.y<0.||at>end+80.||at<offset-16.){
            gl_Position=vec4(2.,2.,2.,1.);
            return;
          }
          gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        }`,
        fragmentShader: `
        varying float alpha;
        uniform float braking;
        void main(){gl_FragColor=vec4(mix(vec3(.055,1.1,1.28),vec3(1.82,.065,.22),braking),alpha); }
      `,
      }),
    )
    this.group.add(this.road)
  }
  update(race: Race | null) {
    this.group.visible = !!race && !race.finished
    if (!race || race.finished) return
    if (this.route !== race.route) {
      this.route = race.route
      this.road.geometry.dispose()
      const geometry = new T.BufferGeometry()
      const path = new Path(race.route.points),
        vertices: number[] = [],
        at: number[] = []
      for (let i = 13; i < path.length; i += 7.3) {
        const p = path.at(i),
          u = Math.sin(p.yaw),
          v = Math.cos(p.yaw)
        for (const s of [-1, 1])
          for (const [x, z] of [
            [0, 1],
            [1.21, 0],
            [1.21, -0.76],
            [0, 1],
            [1.21, -0.76],
            [0, 0.24],
          ]) {
            vertices.push(p.x + s * x * v + u * z, 0.046, p.z + s * x * u - v * z)
            at.push(i)
          }
      }
      geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
      geometry.setAttribute('at', new T.Float32BufferAttribute(at, 1))
      this.road.geometry = geometry
    }
    const gate = race.route.gates[race.next]
    this.gate.position.set(gate.x, 0, gate.z)
    this.gate.rotation.y = -gate.yaw
    this.offset.value = race.next ? race.route.gates[race.next - 1].at : 0
    this.end.value = gate.at
    this.finish.value = Number(race.next === race.route.gates.length - 1)
    this.braking.value = Number(race.brakeForTurn)
  }
}
