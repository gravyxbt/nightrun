import * as T from 'three'
import { lighting, pack, shared, solid } from './assets.ts'
import type { Car } from './physics.ts'

const parts = [
  'Paint',
  'Glass',
  'Carbon',
  'Grille',
  'Rubber',
  'Alloy',
  'Chrome',
  'Tail',
  'Brake',
  'Headlight',
  'Reflector',
  'Caliper',
  'Plate',
  'Ink',
  'Rotor',
  'Titanium',
  'Optic',
  'Mesh',
  'Satin',
  'Lens',
  'RearFog',
  'Badge',
  'Marker',
  'Fastener',
  'Seal',
  'Projector',
  'Spoiler',
  'SideGlass',
  'Rim',
  'Gap',
  'Cabin',
  'Seat',
  'Welt',
  'CabinTrim',
  'WindowLiner',
  'Spoke',
  'RotorBlur',
  'Louver',
  'Pilot',
  'Helmet',
  'Visor',
  'Web',
  'Cell',
  'Cooler',
  'Platinum',
  'Duct',
]
const surfaceIds = parts.map((name, id) => `const float k${name}=${id}.;`).join('\n')

// Mipmapped micro-detail shared by the body, brakes and aero parts. The four
// channels carry 2x2 twill, mica flakes, a honeycomb grille and brushed metal.
// They repeat in physical space across material and panel seams.
function detailTexture() {
  const n = 256
  const data = new Uint8Array(n * n * 4)
  let seed = 94857
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const tau = 2 * Math.PI
  for (let y = 0; y < n; y++) {
    const grain = rand()
    for (let x = 0; x < n; x++) {
      const i = (x + y * n) * 4
      const u = x / 16,
        v = y / 16
      const warp = (Math.floor(u) + Math.floor(v)) % 4 < 2
      const thread = warp ? u : v
      const bevel = Math.sin(Math.PI * (thread % 1)) ** 0.57
      data[i] = (warp ? 192 : 106) * bevel + 17 * Math.cos(thread * tau * 5) + 18 + rand() * 21
      data[i + 1] = rand() * 255
      const a = x / 32,
        b = y / 64
      const dx = Math.abs(a - Math.round(a))
      const dy = Math.abs(b - Math.round(b))
      const hex = Math.min(
        Math.max(dx, 1.5 * dy + dx / 2),
        Math.max(0.5 - dx, 1.5 * (0.5 - dy) + (0.5 - dx) / 2),
      )
      data[i + 2] = Math.max(0, Math.min(1, (hex - 0.397) * 13)) * 239
      data[i + 3] = 42 + grain * 147 + rand() * 62
    }
  }
  const t = new T.DataTexture(data, n, n)
  t.generateMipmaps = true
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 2
  t.needsUpdate = true
  return t
}

// A cylindrical mold imprint. Its angular coordinate follows wheel rotation.
function sidewallTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 96
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#101010'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < 2; i++) {
    const base = i * 1024
    ctx.textAlign = 'center'
    ctx.fillStyle = '#e1e1e1'
    ctx.font = 'italic 900 32px Arial'
    ctx.fillText('KAIRI  SPORT', base + 210, 61)
    ctx.fillStyle = '#aaa'
    ctx.font = 'bold 18px Arial'
    ctx.fillText('285 / 30  ZR21   99 Y', base + 720, 55)
    for (let j = 0; j < 7; j++) {
      ctx.fillRect(base + 362 + 8 * j, 38, 4, 19)
      ctx.fillRect(base + 944 + 8 * j, 38, 4, 19)
    }
  }
  const t = new T.CanvasTexture(canvas)
  t.wrapS = T.RepeatWrapping
  t.anisotropy = 2
  return t
}

const vertex = `
${surfaceIds}
attribute float part;
attribute float ambient;
uniform vec2 head;
uniform float showroom;
uniform vec2 spin;
flat varying float surface;
varying vec3 world,normalW,local;
varying float occlusion;
void main(){
  bool wheel=part>=50.;
  surface=wheel?part-50.:part;
  vec3 p=position, n=normal;
  if(surface==kPilot||surface==kHelmet||surface==kVisor){
    if(showroom>.5){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    if(surface!=kPilot){
      mat2 turnHead=mat2(head.x,head.y,-head.y,head.x);
      vec2 pivot=vec2(.372,.077);
      p.xz=turnHead*(p.xz-pivot)+pivot;
      n.xz=turnHead*n.xz;
    }
  }
  if(wheel && surface!=kCaliper){
    mat2 roll=mat2(spin.x,spin.y,-spin.y,spin.x);
    p.yz=roll*p.yz;
    n.yz=roll*n.yz;
  }
  normalW=mat3(modelMatrix)*n;
  vec4 wp=modelMatrix*vec4(p,1.);
  world=wp.xyz;
  local=position;
  occlusion=ambient;
  gl_Position=projectionMatrix*viewMatrix*wp;
}
`

