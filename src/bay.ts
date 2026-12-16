import * as T from 'three'
import { atmosphere, model, pack, shared } from './assets.ts'
import { blocks, direction, distance, HW, inset, lerp, right } from './world.ts'

const names = [
  'Structural',
  'Concrete',
  'Tower',
  'Cable',
  'Truss',
  'Lamp',
  'LED',
  'Warning',
  'Cladding',
  'Crane',
  'White',
  'Windows',
  'Hull',
  'Containers',
  'Strip',
  'Stack',
  'Rim',
  'Spoke',
  'Cabin',
  'CabGlass',
  'Chase',
  'Stop',
  'Moving',
  'Rail',
  'Marker',
  'Drain',
  'Bend',
  'Panel',
  'Footing',
  'Stay',
  'Beacon',
  'Gallery',
  'Marine',
  'Launch',
  'Tank',
  'Pipe',
  'Guard',
  'Winch',
  'Terminal',
  'Glazing',
  'Letter',
  'Roof',
  'Service',
  'Hazard',
  'Chimney',
  'Spindrift',
]

const vertex = `
attribute float part;
uniform float time;
uniform float motionMode;
flat varying float slot;
flat varying vec2 anchor;
varying vec3 pos, world, normalW;
float deck(float x) {
  float approach=max(0.,abs(x)-320.);
  return 47.-.000016*x*x-.000093*approach*approach;
}
void main(){
  slot=part;
  pos=position;
  mat4 transform=modelMatrix*instanceMatrix;
  anchor=transform[3].xz;
  normalW=normalize(mat3(transform)*normal);
  vec3 p=position;
  if(motionMode==1.){
    float phase=transform[3].x*.028;
    if(part==45.){
      // Stretch the existing propeller wash away from the hull. The upper
      // edge rises in short crests while its base remains below water.
      float aft=max(0.,-position.x-49.);
      p.x-=aft*aft*.143;
      p.z+=sign(p.z)*aft*.51;
      if(p.y>-1.1)p.y+=.21+.13*sin(position.x*1.7+time*2.17);
    }
    p.x+=sin(time*.037+phase)*99.;
    p.y+=.19*sin(time*.83+phase)+position.x*.0017*sin(time*.68);
  }else if(motionMode==2.){
    // Keep each suspended passenger cabin vertical as its axle moves.
    float angle=time*.017;
    mat2 turn=mat2(cos(angle),-sin(angle),sin(angle),cos(angle));
    vec2 axle=p.xy-vec2(0.,72.);
    if(part==18.||part==19.){
      float stepAngle=6.2831853/48.;
      float station=round(atan(axle.y+1.55,axle.x)/stepAngle)*stepAngle;
      axle=56.*vec2(cos(station),sin(station));
    }
    p.xy+=turn*axle-axle;
  }else if(part>=20.&&part<=22.){
    float start=round(position.x/16.)*16.;
    float x=mod(start+sign(p.z)*time*19.6+830.,1660.)-830.;
    p.x+=x-start;
    p.y+=deck(x)-deck(start);
  }else if(part>=23.&&part<=27.){
    // Fade the small markers into the concrete cap before the wall itself
    // is culled. Even the shortest view range retains it to 240 metres.
    float dist=distance(transform[3].xz,cameraPosition.xz);
    p=mix(p,vec3(0.,.76,0.),smoothstep(164.,218.,dist));
  }
  world=(transform*vec4(p,1.)).xyz;
  if(part==45.){
    float foam=.92+.18*sin(p.x*1.87+time*1.8)+.14*sin(p.x*3.9-time*2.1);
    world.y=-1.+(pos.y+1.)*foam;
  }
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`

