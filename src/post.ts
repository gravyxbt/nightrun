import * as T from 'three'
import { shared } from './assets.ts'

const vs = `
varying vec2 tex;
void main(){tex=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}
`

// Resolve the high-intensity highlights at half size. The unused alpha channel
// carries short-range ambient occlusion into the final pass. Opposite samples
// cancel on sloping surfaces without an extra normal render target.
const extract = `
varying vec2 tex;
uniform vec2 px;
uniform vec2 clipRange;
uniform sampler2D base,depthMap;
uniform float occlusion;
float depthAt(vec2 uv) {
  float z=texture2D(depthMap,uv).r;
  return clipRange.x/(1.-z+clipRange.y*z);
}
float valley(float z,vec2 offset,float reach){
  vec2 range=z-vec2(depthAt(tex+offset),depthAt(tex-offset));
  vec2 delta=range/(reach+.012);
  vec2 angles=delta*inversesqrt(vec2(1.)+delta*delta);
  float mask=1.-smoothstep(1.,3.,max(abs(range.x),abs(range.y)));
  return max(0.,angles.x+angles.y-.13)*mask;
}
void main(){
  vec3 c=clamp(texture2D(base,tex).rgb,0.,4.);
  float l=max(max(c.r,c.g),c.b);
  float ao=0.;
  float z=depthAt(tex);
  if(z<55.&&occlusion>.5){
    float span=min(.026,.324/z);
    vec2 o=vec2(span*px.x/px.y,span);
    float reach=z*span;
    ao+=valley(z,o*vec2(1.,0.),reach);
    ao+=valley(z,o*vec2(0.,1.),reach);
    ao+=valley(z,o*vec2(.315,.315),.445*reach);
    ao+=valley(z,o*vec2(-.315,.315),.445*reach);
    ao=min(.35,ao*.106)*(1.-smoothstep(19.,55.,z));
  }
  gl_FragColor=vec4(c*smoothstep(.65,1.18,l),ao);
}
`