const fragment =
  lighting +
  `
${surfaceIds}
uniform samplerCube reflections;
uniform sampler2D detailMap,sidewallMap;
uniform vec3 paint;
uniform float reduced;
uniform vec2 spin;
uniform vec4 controls; // brake, nitrous, speed, reverse
flat varying float surface;
varying vec3 world,normalW,local;
varying float occlusion;
const float tau=6.283185307;
float gauss(float t){return exp(-t*t);}
float stripe(float dist,float w,float feather){
  return 1.-smoothstep(w-feather,w+feather,abs(dist));
}
float turn(vec2 p){return atan(p.y,p.x)/tau+.5;}

// Beads on the clearcoat catch a different part of the skyline from the
// surrounding panel. Pin them to the body and fade below a pixel so the
// finish stays stable as the camera moves away.
vec3 rainBeads(vec3 color, vec3 ray, vec3 sky, float up){
  bool side=surface==kSideGlass;
  vec2 uv=side?vec2(local.z,local.y*.82):vec2(local.x,local.z*.893+local.y*.211);
  uv=mat2(.86,.51,-.51,.86)*uv*35.3;
  float aa=.46*length(fwidth(uv));
  vec2 cell=floor(uv);
  float seed=hash(cell);
  float radius=.033+.136*seed*seed*seed;
  if(surface==kPaint&&local.z<-.94&&up>.65)radius*=1.25;
  float wet=(1.-smoothstep(.38,1.84,aa/max(.001,radius)))*(1.-.68*smoothstep(7.,46.,controls.z));
  if(!side)wet*=smoothstep(.24,.61,up);
  vec2 d=fract(uv)-.5-.61*(vec2(hash(cell+.96),hash(cell.yx+7.86))-.5);
  d.y*=.76+.42*hash(cell.yx+37.);
  float r=length(d);
  if(wet<=.005||r>=radius+aa)return color;
  float mask=wet*(1.-smoothstep(radius-aa,radius+aa,r));
  vec2 slope=d/radius;
  vec3 env=textureLod(reflections,ray+vec3(slope.x,.36-slope.y,slope.y)*.84,1.72).rgb;
  float glint=exp(-dot(slope-vec2(.29,-.35),slope-vec2(.29,-.35))*6.);
  vec3 bead=color*.58+env*.29+sky*.093+glint*vec3(.47,.59,.74);
  return mix(color,bead,mask*.73);
}

// Windshield coating and the ceramic frame of the rear screen. Real
// geometry behind the glass supplies the cabin and its view-dependent depth.
vec3 glazing(vec3 reflected,vec3 soft,vec3 spec,float edge,float up) {
  bool side=surface==kSideGlass;
  vec3 c=vec3(.021,.035,.061)+reflected*(.315+edge*.376)+soft*.15+spec*.121;
  c+=vec3(.021,.039,.076)*smoothstep(.27,.92,up);
  if(side) {
    // Door glass has a subtle blue edge and a thin, offset reflection from
    // the inner face. Let the seat and shoulder bolster show through it.
    vec3 inner=textureLod(reflections,reflect(normalize(world-cameraPosition),normalize(normalW))+vec3(.009,-.012,.006),2.12).rgb;
    c+=inner*.097+vec3(.017,.048,.071)*smoothstep(.84,1.31,local.y);
    c*=.66+.34*smoothstep(.718,.827,local.y);
  }
  if(!side && local.z>.7){
    float heater=(local.z-.751)*9.+.22*local.x*local.x;
    float footprint=min(.47,max(.006,.7*fwidth(heater)));
    float ink=stripe(fract(heater)-.5,.012,footprint)*min(1.,.036/footprint);
    c+=vec3(.067,.048,.039)*ink;
    float border=min(min(local.z-.713,1.706-local.z),.601+.046*square(local.z-.9)-abs(local.x));
    c*=mix(.39,1.,smoothstep(.01,.036,border));
    c+=vec3(.128,.003,.008)*controls.x*gauss((local.z-1.68)/.096)*stripe(local.x,.28,.11);
  }
  return c;
}

vec3 rearLamp(vec3 reflected,vec3 spec) {
  float outer=step(.657,abs(local.x));
  vec2 q=vec2(abs(local.x)-mix(.519,.787,outer),local.y-.82);
  float d=length(q);
  float r=mix(.112,.118,outer);
  float radial=max(.0008,.63*fwidth(d));
  float brake=controls.x;
  if(surface==kTail){
    float led=stripe(d-r+.013,.0088,radial);
    float secondary=stripe(d-r+.035,.0051,radial);
    float prism=cos(88.*atan(q.y,q.x))*(1.-smoothstep(.001,.005,radial));
    float core=gauss((d-r+.013)/(.0036+.23*radial));
    vec3 c=vec3(.192,.006,.024)+reflected*.117;
    c+=led*(vec3(1.789,.029,.049)+brake*vec3(1.02,.15,.12));
    c+=led*core*vec3(.61,.363,.278);
    c+=secondary*(vec3(1.336,.031,.072)+brake*vec3(.93,.12,.1))*(1.+.13*prism);
    return c;
  }
  float rev=(1.-outer)*controls.w;
  vec3 lens=mix(vec3(.123,.009,.019),vec3(1.41,1.55,1.73),rev);
  float facets=gauss((d-.033)/.0032)+.35*gauss((d-.022)/.004);
  float lensCore=gauss(d/.014);
  lens+=vec3(.248,.032,.042)*facets+vec3(.455,.016,.037)*lensCore;
  return lens+spec*.33+vec3(.62,.007,.014)*brake*outer;
}

vec3 tire(vec3 soft,vec3 spec){
  float r=length(local.yz);
  float q=local.x>0.?1.-turn(local.yz):turn(local.yz);
  float x=abs(local.x);
  float tireShadow=1.-smoothstep(.44,.736,world.y)*.63;
  float ring=stripe(r-.331,.00095,max(.0006,fwidth(r)))+stripe(r-.286,.0012,max(.0007,fwidth(r)));
  float text=texture2D(sidewallMap,vec2(q,(r-.269)*12.)).r;
  vec3 c=vec3(.032,.033,.04)+soft*.061+spec*.098;
  c+=(.022*ring+.074*text*(1.-smoothstep(4.,19.,controls.z)))*smoothstep(.137,.144,x);
  float tread=x-.037;
  float width=max(.001,fwidth(x));
  float lateral=stripe(fract(q*46.+1.8*abs(x-.064))-.5,.045,.04);
  float groove=stripe(tread,.004,width)+stripe(x-.092,.004,width);
  groove+=lateral*smoothstep(.045,.11,x)*(1.-smoothstep(2.,17.,controls.z));
  c*=1.-sat(groove)*.61*smoothstep(.331,.353,r);
  return c*tireShadow*mix(.47,1.,smoothstep(.014,.147,world.y));
}

vec3 disc(vec3 soft,vec3 spec){
  float d=length(local.yz);
  float a=turn(local.yz);
  float fade=1.-smoothstep(.006,.023,fwidth(d));
  vec2 hole=vec2((fract(24.*a+4.63*d)-.5)*d*tau/24.,(fract((d-.124)*39.1)-.5)/39.1);
  float drilled=stripe(length(hole),.0033,max(.0009,fwidth(d)));
  float brush=texture2D(detailMap,vec2(a,d*2.21)).a-.5;
  vec3 steel=vec3(.174,.166,.164)+soft*.21+spec*.264+brush*.064;
  steel*=1.-.89*drilled*fade*(1.-smoothstep(1.,14.,controls.z));
  return steel*(.83+.17*cos(4.*atan(local.y,local.z)))*(.48+.52*smoothstep(.1,.156,world.y));
}

// Keep a single sampled reflection on the mirror model. No
// detail textures or subpixel material features are needed at this distance.
vec3 reducedShading(vec3 n,vec3 r,float edge) {
  vec3 env=textureLod(reflections,r,2.6).rgb;
  env=mix(vec3(.05,.06,.105),env,smoothstep(-.34,.017,r.y));
  vec3 light=vec3(.322,.342,.433)+vec3(.36,.354,.391)*max(n.y,0.);
  light+=streetLight(world).rgb*.249+vec3(.127,.038,.106)*max(-n.x,0.);
  light*=mix(.7,1.,occlusion)*mix(.36,1.,smoothstep(0.,.53,world.y));
  if(surface==kPaint)return paint*light+env*(.39+edge*.47);
  if(surface==kGlass||surface==kSideGlass)return vec3(.027,.043,.079)+env*(.33+.47*edge);
  if(surface==kTail||surface==kOptic)return rearLamp(env,env*.47);
  if(surface==kHeadlight)return vec3(1.72,1.99,2.26);
  if(surface==kBrake||surface==kRearFog)return vec3(.78,.01,.035)*(1.+controls.x*1.69);
  if(surface==kPlate)return vec3(.66,.68,.739);
  if(surface==kChrome||surface==kBadge||surface==kTitanium)return vec3(.21)+env*.51;
  if(surface==kCaliper||surface==kReflector)return vec3(.611,.02,.044);
  if(surface==kRim||surface==kSpoke||surface==kSatin||surface==kRotor||surface==kPlatinum)return vec3(.083)+env*.42;
  if(surface==kCarbon||surface==kSpoiler||surface==kLens)return vec3(.043,.05,.074)+env*.18;
  return vec3(.024,.025,.034);
}

void main(){
  vec3 n=normalize(normalW);
  vec3 v=normalize(cameraPosition-world);
  vec3 r=reflect(-v,n);
  float grazing=1.-sat(abs(dot(v,n)));
  float edge=square(grazing)*square(grazing);

  float incidence=dot(v,n);
  float sweep=smoothstep(3.7,20.,controls.z);
  if(surface==kRotorBlur && (reduced>.5||sweep==0.))discard;
  if(surface==kWindowLiner){
    if(reduced>.5||incidence<0.) discard;
    vec3 outside=textureLod(reflections,-v,2.7).rgb;
    gl_FragColor=vec4(vec3(.096,.119,.178)+outside*vec3(.226,.291,.369),1.);
    return;
  }
  if(reduced>.5){
    vec3 distant=reducedShading(n,r,edge);
    gl_FragColor=vec4(distant,1.);
    return;
  }

  // Approximate parallax from the moving probe. The road is absent from the
  // cubemap, so let the lowest rays pick up a dim reflection of the skyline.
  vec3 offset=world-vec3(driver.x,1.13,driver.y);
  float bonnet=surface==kPaint?smoothstep(.74,1.22,-local.z)*smoothstep(.34,.79,n.y):0.;
  // Give the pressed hood a gentle crown. Mildly broader highlights along
  // its shoulders prevent a row of windows aliasing into parallel lines.
  vec2 crown=local.xz*vec2(.041,.027)+vec2(0.,.04);
  // The two shoulders of the central power bulge catch different strips
  // of the skyline, especially when viewed just over the windshield.
  float crease=abs(local.x)-(.206+.049*(local.z+1.26));
  float panel=smoothstep(-2.21,-1.86,local.z);
  crown.x+=sign(local.x)*.069*gauss(crease*30.)*panel;
  vec3 probe=normalize(r+offset*.048+bonnet*vec3(crown.x,0.,crown.y));
  float floorRay=1.-smoothstep(-.37,.026,probe.y);
  probe.y=mix(probe.y,-probe.y*.4,floorRay);
  float mip=clamp(log2(max(1.,length(fwidth(probe))*79.)),.79,3.91);
  mip+=bonnet*(.86+.49*smoothstep(.2,.73,abs(local.x)));
  if(surface==kPaint){
    float sill=smoothstep(.815,.891,abs(local.x))*(1.-smoothstep(.681,.954,abs(local.z)));
    mip+=sill*(1.-smoothstep(.49,.694,local.y))*.87;
  }
  vec3 reflected=textureLod(reflections,probe,mip).rgb;
  vec3 soft=textureLod(reflections,probe,4.775).rgb;
  reflected=mix(reflected,reflected*.195+vec3(.018,.022,.044),floorRay);
  soft=mix(soft,soft*.29+vec3(.043,.047,.081),floorRay);
  vec3 lamps=streetLight(world).rgb;
  float facing=sat(.5+.5*n.y);
  float clear=smoothstep(.012,.58,world.y);
  float ao=mix(.38,1.,occlusion);
  float gloss=peak(reflected);
  vec3 light=vec3(.277,.293,.375)+vec3(.327,.345,.352)*max(0.,n.y);
  light+=vec3(.056,.096,.158)*max(0.,n.x)+vec3(.18,.039,.096)*max(0.,-n.x);
  light+=vec3(.075,.053,.101)*n.z;
  light+=lamps*(.107+.237*facing);
  light*=(.33+.67*clear)*ao;
  float strip=gauss((r.y-.314)*29.)+.4*gauss((r.y-.379)*89.);
  vec3 spec=reflected*(.19+.57*gloss)+soft*.145;
  spec+=vec3(.46,.596,.81)*pow(sat(dot(r,normalize(vec3(.6,.76,.07)))),63.);
  spec+=vec3(.58,.169,.317)*pow(sat(dot(r,normalize(vec3(-.94,.33,.13)))),52.);
  spec+=(vec3(.097,.116,.16)+lamps*.208)*strip*(1.-.61*bonnet);
  spec+=lamps*(.031+.163*gauss((r.y-.77)*9.));
  spec*=ao;
  float led=exp(-square((abs(local.x)-.665)*3.35)-square((local.y-.82)*9.))*smoothstep(1.63,2.32,local.z);
  vec3 bleed=vec3(.36,.003,.018)*led*(1.+controls.x*.84);
  vec2 uv=vec2(local.x+.312*local.z,local.z+1.3*local.y);
  vec3 c;
  float opacity=1.;
  if(surface==kPaint){
    float flakes=texture2D(detailMap,uv*3.9).g-.5;
    float shadow=gauss((local.z-2.084)/.169)*stripe(local.y,1.102,.046)*smoothstep(.947,1.,local.y);
    float pearl=square(grazing);
    vec3 base=paint*(light+soft*.248*ao);
    base+=paint*mix(vec3(.017,.032,.069),vec3(.081,.022,.046),pearl)*facing;
    c=base*(1.-.29*shadow)*(1.-.185*edge);
    c+=spec*(.443+edge*.726);
    c+=reflected*(.062+.154*pearl)*ao;
    c+=vec3(.123,.03,.065)*smoothstep(.6,1.,-local.x)*max(0.,n.y);
    c+=vec3(.007,.067,.116)*smoothstep(.6,1.,local.x)*max(0.,n.y);
    c+=bleed*.88+flakes*(.017+.056*gloss);
    if(bonnet>.01) {
      float ridge=gauss((crease+.021)*59.)*.071-gauss((crease-.004)*49.)*.112;
      c+=bonnet*panel*ridge*(base+spec*.54);
    }
    c*=mix(.8,1.,smoothstep(.24,.45,local.y));
    if(incidence<0. && local.y>.73 && abs(local.z)<1.79 && abs(local.x)<.856){
      c=vec3(.024,.028,.047)+light*.055;
    }
  }else if(surface==kGlass||surface==kSideGlass){
    if(incidence<0.)discard;
    opacity=(surface==kSideGlass?.409:(local.z>.7?.578:.431))+.41*grazing*grazing*grazing;
    c=glazing(reflected,soft,spec,edge,n.y);
  }else if(surface==kCabin||surface==kCabinTrim||surface==kSeat||surface==kWelt){
    if(surface==kCabin)c=vec3(.015,.02,.03)+light*.064+spec*.056;
    else if(surface==kCabinTrim)c=vec3(.086,.109,.156)+spec*.36+light*.172;
    else if(surface==kSeat)c=vec3(.032,.039,.057)+light*.173+spec*.136+vec3(.062,.074,.09)*edge;
    else c=vec3(.319,.035,.042)+spec*.061;
  }else if(surface==kPilot){
    c=vec3(.013,.015,.019)+light*.053+spec*.043;
  }else if(surface==kHelmet){
    float band=stripe(local.y-1.015,.006,.003)*smoothstep(.076,.131,local.z);
    c=vec3(.025,.029,.037)+light*.097+spec*.193+soft*.06+vec3(.089,.018,.02)*band;
  }else if(surface==kVisor){
    c=vec3(.011,.017,.028)+reflected*vec3(.11,.149,.193)+spec*.098;
  }else if(surface==kLouver){
    // Each blade returns into a recessed well. Shade its depth relative
    // to the crown of the hood so the roots stay dark in bright streets.
    float d=-local.z-1.48;
    float t=abs(local.x)-.337+.016*d;
    float deck=.85-.138*d-.125*d*d-.154*t;
    float relief=smoothstep(-.031,-.001,local.y-deck);
    float grain=texture2D(detailMap,vec2(local.x*7.,local.z*11.),-.73).r;
    c=vec3(.016,.019,.027)+relief*(vec3(.023,.031,.055)+light*.107+spec*.319+grain*.034);
    c+=vec3(.113,.125,.153)*grazing*grazing*relief;
  }else if(surface==kCarbon||surface==kSpoiler){
    float wing=surface==kSpoiler?1.:0.;
    vec2 cloth=mix(uv,vec2(local.x+.34*local.y,local.z+.83*local.y),wing);
    float twill=texture2D(detailMap,cloth*6.45).r-.35;
    c=vec3(.033,.038,.052)+light*(.051+.055*wing)+spec*(.287+.439*edge);
    c+=twill*(vec3(.061,.068,.076)+spec*.13)+bleed*.65;
    c*=mix(.57,1.,ao);
  }else if(surface==kGap){
    c=vec3(.017,.019,.031)+paint*vec3(.108,.121,.168)+soft*.032;
    if(local.y<.30)c=vec3(.009,.011,.019);
    else opacity=.695;
  }else if(surface==kGrille||surface==kSeal){
    c=vec3(.013,.015,.025)*ao+spec*.052+bleed*.289;
  }else if(surface==kRubber){
    c=tire(soft,spec);
  }else if(surface==kRim||surface==kSpoke||surface==kAlloy||surface==kSatin){
    float rim=(surface==kRim||surface==kSpoke)?1.:0.;
    c=light*(.19+.158*rim)+spec*(.473+.17*rim)+vec3(.042,.046,.051)*ao+edge*.084;
    c*=mix(.76,1.,ao);
    if(surface==kSpoke)opacity=1.-sweep;
  }else if(surface==kRotorBlur){
    // Camera exposure averages ten narrow tines into concentric highlights.
    // Keep both the rotating disc and the fixed caliper visible underneath.
    vec2 q=mat2(spin.x,spin.y,-spin.y,spin.x)*local.yz;
    float d=length(q);
    float az=atan(q.y,q.x);
    float sheen=.56+.24*cos(2.*az+.42)+.2*cos(4.*az-1.9);
    float ridge=gauss((d-.141)/.012)+.54*gauss((d-.224)/.009);
    // Analytic angular convolution of each Y-shaped pair. As the shutter
    // opens the tines broaden, lose contrast and meet around the hub.
    float phase=abs(fract(atan(local.y,-local.z)*(5./tau)+.5)-.5)*(tau/5.);
    float span=.162+.117*smoothstep(.114,.237,d);
    float breadth=.063+.143*(1.-smoothstep(.075,.224,d));
    float shutter=min(.337,.036+controls.z*.0069);
    float coverage=stripe(phase-span,max(breadth,shutter),min(breadth,shutter));
    coverage+=stripe(phase+span,max(breadth,shutter),min(breadth,shutter));
    coverage*=min(1.,breadth/shutter);
    coverage=mix(coverage,sat(20.*breadth/tau),smoothstep(25.,60.,controls.z));
    c=vec3(.123,.128,.153)+soft*.322+spec*.179+light*(.141+.24*sheen);
    c+=vec3(.081,.096,.134)*ridge*sheen;
    float hub=1.-smoothstep(.052,.076,d);
    opacity=sweep*mix(.114+sat(coverage)*.794,.918,hub);
    c=mix(c,vec3(.105,.112,.136)+soft*.187,hub);
    c+=vec3(.053,.058,.068)*coverage;
  }else if(surface==kChrome||surface==kBadge||surface==kFastener||surface==kTitanium){
    c=vec3(.086,.095,.119)+reflected*.47+soft*.27+spec*.51+light*.26;
    if(surface==kBadge) c+=vec3(.214,.216,.23);
    if(surface==kTitanium){
      vec2 q=vec2(abs(local.x)-mix(.588,.763,step(.675,abs(local.x))),local.y-.218);
      float rim=length(q);
      // Rolled titanium catches a narrow sky highlight above the bore and
      // the warm road below. The heat stain darkens toward the inner wall.
      float sky=sat(.51+7.*q.y+1.6*q.x);
      float band=gauss((rim-.072)/.0043);
      c*=mix(vec3(.329,.272,.231),vec3(.96,1.04,1.18),sky);
      c+=mix(vec3(.18,.095,.044),vec3(.25,.336,.544),sky)*band;
      c+=vec3(.6,.671,.82)*gauss((q.y+.39*q.x-.057)/.013)*band;
      c*=mix(.19,1.,smoothstep(.064,.0695,rim));
    }
    c*=mix(.65,1.,ao);
    if(length(local.yz)<.057)c=mix(c,soft*.318+.097,sweep);
  }else if(surface==kTail||surface==kOptic){
    c=rearLamp(reflected,spec);
  }else if(surface==kBrake){
    float brakeLevel=local.y>.87?.533:.947;
    c=vec3(1.2,.017,.051)*(brakeLevel+controls.x*1.48)+spec*.074;
  }else if(surface==kHeadlight){
    float x=abs(local.x);
    float optic=min(length(vec2(x-.483,local.y-.603)),min(length(vec2(x-.608,local.y-.619)),length(vec2(x-.73,local.y-.642))));
    float focus=gauss(optic*97.);
    c=vec3(1.31,1.65,2.07)*(.81+.24*abs(n.y))+vec3(1.74,1.89,2.04)*focus;
  }else if(surface==kProjector){
    c=vec3(.18,.295,.513)+reflected*.41+vec3(.23,.27,.31)*max(0.,n.y);
  }else if(surface==kReflector){
    c=vec3(.709,.021,.042)+spec*.318;
  }else if(surface==kCaliper){
    float slot=abs(abs(local.y)-.057);
    float bolt=length(vec2(slot,local.z-.179));
    c=vec3(.943,.063,.044)*(.57+.83*light.r)+spec*.228;
    c=mix(c,vec3(.22,.229,.24),stripe(bolt,.005,.002));
    c+=vec3(.429)*stripe(abs(local.y),.033,.004)*stripe(fract((local.y-.43*local.z)*91.)-.5,.26,.08)*stripe(local.z-.186,.008,.002);
  }else if(surface==kRotor){
    c=disc(soft,spec)*mix(.754,1.,ao);
  }else if(surface==kPlate){
    float bulbs=gauss((abs(local.x)-.132)/.107)*gauss((local.y-.578)/.098);
    c=vec3(.731,.743,.766)*(.91+.14*bulbs)+lamps*.081;
  }else if(surface==kMesh){
    vec2 grill=vec2(abs(local.z)>1.8?local.x:local.z,local.y);
    float hex=texture2D(detailMap,grill*vec2(6.82,7.54)).b;
    c=vec3(.012,.014,.022)+hex*(vec3(.069,.073,.089)+spec*.179)*ao;
  }else if(surface==kWeb){
    c=vec3(.077,.088,.11)+light*.143+spec*.238;
  }else if(surface==kCell||surface==kDuct){
    c=vec3(.012,.015,.024)*ao+spec*(surface==kCell?.113:.055);
  }else if(surface==kCooler){
    float brush=texture2D(detailMap,vec2(local.x*1.51,local.y*6.63)).a-.5;
    c=(vec3(.163,.178,.199)+light*.264+spec*.218+brush*.048)*(.53+.47*occlusion);
  }else if(surface==kPlatinum){
    c=vec3(.127,.143,.179)+light*.269+spec*.473+soft*.24;
    if(local.z< -1.37 && local.z> -1.86 && local.y>.72){
      float d=-local.z-1.48;
      float across=(abs(local.x)-.337+.016*d)/.089;
      float rise=local.y-(.848-.138*d-.125*d*d-.0137*across);
      float glint=gauss((across-.22*sin(33.*d))/.52)*smoothstep(-.002,.003,rise);
      c=c*(.49+.61*smoothstep(-.003,.002,rise))+(soft*.41+vec3(.13,.158,.192))*glint;
    }
  }else if(surface==kLens){
    c=vec3(.017,.018,.032)+reflected*(.148+.24*edge)+spec*.12+bleed*.238;
  }else if(surface==kRearFog){
    vec2 lamp=vec2(local.x-.01,local.y-.222)*50.;
    float emitter=stripe(length(fract(lamp+.5)-.5),.29,min(.37,.7*fwidth(lamp.x)));
    emitter*=stripe(local.y-.222,.03,.003);
    c=vec3(.273,.003,.017)+emitter*vec3(.524,.018,.019)*(1.+3.*controls.x)+spec*.085;
  }else if(surface==kMarker){
    c=vec3(1.18,.462,.059)+spec*.152;
  }else c=vec3(.012,.019,.036);
  if((surface==kGap||surface==kGrille)&&local.z>2.24 && local.y<.3){
    vec2 q=vec2(abs(local.x)-mix(.588,.763,step(.675,abs(local.x))),local.y-.218);
    float rim=length(q);
    if(rim<.065) {
      float lower=smoothstep(-.019,.053,-q.y+.24*q.x);
      float sleeve=smoothstep(.038,.064,rim);
      c=vec3(.008,.009,.014)+sleeve*(vec3(.022,.025,.04)+vec3(.109,.126,.16)*lower+soft*.088);
      c+=sleeve*vec3(.013,.073,.117)*controls.y;
    }
  }
  if(surface==kCarbon||surface==kPaint||surface==kSatin||surface==kMesh){
    float back=sat(dot(n.xz,vec2(-driver.z,driver.w)));
    float pipe=gauss((abs(local.x)-.675)/.259);
    float jet=controls.y*smoothstep(1.76,2.312,local.z)*(.17+.83*back)*(.208+.53*pipe);
    c+=mix(vec3(.028,.019,.076),vec3(.01,.444,.82),jet)*(1.-smoothstep(.024,.274,world.y));
  }
  if(surface==kPaint||surface==kGlass||surface==kSideGlass)c=rainBeads(c,probe,soft,n.y);
  gl_FragColor=vec4(c,opacity);
}
`
// Store the AO bake as a normalized byte and use the high range of the
// packed material id to flag wheel vertices.
function carGeometry(part: T.Object3D, wheel: boolean) {
  // Composite the glazing over the cabin in one indexed draw. All opaque
  // triangles come first, then panel details and the front-facing glass.
  const layer = (obj: T.Object3D) => {
    if (!(obj instanceof T.Mesh)) return 0
    switch (obj.material.name) {
      case 'Gap':
      case 'Spoke':
        return 1
      case 'Glass':
      case 'SideGlass':
      case 'RotorBlur':
        return 2
      default:
        return 0
    }
  }
  part.children.sort((a, b) => layer(a) - layer(b))
  const geometry = pack(part, parts)
  const surfaces = geometry.getAttribute('part')
  const ambient = new Uint8Array(surfaces.count)
  let offset = 0
  part.traverse((child) => {
    if (!(child instanceof T.Mesh)) return
    const src = child.geometry as T.BufferGeometry
    const ao = src.getAttribute('_ao')
    const count = src.getAttribute('position').count
    for (let i = 0; i < count; i++) {
      ambient[offset] = ao ? Math.round(ao.getX(i) * 255) : 255
      if (wheel) surfaces.setX(offset, surfaces.getX(offset) + 50)
      offset++
    }
  })
  geometry.setAttribute('ambient', new T.Uint8BufferAttribute(ambient, 1, true))
  return geometry
}
let details: T.DataTexture | undefined
let sidewall: T.CanvasTexture | undefined

