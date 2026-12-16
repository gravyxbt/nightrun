import { atmosphere } from './assets.ts'
import { harborOrigins, southQuays } from './bay.ts'

const offset = (center: readonly number[]) => center.map((v) => v.toFixed(1)).join(',')

export const roadVertex = `
attribute float kind;
attribute vec2 roadCoord;
varying vec3 world;
varying vec2 st;
flat varying float surface;
void main(){
  world=position;
  st=roadCoord;
  surface=kind;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}
`

export const roadFragment =
  atmosphere +
  `
uniform sampler2D asphalt,relief,mirror;
uniform mat4 mirrorVP;
uniform vec3 traffic[16];
varying vec3 world;
varying vec2 st;
flat varying float surface;

float smoothLine(float radius,float aa,float dist){
  return 1.-smoothstep(radius-aa,radius+aa,abs(dist));
}
vec3 reflected(vec2 uv,float lod) {
  return textureLod(mirror,clamp(uv,vec2(.002),vec2(.998)),lod).rgb;
}

// Filter the wind fields in world space. The long axis of a water
// pixel can cover several metres at grazing angles, while the short axis
// still resolves individual glints. Keep the fine transverse detail.
vec3 waveField(vec2 uv) {
  return textureGrad(relief,uv,dFdx(uv),dFdy(uv)*.83).rgb-.5;
}

// The light bake ends at the edge of the island. In deeper water use
// the footprints of the quays, bridge caissons and Minami Pier instead.
float quayGap(vec2 p) {
  vec2 local;
  bool south=p.y>abs(p.x);
  if(south) local=vec2(${offset(harborOrigins.south)})-p;
  else if(-p.y>abs(p.x)) local=p-vec2(${offset(harborOrigins.north)});
  else if(p.x<0.) local=(p-vec2(${offset(harborOrigins.west)})).yx*vec2(-1.,1.);
  else local=(p-vec2(${offset(harborOrigins.east)})).yx*vec2(1.,-1.);
  vec2 edge;
  if(south){
    vec4 ports=abs(local.x-vec4(${offset(southQuays)}));
    float quay=min(min(ports.x,ports.y),min(ports.z,ports.w));
    edge=vec2(quay-188.,abs(local.y)-82.);
    vec2 pier=abs(local+vec2(86.,0.))-vec2(92.,48.);
    if(max(pier.x,pier.y)<max(edge.x,edge.y))edge=pier;
  }else{
    local=abs(local);
    if(local.x>837.)edge=vec2(abs(local.x-1031.)-188.,local.y-82.);
    else if(local.x<365.)edge=vec2(abs(local.x-320.),local.y)-(p.x>1190.?vec2(17.,42.):vec2(14.,34.5));
    else edge=vec2(abs(mod(local.x+40.,80.)-40.)-6.,local.y-16.);
  }
  return max(edge.x,edge.y);
}

vec3 harbor(vec2 p, vec2 uv, float d) {
  vec3 ray=normalize(world-cameraPosition);
  vec2 along=ray.xz;
  vec2 across=vec2(along.y,-along.x);
  // Reflected swells cross the incoming wind. Their slightly different
  // phase speeds and smooth directional variation keep the crests uneven.
  vec3 longWave=waveField(mat2(.00086,.00042,-.00024,.00216)*p+time*vec2(.00036,-.00248));
  vec3 chop=waveField(mat2(.0021,-.00245,.00074,.0073)*p+time*vec2(-.00073,.00436));
  vec3 ripple=waveField(mat2(.0095,.0118,-.0035,.021)*p+time*vec2(.0014,-.0076));
  // Finer ripples drift across the swell. A second heading and the
  // unequal axes break up the crests without a regular interference grid.
  vec3 gust=waveField(mat2(-.014,.046,.021,.037)*p+time*vec2(.0028,-.013));
  vec2 phase=mat2(.691,.34,-.273,.937)*p+vec2(-1.93,2.26)*time+longWave.bb*5.;
  vec2 swells=sin(phase)*(1.-smoothstep(vec2(.52),vec2(2.97),fwidth(phase)));
  float wind=smoothstep(-.36,.371,chop.b+.41*longWave.b);
  float nearby=1.-smoothstep(20.,240.,d);
  vec2 capillary=.72*ripple.rg+.89*gust.gr;
  vec2 slope=.84*longWave.rg+.92*chop.gr+capillary+.092*swells;
  slope*=.76+.58*wind;
  // Map the wave normal into the view's lateral and vertical directions.
  // A grazing ray changes elevation much more than azimuth on reflection.
  float tilt=dot(slope,along);
  float side=dot(slope,across);
  float rough=sat(.46*wind+.96*abs(tilt)+.81*abs(side));
  float scatter=.29+.71*nearby;
  vec2 u=uv+vec2(side*(.009+.016*nearby),tilt*(.026+.072*nearby));
  vec2 lobe=vec2(.00157*side,(.011+.033*rough)*scatter);
  vec3 sharp=reflected(u,.34+.83*rough);
  vec3 spread=(reflected(u+lobe,1.36)+reflected(u-lobe,1.48))*.5;
  vec3 haze=reflected(uv+vec2(0.,.011*scatter),3.36);
  vec3 source=mix(sharp,spread,.21+.22*rough);
  float eye=sat(-ray.y+.196*tilt);
  float fresnel=pow(1.-eye,5.);
  float face=dot(capillary,along);
  float crest=smoothstep(.085,.382,tilt+.45*face);
  // Absorption on the steep faces, grazing reflection along the troughs.
  vec3 c=vec3(.009,.031,.061)+vec3(.034,.089,.122)*(1.-fresnel);
  c+=source*vec3(.949,.969,.998)*(.338+.489*fresnel);
  c+=haze*(.087+.027*rough);
  c+=vec3(.036,.081,.124)*crest*nearby;
  // Preserve the color of the lamp itself in the brighter fragments of
  // each streak, independent of the surrounding twilight reflection.
  float glow=smoothstep(.34,.96,peak(sharp));
  c+=sharp*glow*(.198+.239*crest+.146*fresnel);
  c+=spread*smoothstep(.53,.98,peak(spread))*.19;
  // Breaking facets alternate bright, sky-facing lips and dark backs.
  // Take their colour from the planar reflection, including tungsten light.
  float ridge=smoothstep(.043,.245,face+.18*gust.b);
  c*=1.+nearby*(.19*ridge-.146*smoothstep(.04,.24,-face));
  c+=(vec3(.032,.043,.057)+.112*spread)*ridge*nearby*(.36+.64*wind);
  // A second, shallow microfacet lobe scatters the bright points along
  // the far waterline into long, broken streaks below the lamps.
  vec4 horizon=mirrorVP*vec4(ray.x,0.,ray.z,0.);
  vec2 line=horizon.xy/horizon.w*.5+.5;
  vec3 lamps=reflected(line+vec2(side*.006,.014+.031*tilt),.96);
  float streak=smoothstep(.38,.91,peak(lamps))*(.043+.29*crest+.17*rough);
  c+=lamps*streak*scatter;
  float moon=exp(-square((ray.x+.021+side*.065)*12.))*sat(-ray.z);
  c+=vec3(.387,.513,.726)*moon*(.057+.91*smoothstep(.207,.483,tilt+.21*ripple.g));
  // Ground contact below the quay breaks up the edge of the dark waterline.
  vec4 quay=streetLight(world);
  c*=mix(.38,1.,quay.a);
  c+=(1.-quay.a)*crest*(vec3(.089,.149,.208)+quay.rgb*.37);
  // Wet, sheltered water below the offshore structures. A broken return
  // wave catches some light just beyond the darkest contact patch.
  if(max(abs(p.x),abs(p.y))>1150.){
    float gap=quayGap(p)+3.3*chop.b+2.1*longWave.g;
    float contact=1.-smoothstep(-1.,29.,gap);
    c*=1.-.46*contact;
    float wash=contact*smoothstep(.03,.26,chop.g+.72*ripple.r);
    c+=wash*(.14*spread+vec3(.041,.077,.097));
  }
  return mix(c,fogged(c,world),.24);
}

// Cast iron utility lid. Work in the local plane so an oblique lid stays
// round even when the road changes direction. Fade engraving before aliasing.
vec3 utility(vec3 c, vec3 wet, vec2 p, float grit, vec3 light) {
  float r=length(p),aa=max(fwidth(r),.004);
  float theta=atan(p.y,p.x);
  float fine=1.-smoothstep(.019,.08,aa);
  float rim=smoothLine(.018,aa,r-.88)+.75*smoothLine(.012,aa,r-.703);
  float ring=smoothLine(.056,aa,r-.794);
  float recess=max(smoothLine(.041,aa,r-.946),smoothLine(.035,aa,r-.655));
  float slots=step(.78,cos(theta*14.))*ring;
  vec2 petals=vec2(cos(theta*5.),cos(theta*10.));
  float emblem=smoothLine(.037,aa,r-(.288+.089*petals.x-.029*petals.y));
  float grid=abs(fract((p.x+p.y)*6.)-.5)+abs(fract((p.x-p.y)*6.)-.5);
  float tread=smoothstep(.32,.49,grid)*(1.-smoothstep(.6,.66,r))*smoothstep(.33,.47,r);
  float face=.13+grit*.095+fine*(.12*emblem+.073*tread+.069*rim-.065*slots);
  vec3 steel=vec3(.84,.88,.99)*face+light*.14+wet*(.36+fine*rim*.26);
  steel*=1.-.7*recess;
  return mix(c,steel,1.-smoothstep(.925,1.,r));
}

void main() {
  vec2 p=world.xz;
  vec2 local=atCar(world);
  float d=distance(cameraPosition,world);
  float horizon=smoothstep(4.,57.,d);
  // The bay sits a metre lower than the tarmac. Reproject the distant
  // reflection at the correct angle to the water, using the same mirror.
  vec4 proj=mirrorVP*vec4(p.x,-min(world.y,0.),p.y,1.);
  vec2 uv=proj.xy/proj.w*.5+.5;
  if(surface==5.) {
    // The island fills the central square. Skip the hidden water below it.
    if(max(abs(p.x),abs(p.y))<916.)gl_FragColor=vec4(0.,0.,0.,1.);
    else gl_FragColor=vec4(harbor(p,uv,d),1.);
    return;
  }

  // TextureCraft stone and MaterialCraft storm layers, sampled on independent
  // rotated grids. Red encodes depressions, green aggregate, blue fissures.
  vec3 mat=texture2D(asphalt,p*.1476).rgb;
  vec3 coarse=texture2D(asphalt,mat2(.042,.019,-.019,.042)*p+.24).rgb;
  vec3 micro=texture2D(relief,p*.129).rgb-.5;
  vec3 macro=texture2D(relief,mat2(.039,.011,-.011,.039)*p).rgb-.5;
  float grain=(mat.g-.5)*1.27+(coarse.g-.5)*.41;
  float fault=smoothstep(.12,.54,mat.b)*(.53+.47*coarse.r);
  float closeUp=1.-smoothstep(16.,65.,d);
  float lane=0.,gutter=0.,repair=0.,joint=0.,crown=0.;
  if(surface==7.) {
    float lateral=abs(st.x);
    float along=st.y;
    float runoff=coarse.r-.5;
    float center=abs(mod(lateral,5.)-2.5);
    float track=center-.815+runoff*.19+.041*sin(.25*along);
    lane=exp(-square(track/(.325+mat.g*.19)));
    lane*=.86+.14*sin(.34*along)+macro.b*.24;
    crown=smoothstep(6.5,10.,lateral)*.114-.05*(1.-smoothstep(0.,3.5,lateral));
    gutter=smoothstep(9.74,9.82,lateral+grain*.035);
    float slot=floor((along+3.)/23.4);
    float seed=hash(vec2(slot,sign(st.x)));
    float zone=abs(mod(along+3.,23.4)-11.7)-(.95+seed*4.);
    float side=abs(lateral-(1.75+seed*6.1))-1.34;
    float box=max(zone,side)+.036*grain+.11*runoff;
    repair=(1.-smoothstep(-.035,.035,box))*smoothstep(.59,.72,seed);
    joint=smoothLine(.015,.012+fwidth(box)*.4,box)*step(.61,seed);
    float kerbCut=abs(fract(along*.45)-.5);
    joint+=gutter*(1.-smoothstep(.003,.019,kerbCut));
    joint+=smoothLine(.019,.01+fwidth(lateral)*.35,lateral-9.79);
    joint*=closeUp;
  }
  // Read a prefiltered version of the drainage field at street scale.
  // Puddles collect at the curb and in low spots. Traffic dries two narrow
  // tracks in each lane, with the polished binder still catching a glint.
  float drainage=textureLod(asphalt,mat2(.0122,-.0047,.0047,.0122)*p+.28,3.6+horizon*2.).r;
  float water=.17*mat.r+.32*coarse.r+.51*drainage+.17*macro.b+.048*micro.b;
  float drying=smoothstep(.28,.65,.56*drainage+.44*coarse.r+.065*micro.b);
  water+=crown-lane*.15-repair*.098-.063*(1.-drying);
  float pool=smoothstep(.31,.56,water);
  float soaked=smoothstep(.559,.604,water+.047*grain);
  float sheen=sat(.116+pool*.56+soaked*.316+lane*.059+macro.r*.164);
  vec2 ripple=micro.rg*.7+macro.rg*.44;
  float rough=1.-sheen;
  vec2 move=ripple*vec2(.018,.162)*(.399+.91*rough)*(1.-.81*horizon)*(1.-.774*soaked);
  vec2 u=uv+move;
  vec3 sharp=reflected(u,.29+rough*2.55+horizon*.27);
  vec3 blur=reflected(uv,3.62);
  vec2 streak=vec2(.0008,.017+.04*rough);
  vec3 wet=sharp*(.56+.20*sheen)+blur*.12+
       (reflected(u+streak,1.7)+reflected(u-streak,1.7))*(.16-.10*sheen);
  vec4 street=streetLight(world);
  float hLamp=headlights(local);
  float rear=max(0.,local.y-1.9);
  float tail=smoothstep(1.98,2.42,local.y)*exp(-rear*.95)*
             exp(-square((abs(local.x)-.677)/(.285+rear*.196)));
  float contact=smoothstep(.0,.56,length(max(abs(local)-vec2(.882,2.11),vec2(0.))));
  float roadReflect=.089+sheen*.424+.2*horizon+soaked*.032;
  roadReflect*=.84+.16*drying-.145*lane;
  vec3 base=(vec3(.055,.065,.094)+street.rgb*.141)*(.96+.66*grain+.30*micro.b);
  base*=1.345-.422*pool-.373*lane-.268*repair-.49*fault;
  float enamel=peak(wet);
  vec3 color=base+wet*roadReflect*(.69+.84*enamel)*max(.45,1.+grain*(.87-.63*soaked));
  float foot=1.-smoothstep(28.,49.,-local.y);
  vec2 beam=vec2(abs(local.x)-.77+.044*local.y,local.y+18.);
  float projLight=exp(-dot(beam*vec2(.67,.102),beam*vec2(.67,.102)));
  color+=(hLamp+projLight*.237*foot)*vec3(.338,.396,.494)*(1.+grain*.72+micro.b*.24)*(.99-.13*soaked);
  // An asphalt joint and its broken, wet edge catch different angles of light.
  color+=vec3(.036,.054,.068)*smoothLine(.008,.009,water-.579)*closeUp*peak(wet);
  color*=1.-.61*joint;

  if(surface==1.||surface==2.||surface==6.) {
    float wear=smoothstep(.023,.28,mat.g+.18*macro.b+.22*(coarse.g-.5)-.51*fault);
    vec3 paint=surface==2.?vec3(.96,.515,.081):vec3(.66,.71,.81);
    if(surface==6.)paint=vec3(1.87,1.06,.28);
    float edge=abs(st.x*2.-1.);
    wear*=1.-.56*smoothstep(.78,1.,edge)*sat(1.-1.7*mat.g);
    color=mix(color,paint*(.535+grain*.37+.392*hLamp+street.rgb*.39)+mix(wet,blur,.56)*(.107+.111*pool),wear);
  } else if(surface==3. || surface==4. || surface==10.) {
    vec2 tile=p*vec2(1.21,1.72);
    tile.x+=step(.5,fract(tile.y*.5))*.5;
    vec2 edge=.5-abs(fract(tile)-.5);
    float slab=hash(floor(tile));
    float seam=1.-smoothstep(.001,.027,min(edge.x,edge.y));
    vec3 pavement=vec3(.122,.142,.173)+street.rgb*.27;
    color=pavement*(.7+slab*.41+grain*.43)+mix(blur,wet,.68)*(.094+.133*pool);
    color*=1.-.47*seam*closeUp;
    if(surface==4.)color+=vec3(.179,.173,.171)*(.86+grain*.4);
    if(surface==10.) {
      float rib=sin(st.x*18.85)*.5+.5;
      float gap=smoothLine(.028,.026,fract(st.y)-.5);
      color=vec3(.58,.367,.086)*(.78+grain*.29+.26*rib-.41*gap)+wet*.24+street.rgb*.124;
    }
  } else if(surface==8.) color=utility(color,wet,st*2.-1.,grain,street.rgb);
  else if(surface==9.) {
    vec2 b=abs(st*2.-1.);
    float slits=1.-smoothstep(.39,.46,abs(fract(st.y*13.)-.5));
    float rail=step(.86,max(b.x,b.y))+step(.94,1.-b.x);
    vec3 metal=vec3(.155,.177,.228)+wet*.32+street.rgb*.16;
    color=mix(metal,metal*.13,slits*(1.-sat(rail)));
    color*=1.+.44*grain;
  } else if(gutter>0.) color+=vec3(.062,.078,.089)*gutter*(1.-joint);
  color*=street.a;
  color*=.093+.907*contact;
  vec2 tyre=abs(local)-vec2(.868,1.386);
  color*=1.-.74*exp(-dot(tyre*vec2(4.5,3.6),tyre*vec2(4.5,3.6)));
  color+=vec3(1.01,.008,.047)*tail*(.76+motion.x*.61)*(.67+.38*sheen+grain*.57);
  float chassis=exp(-length(max(abs(local)-vec2(.78,1.83),vec2(0.)))*2.08);
  // The heat glow belongs to the diffuser and the wet ground behind the
  // exhaust. Keep it out of the sills and softly occlude it at the wheels.
  float exhaust=smoothstep(.4,2.15,local.y);
  vec3 bounce=mix(vec3(.056,.028,.249),vec3(.017,.469,.851),motion.y*exhaust);
  color+=bounce*chassis*contact*(.26+.74*exhaust);
  if(d<76.){
    for(int i=0;i<16;i++){
      vec3 tr=traffic[i];
      vec2 v=p-tr.xy;
      if(dot(v,v)>144.)continue;
      vec2 rot=vec2(cos(tr.z),sin(tr.z));
      vec2 q=vec2(dot(v,rot),dot(v,vec2(-rot.y,rot.x)));
      // The occlusion softens under the overhangs. Keep the tire patches
      // sharp without drawing a black, rectangular outline around each car.
      vec2 shadow=abs(q)-vec2(.671,1.53);
      float occlusion=length(max(shadow,vec2(0.)))+min(max(shadow.x,shadow.y),0.);
      color*=.136+.864*smoothstep(-.17,1.17,occlusion);
      vec2 rubber=(abs(q)-vec2(.8,1.357))*vec2(4.6,3.);
      color*=1.-.73*exp(-dot(rubber,rubber));
      color+=vec3(.54,.012,.036)*smoothstep(1.7,2.4,q.y)*exp(-abs(q.y-2.33)-square((abs(q.x)-.59)/.43));
      color+=vec3(.32,.36,.48)*headlights(q)*exp(min(0.,(q.y+3.)*.29));
    }
  }
  gl_FragColor=vec4(fogged(color,world),1.);
}
`