const grade = `
varying vec2 tex;
uniform vec2 px;
uniform vec4 motion,driver;
uniform mat4 previousFromClip,worldFromClip;
uniform float shutter,lightweight;
uniform sampler2D source,bloom,depthMap;
float lum(vec3 c){return dot(c,vec3(.272,.627,.101));}
vec3 blur(float lod){
  vec2 o=px*exp2(lod)*1.29;
  // Coarser, prefiltered mip levels need fewer taps when the device is
  // already scaling down. The highlight threshold and color stay the same.
  if(lightweight>.5){
    if(lod>4.)return textureLod(bloom,tex,lod+.56).rgb;
    o.y*=.26;
    return .5*(textureLod(bloom,tex+o,lod+.49).rgb+textureLod(bloom,tex-o,lod+.49).rgb);
  }
  return .25*(textureLod(bloom,tex+o,lod).rgb+textureLod(bloom,tex-o,lod).rgb+
              textureLod(bloom,tex+vec2(o.x,-o.y),lod).rgb+textureLod(bloom,tex+vec2(-o.x,o.y),lod).rgb);
}
vec4 motionSample(vec2 uv){
  vec4 sampleColor=texture2D(source,uv);
  // The coupe writes zero coverage into the otherwise unused alpha channel.
  // Discard those taps before averaging a moving pixel at the silhouette.
  float weight=smoothstep(.21,.928,sampleColor.a);
  return vec4(sampleColor.rgb*weight,weight);
}
vec3 velocityBlur(vec3 c,vec2 radial,float coverage){
  if(shutter<=.001||coverage<.024)return c;
  float z=texture2D(depthMap,tex).r;
  vec4 screen=vec4(tex*2.-1.,z*2.-1.,1.);
  vec4 old=previousFromClip*screen;
  vec4 world=worldFromClip*screen;
  vec3 pos=world.xyz/world.w;
  vec2 delta=pos.xz-driver.xy;
  // The chase camera and the coupe move together. Keep the paint and the
  // instruments sharp even while the road is rushing under the lens.
  vec2 local=abs(vec2(dot(delta,driver.wz),dot(delta,vec2(-driver.z,driver.w))));
  if(pos.y>.04&&pos.y<1.62&&local.x<1.12&&local.y<2.54)return c;
  vec2 motionVector=old.xy/max(.01,old.w)*.5+.5-tex;
  vec2 velocity=motionVector*shutter;
  float edges=smoothstep(.17,.66,length(radial));
  velocity+=radial*(.020*edges*motion.y);
  float radius=length(velocity/px);
  if(radius<.65)return c;
  velocity*=min(1.,(lightweight>.5?21.:33.)/radius);
  // Stratified samples remove repeated copies of point lights and drops
  // without adding passes. Keep the pattern stable when the camera stops.
  float offset=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
  vec4 sum=vec4(c,1.);
  if(lightweight>.5) {
    for(int i=1;i<5;i++){
      sum+=motionSample(tex+velocity*((float(i)+offset)*.25));
    }
  } else if(radius>13.) {
    // A longer exposure needs more distinct sample positions. Vary the
    // offset per stratum to avoid repeated, equally spaced sign outlines.
    for(int i=1;i<=12;i++){
      float t=float(i);
      float jitter=fract(offset+t*.618034)-.5;
      sum+=motionSample(tex+velocity*((t+jitter)/12.));
    }
  } else {
    for(int i=1;i<=7;i++){
      sum+=motionSample(tex+velocity*((float(i)+offset)/7.));
    }
  }
  float background=smoothstep(.31,.976,coverage);
  return mix(c,sum.rgb/sum.a,background*smoothstep(.42,3.8,radius)*(.85+.15*edges));
}
void main(){
  vec4 center=texture2D(source,tex);
  vec3 color=center.rgb;
  vec3 a=texture2D(source,tex+vec2(-.83,.83)*px).rgb;
  vec3 b=texture2D(source,tex+vec2(.83,.83)*px).rgb;
  vec3 c=texture2D(source,tex+vec2(-.83,-.83)*px).rgb;
  vec3 d=texture2D(source,tex+vec2(.83,-.83)*px).rgb;
  vec3 avg=(a+b+c+d)*.25;
  vec3 detail=color-avg;
  float edge=abs(lum(detail));
  color+=clamp(detail,-.048,.048)*.38;
  color=mix(color,avg,smoothstep(.095,.49,edge)*.31);
  vec2 radial=tex-vec2(.5,.55);
  color=velocityBlur(color,radial,center.a);
  vec4 nearGlow=textureLod(bloom,tex,.4);
  color*=1.-nearGlow.a*.56-textureLod(bloom,tex,1.4).a*.44;
  // Wide diffusion and a narrow horizontal response on the brightest lights.
  vec3 small=blur(1.33);
  vec3 large=blur(3.29);
  vec3 air=blur(5.);
  vec3 rays=.5*(textureLod(bloom,tex+vec2(13.*px.x,0.),1.99).rgb+
                 textureLod(bloom,tex-vec2(13.*px.x,0.),1.99).rgb);
  color+=nearGlow.rgb*.068+small*.125+large*.169+air*.207;
  color+=rays*vec3(.043,.061,.092);
  // The material shaders operate in display-referred values. Give light pools
  // extra separation, keep the navy toe, and smoothly roll off emissive peaks.
  float l=lum(color);
  color=mix(vec3(l),color,1.047-.047*smoothstep(.55,1.,l));
  float mid=smoothstep(.06,.63,l);
  color=max(vec3(0.),color*(1.03+.058*mid)-vec3(.018,.014,.021));
  color+=vec3(0.,.006,.018)*(1.-smoothstep(.05,.34,l));
  vec3 excess=max(vec3(0.),color-.73);
  color=min(vec3(.73),color)+excess/(1.+excess*3.43);
  color*=1.025-.465*dot(radial,radial);
  float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  gl_FragColor=vec4(color+(grain-.5)*.009,1.);
}
`

