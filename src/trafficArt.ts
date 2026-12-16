import * as T from 'three'
import { atmosphere, pack, shared, uDriver } from './assets.ts'
import type { RoadUser } from './city.ts'

const parts = [
  'Enamel',
  'Glazing',
  'Trim',
  'Shadow',
  'Brightwork',
  'Tyre',
  'Rotor',
  'Rim',
  'RedLens',
  'TailLED',
  'StopLED',
  'DRL',
  'Projector',
  'Amber',
  'Plate',
  'Ink',
  'SideGlass',
  'Sport',
  'SportLamp',
  'Touring',
  'Satin',
  'LightBar',
  'TourLamp',
  'FactoryPaint',
  'FactoryTrim',
  'FactoryVent',
  'FactoryChrome',
  'SportVent',
  'TouringPanel',
  'SecondDoor',
  'SecondHandle',
  'Latch',
  'Pull',
  'Mullion',
  'SportRear',
  'TailSpine',
  'EstatePillar',
]
const models = ['Fastback', 'Hatch', 'Cross']
const radii = [0.335, 0.318, 0.378]
const axles = [1.375, 1.337, 1.452]
const vertexShader = `
attribute float part, ambient;
attribute vec4 finish, wheel;
varying vec3 world, local, normalW, eye;
varying float cavity;
flat varying vec4 paint, hub;
flat varying float surface, edition, registration;
void main(){
  local=position;
  // Keep all options in one indexed mesh. Cull unseen accessories before
  // rasterization and reuse the existing paint, indicator and lamp materials.
  registration=floor(wheel.w/64.);
  edition=mod(floor(wheel.w/16.),4.);
  hub=vec4(wheel.xyz,mod(wheel.w,16.));
  surface=part;
  bool sport=edition==1., tour=edition==2.;
  bool sedan=hub.w==5., hatch=hub.w==8.;
  if(part>=17.){
    bool show=true;
    if(part<=22.){
      show=part<19.?sport:tour;
      surface=part==18.||part==22.?11.:(part==20.?4.:(part==21.?9.:2.));
    }else if(part<=26.){
      show=edition==0.;
      surface=part==23.?0.:part-22.;
    }else if(part==27.||part==28.){
      show=part==27.?sport:tour;
      surface=part==27.?3.:0.;
    }else if(part<=32.){
      show=!sport||part>=31.;
      surface=part==30.||part==32.?4.:2.;
    }else if(part==33.)surface=sport?16.:2.;
    else {
      show=part==34.?sport:tour;
      surface=part==36.?2.:9.;
    }
    if(!show){gl_Position=vec4(2.,2.,2.,1.);return;}
  }
  vec3 p=position;
  vec3 n=normal;
  // Each roof family uses a continuous transform through the matching
  // glass, door frame and shoulder seams. Move the pillars with the glass.
  float belt=sedan?.922:(hatch?.946:1.113);
  if(edition!=0.){
    float back=smoothstep(-.62,sedan?.877:1.29,p.z);
    float crown=1.-smoothstep(.04,.729,abs(p.x));
    float base=belt+.077*back+.039*crown;
    float top=(sedan?1.284:(hatch?1.419:1.619))+.066*crown;
    float t=clamp((p.y-base)/(top-base),0.,1.);
    t*=.565+.435*t;
    bool utility=!sedan&&!hatch;
    float lift=sport?(sedan?-.091:(hatch?-.128:-.078)):(sedan?.132:(hatch?.132:.057));
    float aft=sport?(sedan?-.124:(hatch?-.317:-.298)):(sedan?.646:(hatch?.215:.242));
    float rake=utility?(sport?.094:-.142):(sport?.219:-.296);
    float drift=mix(rake,aft,back);
    if(sedan)t*=1.-smoothstep(1.611,1.884,p.z);
    p.z+=t*drift;
    p.y+=t*lift;
    p.x*=1.+t*(sport?-.073:.113);
    n.y-=n.z*drift*t*.83+n.x*sign(p.x)*t*(sport?-.092:.12);
    // A two-door coupe has one longer door, a relocated pull and a
    // frameless rear quarter. Leave the wheelbase and tyre contact fixed.
    if(sport&&(part==31.||part==32.)){p.z+=.399;p.x+=.006*sign(p.x);}
    float flare=smoothstep(1.781,2.172,abs(p.z));
    if(utility){
      // The short, upright front clip should stay flush all the way
      // from the shoulder down to the protective lower bumper.
      p.x*=1.+(sport?.019:.008)*flare;
      p.y-=sport?.019*flare*(1.-smoothstep(.4,.82,p.y)):0.;
    }else if(sport){
      p.x*=1.+.047*flare;
      p.y-=.038*flare*(1.-smoothstep(.41,.769,p.y));
      p.z+=sign(p.z)*flare*(.049-.121*p.y);
    }else{
      p.y+=.049*flare*smoothstep(.47,.818,p.y);
      p.z+=sign(p.z)*flare*(.181*p.y-.041);
      if(hatch){
        float nose=smoothstep(.44,1.238,-local.z);
        float cowl=1.-smoothstep(1.463,1.941,-local.z);
        p.z-=.182*nose*cowl*smoothstep(.66,.932,local.y);
        p.z-=.127*nose*flare*(1.-smoothstep(.293,.907,local.y));
        p.y+=.104*nose*smoothstep(.341,.83,local.y)*(1.-t);
      }
    }
  }
  world=(instanceMatrix*vec4(p,1.)).xyz;
  cavity=part==0.?mix(.32,1.,ambient):ambient;
  // A shallow crown on each door and on the pressed edges of the hood
  // carries reflections across the width of an otherwise long, flat quad.
  if(surface==0.){
    float shoulder=smoothstep(.67,.92,abs(n.x))*(1.-smoothstep(1.76,2.08,abs(local.z)));
    float fold=local.y-.49+.058*local.z;
    n.z+=shoulder*(.045*local.z-.063*sin(3.19*local.z));
    n.y+=shoulder*(.092*sin(fold*11.5)+.091*smoothstep(belt-.25,belt,local.y));
    n.x+=local.x*.078*smoothstep(.35,.88,n.y);
  }
  normalW=mat3(instanceMatrix)*normalize(n);
  eye=(cameraPosition-world)*mat3(instanceMatrix);
  paint=finish;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}
`

