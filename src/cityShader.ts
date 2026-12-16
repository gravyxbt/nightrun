import * as T from 'three'
import { atmosphere, shared } from './assets.ts'

export const materials = [
  'Wall',
  'Shop',
  'Rim',
  'Dark',
  'Panel',
  'Cement',
  'Metal',
  'Painted',
  'Amber',
  'Rebar',
  'Light',
  'Hot',
  'Green',
  'Foliage',
  'Sign',
  'Bark',
  'RoadsignA',
  'RoadsignB',
  'ShopHeader',
  'Decal',
  'WarmLight',
  'Housing',
  'Lantern',
  'Beacon',
  'Timber',
  'Fabric',
  'Powdercoat',
  'Lattice',
  'Plinth',
  'HarborLabel',
  'Cladding',
  'Freight',
  'ParkingLane',
  'ParkingBoard',
  'Hazard',
]
// Match the packed Blender material names without hard-coded numeric slots.
const materialDefines = Object.fromEntries(materials.map((name, i) => ['M_' + name.toUpperCase(), i + '.0']))
const vertexShader = `
attribute float part;
attribute vec4 detail;
varying vec3 world,normalW,objectPos;
flat varying vec4 vData;
flat varying float surface;
flat varying vec2 origin;
varying vec2 st;
void main(){
  vec3 p=position;
  float w=length(instanceMatrix[0].xyz),h=length(instanceMatrix[1].xyz),d=length(instanceMatrix[2].xyz);
  vData=detail;
  surface=part;
  objectPos=position;
  origin=instanceMatrix[3].xz;
  normalW=normalize(mat3(instanceMatrix)*(normal/vec3(w*w,h*h,d*d)));
  bool front=abs(normal.z)>.5;
  float u=dot(p.xz,vec2(normal.z,-normal.x));
  st=vec2(u,position.y);
  if(detail.w==1. && part<=M_SIGN){
    vData.x=mod(detail.x,16.);
    if(position.y>4.17)p.y=4.17/h+position.y-4.17;
    else p.y=position.y/h;
    if(part==M_SHOP){
      st=vec2((front?u/16.:u/16.-.5*sign(normal.x))+.5,position.y/4.2);
      // Use the rear service entrance on cross streets instead of duplicating
      // the main sign across every face of the block.
      if(normal.z<.5){
        vData.y=detail.y==6.?10.:6.;vData.z=mod(detail.z,8.);
        float corner=floor(detail.x/16.);
        if((normal.x>.5&&mod(corner,2.)>0.)||(normal.x<-.5&&corner>=2.)){
          p.x-=sign(normal.x)*min(7.53,5.3/w);
        }
      }
      else if(detail.y==10.&&detail.z>=104.&&detail.z<112.){
        // Seat the front wall behind the ticket barriers, keeping the
        // neighboring side walls and all other shops in their original place.
        p.z=-min(5.21/d,15.16);
      }
    }else{
      float floors=vData.x<5.||vData.x==6.||vData.x==7.||vData.x==11.||vData.x==15.?4.:5.;
      float repeatV=max(1.,round(31.4*h*floors/16.))/floors;
      st=vec2(u*(front?w:d)/16.+.5,(position.y-4.57)*repeatV/31.4);
    }
  } else if(detail.w==2.)st=vec2(u*(front?w:d)/16.,position.y*h/16.);
  else if(detail.w==12.||detail.w==13.){
    if(part==M_WALL){
      float facadeHeight=detail.w==12.?14.16:12.55;
      st=vec2(u*(front?w:d)/16.,(position.y-4.57)/facadeHeight);
    }
    if(part==M_SHOP) st=vec2(position.x/16.+.5,position.y/4.2);
    if(part==M_HARBORLABEL){
      st=vec2(position.x/16.+.5,(position.y-(detail.w==12.?15.41:5.563))*.5);
    }else vData.z=mod(detail.z,8.);
  }
  if(part==M_SIGN)st=vec2(position.x+.5,position.y);
  if(part==M_ROADSIGNA||part==M_ROADSIGNB)st=vec2((position.x+(part==M_ROADSIGNA?3.9:-3.9))/6.8+.5,(position.y-5.9)/2.25);
  if(part==M_SHOPHEADER)st=vec2(position.x/16.+.5,position.y/4.2);
  if(part==M_PARKINGBOARD){
    float side=sign(position.x);
    st=vec2((510.+247.*side)/1024.+(position.x-side*3.491)*.0625,
            1.-89.5/256.+(position.y-2.71)*.237);
  }
  if(part==M_DECAL){
    if(detail.w==5.){
      st=vec2(p.x/1.153+.5,(p.y-.136)/1.766);
      if(normal.z<-.5){
        st=vec2(-p.x/.872+.5,(p.y-.741)/1.014);
        vData.x=detail.x==0.?5.:7.;
      }
    }
    if(detail.w==6.)st=vec2(p.x/.582+.5,(p.y-.238)/.948);
    if(detail.w==7.)st=vec2(p.x/.926+.5,(p.y-.444)/1.811);
    if(detail.w==8.)st=vec2(p.x/.766+.5,(p.y-3.147)/.766+.5);
  }
  if(detail.w==9.||detail.w==10.)st=vec2((p.x+.5)*max(1.,round(w/4.8)),p.y+.5);
  vec4 wp=instanceMatrix*vec4(p,1.);
  world=wp.xyz;
  gl_Position=projectionMatrix*viewMatrix*wp;
}
`
const fragmentShader =
  atmosphere +
  `
uniform sampler2D facades,shops,signs,roadSigns;
varying vec3 world,normalW,objectPos;
flat varying vec4 vData;
flat varying float surface;
flat varying vec2 origin;
varying vec2 st;

vec3 accent(float k){
  if(k<.5)return vec3(1.,.095,.47);
  if(k<1.5)return vec3(.03,.79,1.);
  if(k<2.5)return vec3(1.,.18,.1);
  if(k<3.5)return vec3(.56,.21,1.);
  if(k<4.5)return vec3(1.,.49,.14);
  if(k<5.5)return vec3(.07,1.,.78);
  if(k<6.5)return vec3(1.,.09,.32);
  return vec3(.13,.33,1.);
}
vec2 atlasOffset(float k,vec2 size){
  return vec2(mod(k,size.x),size.y-1.-floor(k/size.x));
}
vec4 wallTexture(vec2 uv,float k,vec2 gradX,vec2 gradY){
  vec2 a = (atlasOffset(k,vec2(4.))+clamp(fract(uv),.004,.996))*.25;
  return textureGrad(facades,a,gradX*.25,gradY*.25);
}
// Two UV regions share a sampler. The foreground alpha marks clear glazing.
// A second image, with no glass or mullions, forms a recessed interior.
vec4 shopTexture(vec2 uv,float k,bool interior){
  vec2 coord=(atlasOffset(k,vec2(2.,8.))+clamp(uv,vec2(.002,.008),vec2(.998,.992)));
  vec2 region=interior?vec2(1./6.,1./18.):vec2(1./3.,1./9.);
  vec2 offset=interior?vec2(2./3.,4./9.):vec2(0.);
  return textureGrad(shops,offset+coord*region,dFdx(uv)*region,dFdy(uv)*region);
}
vec3 decal(vec2 uv,float k){
  vec2 a=vec2(2./3.,0.)+(atlasOffset(k,vec2(4.))+clamp(uv,.009,.991))*vec2(1./12.,1./9.);
  return texture2D(shops,a).rgb;
}
// Project a reflected ray onto glazing across the boulevard. The reflected
// skyline, sign troughs and shop floors move with the eye, not the building.
vec3 reflectedStreet(vec3 n,vec3 view,float theta,float sd){
  vec3 hit=world+reflect(-view,n)*(25./max(theta,.205));
  float u=dot(hit.xz,vec2(n.z,-n.x));
  float b=floor(u*.056);
  float t=hash(vec2(b,24.));
  vec2 uv=vec2(fract(u*.056),hit.y*.24);
  vec3 reflected;
  if(hit.y>4.2){
    vec2 a=vec2(uv.x,fract((hit.y-4.2)*.063));
    vec2 tex=atlasOffset(floor(t*7.95),vec2(4.));
    reflected=textureLod(facades,(tex+clamp(a,.015,.985))*.25,3.05+1.3*sd).rgb;
    // Colored strip lights in the window reflection.
    reflected+=accent(floor(t*7.99))*exp(-square((uv.x-.65)*15.))*.39*(1.-smoothstep(17.,28.,hit.y));
    reflected=mix(reflected,vec3(.115,.146,.278),smoothstep(34.+t*46.,42.+t*46.,hit.y));
  } else {
    vec2 tex=atlasOffset(floor(t*15.99),vec2(2.,8.));
    vec2 a=clamp(vec2(uv.x,abs(uv.y)),.034,.966);
    reflected=textureLod(shops,(tex+a)*vec2(1./3.,1./9.),3.85+sd).rgb*vec3(.92,1.,1.1);
    reflected*=.61+.39*smoothstep(-1.,1.8,hit.y);
  }
  return reflected*vec3(.87,.97,1.15);
}
vec3 wall(vec3 n,vec3 view,float d,float theta,vec3 tint){
  const float width[16]=float[16](9.,8.,12.,7.,10.,8.,8.,12.,5.,6.,10.,4.,4.,7.,5.,6.);
  float k=vData.x;
  float rows=k<5.||k==6.||k==7.||k==11.||k==15.?4.:5.;
  vec2 grid=vec2(width[int(k)],rows);
  vec2 dx=dFdx(st),dy=dFdy(st);
  vec2 cell=floor(st*grid);
  // Vary actual rooms, both horizontally and vertically. Remap in whole
  // panes so the structural grid and jambs stay aligned up the building.
  vec2 seed=floor(origin*7.12);
  float floorKey=hash(vec2(cell.y,origin.x+origin.y));
  float rowKey=hash(vec2(cell.y+seed.x,seed.y));
  float zone=floor((cell.x+floor(floorKey*5.))/3.);
  float group=hash(vec2(zone,cell.y)+seed);
  vec2 shift=vec2(floor(floorKey*grid.x)+floor(group*3.)*3.,floor(rowKey*grid.y));
  vec2 uv=st+shift/grid;
  vec4 sampleWall=wallTexture(uv,k,dx,dy);
  float glass=sat((1.-sampleWall.a)*1.55);
  vec3 pane=sampleWall.rgb;
  float on=hash(cell+seed);
  float l=peak(pane);
  float lit=smoothstep(.22,.82,l);
  float shade=.58+.28*floorKey+.24*group;
  // Different tenants shut down a full suite or leave isolated offices on.
  if(on<.1 || group<.135) shade*=.15;
  if(rowKey>.938) shade*=.26;
  vec3 c=pane*(.69+lit*(.43+shade*.53));
  c*=mix(1.,.25+shade*.91,glass);
  c*=mix(vec3(1.11,.97,.868),vec3(.86,.984,1.1),group);
  c*=mix(vec3(1.),mix(vec3(1.15,1.,.81),vec3(.82,1.,1.17),on),lit*.62);
  float vertical=sat(world.y*.015);
  float edge=1.-theta;
  float g=glass*(1.-smoothstep(59.,126.,d));
  if(g>.08) {
    // A modest virtual recess to interior lights. The bounds retain the solid
    // perimeter of each pane when looking steeply up a building.
    vec2 face=vec2(dot(view.xz,vec2(n.z,-n.x)),view.y);
    vec2 offset=face*(.012/max(theta,.25));
    vec2 room=uv*grid;
    vec2 shifted=(floor(room)+clamp(fract(room)-offset*grid,vec2(.085,.16),vec2(.915,.931)))/grid;
    vec3 rear=wallTexture(shifted,k,dx,dy).rgb;
    c=mix(c,rear*(.79+.63*shade)*(.92+.08*on),g*.46);
    vec3 other=reflectedStreet(n,view,theta,d*.01);
    c+=other*g*(.16+.36*edge*edge)*(1.-.64*lit);
    // Half-closed roller blinds break up lit window bands. Vary the drop
    // within a suite and resolve individual slats only when close enough.
    vec2 paneUV=fract(room);
    float drop=.32+.48*group+.13*on;
    float blind=smoothstep(drop,drop+.023,paneUV.y)*step(.59,floorKey);
    float slats=sin(119.*paneUV.y)*.081*(1.-smoothstep(.017,.061,fwidth(room.y)));
    vec3 shadeColor=vec3(.107,.119,.157)+pane*(.58+slats);
    c=mix(c,shadeColor,blind*g*.69);
    c+=vec3(.23,.198,.147)*g*step(.59,floorKey)*exp(-square((paneUV.y-drop)*81.));
  }
  c+=vec3(.125,.188,.31)*vertical*(.12+edge*edge*.49)*(.43+.57*glass);
  // Indirect light cast back onto the glass behind projecting signs.
  vec2 delta=vec2(abs(objectPos.x)-6.,world.y-11.);
  float local=exp(-dot(delta*vec2(.146,.012),delta));
  c+=tint*(.032+.117*local)*(1.-smoothstep(13.,37.,world.y));
  if(world.y<15. && d<86.)c+=streetLight(world).rgb*.19*(1.-smoothstep(4.,15.,world.y));
  c*=.72+.28*smoothstep(4.55,6.1,world.y);
  if(vData.w==12.){
    // Balcony soffits light the top of the recessed glass without washing
    // out unoccupied rooms. The upper terrace steps back from the balconies.
    float s=fract((objectPos.y-4.57)/3.54);
    float lamp=s*s*s*(1.-smoothstep(14.8,15.5,objectPos.y));
    c=c*1.27+vec3(.175,.103,.035)*lamp;
  }
  return c;
}
vec3 storefront(vec3 n,vec3 view,float d,float theta,vec3 tint){
  // Twelve more tenant signs fit above the store atlas, alongside a
  // continuous rolling shutter. Both share the usual physical shop trim.
  float fascia=mod(floor(vData.z/8.),16.)-1.;
  bool closed=vData.z>=128.;
  vec4 front;
  if(fascia==12. && vData.y==10.){
    // Only the suspended signage is printed. At distance the recessed
    // facade behind the modeled bays provides a compact fallback.
    front=shopTexture(st,6.,true);
    front.rgb+=streetLight(world).rgb*.13*(1.-smoothstep(.05,.41,st.y));
  }else if(fascia>=0. && st.y>.75){
    vec2 region=vec2(.25,1./36.);
    vec2 label=vec2(st.x,4.*st.y-3.);
    vec2 a=atlasOffset(fascia,vec2(3.,4.))+clamp(label,vec2(.004,.03),vec2(.996,.97));
    front=textureGrad(shops,vec2(0.,8./9.)+region*a,dFdx(label)*region,dFdy(label)*region);
    if(closed)front.rgb*=.61;
  }else if(closed && st.y<=.75){
    vec2 a=vec2(st.x,st.y*4./3.);
    vec2 region=vec2(.25,1./9.);
    front=textureGrad(shops,vec2(.75,8./9.)+region*clamp(a,.005,.995),dFdx(a)*region,dFdy(a)*region);
    front.rgb*=vec3(.93,.98,1.06)+tint*.23;
    front.rgb+=streetLight(world).rgb*.164;
  }else{
    front=shopTexture(st,vData.y,false);
    if(closed) front.rgb*=.68;
  }
  vec3 f=front.rgb;
  float near=1.-smoothstep(38.,94.,d);
  float glass=sat((1.-front.a)*1.61)*near;
  if(glass>.02 && surface==M_SHOP){
    vec2 tangent=vec2(dot(view.xz,vec2(n.z,-n.x)),view.y);
    // Cap grazing-angle travel at the jambs to avoid peeking into the next shop.
    float depth=(vData.y==3.||vData.y==15.)?1.26:.82;
    vec2 parallax=tangent*vec2(1./16.,1./4.2)*(depth/max(.46,theta));
    vec2 rearUV=clamp(st-parallax,vec2(.012,.058),vec2(.988,.713));
    vec3 back=shopTexture(rearUV,vData.y,true).rgb;
    float shade=.65+.35*smoothstep(.01,.07,min(rearUV.x,1.-rearUV.x));
    shade*=.71+.29*smoothstep(.055,.158,rearUV.y);
    vec3 other=reflectedStreet(n,view,theta,d*.012);
    float fresnel=.14+.45*square(1.-theta);
    vec3 window=back*shade*vec3(.93,.96,1.02)*(1.-.35*fresnel)+other*fresnel;
    f=mix(f,window,glass);
  }
  float light=smoothstep(.34,1.,peak(f));
  vec3 c=f*(.77+light*.47);
  c+=tint*.026;
  c*=.55+.45*smoothstep(.01,.18,st.y);
  if(surface==M_SHOP && st.y<.73){
    float depth=smoothstep(.58,.735,st.y);
    c*=1.-.31*depth;
    c+=streetLight(world).rgb*(.072+.12*glass);
  }
  return c;
}

void main(){
  if(blocksDriver(world))discard;
  vec3 n=normalize(normalW);
  vec3 view=normalize(cameraPosition-world);
  float d=distance(cameraPosition,world);
  float theta=sat(abs(dot(n,view)));
  vec3 tint=accent(mod(vData.z,8.));
  vec3 sky=vec3(.153,.198,.29);
  float light=.37+.5*max(0.,dot(n,normalize(vec3(.3,1.,.35))))+.1*abs(n.z);
  vec3 base=vec3(.17,.194,.293)*light;
  vec3 c=base;
  float mat=surface;
  float edge=1.-theta;
  if(vData.w==9.){
    vec2 uv=vec2(fract(st.x),st.y);
    vec2 texUV=vec2(2./3.,0.)+(vec2(3.,0.)+clamp(uv,.008,.992))*vec2(1./12.,1./9.);
    vec3 aggregate=textureGrad(shops,texUV,dFdx(st)*vec2(1./12.,1./9.),dFdy(st)*vec2(1./12.,1./9.)).rgb;
    float rim=min(uv.x,1.-uv.x);
    float joint=smoothstep(.002,.006,rim);
    float lip=smoothstep(.96,.995,uv.y);
    float segment=hash(floor(vec2(st.x,origin.x+origin.y)));
    c=aggregate*(.5+.26*segment+.28*light)*vec3(.7,.79,1.);
    c*=.47+.53*joint;
    c+=.073*exp(-square((rim-.007)*360.));
    c+=sky*.56*lip;
    c*=.46+.54*smoothstep(0.,.35,st.y);
    if(n.y>.9)c=vec3(.31,.35,.46);
  }
  else if(vData.w==10.){
    c=vec3(.18,.224,.289)*(.74+.33*n.y);
    c+=vec3(.09,.121,.19)*(edge*edge+.4);
    c*=.65+.35*smoothstep(.006,.011,min(fract(st.x),1.-fract(st.x)));
  }
  else if(mat==M_WALL) c=wall(n,view,d,theta,tint);
  else if(mat==M_SHOP||mat==M_SHOPHEADER) c=storefront(n,view,d,theta,tint);
  else if(mat==M_PARKINGBOARD) c=shopTexture(st,6.,true).rgb*1.49;
  else if(mat==M_HAZARD) {
    float phase=fract((objectPos.x+.63*objectPos.y)*3.94);
    float band=smoothstep(.18,.28,phase)*(1.-smoothstep(.66,.76,phase));
    c=mix(vec3(.045,.055,.074),vec3(.922,.587,.078),band)*(.57+light);
  }
  else if(mat==M_PARKINGLANE){
    vec3 r=reflect(-view,n);
    vec2 hit=objectPos.xz+r.xz*2.81/max(.14,r.y);
    float stripe=abs(fract((hit.y+.26)/1.65)-.5);
    float pool=exp(-square((abs(objectPos.x)-3.49)*.57));
    c=vec3(.105,.139,.208)*(.57+pool*.65);
    c+=vec3(.19,.29,.44)*pool*smoothstep(.374,.49,stripe);
    c+=.022*hash(floor(objectPos.xz*42.));
  }
  else if(mat==M_RIM) c=tint*1.24+vec3(.09,.12,.18);
  else if(mat==M_HARBORLABEL) {
    // The other two unused shop interiors each fit a pair of marquee signs.
    float id=floor(vData.z/8.);
    vec2 uv=vec2(st.x,(1.-mod(id,2.)+clamp(st.y,.026,.974))*.5);
    c=shopTexture(uv,id<2.?10.:14.,true).rgb*1.47;
  }
  else if(mat==M_CLADDING || mat==M_FREIGHT) {
    float stripe=st.x*(mat==M_FREIGHT?3.54:2.33);
    float rib=cos(stripe*6.283)*(1.-smoothstep(.13,.59,fwidth(stripe)));
    float wet=.24+.54*edge*edge+.32*sat(n.y);
    c=vec3(.183,.236,.308)*(.83+.5*light+.155*rib)+sky*wet*.44;
    float panel=abs(fract(st.x*.245)-.5);
    c*=.97-.28*smoothstep(.44,.495,panel);
    c*=.71+.29*smoothstep(.53,4.,world.y);
    c+=tint*.069*wet;
    if(mat==M_FREIGHT){
      vec3 paint=(objectPos.x<0. && objectPos.y<3.)||objectPos.z< -6.?
        vec3(.21,.43,.72):vec3(.84,.246,.114);
      c=paint*(.49+.36*light+.15*rib)+sky*wet*.43;
    }
    c*=.51+.49*smoothstep(.1,2.5,world.y);
  }
  else if(mat==M_DARK)c=base*.39;
  else if(mat==M_PANEL)c=base*.74;
  else if(mat==M_CEMENT)c=base*1.46;
  else if(mat==M_METAL) {
    vec3 r=reflect(-view,n);
    float line=exp(-square(13.*(r.y-.18)));
    c=base*(1.11+.46*smoothstep(-.15,.83,r.y))+sky*(edge*edge+.44*line);
    c+=tint*(.025+.07*line);
    if(d<60.){
      // Wet painted steel picks up a narrow highlight along the tube.
      float glint=pow(sat(dot(r,normalize(vec3(.6,.4,.7)))),28.);
      c+=vec3(.39,.51,.63)*glint;
      c*=.96+.06*hash(floor(world.xz*53.+world.y*47.));
    }
  }
  else if(mat==M_PAINTED)c=vec3(.73,.78,.94)*(.59+light*.58);
  else if(mat==M_AMBER)c=vec3(1.76,.61,.165)*(.93+light*.39);
  else if(mat==M_REBAR)c=vec3(1.37,.19,.055)*(.86+light*.48);
  else if(mat==M_LIGHT)c=vec3(1.5,1.8,2.25);
  else if(mat==M_HOT)c=vec3(2.33,.059,.20);
  else if(mat==M_GREEN)c=vec3(.09,2.18,1.08);
  else if(mat==M_FOLIAGE)c=vec3(.049,.137,.137)*light+tint*.09*light;
  else if(mat==M_SIGN){
    vec2 uv=st,sz=vec2(8.,2.);
    float k=vData.x;
    bool poster=k>=16.;
    if(poster){k-=16.;sz=vec2(2.,4.);}
    vec2 sampleUV=(atlasOffset(k,sz)+clamp(uv,.007,.993))/sz;
    sampleUV.x=sampleUV.x*.5+(poster?.5:0.);
    vec3 signColor=texture2D(signs,sampleUV).rgb;
    float l=peak(signColor);
    c=signColor*(.92+.44*l);
    vec2 ends=min(uv,1.-uv);
    float lip=poster?min(ends.x,ends.y):min(ends.x,ends.y*6.);
    float border=smoothstep(.005,.012,lip);
    float trough=smoothstep(.016,.06,lip);
    c*=.84+.16*trough;
    vec3 bezel=base*(1.6+.66*edge)+.11*tint;
    c=mix(bezel,c,border);
    if(d<75.){
      // Only resolve panel seams and LED bands at a useful spatial frequency.
      vec2 panelGrid=poster?vec2(5.,5.):vec2(1.,6.);
      vec2 tile=abs(fract(uv*panelGrid)-.5);
      float seam=smoothstep(.487,.499,max(tile.x,tile.y));
      float range=1.-smoothstep(20.,75.,d);
      c*=1.-.15*seam*range;
      c+=tint*edge*edge*.066;
      float sheen=exp(-square((uv.y+.22*uv.x-fract(.029*time+.03*origin.x)*1.7+.25)*12.));
      c+=sheen*.034*range;
    }
  }
  else if(mat==M_BARK)c=vec3(.114,.092,.103)*light;
  else if(mat==M_ROADSIGNA||mat==M_ROADSIGNB){
    vec2 uv=clamp(st,.001,.999);
    uv.x=(uv.x+(mat-M_ROADSIGNA))*.5;
    uv.y=(4.-vData.x+uv.y)*.2;
    vec3 sign=texture2D(roadSigns,uv).rgb;
    float lightBank=.82+.18*smoothstep(.16,.98,st.y);
    lightBank+=.14*smoothstep(.35,.99,cos((st.x-.5)*18.85))*smoothstep(.36,1.,st.y);
    c=sign*1.26*lightBank;
  }
  else if(mat==M_DECAL) {
    c=decal(st,vData.x);
    c*=vData.w==8.?.81:1.19;
    c+=vec3(.08,.11,.13)*edge*edge;
  }
  else if(mat==M_WARMLIGHT)c=vData.w==12.?vec3(1.77,1.263,.684):vec3(1.29,1.15,.98)+tint*.23;
  else if(mat==M_HOUSING) {
    c=base*1.12+tint*(vData.w==5.?.57:.074);
    c+=sky*(edge*.42+smoothstep(.23,.88,n.y));
  }
  else if(mat==M_LANTERN) {
    vec2 side=vec2(mod(objectPos.x,4.5)-2.25,objectPos.z-.931);
    vec2 uv=vec2(fract(atan(side.x,side.y)/3.14159+.5),(objectPos.y-1.78)/.73);
    c=decal(uv,vData.x)*(1.04+.14*theta);
    c*=.77+.23*smoothstep(.03,.3,min(uv.y,1.-uv.y));
  }
  else if(mat==M_BEACON)c=vec3(2.4,.029,.085)*(.28+.72*smoothstep(.63,.98,sin(time*3.2+origin.x)));
  else if(mat==M_TIMBER){
    float grain=sin((objectPos.y+objectPos.z)*137.+.47*sin(objectPos.x*3.2));
    c=vec3(.326,.188,.116)*(light+.18+.058*grain);
    c+=sky*.23*edge*edge;
  }
  else if(mat==M_POWDERCOAT){
    c=mix(base*1.8,tint*(.23+.53*light),vData.w==11.?.23:.92);
    c+=sky*(.31*edge*edge+.34*max(0.,n.y));
  }
  else if(mat==M_FABRIC){
    float fold=fract(objectPos.x*1.29);
    float seam=smoothstep(.433,.477,abs(fold-.5));
    vec3 canvas=mix(tint*.408+base*.48,vec3(.77,.637,.472),step(.723,fold));
    c=canvas*(.63+.41*light-.3*seam);
    c+=vec3(.11,.082,.056)*(1.-smoothstep(2.39,2.46,objectPos.y));
  }
  else if(mat==M_LATTICE){
    // Floodlight falls off between decks and catches the flanges facing the
    // projectors. This gives the lattice dark facets even inside a light pool.
    float y=objectPos.y;
    vec3 toLight=normalize(vec3(-objectPos.x*.36,-1.6,-objectPos.z*.36));
    float lit=sat(dot(n,toLight));
    float band=1.-smoothstep(.07,.21,abs(fract((y-2.)/9.7)-.5));
    float pool=exp(-square((y-5.4)*.108))+.53*exp(-square((y-27.)*.16));
    float lip=sat(n.y)*.93+edge*edge*.42;
    vec3 enamel=mix(vec3(.89,.235,.074),vec3(.85,.68,.53),band*step(35.,y));
    c=enamel*(.45+.92*lit+.32*lip+.26*pool);
    c+=vec3(1.,.475,.134)*pool*(.145+lit*.68);
    c+=vec3(.275,.355,.49)*pow(sat(dot(reflect(-view,n),toLight)),14.);
    float seam=abs(fract(y*.96)-.5);
    float close=1.-smoothstep(24.,74.,d);
    c*=1.-close*(.17*(1.-smoothstep(.005,.022,seam))+.046*hash(floor(objectPos.xz*31.+y*58.)));
    c+=vec3(.56,.293,.176)*close*pow(edge,4.);
    c*=.38+.62*smoothstep(1.17,2.61,y);
    c*=1.+.63*smoothstep(56.,170.,d);
  }
  else if(mat==M_PLINTH){
    vec3 aggregate=decal(vec2(fract(st.x*.49),sat(st.y*.81)),15.);
    c=aggregate*vec3(.75,.71,.76)*(.75+.64*light)+vec3(.26,.129,.031)*smoothstep(.1,1.4,world.y);
    // Damp lower course, formwork joints, bolt recesses and reflected
    // light along the concrete where it meets the base of the steelwork.
    vec2 hole=abs(fract(st*vec2(1.84,2.6)+vec2(.21,.54))-.5);
    float aa=min(.1,fwidth(st.x)+fwidth(st.y));
    float tie=1.-smoothstep(.029,.063+aa,length(hole));
    float joint=1.-smoothstep(.001,.007+aa,hole.x);
    float detail=1.-smoothstep(21.,41.,d);
    c*=1.-(.59*tie+.31*joint)*detail;
    c*=.58+.42*smoothstep(.113,.49,world.y);
    c+=vec3(.137,.111,.084)*exp(-13.*abs(objectPos.y-.949));
  }
  if(world.y<11. && d<116. && ((mat>=M_DARK&&mat<=M_PAINTED) || mat==M_HOUSING || mat==M_TIMBER || mat==M_POWDERCOAT || mat==M_FABRIC)){
    vec4 lamp=streetLight(world);
    float shine=mat==M_METAL?.33:.15;
    c+=lamp.rgb*shine*(1.-smoothstep(3.,11.,world.y))*(.7+.63*edge);
    c*=mix(lamp.a,1.,smoothstep(0.,.89,world.y));
  }
  if(world.y<4.2 && d<44.){
    // A grazing beam lights concrete. Glass returns a smaller specular
    // component, preserving lettering and interior details behind it.
    vec2 beam=atCar(world);
    float surfaceResponse=mat==M_SHOP?.65:.55+.43*smoothstep(.07,.59,peak(c));
    float closeCut=mix(.68,1.,smoothstep(3.,20.,-beam.y));
    float exposure=1./(1.+1.27*peak(c));
    c+=vec3(.475,.57,.726)*headlights(beam)*surfaceResponse*closeCut*exposure*(1.-smoothstep(.9,2.32,world.y));
  }
  if(vData.w==14.){
    float depth=max(0.,-objectPos.z);
    float ceiling=exp(-square((objectPos.y-2.89)*1.92));
    c*=1.-.72*smoothstep(1.32,5.16,depth);
    c+=vec3(.081,.117,.159)*ceiling;
  }
  gl_FragColor=vec4(fogged(c,world),1.);
}
`

function roadSignTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  const destinations = [
    [
      ['湾 岸　・　新 星', 'Bayshore    Shinsei', 'C1'],
      ['中 央　・　東 港', 'Central    Higashi Port', '28'],
    ],
    [
      ['北 港　・　湾 岸', 'North Harbor    Bayshore', 'C1'],
      ['東 港', 'Higashi Port', '28'],
    ],
    [
      ['東 港　・　湾 岸', 'Higashi Port    Bayshore', '28'],
      ['南 埠 頭', 'Minami Pier', '16'],
    ],
    [
      ['南 埠 頭', 'Minami Pier', '16'],
      ['西 地 区', 'West End', '17'],
    ],
    [
      ['西 地 区', 'West End', '17'],
      ['北 港　・　湾 岸', 'North Harbor    Bayshore', 'C1'],
    ],
  ]
  canvas.height = 338 * destinations.length
  const ctx = canvas.getContext('2d')!
  destinations.forEach((row, y) => {
    row.forEach(([jp, en, route], i) => {
      ctx.save()
      ctx.translate(1024 * i, 338 * y)
      ctx.fillStyle = i ? '#114497' : '#057264'
      ctx.fillRect(0, 0, 1024, 338)
      ctx.lineWidth = 6
      ctx.strokeStyle = '#d4ecff'
      ctx.beginPath()
      ctx.roundRect(12, 12, 1000, 314, 20)
      ctx.stroke()
      ctx.fillStyle = '#e4f8ff'
      ctx.font = '700 74px "Hiragino Sans",sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(jp, 560, 125, 660)
      ctx.font = '600 57px "Barlow", sans-serif'
      ctx.fillText(en, 564, 212, 670)
      ctx.beginPath()
      ctx.roundRect(53, 60, 144, 108, 53)
      ctx.stroke()
      ctx.font = '700 62px "Barlow",sans-serif'
      ctx.fillText(route, 125, 137)
      ctx.save()
      ctx.translate(i ? 927 : 120, 253)
      ctx.rotate(i ? Math.PI * 0.5 : 0)
      ctx.beginPath()
      ctx.moveTo(0, -57)
      ctx.lineTo(54, 1)
      ctx.lineTo(15, -5)
      ctx.lineTo(15, 47)
      ctx.lineTo(-15, 47)
      ctx.lineTo(-15, -5)
      ctx.lineTo(-54, 1)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
      ctx.restore()
    })
  })
  const t = new T.CanvasTexture(canvas)
  t.anisotropy = 4
  return t
}
export function cityMaterial(facades: T.Texture, shops: T.Texture, signs: T.Texture) {
  return new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    defines: materialDefines,
    uniforms: {
      ...shared,
      facades: { value: facades },
      shops: { value: shops },
      signs: { value: signs },
      roadSigns: { value: roadSignTexture() },
    },
  })
}