const fragment =
  atmosphere +
  `
uniform vec3 tint;
flat varying float slot;
varying vec3 pos, world, normalW;
float flash(float phase){
  return .5+.5*smoothstep(.19,.74,sin(time*2.9+phase));
}
void main(){
  float d=distance(cameraPosition,world);
  vec3 n=normalize(normalW);
  float key=max(0.,dot(n,normalize(vec3(-.81,.39,.48))));
  float light=.49+.34*max(0.,n.y)+.53*key;
  vec3 c=vec3(.061,.083,.147), e=vec3(0.);
  float h=world.y;
  float xz=pos.x+pos.z;
  vec3 cool=mix(tint,vec3(.71,.87,1.),.39);
  vec3 amber=vec3(1.,.47,.128);
  if(slot==1.){
    float joint=step(.07,fract(xz*.37));
    float runoff=hash(floor(vec2(xz*1.4,(h+.41)*.14)));
    c=vec3(.215,.245,.36)*(.73+.14*joint+.23*runoff);
    c*=.63+.37*smoothstep(.4,5.,h);
    c+=amber*.31*exp(-.24*abs(h-10.));
  }
  if(slot==2.){
    float wash=exp(-.074*abs(h-47.))+exp(-.073*abs(h-91.))+exp(-.068*abs(h-152.));
    vec3 mood=mix(tint,cool,smoothstep(63.,152.,h));
    c=vec3(.195,.245,.41)+mood*(.178+.49*wash);
    float panel=1.-smoothstep(.072,.12,fract(pos.y/7.8));
    float join=1.-smoothstep(.052,.153,fract(xz*.37));
    float rib=.49+.51*cos(xz*1.63);
    c*=1.02-.18*panel-.116*join+.08*rib;
    e=mood*(.059+.27*wash)*(.82+.18*cos(pos.z*.7));
    e+=cool*.067*pow(rib,3.);
    c+=amber*.32*exp(-.09*abs(h-44.));
  }
  if(slot==3.){
    vec3 cable=mix(tint,vec3(.74,.84,1.),smoothstep(61.,151.,h)*.85);
    e=cable*(.72+.11*cos(pos.x*.021-time*.36));
  }
  if(slot==4.){
    c=vec3(.158,.182,.302)+tint*.08;
    c+=vec3(.28,.18,.123)*exp(-abs(pos.y-44.)*.21);
  }
  if(slot==5.)e=vec3(2.77,1.29,.409);
  if(slot==6.)e=vec3(1.56,2.04,2.46);
  if(slot==7.||slot==30.)e=vec3(3.25,.046,.082)*flash(world.z*.013);
  if(slot==8.){
    c=vec3(.131,.174,.256);
    c+=.041*step(.39,fract(xz*.28));
    c+=amber*.31*exp(-abs(h-14.)*.39);
  }
  if(slot==9.){
    vec2 web=vec2(pos.y,pos.z);
    float flood=exp(-.081*length(web-vec2(38.,46.)))+
                .74*exp(-.115*length(web-vec2(67.,7.)));
    float enamel=.87+.13*cos(h*.36)+.075*(hash(floor(web*.61))-.5);
    float tip=step(52.,pos.z)*step(.5,fract((pos.z-52.)*.167));
    c=mix(vec3(.811,.179,.049),vec3(.81,.774,.66),tip)*enamel;
    c+=vec3(.463,.27,.122)*flood+vec3(.29,.22,.205)*pow(key,5.);
    e=amber*(.052+.248*flood);
    e+=vec3(.068,.024,.016)*smoothstep(39.,53.,h);
  }
  if(slot==10.){
    c=vec3(.43,.53,.74);
    c+=amber*.29*exp(-.12*abs(h-17.));
  }
  if(slot==11.){
    vec2 cell=vec2(xz,pos.y)/vec2(3.4,4.1);
    float blinds=smoothstep(.08,.26,fract(cell.x));
    e=mix(vec3(.75,1.02,1.41),vec3(1.43,.95,.44),hash(floor(cell)))*
        (.12+.88*blinds)*(.29+.71*step(.36,hash(floor(cell)+5.)));
  }
  if(slot==12.){
    c=vec3(.025,.046,.119)+cool*.19*smoothstep(0.,6.,h);
    float hull=1.-smoothstep(6.,8.,pos.y);
    float stripe=smoothstep(.03,.12,abs(pos.y-1.81));
    c+=vec3(.155,.224,.275)*(1.-stripe)*hull;
    vec2 p=vec2(pos.x/3.7,pos.y-3.12);
    float r=length(vec2((fract(p.x)-.5)*3.7,p.y));
    float aa=clamp(fwidth(r)*.57,.03,.48);
    float port=(1.-smoothstep(.284-aa,.284+aa,r))*(1.-step(32.,abs(pos.x)));
    e+=vec3(1.,.74,.38)*port*step(.35,hash(vec2(floor(p.x),3.)));
  }
  if(slot==13.){
    vec2 cell=vec2((pos.x+48.5)/19.,(pos.y-3.55)/4.56);
    vec2 uv=fract(cell);
    float k=hash(floor(cell)+floor(pos.z*.1));
    c=mix(vec3(.136,.23,.39),vec3(.624,.227,.103),smoothstep(.29,.5,k));
    c=mix(c,vec3(.167,.381,.326),step(.76,k));
    c=mix(c,vec3(.638,.657,.634),step(.947,k));
    c*=.71+.28*step(.114,uv.y);
    c+=.084*(1.-smoothstep(.35,.84,fwidth(xz)))*cos(xz*5.6);
    if(uv.x<.152&&uv.y>.47&&uv.y<.81)c+=vec3(.31,.268,.247);
    c+=vec3(.107,.062,.04)*smoothstep(7.,25.,h);
  }
  if(slot==14.)e=cool*(h>57.?.91:.57);
  if(slot==15.)c=vec3(.64,.114,.097);
  if(slot>=16.&&slot<=19.){
    float a=atan(pos.y-72.,pos.x);
    float k=.5+.5*sin(3.*a+time*.23);
    vec3 palette=mix(vec3(.98,.132,.41),vec3(.066,.64,1.13),smoothstep(.03,.92,k));
    if(slot==16.)e=palette*1.66+vec3(.17,.18,.25);
    if(slot==17.){
      float r=length(vec2(pos.x,pos.y-72.));
      float wave=.5+.5*sin(r*.28-time*.74);
      e=palette*(.42+.37*k+.71*pow(wave,5.));
    }
    if(slot==18.)c=vec3(.48,.195,.23)*(.73+.27*k);
    if(slot==19.)e=mix(vec3(1.54,1.13,.62),vec3(1.5,1.65,1.73),k);
  }
  if(slot==20.)e=vec3(2.8,2.92,3.17);
  if(slot==21.)e=vec3(3.2,.057,.026);
  if(slot==22.)c=vec3(.16,.2,.3);
  if(slot==28.)c=vec3(.12,.147,.229);
  if(slot==29.)e=mix(tint,cool,smoothstep(60.,176.,h))*(.64+.15*key);
  if(slot==31.){
    vec2 q=vec2((pos.x+pos.z)*.47,(pos.y+1.)/3.6);
    float which=hash(floor(q));
    float w=abs(fract(q.x)-.5);
    float aa=clamp(fwidth(q.x)*.62,.02,.37);
    float glass=1.-smoothstep(.336-aa,.336+aa,w);
    vec3 cabin=mix(vec3(1.23,.926,.575),vec3(.52,.74,.933),which);
    e=glass*cabin*mix(.19,.96,step(.25,hash(floor(q)+.61)));
    c=vec3(.054,.074,.131);
  }
  if(slot==32.)c=vec3(.066,.17,.291);
  if(slot==33.)c=vec3(.93,.28,.071);
  if(slot==34.){
    // Cylindrical tanks use true radial normals across the welded panels.
    float tank=round((pos.x+143.)/33.);
    vec2 local=pos.xz-vec2(-143.+33.*tank,29.);
    float angle=atan(local.x,local.y);
    float u=angle*15.;
    float f=.5+.5*cos(angle+.42);
    float spec=pow(sat(cos(angle+.56)),20.);
    float beam=exp(-.11*length(vec2(u+4.,h-5.)));
    float seam=1.-smoothstep(.015,.104,fract((h-3.44)/5.56));
    float grime=hash(floor(vec2(u*.74,h*.25)));
    vec3 enamel=mix(vec3(.276,.333,.497),vec3(.626,.671,.727),f);
    enamel+=vec3(.139,.248,.366)*spec;
    enamel+=vec3(.083,.06,.051)*grime;
    enamel*=.94-.21*seam;
    enamel*=.56+.44*smoothstep(3.1,10.1,h);
    float band=abs(h-21.64);
    c=mix(enamel,vec3(.092,.286,.472),1.-smoothstep(.68,.97,band));
    c+=vec3(.475,.258,.097)*beam;
    // Two-digit station marks at the scale of industrial stencils.
    vec2 q=vec2(u+1.,h-15.15);
    float zero=abs(max(abs(q.x+2.1)-1.38,abs(q.y)-2.27));
    float number=abs(q.x-1.83);
    if(tank>0.){
      float x=q.x-1.78;
      float horizontal=min(abs(q.y),abs(abs(q.y)-2.27));
      float vertical=abs(x-(tank<1.5&&q.y<0.?-1.38:1.38));
      number=max(abs(x)-1.39,min(horizontal,vertical));
    }
    float stroke=min(zero,max(abs(q.y)-2.27,number));
    float aa=clamp(fwidth(q.x)*.5,.05,.41);
    float paint=1.-smoothstep(.328-aa,.328+aa,stroke);
    c=mix(c,vec3(.073,.135,.256),paint*(1.-smoothstep(550.,860.,d)));
    e+=vec3(.14,.201,.283)*beam;
    light=.74+.26*f;
  }
  if(slot==35.){
    float spec=pow(sat(dot(n,normalize(vec3(.33,.44,.78)))),5.);
    c=vec3(.296,.364,.496)+vec3(.467,.468,.471)*spec;
    e=amber*.154*exp(-abs(h-10.)*.23);
  }
  if(slot==36.)c=vec3(.931,.524,.151)+vec3(.19,.12,.062)*key;
  if(slot==37.)c=vec3(.084,.121,.204)+.126*pow(key,3.);
  if(slot==38.)c=vec3(.151,.207,.324)+cool*.049;
  if(slot==39.){
    vec2 cell=vec2(xz/2.57,pos.y*.306);
    float pane=hash(floor(cell));
    float vertical=smoothstep(.021,.19,fract(cell.x));
    float mullion=smoothstep(.089,.261,fract(cell.y));
    c=vec3(.056,.087,.137);
    vec3 office=mix(vec3(.607,.878,1.17),vec3(1.29,.766,.336),pane);
    e=office*vertical*mullion*mix(.127,.94,smoothstep(.23,.71,pane));
    e+=vec3(.04,.114,.183)*mullion;
  }
  if(slot==40.)e=vec3(2.19,1.49,.794);
  if(slot==41.){
    c=vec3(.17,.228,.339)*(.76+.24*cos(xz*2.7));
    c+=vec3(.31,.179,.09)*exp(-abs(h-29.)*.45);
  }
  if(slot==42.)c=vec3(.138,.184,.255)*(.74+.26*sin(pos.y*1.43));
  if(slot==43.){
    float stripes=.5+.5*sin(xz*2.87-pos.y*3.06);
    c=mix(vec3(.071,.087,.113),vec3(.967,.554,.106),smoothstep(.34,.67,stripes));
  }
  if(slot==44.){
    float stripe=step(.5,fract((pos.y-3.)/22.));
    c=mix(vec3(.665,.682,.73),vec3(.621,.122,.087),stripe);
    c*=.83+.16*key+.08*hash(floor(vec2(xz,h/4.)));
    e=amber*(.17*exp(-abs(pos.y-38.)*.16));
  }
  if(slot==45.){
    float crest=.61+.14*sin(pos.x*2.95+time*2.2)+.24*sin(pos.x*1.481+time*.93);
    float glint=hash(floor(pos.xz*2.1));
    float wash=smoothstep(-66.,-46.,pos.x);
    e=vec3(.61,.76,.92)*(.45*crest+.18+.21*glint)*(.47+.53*wash);
  }
  if(h<2.1&&(slot==0.||slot==1.||slot==28.)){
    // An irregular splash zone on the quay footing. The high-water stain
    // stays fixed while reflected light moves up and down the wet surface.
    float wall=world.x+world.z;
    float tide=.23*sin(wall*.81-time*1.47)+.142*sin(wall*1.29+time*2.11);
    float stain=.158*sin(wall*.83)+.23*sin(wall*.23);
    float wet=1.-smoothstep(-.63,.67,h-stain);
    float surge=1.-smoothstep(.0,.79,abs(h+.78-tide));
    c*=1.-.48*wet;
    e+=cool*(.014*wet+surge*(.041+.155*smoothstep(-.21,.37,tide)));
  }
  // Offshore light sources are visible through more haze than solid surfaces.
  vec3 ray=normalize(world-cameraPosition);
  vec3 haze=vec3(.267,.316,.526)+vec3(.126,.028,.041)*sat(-ray.z)+
            vec3(.294,.092,.054)*sat(-ray.x*.85+.13);
  c*=.55+.45*smoothstep(-1.,5.,h);
  c=mix(haze,c*light,exp(-.00083*d))+e*exp(-.00067*d);
  c=mix(c,haze,smoothstep(1280.,2070.,d));
  gl_FragColor=vec4(c,1.);
}`

