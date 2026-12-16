import * as T from 'three'
import { atmosphere, pack, shared } from './assets.ts'

const slots = [
  'Crimson',
  'Azure',
  'Carbon',
  'Dark',
  'Gap',
  'Steel',
  'Bright',
  'Intake',
  'Accent',
  'White',
  'Lens',
  'Running',
  'Brake',
  'Day',
  'Projector',
  'Copper',
  'Tag',
  'Cabin',
  'Cage',
  'Helmet',
  'Visor',
  'Accessory',
  'Glass',
  'SideGlass',
  'Caliper',
  'Tyre',
  'Rotor',
  'Barrel',
  'Polish',
  'Spoke',
  'Nut',
  'Hub',
  'Spinner',
]
const labels = slots.map((name, index) => 'const float k' + name + '=' + index + '.;').join('\n')

// Two flanks on one sheet. Keep the speed lines oriented with the car and
// reverse just the lettering on the opposite side. The bottom strip holds
// the rear ID and tyre stencils. Mipmaps preserve them at grazing angles.
function decals(rally: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 768
  const c = canvas.getContext('2d')!
  c.scale(0.75, 0.75)
  const ink = '#09152c'
  const white = '#f2f8ff'
  const accent = rally ? '#ffcf45' : '#ff835c'
  const number = rally ? '27' : '08'
  function path(color: string, points: number[]) {
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  function textLine(text: string, x: number, y: number, font: string, tint: string) {
    c.textAlign = 'center'
    c.fillStyle = tint
    c.font = font
    c.fillText(text, x, y)
  }
  for (const side of [1, -1]) {
    c.save()
    c.translate(1024, side === 1 ? 0 : 448)
    c.scale(side, 1)
    c.beginPath()
    c.rect(-1024, 0, 2048, 448)
    c.clip()
    // Horizontal and vertical scales are 409.6 and 400 px per metre.
    if (rally) {
      path(ink, [-952, 208, -466, 96, -94, 305, 438, 355, 381, 405, -556, 405])
      path(white, [-782, 95, -564, 83, -86, 315, 433, 362, 416, 389, -121, 351])
      path('#82eafa', [-618, 64, -370, 84, -153, 225])
      path(accent, [-451, 157, -206, 262, -192, 282, -507, 153])
      for (let i = 0; i < 3; i++) {
        const x = 169 + i * 39
        path(i === 2 ? accent : white, [x, 169, x + 25, 174, x + 107, 272, x + 83, 265])
      }
    } else {
      path('#3f132c', [-989, 288, -376, 236, -53, 356, 398, 351, 353, 409, -695, 410])
      path(ink, [-914, 81, -543, 58, -126, 311, 462, 363, 427, 402, -177, 402])
      path(accent, [-645, 93, -527, 128, -116, 312, -133, 314])
      path(white, [-608, 66, -546, 71, -118, 287, -114, 299])
      path(white, [-85, 332, 350, 363, 391, 385, 114, 369])
      for (let i = 0; i < 3; i++) {
        const x = -452 - i * 49
        path('#fc3657', [x, 192, x + 22, 205, x - 88, 308, x - 112, 292])
      }
    }
    c.save()
    c.translate(rally ? 1 : -31, rally ? 220 : 231)
    c.scale(side, 1)
    c.transform(1, 0, -0.122, 1, 0, 0)
    c.fillStyle = rally ? ink : white
    c.fillRect(-108, -96, 216, 193)
    c.fillStyle = rally ? white : ink
    c.fillRect(-103, -91, 206, 183)
    c.fillStyle = rally ? ink : '#f41e44'
    c.fillRect(-103, -91, 206, 31)
    textLine(rally ? 'H A Y A T E   R X' : 'A K A N E   G T', 0, -68, '900 18px Arial', white)
    textLine(number, 0, 65, '900 155px Arial', rally ? ink : white)
    c.restore()
    c.scale(side, 1)
    textLine(rally ? 'KAZE' : 'SPEEDWORKS', 207 * side, 319, 'italic 900 20px Arial', white)
    c.restore()
  }
  c.fillStyle = ink
  c.fillRect(0, 896, 320, 128)
  textLine(rally ? 'RX    27' : 'GT    08', 160, 988, 'italic 900 78px Arial', white)
  textLine(rally ? 'K A Z E   S P O R T' : 'S P E E D W O R K S', 1188, 976, 'italic 900 45px Arial', white)
  for (const x of [780, 1492]) {
    for (let i = 0; i < 3; i++) {
      const t = x + 29 * i
      path(white, [t, 977, t + 18, 945, t + 36, 945, t + 18, 977])
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.anisotropy = 4
  return map
}

// All the wheel surfaces except the calipers turn about the relevant axle.
// The non-rotating chassis gets a little weight transfer when the line bends.
const vertex =
  labels +
  `
attribute float part;
attribute float ambient;
uniform vec3 chassis;
uniform vec4 driver;
uniform vec4 pose;
uniform vec2 wheel;
varying vec3 world, local, normalW;
varying float ao;
flat varying float slot, visibility;
void main(){
  float d=length(modelMatrix[3].xz-driver.xy);
  visibility=smoothstep(1.3,4.1,d)*(1.-smoothstep(142.,196.,d));
  slot=part;
  local=position;
  ao=ambient;
  vec3 p=position,n=normal;
  if(part>=kCaliper){
    vec2 hub=vec2(chassis.x,p.z<0.?-chassis.y:chassis.z);
    if(part!=kCaliper){
      mat2 rotation=mat2(wheel.x,wheel.y,-wheel.y,wheel.x);
      p.yz=rotation*(p.yz-hub)+hub;
      n.yz=rotation*n.yz;
    }
    if(p.z<0.){
      vec2 axle=vec2(sign(p.x)*(chassis.x*2.56),hub.y);
      mat2 steering=mat2(cos(pose.x),sin(pose.x),-sin(pose.x),cos(pose.x));
      p.xz=steering*(p.xz-axle)+axle;
      n.xz=steering*n.xz;
    }
  }else{
    p.y+=pose.y*p.x+pose.z*p.z;
    n.y+=pose.y*n.x+pose.z*n.z;
  }
  normalW=mat3(modelMatrix)*n;
  world=(modelMatrix*vec4(p,1.)).xyz;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`

const fragment =
  atmosphere +
  labels +
  `
uniform samplerCube reflected;
uniform sampler2D livery;
uniform vec3 chassis;
uniform vec4 pose;
uniform float rally, speed, farView;
varying vec3 world, local, normalW;
varying float ao;
flat varying float slot, visibility;
float mark(float x,float width) {
  float aa=max(.001,fwidth(x)*.62);
  return 1.-smoothstep(width-aa,width+aa,abs(x));
}

vec3 enamel(vec3 base) {
  float rightFace=step(0.,local.x);
  float lateral=abs(local.x);
  float x=local.z*(1.-2.*rightFace);
  float y=clamp(local.y*.390625,.004,.435);
  vec2 uv=vec2(x*.2+.5,y+.125+.4375*rightFace);
  vec4 print=texture2D(livery,uv);
  float cover=smoothstep(.708,.848,lateral)*(1.-smoothstep(.922,1.,local.y));
  vec3 c=mix(base,print.rgb,cover*print.a);
  if(rally>.5){
    float stripe=local.x-.229;
    float mask=max(mark(stripe,.118),mark(stripe-.164,.016));
    c=mix(c,vec3(.939,.963,1.),mask);
    c=mix(c,vec3(1.,.816,.146),mark(stripe+.155,.01));
  }else if(local.z<-.77){
    float ink=mark(local.x,.362-.125*smoothstep(.76,2.41,-local.z));
    c=mix(c,vec3(.062,.066,.093),ink*smoothstep(.642,.779,local.y));
  }
  return c;
}

void main(){
  if(blocksDriver(world))discard;
  if(visibility<=.0001||visibility<=hash(floor(gl_FragCoord.xy)))discard;
  vec3 v=normalize(cameraPosition-world);
  vec3 n=normalize(normalW);
  float facing=dot(n,v);
  float edge=pow(1.-abs(facing),3.);
  if(facing<0.)n=-n;
  vec3 r=reflect(-v,n);
  vec3 delta=world-vec3(driver.x,1.13,driver.y);
  vec3 ray=normalize(r+delta*min(.031,.516/max(1.,length(delta))));
  float floorRay=1.-smoothstep(-.39,.031,ray.y);
  ray.y=mix(ray.y,-ray.y*.42,floorRay);
  vec3 env=textureLod(reflected,ray,clamp(log2(max(2.,length(fwidth(ray))*91.)),.8,3.81)).rgb;
  env=mix(env,env*.219+vec3(.016,.025,.046),floorRay);
  vec3 lamps=streetLight(world).rgb;
  float ambient=mix(.24,1.,ao);
  float sky=sat(n.y*.5+.5);
  float strip=exp(-square((r.y-.314)*25.))+.51*exp(-square((r.y-.414)*67.));
  float head=headlights(atCar(world))*(1.-smoothstep(.69,1.12,world.y));
  float daylight=sat(n.y);
  vec3 light=vec3(.37,.394,.481)+vec3(.32,.355,.33)*daylight;
  light+=vec3(.171,.039,.092)*sat(-n.x)+vec3(.039,.083,.168)*sat(n.x);
  light+=lamps*(.145+.23*sky)+head*vec3(.22,.26,.34);
  light*=ambient*(.47+.53*smoothstep(.02,.56,world.y));
  vec3 spec=env*(.24+.51*peak(env))+strip*(.12+lamps*.23);
  spec+=vec3(.36,.48,.64)*pow(sat(dot(r,normalize(vec3(.52,.76,.33)))),54.);
  spec+=vec3(.53,.16,.214)*pow(sat(dot(r,normalize(vec3(-.91,.33,.06)))),45.);
  spec*=ambient;
  vec3 c=vec3(.012,.017,.031);
  float alpha=1.;
  if(slot==kAzure||slot==kCrimson||slot==kWhite){
    vec3 base=slot==kAzure?vec3(.012,.648,1.081):vec3(1.063,.066,.201);
    base=slot==kWhite?vec3(.88,.915,.978):enamel(base);
    float red=step(.41,base.r)*(1.-step(.38,base.g));
    c=base*(light+vec3(.132,.118,.103)+env*.115);
    c+=spec*(.46+.53*edge)+env*(.056+.107*edge);
    c+=vec3(.053,.018,.031)*red*daylight;
    c+=vec3(.039,.013,.018)*head;
  }else if(slot==kGlass||slot==kSideGlass){
    if(facing<0.)discard;
    c=vec3(.025,.041,.08)+env*(.41+.33*edge)+spec*.092;
    c+=vec3(.025,.03,.046)*sat(n.y);
    if(farView<.5)alpha=.657+.266*edge;
    if(slot==kGlass&&local.z>.43){
      float line=mark(fract(local.y*19.+local.x*local.x*.33)-.5,.018);
      c+=line*vec3(.064,.047,.038);
    }
  }else if(slot==kCage){
    c=mix(vec3(.81,.139,.071),vec3(.59,.736,.832),rally)*light*.66+spec*.064;
  }else if(slot==kHelmet){
    c=vec3(.055,.071,.095)+light*.277+spec*.123;
    c*=1.-.77*mark(local.x-.348,.021);
  }else if(slot==kVisor){
    c=vec3(.025,.035,.052)+spec*.35+env*vec3(.23,.166,.065);
  }else if(slot==kCabin){
    c=vec3(.021,.031,.052)+spec*.068+light*.044;
  }else if(slot==kDark||slot==kGap||slot==kAccessory){
    c=vec3(.014,.017,.027)*ambient+spec*.051;
  }else if(slot==kCarbon){
    c=vec3(.022,.033,.053)+light*.057+spec*(.288+.31*edge);
    vec2 weave=(local.xz+local.y)*183.;
    float clarity=1.-smoothstep(.34,1.5,length(fwidth(weave)));
    c+=.013*clarity*sin(weave.x+weave.y)*cos(weave.y-weave.x);
  }else if(slot==kSteel||slot==kBright){
    c=light*(slot==kBright?.93:.47)+spec*.82+.07;
  }else if(slot==kIntake){
    vec2 cell=vec2(local.x*43.,local.y*47.);
    cell.x+=mod(floor(cell.y),2.)*.5;
    c=vec3(.012,.018,.028)+.067*step(.39,length(fract(cell)-.5))*(1.-farView);
  }else if(slot==kLens){
    c=vec3(.193,.009,.032)+spec*.26;
    c.r+=.063*mark(fract(abs(local.x)*43.)-.5,.24);
  }else if(slot==kRunning||slot==kBrake){
    c=vec3(2.89,.014,.032)*(slot==kBrake?.26+pose.w:1.+pose.w*.64)+spec*.07;
    float blade=mix(.713+.037*abs(local.x),.696+.139*abs(local.x),rally);
    c+=vec3(.73,.119,.084)*mark(local.y-blade,mix(.0038,.0058,rally));
  }else if(slot==kDay||slot==kProjector){
    c=vec3(1.78,2.21,2.61)*(slot==kProjector?1.63:1.);
  }else if(slot==kAccent){
    float spot=length(vec2((abs(local.x)-.699)*.74,local.y-.362));
    c=vec3(1.92,1.124,.135)*(1.+.63*exp(-square(spot*20.)));
  }else if(slot==kCopper){
    c=vec3(1.171,.486,.073);
  }else if(slot==kTag){
    c=texture2D(livery,vec2(.078125+local.x*.414,.0625+(local.y-.468)*.793)).rgb*(light+.293);
  }else if(slot>=kCaliper){
    vec2 p=local.yz-vec2(chassis.x,local.z<0.?-chassis.y:chassis.z);
    float angle=atan(p.x,p.y);
    float radius=length(p)/chassis.x;
    float motionBlur=smoothstep(11.,39.,speed);
    float under=1.-.65*smoothstep(.42,.672,world.y);
    vec3 finish=mix(vec3(.672,.723,.836),vec3(1.,.724,.375),rally);
    vec3 rim=finish*(.125+light*.97)+spec*.872;
    if(slot==kTyre){
      c=vec3(.022,.026,.036)*(.44+ambient)+light*.049+env*.094;
      c+=.026*mark(radius-.799,.009)+.019*mark(radius-.937,.007);
      vec2 uv=vec2(.18+.8*fract(.5+angle*sign(local.x)*.31831),.0625+(radius-.866)*.62);
      float stencil=texture2D(livery,uv).a*mark(radius-.866,.066)*step(.944,abs(local.x));
      c+=vec3(.367,.353,.326)*stencil*(1.-motionBlur);
    }else if(slot==kCaliper){
      c=mix(vec3(1.076,.119,.051),vec3(.962,.68,.132),rally)*(light+.13)+spec*.15;
    }else if(slot==kRotor){
      c=vec3(.155,.17,.216)*(.58+light)+spec*.264;
      vec2 pin=vec2(fract(angle*5.09)-.5,(radius-.502)*7.);
      c*=1.-.54*(1.-smoothstep(.066,.148,length(pin)))*(1.-motionBlur);
      c=mix(c,rim*.711,motionBlur*.59);
    }else if(slot==kSpinner){
      // Match the close wheels' five split spokes or nine rally blades.
      float phase=angle*mix(.795775,1.432395,rally);
      float blade=abs(fract(phase+.5)-.5);
      if(rally<.5)blade=abs(blade-(.059+.179*radius));
      float width=mix(.049,.108,rally)/max(.39,radius*1.52);
      float aa=clamp(fwidth(phase)*.63,.006,.19);
      float spoke=1.-smoothstep(width-aa,width+aa,blade);
      vec3 disc=vec3(.11,.129,.168)*(1.-.6*smoothstep(.57,.619,radius));
      c=mix(disc,rim,mix(spoke,.32,motionBlur));
      c=mix(vec3(.027,.034,.052)+spec*.13,c,smoothstep(.15,.202,radius));
      c+=mark(radius-.157,.018)*.198;
    }else if(slot==kSpoke||slot==kPolish||slot==kNut){
      c=slot==kSpoke?mix(rim,rim*.58,motionBlur):light+.14+spec;
    }else c=vec3(.028,.034,.049)+light*.087+spec*.177;
    c*=under;
  }
  gl_FragColor=vec4(fogged(c,world),alpha);
}`

function meshOf(part: T.Object3D) {
  // Draw the interior before the front-facing glass in the same index buffer.
  const layer = (o: T.Object3D) => (o instanceof T.Mesh && /Glass$/.test(o.material.name) ? 1 : 0)
  part.children.sort((a, b) => layer(a) - layer(b))
  const geometry = pack(part, slots)
  const ao = new Uint8Array(geometry.getAttribute('position').count)
  let cursor = 0
  part.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const src = o.geometry.getAttribute('_ao')
    const count = o.geometry.getAttribute('position').count
    for (let j = 0; j < count; j++) ao[cursor++] = src ? Math.round(src.getX(j) * 255) : 255
  })
  geometry.setAttribute('ambient', new T.Uint8BufferAttribute(ao, 1, true))
  return geometry
}

/** The right-hand entrant drives the Akane GT, the left the Hayate RX. */
export class RivalArt {
  readonly root = new T.Group()
  private shell: T.Mesh
  private full: T.BufferGeometry
  private low: T.BufferGeometry
  private radius: number
  private wheel = new T.Vector2(1, 0)
  private attitude = new T.Vector4()
  private speed = { value: 0 }
  private reduced = { value: 0 }
  private spin = 0
  private yaw = 0

  constructor(kit: T.Group, cube: T.CubeTexture, index: number) {
    const rally = index === 1
    const name = rally ? 'HayateRX' : 'AkaneGT'
    const chassis = rally ? new T.Vector3(0.341, 1.277, 1.285) : new T.Vector3(0.357, 1.422, 1.367)
    this.radius = chassis.x
    this.full = meshOf(kit.getObjectByName(name)!)
    this.low = meshOf(kit.getObjectByName(name + 'Far')!)
    const mat = new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      side: T.DoubleSide,
      blending: T.CustomBlending,
      blendSrc: T.SrcAlphaFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      blendSrcAlpha: T.OneFactor,
      uniforms: {
        ...shared,
        reflected: { value: cube },
        chassis: { value: chassis },
        wheel: { value: this.wheel },
        pose: { value: this.attitude },
        speed: this.speed,
        farView: this.reduced,
        rally: { value: +rally },
        livery: { value: decals(rally) },
      },
    })
    this.root.name = name
    this.shell = new T.Mesh(this.full, mat)
    this.root.add(this.shell)
  }

  setLowDetail(low: boolean) {
    this.reduced.value = +low
    this.shell.geometry = low ? this.low : this.full
  }

  pose(x: number, z: number, yaw: number, speed: number, dt: number) {
    this.root.position.set(x, 0.015, z)
    this.root.rotation.y = -yaw
    this.spin -= (speed * dt) / this.radius
    this.wheel.set(Math.cos(this.spin), Math.sin(this.spin))
    const moving = speed > 1 && this.speed.value > 1 && dt > 0
    const delta = yaw - this.yaw
    const turn = moving ? Math.atan2(Math.sin(delta), Math.cos(delta)) / dt : 0
    const acceleration = moving ? (speed - this.speed.value) / dt : 0
    const bend = T.MathUtils.clamp(turn, -1.38, 1.38)
    const ease = 1 - Math.exp(-11 * dt)
    const p = this.attitude
    p.x += (Math.atan((bend * 2.67) / Math.max(speed, 7)) - p.x) * ease
    p.y += (T.MathUtils.clamp(bend * speed * 0.00125, -0.024, 0.024) - p.y) * ease
    p.z += (T.MathUtils.clamp(-acceleration * 0.0015, -0.015, 0.02) - p.z) * ease
    p.w = acceleration < -2.5 ? 1 : 0
    this.speed.value = speed
    this.yaw = yaw
  }
}