export class Finish {
  target: T.WebGLRenderTarget
  glow: T.WebGLRenderTarget
  plane: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  extract: T.ShaderMaterial
  grade: T.ShaderMaterial
  res = new T.Vector2()
  previous = new T.Matrix4()
  fromClip = new T.Matrix4()
  worldFromClip = new T.Matrix4()
  lastPosition = new T.Vector3(Infinity, Infinity, Infinity)
  lastRotation = new T.Quaternion()

  constructor(renderer: T.WebGLRenderer) {
    const hdr = renderer.extensions.has('EXT_color_buffer_float')
    const type = hdr ? T.HalfFloatType : T.UnsignedByteType
    const depthTexture = new T.DepthTexture(2, 2, T.UnsignedIntType)
    this.target = new T.WebGLRenderTarget(2, 2, { type, samples: 4, depthTexture })
    this.glow = new T.WebGLRenderTarget(2, 2, {
      depthBuffer: false,
      type,
      minFilter: T.LinearMipmapLinearFilter,
      generateMipmaps: true,
    })
    const common = {
      depthMap: { value: depthTexture },
      px: { value: this.res },
    }
    this.extract = new T.ShaderMaterial({
      vertexShader: vs,
      uniforms: {
        ...common,
        base: { value: this.target.texture },
        clipRange: { value: new T.Vector2() },
        occlusion: { value: 1 },
      },
      fragmentShader: extract,
    })
    this.grade = new T.ShaderMaterial({
      vertexShader: vs,
      uniforms: {
        ...shared,
        ...common,
        source: { value: this.target.texture },
        bloom: { value: this.glow.texture },
        previousFromClip: { value: this.fromClip },
        worldFromClip: { value: this.worldFromClip },
        shutter: { value: 0 },
        lightweight: { value: 0 },
      },
      fragmentShader: grade,
    })
    this.plane = new T.Mesh(new T.PlaneGeometry(2, 2), this.extract)
    this.plane.frustumCulled = false
  }
  resize(w: number, h: number) {
    this.target.setSize(w, h)
    this.res.set(1 / w, 1 / h)
    this.glow.setSize(Math.floor(w * 0.5), Math.floor(h * 0.5))
  }
  show(renderer: T.WebGLRenderer, lens: T.PerspectiveCamera, dt: number) {
    this.worldFromClip.multiplyMatrices(lens.matrixWorld, lens.projectionMatrixInverse)
    this.fromClip.multiplyMatrices(this.previous, this.worldFromClip)
    this.previous.multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse)
    const distance = lens.position.distanceTo(this.lastPosition)
    const cut = !dt || distance > 4 || this.lastRotation.angleTo(lens.quaternion) > 0.24
    const speed = shared.motion.value.z
    // Side pans see much more lateral scene velocity than the chase view.
    // Increase exposure for passing storefronts while tracking the body.
    const m = lens.matrixWorld.elements
    const pan = Math.abs(m[8] * shared.driver.value.w + m[10] * shared.driver.value.z)
    this.grade.uniforms.shutter.value = cut
      ? 0
      : ((0.5 + shared.motion.value.y * 0.162 + (0.404 + 0.28 * Math.min(1, speed / 66)) * pan * pan) *
          Math.min(1, Math.max(0, (speed - 8) / 15))) /
        Math.max(0.45, dt * 60)
    this.lastPosition.copy(lens.position)
    this.lastRotation.copy(lens.quaternion)
    this.extract.uniforms.clipRange.value.set(lens.near, lens.near / lens.far)
    const scale = this.target.width / renderer.domElement.width
    this.extract.uniforms.occlusion.value = this.target.samples > 0 && scale > 0.78 ? 1 : 0
    this.grade.uniforms.lightweight.value = this.target.samples === 0 || scale < 0.945 ? 1 : 0
    this.plane.material = this.extract
    renderer.setRenderTarget(this.glow)
    renderer.render(this.plane, this.camera)
    this.plane.material = this.grade
    renderer.setRenderTarget(null)
    renderer.render(this.plane, this.camera)
  }
}