type Placement = [x: number, z: number, scale?: number, angle?: number]
const halfPi = Math.PI * 0.5

// The contact shadows in the water shader follow these same origins.
export const harborOrigins = {
  north: [-38, -1365],
  west: [-1325, -60],
  east: [1430, 18],
  south: [0, 1302],
} as const
export const southQuays = [-823, -440, 261, 644]

// At the far side of the bay some bulbs are smaller than a screen pixel.
// Render their light scattered in the mist even when the bulb is between
// samples. Centres and sizes come directly from the Blender geometry.
function navigationLights(points: number[]) {
  const plane = new T.PlaneGeometry(2, 2)
  const geometry = new T.InstancedBufferGeometry()
  const lights = new T.InstancedInterleavedBuffer(new Float32Array(points), 5)
  geometry.index = plane.index
  geometry.setAttribute('position', plane.attributes.position)
  geometry.setAttribute('beacon', new T.InterleavedBufferAttribute(lights, 4, 0))
  geometry.setAttribute('kind', new T.InterleavedBufferAttribute(lights, 1, 4))
  geometry.instanceCount = lights.count
  geometry.boundingSphere = new T.Sphere(new T.Vector3(0, 66, 0), 1260)
  const material = new T.ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float time;
      attribute vec4 beacon;
      attribute float kind;
      varying vec2 st;
      varying vec3 light;
      void main(){
        st=position.xy;
        vec4 source=modelMatrix*vec4(beacon.xyz,1.);
        vec4 p=viewMatrix*source;
        float d=length(p.xyz);
        vec3 tint=kind==1.?vec3(.59,.25,.048):vec3(.26,.49,.72);
        if(kind==3.){
          float pulse=smoothstep(.19,.74,sin(time*2.9+source.z*.013));
          tint=vec3(1.,.016,.045)*(.42+.61*pulse);
        }
        light=tint*exp(-.00105*d)*(1.-smoothstep(1090.,1690.,d));
        p.xyz*=1.-(beacon.w*1.72)/max(1.,d);
        p.xy+=st*(beacon.w*7.6+.0021*d);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      varying vec2 st;
      varying vec3 light;
      void main(){
        float r=dot(st,st);
        float veil=.81*exp(-r*84.)+.33*exp(-r*8.);
        float flare=exp(-abs(st.y)*49.-abs(st.x)*2.8);
        gl_FragColor=vec4(light*(veil+.27*flare)*(1.-smoothstep(.54,1.,r)),1.);
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Harbor light diffusion'
  return mesh
}

const barrierShader =
  atmosphere +
  `
flat varying float slot;
flat varying vec2 anchor;
varying vec3 pos, world, normalW;
void main(){
  if(blocksDriver(world))discard;
  vec3 n=normalize(normalW);
  float d=distance(cameraPosition,world);
  float lamp=headlights(atCar(world));
  vec3 view=normalize(cameraPosition-world);
  float lit=.56+.38*max(0.,n.y)+.18*abs(n.z);
  float age=hash(floor(anchor*.52));
  vec3 c=vec3(.064,.086,.124)*lit;
  if(slot==23.) {
    vec3 reflection=reflect(-view,n);
    c=vec3(.256,.31,.42)*lit+vec3(.08,.105,.12)*abs(reflection.z);
    c+=vec3(.56,.63,.77)*pow(max(0.,reflection.y),7.);
    c*=.51+.49*smoothstep(0.,.61,pos.y);
    float speckle=hash(floor(vec2(pos.x+pos.z,pos.y)*48.+age*761.));
    float grit=(1.-smoothstep(9.,26.,d))*(.22+.78*age);
    float oxide=1.-smoothstep(.0,.24,speckle);
    c=mix(c,vec3(.166,.089,.056),grit*oxide*(1.-smoothstep(.06,.53,pos.y)));
    c*=.81+.15*age+.16*speckle*grit;
    if(pos.y>.16&&pos.y<.27&&pos.z<-.262){
      float r=length(vec2(pos.x,pos.y-.216));
      c*=mix(1.,.17,1.-smoothstep(.02,.03,r));
    }
  }
  if(slot==24.){
    float retro=1.-smoothstep(30.,168.,d);
    vec3 amber=mix(vec3(1.66,.42,.047),vec3(1.91,.8,.092),age);
    float ridge=abs(pos.y-1.19);
    float stripe=1.-smoothstep(.027,.045,ridge);
    c=amber*(.44+.21*age+.17*stripe+lamp*.85)*(.77+.23*abs(dot(view,n)))*retro;
    c+=vec3(.23,.18,.1)*stripe*pow(max(0.,dot(view,n)),12.);
  }
  if(slot==25.){
    float grate=smoothstep(.25,.35,fract(pos.x*14.));
    float edge=max(step(.48,abs(pos.x)),step(.119,abs(pos.z+.41)));
    c=vec3(.018,.028,.039)+vec3(.103,.125,.159)*max(grate,edge);
  }
  if(slot==26.){
    vec2 uv=vec2(pos.z,(pos.y-1.736));
    float line=abs(uv.x-.77*abs(uv.y)+.151);
    float aa=min(.07,fwidth(line)*.47);
    float arrow=1.-smoothstep(.14-aa,.14+aa,line);
    float border=1.-smoothstep(.47,.49,max(abs(uv.x),abs(uv.y)));
    c=mix(vec3(.031,.029,.055),vec3(1.16,.548,.071),border*(1.-arrow));
  }
  if(slot!=24.)c+=vec3(.22,.25,.34)*lamp*lit;
  gl_FragColor=vec4(fogged(c,world),1.);
}`

// Group roadside details into short, independently culled runs. All parts
// sit on the existing seawall, with only the drain in the paved shoulder.
function shoreline(scene: T.Scene, geometry: Map<string, T.BufferGeometry>) {
  const sea = blocks.find((block) => block.sea)!
  const rim = inset(sea.outline, HW + 0.12)
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { ...shared, motionMode: { value: 0 } },
    vertexShader: vertex,
    fragmentShader: barrierShader,
  })
  const groupSize = 8
  for (let start = 0; start < rim.length; start += groupSize) {
    const poles: T.Matrix4[] = [],
      signs: T.Matrix4[] = []
    const center = rim[Math.min(rim.length - 1, start + groupSize / 2)]
    for (let i = start; i < Math.min(start + groupSize, rim.length); i++) {
      const a = rim[i],
        b = rim[(i + 1) % rim.length],
        c = rim[(i + 2) % rim.length]
      const u = direction(a, b),
        v = direction(b, c),
        seaSide = right(u)
      const rotation = Math.atan2(seaSide.x, seaSide.z)
      const pieces = Math.max(1, Math.round(distance(a, b) / 7.4))
      const at = (f: number) => {
        const p = lerp(a, b, f)
        return new T.Matrix4().makeRotationY(rotation).setPosition(p.x - center.x, 0, p.z - center.z)
      }
      for (let j = 0; j < pieces; j++) poles.push(at((j + 0.5) / pieces))
      if (u.x * v.z - u.z * v.x < -0.064) {
        signs.push(at(0.24))
      }
    }
    const sector = new T.LOD(),
      group = new T.Group()
    sector.position.set(center.x, 0, center.z)
    function place(name: string, matrices: T.Matrix4[]) {
      if (!matrices.length) return
      const mesh = new T.InstancedMesh(geometry.get(name)!, mat, matrices.length)
      mesh.name = name
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m))
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
    place('Delineator', poles)
    place('Chevron', signs)
    sector.addLevel(group, 0)
    sector.addLevel(new T.Group(), 345, 0.06)
    scene.add(sector)
  }
}