export const paints = [
  ['Moonstone', 0xd7dfef],
  ['Crimson', 0xf61225],
  ['Midnight', 0x121731],
  ['Glacier', 0x01a8fd],
  ['Mango', 0xff8612],
  ['Amethyst', 0x8734f8],
  ['Jade', 0x02efa2],
  ['Sakura', 0xff3281],
] as const

export class Coupe {
  root = new T.Group()
  shell = new T.Group()
  wheels: { mesh: T.Mesh; front: boolean }[] = []
  color = solid(paints[0][1])
  showroom = false
  private hideDriver = { value: 0 }
  private head = new T.Vector2(1, 0)
  private spin = new T.Vector2(1, 0)
  private controls = new T.Vector4()
  private rearSpin = new T.Vector2(1, 0)
  private rearControls = new T.Vector4()
  private reduced = { value: 0 }
  private levels: { mesh: T.Mesh; full: T.BufferGeometry; low: T.BufferGeometry }[] = []
  constructor(group: T.Group, env: T.CubeTexture, low: T.Group) {
    const material = (spin: T.Vector2, controls: T.Vector4) =>
      new T.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        side: T.DoubleSide,
        blending: T.CustomBlending,
        blendSrc: T.SrcAlphaFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        // RGB retains physical glass opacity. Alpha tags this car for
        // exclusion from the camera's background motion blur.
        blendSrcAlpha: T.ZeroFactor,
        blendDstAlpha: T.ZeroFactor,
        uniforms: {
          ...shared,
          spin: { value: spin },
          head: { value: this.head },
          showroom: this.hideDriver,
          controls: { value: controls },
          reduced: this.reduced,
          reflections: { value: env },
          detailMap: { value: (details ??= detailTexture()) },
          sidewallMap: { value: (sidewall ??= sidewallTexture()) },
          paint: { value: this.color },
        },
      })
    // Share the shader and textures, with independent tire rotation and
    // spoke blur so a locked rear wheel stops while the fronts keep rolling.
    const mat = material(this.spin, this.controls)
    const rear = material(this.rearSpin, this.rearControls)
    this.root.add(this.shell)
    for (const part of group.children) {
      const wheel = part.name.startsWith('Wheel')
      const front = part.name.includes('F')
      const mesh = new T.Mesh(carGeometry(part, wheel), wheel && !front ? rear : mat)
      const simple = low.getObjectByName(part.name)
      if (simple) this.levels.push({ mesh, full: mesh.geometry, low: carGeometry(simple, wheel) })
      if (wheel) {
        mesh.position.copy(part.position)
        this.root.add(mesh)
        this.wheels.push({ mesh, front })
      } else this.shell.add(mesh)
    }
  }
  setLowDetail(low: boolean) {
    if (this.reduced.value === +low) return
    this.reduced.value = +low
    for (const level of this.levels) level.mesh.geometry = low ? level.low : level.full
  }
  pose(car: Car) {
    this.root.position.set(car.x, 0.015, car.z)
    this.root.rotation.y = -car.yaw
    this.hideDriver.value = +this.showroom
    const glance = 0.46 * car.steer
    this.head.set(Math.cos(glance), Math.sin(glance))
    const front = -car.frontTravel / 0.355
    const rear = -car.rearTravel / 0.355
    this.spin.set(Math.cos(front), Math.sin(front))
    this.rearSpin.set(Math.cos(rear), Math.sin(rear))
    this.controls.set(+car.braking, car.boostFlow, Math.abs(car.frontWheelSpeed), +(car.gear === -1))
    this.rearControls.copy(this.controls).z = Math.abs(car.rearWheelSpeed)
    for (const w of this.wheels) {
      w.mesh.rotation.y = w.front ? -car.steer : 0
    }
    this.shell.rotation.set(car.pitch, 0, car.roll)
    this.shell.position.y = 0.003 * Math.sin(front * 0.68) * Math.min(1, car.speed * 0.04)
  }
}