const fragmentShader =
  atmosphere +
  `
uniform samplerCube sceneProbe;
uniform bool liveProbe;
varying vec3 world, local, normalW, eye;
varying float cavity;
flat varying vec4 paint, hub;
flat varying float surface, edition, registration;

// Project the reflected ray onto two rows of shopfronts. World-space phase
// makes signs and street lamps sweep over passing cars, even in the mirror
// and in the player's cubemap (which cannot itself be sampled in that pass).
vec3 street(vec3 r) {
  bool east=abs(r.x)>abs(r.z);
  vec2 wall=east?world.zy:world.xy;
  vec2 ray=east?r.zy:r.xy;
  float side=east?r.x:r.z;
  vec2 q=wall+ray*9./max(.28,abs(side));
  float phase=q.x*.094+sign(side)*.35;
  vec3 tint=mix(vec3(1.,.09,.36),vec3(.04,.72,1.),smoothstep(-.48,.53,sin(phase*2.7+side)));
  float band=exp(-square((q.y-4.7)*1.35));
  float shop=smoothstep(.09,.31,fract(phase))*(1.-smoothstep(.82,.99,fract(phase)));
  float signLight=exp(-square((fract(phase*.5)-.5)*17.))*smoothstep(1.,4.,q.y)*(1.-smoothstep(10.,13.,q.y));
  float lamp=exp(-square((fract(phase*.33)-.47)*20.)-square((q.y-9.)*.72));
  vec3 sky=mix(vec3(.027,.037,.076),vec3(.15,.214,.394),smoothstep(-.23,.84,r.y));
  sky+=vec3(.215,.295,.51)*exp(-square((r.y-.48)*7.));
  sky+=vec3(.46,.6,.85)*pow(max(0.,dot(r,normalize(vec3(.58,.75,-.31)))),69.);
  float fade=(1.-smoothstep(.79,.99,r.y))*smoothstep(.0,.18,abs(abs(r.x)-abs(r.z)));
  float windows=shop*exp(-square((fract(q.y*.31)-.5)*6.));
  vec3 fills=sky+fade*(tint*(.16*shop+.84*shop*band+.52*signLight+.17*windows)*smoothstep(-.24,.19,r.y)
            +vec3(.83,.96,1.15)*lamp);
  // A local correction for the shared city probe keeps electric signs
  // moving across curved windscreens and the shoulders of nearby vehicles.
  // During probe capture itself only the analytical reflection is used.
  if(liveProbe){
    vec3 offset=world-vec3(driver.x,1.13,driver.y);
    float near=1.-smoothstep(12.,47.,length(offset));
    vec3 ray=normalize(r+offset*min(.036,1./max(1.,length(offset)*1.95)));
    // The ground is absent in the probe. Oblique rays pick up a muted
    // version of the skyline in the wet road under the rocker panels.
    float wet=1.-smoothstep(-.42,.034,ray.y);
    ray.y=mix(ray.y,-ray.y*.43,wet);
    float spread=clamp(log2(max(1.,length(fwidth(ray))*40.)),.89,3.72);
    if(surface==0.)spread+=.51*smoothstep(.48,.94,normalW.y);
    else if(surface==2.||surface==5.)spread+=1.41;
    vec3 surroundings=textureLod(sceneProbe,ray,spread).rgb;
    surroundings=mix(surroundings,surroundings*.276+vec3(.022,.03,.054),wet);
    fills=mix(fills,surroundings,near*.914);
  }
  return fills;
}

// Intersect the sight line with the first row of upholstery behind the pane.
// Opaque, so the fleet still renders in one pass without sorting glass.
vec3 cabin(vec3 env, float edge, float d){
  bool side=surface==16.;
  float roof=hub.w==5.?1.394:(hub.w==8.?1.529:1.729);
  float travel=side?(abs(local.x)-.39)/max(.01,abs(eye.x)):
    (abs(local.z)-(local.z>0.?.88:.06))/max(.01,abs(eye.z));
  vec3 p=local-eye*travel;
  vec2 seat=vec2(side?min(abs(p.z-.06),abs(p.z-.88)):abs(abs(p.x)-.39),p.y-roof+.293);
  vec2 rest=abs(seat)-vec2(.077,.046);
  vec2 shoulder=vec2(seat.x-.135,seat.y+.211);
  float shape=min(length(max(rest,0.))-.061,length(max(shoulder,0.))-.077);
  shape=min(shape,max(abs(seat.x-.064)-.012,seat.y+.083));
  float openSpace=smoothstep(-.021,.028,shape)*smoothstep(roof-.63,roof-.286,p.y);
  vec3 opposite=vec3(.124,.152,.211);
  if(liveProbe)opposite=vec3(.059,.081,.108)+.29*textureLod(sceneProbe,world-cameraPosition,3.).rgb;
  // Headrests, driver and a rear-view mirror silhouetted against light
  // through the far pane. All depths are in each model's own coordinates.
  float innerY=p.y-(roof-.277);
  if(paint.a>=0.){
    float front=side?abs(p.z+.083):abs(p.x-.369);
    if(side&&local.x<0.)front+=.025;
    float outline=length(vec2(front,innerY*.79));
    float person=min(outline-.124,max(front-.19,innerY+.089));
    openSpace*=smoothstep(-.009,.016,person);
  }
  if(!side && local.z<0.){
    float housing=max(abs(p.x)-.112,abs(innerY-.034)-.029);
    openSpace*=smoothstep(-.005,.013,housing);
  }
  float border=smoothstep(.019,.087,roof-local.y);
  if(!side)border*=1.-smoothstep(.59,.762,abs(local.x));
  float sill=hub.w==5.?.922:(hub.w==8.?.946:1.113);
  float reveal=side?roof-.112-local.y:local.y-sill-.115*smoothstep(.55,1.43,local.z);
  float seal=smoothstep(.024,.112,reveal);
  vec3 c=vec3(.008,.012,.024)+opposite*openSpace*border*seal*.863;
  c+=vec3(.026,.031,.045)*exp(-square(shape*52.));
  if(!side&&local.z<0.){
    float lip=1.-smoothstep(.026,.083,reveal);
    float wiper=abs(reveal-.044-.056*abs(local.x));
    c*=1.-.47*(1.-smoothstep(.003,.008,wiper))*(1.-smoothstep(.52,.61,abs(local.x)));
    c+=vec3(.021,.033,.048)*lip;
  }
  vec3 sheen=mix(env,vec3(dot(env,vec3(.25,.55,.2))),.094);
  c+=vec3(.021,.033,.049)*smoothstep(.02,.17,reveal)*openSpace;
  c+=sheen*(.303+.537*edge)/(.92+.52*peak(sheen));
  c+=vec3(.012,.025,.036)*smoothstep(.83,1.437,local.y);
  c*=mix(.76,1.,seal)*mix(.66,1.,cavity);
  c+=vec3(.026,.047,.071)*exp(-square((reveal-.044)*108.));
  if(edition==1.){
    c*=vec3(.714,.787,.845);
    if(side){
      float post=.626-.36*(local.y-sill);
      c*=.231+.769*smoothstep(.033,.046,abs(local.z-post));
    }
  }
  if(edition==2.)c*=mix(vec3(.946,1.044,1.013),vec3(.628,.731,.737),smoothstep(-.14,.27,local.z));
  if(!side&&local.z>.7){
    float line=abs(fract(local.y*19.+.23*square(local.x))-.5);
    c+=vec3(.028,.021,.016)*(1.-smoothstep(.012,.074,line))*(1.-smoothstep(5.,14.,d));
  }
  return c;
}

vec3 alloy(vec2 p, vec3 key, vec3 env, float d){
  float radius=length(p);
  float angle=atan(p.y,p.x)+hub.x;
  float count=edition==1.?(hub.w==8.?5.:7.):(edition==2.?12.:hub.w);
  float sweep=edition==2.?-.416:.128;
  float blade=abs(fract(angle*(count/6.283185)+radius*sweep)-.5);
  if(count!=8.&&edition!=2.)blade=abs(blade-(radius-.17)*.28);
  float aa=clamp(fwidth(angle)*count*.085,.008,.28);
  float width=edition==2.?.221:(count==8.?.122:.083);
  float spoke=1.-smoothstep(width-aa,width+aa,blade);
  float chamfer=smoothstep(width*.45,width,blade);
  float rim=exp(-square((radius-.551)*22.));
  float glint=square(p.y/max(.03,radius));
  vec3 disc=vec3(.043,.054,.083)+(.067+.041*glint)*smoothstep(.23,.44,radius)+.042*rim;
  vec3 metal=key*(.47+.19*glint)+env*.674+.13;
  if(edition==1.)metal*=hub.w==8.?vec3(.956,.718,.453):vec3(.572,.604,.675);
  if(edition==2.)metal*=vec3(1.09,1.047,.978);
  vec3 c=mix(disc,metal*(1.-.58*chamfer)+vec3(.172)*rim,spoke);
  return mix(c,metal*.46,smoothstep(14.,38.,d));
}

// Seven-segment registration numerals, printed in the plate's local plane.
float digits(vec2 p){
  vec2 q=vec2(abs(p.x),p.y-.466);
  if(q.x<.025)return step(q.x,.014)*step(abs(q.y),.006);
  float cell=floor((q.x-.025)/.074);
  if(cell>1.)return 0.;
  vec2 a=vec2(mod(q.x-.025,.074)-.037,q.y);
  a.x*=sign(p.x);
  const int segments[10]=int[10](63,6,91,79,102,109,125,7,127,111);
  float divisor=p.x<0.?(cell<.5?100.:1000.):(cell<.5?10.:1.);
  int bits=segments[int(mod(floor(registration/divisor),10.))];
  float k=abs(a.y)>.032? (a.y>0.?0.:3.) : 6.;
  if(abs(a.x)>.015&&abs(a.y)>.006&&abs(a.y)<.036)
    k=a.x>0.?(a.y>0.?1.:2.):(a.y>0.?5.:4.);
  float dist=k==0.||k==3.||k==6.?max(abs(a.x)-.022,abs(a.y-(k==0.?.04:(k==3.?-.04:0.)))):abs(abs(a.x)-.021);
  return float((bits>>int(k))&1)*(1.-smoothstep(.004,.008,dist));
}

void main(){
  if(blocksDriver(world))discard;
  vec3 n=normalize(normalW);
  vec3 v=normalize(cameraPosition-world);
  vec3 r=reflect(-v,n);
  float d=distance(cameraPosition,world);
  float grazing=1.-sat(dot(n,v));
  float edge=square(square(grazing));
  float height=smoothstep(.09,.81,local.y);
  float brake=mod(max(0.,paint.a),2.);
  float tail=smoothstep(1.86,2.18,local.z)*exp(-square((abs(local.x)-.61)*4.4)-square((local.y-.73)*7.));
  float beam=headlights(atCar(world))*sat(dot(n,normalize(vec3(driver.x-world.x,.4,driver.y-world.z))));
  vec3 c;
  if(surface==1.||surface==16.)c=cabin(street(r),edge,d);
  else if(surface<8.){
    vec3 env=street(r);
    vec3 pool=streetLight(world).rgb;
    float facing=sat(.5+.5*n.y);
    float ao=mix(.33,1.,cavity);
    vec3 key=vec3(.247,.268,.344)+vec3(.336,.33,.358)*max(0.,n.y);
    key+=vec3(.144,.026,.058)*max(-n.x,0.)+vec3(.046,.109,.149)*max(n.x,0.);
    key+=vec3(.05,.031,.078)*n.z+pool*(.11+.255*facing);
    key+=vec3(.23,.264,.315)*beam;
    // Keep the clearcoat lobe independent of the pigment and of the
    // satin highlights on the window rails, machined wheels and grille.
    float line=exp(-square((r.y-.29)*27.))+.37*exp(-square((r.y-.373)*73.));
    vec3 gloss=env*(.197+.584*min(1.73,peak(env)));
    gloss+=(vec3(.13,.16,.218)+pool*.24)*line;
    gloss+=pool*(.045+.166*exp(-square((r.y-.761)*8.)));
    if(surface==0.){
      gloss+=vec3(.476,.583,.786)*pow(sat(dot(r,normalize(vec3(.6,.76,.07)))),63.);
      gloss+=vec3(.541,.156,.311)*pow(sat(dot(r,normalize(vec3(-.94,.33,.13)))),52.);
      float pearl=square(grazing);
      vec3 enamel=paint.rgb;
      if(edition==1.){
        float pillar=smoothstep(hub.w==6.?1.162:1.012,hub.w==6.?1.194:1.035,local.y);
        enamel=mix(enamel,vec3(.036,.045,.063),pillar);
        if(local.y<.342&&abs(local.x)>.826)enamel*=.281;
      }
      if(edition==2.&&hub.w==6.&&local.y<.443&&abs(local.x)>.708)
        enamel=mix(enamel,vec3(.099,.115,.141),1.-smoothstep(.396,.417,local.y));
      vec3 base=enamel*key;
      base+=enamel*mix(vec3(.021,.036,.071),vec3(.081,.025,.05),pearl)*facing;
      c=base*(1.-.17*edge)*(1.-.112*smoothstep(.54,.96,peak(base)));
      c+=gloss*(.47+edge*.695)+env*(.072+.135*pearl);
      c+=vec3(.084,.018,.047)*smoothstep(.56,.96,-local.x)*max(0.,n.y);
      c+=vec3(.005,.046,.079)*smoothstep(.56,.96,local.x)*max(0.,n.y);
    }else if(surface==2.){
      float belt=smoothstep(.58,1.03,local.y);
      c=vec3(.021,.026,.039)+key*.052+gloss*(.187+.223*edge)+env*(.047+.084*belt);
      if(hub.w==8.&&local.y>1.397&&edition!=1.){
        vec3 roof=edition==2.?vec3(.91,.891,.821):paint.rgb;
        c+=roof*key*smoothstep(1.397,1.429,local.y);
      }
      if(local.z< -2.04 && abs(local.x)<.46 && local.y<.74)
        c+=vec3(.066,.076,.092)*(.61+.39*cos(local.y*112.2));
    }else if(surface==3.){
      c=vec3(.009,.013,.021)+gloss*.072;
      if(local.z< -1.99 && local.y<.659){
        vec2 cell=vec2(local.x,local.y)*vec2(33.,46.);
        float mesh=abs(fract(cell.x+.5*floor(cell.y))-.5);
        float bar=smoothstep(.295,.47,mesh);
        c+=(vec3(.059,.068,.092)+gloss*.161)*bar*(1.-smoothstep(.24,.83,fwidth(cell.x)));
      }
    }else if(surface==4.) {
      c=key*.347+env*.398+gloss*.626+.091;
      if(edition==1.)c*=.636;
    }
    else {
      vec2 wheel=vec2(-local.z-sign(-local.z)*hub.y,local.y-hub.z)/hub.z;
      if(surface==5.){
        float bead=exp(-square((length(wheel)-.826)*48.));
        c=vec3(.026,.03,.041)+env*.051+gloss*.078+bead*.041+edge*.031;
        c*=1.-.58*smoothstep(.37,.769,local.y);
      }else c=surface==6.?alloy(wheel,key,env,d):key*.541+env*.376+gloss*.473+.096;
    }
    c*=(.38+.62*height)*ao;
    c+=vec3(.238,.005,.017)*tail*(.53+brake);
  }else if(surface==8.) c=vec3(.251,.006,.018)+vec3(.211,.012,.032)*tail+.064*street(r);
  else if(surface==9.){
    c=vec3(1.68,.023,.089)+brake*vec3(1.41,.157,.078);
    if(edition==2.&&local.y<.715&&abs(local.x)<.73)c*=.37;
    if(edition==1.){
      float x=abs(local.x);
      float rib=smoothstep(.092,.174,abs(fract((x+.55*local.y)*13.5)-.5));
      c*=mix(.091,1.,smoothstep(.371,.398,x)*mix(1.,rib,1.-smoothstep(13.,36.,d)));
    }
  }
  else if(surface==10.) c=vec3(.38,.008,.019)+brake*vec3(2.46,.113,.044);
  else if(surface==11.){
    c=edition==2.?vec3(1.85,1.76,1.52):vec3(1.31,1.68,2.06);
    if(edition==1.&&local.y>.55){
      float slash=fract((abs(local.x)-.41*local.y)*12.);
      c*=mix(1.,.13+.87*smoothstep(.19,.31,slash),1.-smoothstep(12.,29.,d));
    }
  }
  else if(surface==12.) c=vec3(2.48,2.75,3.08);
  else if(surface==13.) c=vec3(1.34,.469,.054);
  else if(surface==14.){
    float ink=digits(vec2(local.x*sign(local.z),local.y))*(1.-smoothstep(12.,30.,d));
    c=mix(vec3(.62,.694,.79)+.24*beam,vec3(.043,.065,.087),ink);
  }else c=vec3(.023,.033,.052);
  // Sequential direction indicators sweep towards the outside of the car.
  // Lamp state rides along with paint, without another mesh or draw call.
  if(paint.a>=2.&&(surface==9.||surface==11.||surface==13.)){
    float signalledSide=paint.a<4.?-1.:1.;
    float x=local.x*signalledSide;
    float blink=fract(time*1.46+hub.w*.261+paint.r);
    float sweep=smoothstep(.39,.465,x)*(1.-smoothstep(.46,.51,blink));
    sweep*=smoothstep((x-.38)*.449,(x-.38)*.449+.049,blink);
    c=mix(c,vec3(2.24,.566,.019),sweep);
  }
  if(paint.a<0.){
    if(surface>=8.&&surface<14.)c=mix(vec3(.187,.012,.023),vec3(.173,.18,.208),step(11.,surface))+.13*street(r);
    c*=.74;
  }
  gl_FragColor=vec4(fogged(c,world),1.);
}
`