/** Offshore scenery is a separate, non-driveable background layer. The
 * deliberate gap to the racing surface keeps it outside all collision walls. */
export async function createBay(scene: T.Scene): Promise<void> {
  const source = await model('bay')
  const geometry = new Map<string, T.BufferGeometry>()
  const detail = new Map([
    ['Quay', 'Works'],
    ['Crane', 'Rig'],
  ])
  for (const part of source.children) {
    if (part.name === 'Works' || part.name === 'Rig') continue
    const extra = detail.get(part.name)
    if (extra) {
      const base = pack(part, names)
      const combined = pack(part.clone().add(source.getObjectByName(extra)!.clone()), names)
      // Both levels use the same uploaded buffers. The far version omits
      // the small-scale railings and access structures at the end.
      const low = new T.BufferGeometry()
      low.index = combined.index
      low.attributes = combined.attributes
      low.setDrawRange(0, base.index!.count)
      geometry.set(part.name, low)
      geometry.set(part.name + 'Near', combined)
    } else geometry.set(part.name, pack(part, names))
  }
  shoreline(scene, geometry)

  function coast(x: number, z: number, angle: number, tint: T.Vector3, span: boolean, ports: number[]) {
    const root = new T.Group()
    const lamps: number[] = []
    root.name = 'Outer harbor'
    root.rotation.y = angle
    // Port assets are occluded by the city across the island and buried in
    // horizon haze at that distance. Don't submit them for those views.
    const port = new T.LOD()
    port.position.set(x, 0, z)
    port.addLevel(root, 0)
    port.addLevel(new T.Group(), 1750, 0.045)
    scene.add(port)

    function batch(name: string, placements: Placement[], parent = root, offset = 0, near = false) {
      const mat = new T.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        side: T.DoubleSide,
        uniforms: {
          ...shared,
          tint: { value: tint },
          motionMode: { value: name === 'Ferry' ? 1 : name === 'Wheel' ? 2 : 0 },
        },
      })
      const mesh = new T.InstancedMesh(geometry.get(near ? name + 'Near' : name)!, mat, placements.length)
      mesh.name = name
      const marker = near ? detail.get(name)! : name
      const bulbs: number[] = source.getObjectByName(marker)?.userData.beacons ?? []
      const p = new T.Vector3()
      placements.forEach(([u, v, scale = 1, rot = 0], i) => {
        const m = new T.Matrix4().makeRotationY(rot)
        m.scale(new T.Vector3(scale, scale, scale))
        m.setPosition(u, 0, v)
        mesh.setMatrixAt(i, m)
        for (let j = 0; j < bulbs.length; j += 5) {
          p.fromArray(bulbs, j).applyMatrix4(m)
          lamps.push(p.x + offset, p.y, p.z, bulbs[j + 3] * scale, bulbs[j + 4])
        }
      })
      mesh.computeBoundingSphere()
      // Include the 99 m sailing excursion and the extended stern wash.
      if (name === 'Ferry') mesh.boundingSphere!.radius += 133
      parent.add(mesh)
    }

    if (span) {
      batch('Deck', [[0, 0]])
      batch(x > 0 ? 'Sail' : 'Span', [[0, 0]])
    } else {
      batch('Pier', [[-86, 0]])
      batch('Wheel', [[-86, 0]])
    }
    ports.forEach((u, i) => {
      // Each quay can be two kilometres from the next. Separating their
      // bounds allows the normal frustum checks to reject whole terminals.
      const cranes: Placement[] = []
      for (const offset of i % 2 ? [-123, -15, 91] : [-74, 48])
        cranes.push([offset, 62, 0.93 + 0.12 * Math.cos(offset + angle)])
      const lod = new T.LOD()
      lod.position.x = u
      for (const near of [true, false]) {
        const terminal = new T.Group()
        batch('Quay', [[0, 0]], terminal, u, near)
        batch('Crane', cranes, terminal, u, near)
        lod.addLevel(terminal, near ? 0 : 831, 0.058)
      }
      lod.addLevel(new T.Group(), 1720, 0.046)
      root.add(lod)
    })
    batch(
      'Ferry',
      span
        ? [
            [-380, 169, 0.96],
            [497, 146, 0.76, Math.PI],
          ]
        : [
            [-222, 170],
            [612, 150, 0.8, Math.PI],
          ],
    )
    root.add(navigationLights(lamps))
  }

  coast(...harborOrigins.north, 0, new T.Vector3(0.12, 0.73, 1), true, [-1031, 1031])
  coast(...harborOrigins.west, halfPi, new T.Vector3(0.33, 0.64, 1), true, [-1031, 1031])
  coast(...harborOrigins.east, -halfPi, new T.Vector3(1, 0.32, 0.56), true, [-1031, 1031])
  coast(...harborOrigins.south, Math.PI, new T.Vector3(0.19, 0.82, 0.89), false, southQuays)
}