// Enough slots even if all 98 road users are in one batch.
const capacity = 128
class Batch {
  mesh: T.InstancedMesh
  finish = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  wheel = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  constructor(scene: T.Scene, object: T.Object3D, material: T.ShaderMaterial) {
    const geo = pack(object, parts)
    // Merge the baked visibility in the same traversal order as pack().
    // Far cars intentionally omit the bake and use the neutral value.
    const ambient = new Uint8Array(geo.getAttribute('position').count).fill(255)
    let offset = 0
    object.traverse((child) => {
      if (!(child instanceof T.Mesh)) return
      const geometry = child.geometry as T.BufferGeometry
      const ao = geometry.getAttribute('_ao')
      if (ao) {
        for (let i = 0; i < ao.count; i++) ambient[offset + i] = Math.round(ao.getX(i) * 255)
      }
      offset += geometry.getAttribute('position').count
    })
    geo.setAttribute('ambient', new T.Uint8BufferAttribute(ambient, 1, true))
    geo.setAttribute('finish', this.finish)
    geo.setAttribute('wheel', this.wheel)
    this.mesh = new T.InstancedMesh(geo, material, capacity)
    this.mesh.name = object.name
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    for (const a of [this.mesh.instanceMatrix, this.finish, this.wheel]) a.setUsage(T.DynamicDrawUsage)
    scene.add(this.mesh)
  }
  upload() {
    if (!this.mesh.count) return
    for (const attr of [this.mesh.instanceMatrix, this.finish, this.wheel]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, this.mesh.count * attr.itemSize)
      attr.needsUpdate = true
    }
  }
}

export class TrafficArt {
  private batches: Batch[]
  private probe: T.IUniform<T.CubeTexture | null> = { value: null }
  private live = { value: false }
  reflections(texture: T.CubeTexture | null) {
    this.probe.value = texture
    this.live.value = texture !== null
  }
  private matrix = new T.Matrix4()
  private wheels = new WeakMap<RoadUser, { x: number; z: number; angle: number; trim: number }>()

  constructor(scene: T.Scene, kit: T.Group) {
    const material = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { ...shared, sceneProbe: this.probe, liveProbe: this.live },
    })
    this.batches = ['', 'Far'].flatMap((suffix) =>
      models.map((name) => new Batch(scene, kit.getObjectByName(name + suffix)!, material)),
    )
  }

  setTraffic(visible: (RoadUser & { indicator?: number; readonly cruise?: number })[]) {
    for (const batch of this.batches) batch.mesh.count = 0
    for (const car of visible) {
      const { kind, color, x, z, yaw } = car
      const far = (x - uDriver.value.x) ** 2 + (z - uDriver.value.y) ** 2 > (car.parked ? 32 : 52) ** 2
      const batch = this.batches[kind + (far ? 3 : 0)]
      const i = batch.mesh.count++
      this.matrix.makeRotationY(-yaw).setPosition(x, car.parked ? 0.138 : 0, z)
      batch.mesh.setMatrixAt(i, this.matrix)
      const turn = car.indicator ?? 0
      const lamps = car.parked ? -1 : Number(!!car.braking) + (turn > 0 ? 4 : turn < 0 ? 2 : 0)
      batch.finish.setXYZW(i, (color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, lamps)
      // Follow distance travelled, even through pauses and changes in array order.
      let wheel = this.wheels.get(car)
      if (!wheel) {
        // Cruise speed is seeded once per moving vehicle. Parked cars use
        // their fixed bay position. Neither depends on instance order or LOD.
        const seed = Math.abs(
          car.cruise === undefined ? Math.round(x * 137 + z * 293) : Math.floor(car.cruise * 1e4),
        )
        // One exact integer in the existing float holds plate, trim and spokes.
        const trim = (seed % 10000) * 64 + ((3 - (seed % 3)) % 3) * 16
        wheel = { x, z, angle: 0, trim }
        this.wheels.set(car, wheel)
      }
      wheel.angle = (wheel.angle + Math.hypot(x - wheel.x, z - wheel.z) / radii[kind]) % (2 * Math.PI)
      wheel.x = x
      wheel.z = z
      const spokes = kind === 0 ? 5 : kind === 1 ? 8 : 6
      batch.wheel.setXYZW(i, wheel.angle, axles[kind], radii[kind], spokes + wheel.trim)
    }
    for (const batch of this.batches) batch.upload()
  }
}
