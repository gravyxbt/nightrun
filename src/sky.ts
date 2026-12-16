import * as T from 'three'
import { texture, uTime } from './assets.ts'

/**
 * A full azimuth, equal-area sky. The atmosphere, cloud scattering, ridges
 * and lights across the channel are baked together in tools/build_sky.py.
 * Only the slow cloud drift and high-resolution moon are evaluated at runtime.
 */
export async function sky() {
  const [panorama, surface] = await Promise.all([texture('sky'), texture('moon')])
  panorama.wrapS = T.RepeatWrapping
  panorama.anisotropy = 1
  surface.anisotropy = 1
  const mat = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { time: uTime, panorama: { value: panorama }, surface: { value: surface } },
    vertexShader: `
      varying vec3 ray;
      void main(){
        ray=position;
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=clip.xyww;
      }`,
    fragmentShader: `
      uniform float time;
      uniform sampler2D panorama, surface;
      varying vec3 ray;
      void main(){
        vec3 r=normalize(ray);
        float az=atan(r.x,-r.z);
        vec2 uv=vec2(az*.1591549431+.5,(r.y+.029)/1.029);
        uv.x+=.0021*sin(time*.012)*smoothstep(.153,.54,r.y);
        // Fold derivatives as well as the longitude at the panorama seam.
        vec2 dx=dFdx(uv),dy=dFdy(uv);
        dx.x-=round(dx.x); dy.x-=round(dy.x);
        vec3 c=textureGrad(panorama,uv,dx*.8,dy*.8).rgb;
        vec3 lunar=normalize(vec3(-.021,.282,-.959));
        vec3 east=normalize(cross(lunar,vec3(0.,1.,0.)));
        vec3 up=cross(east,lunar);
        const float radius=.026;
        float d=length(r-lunar);
        float aa=max(.00112,fwidth(d)*.97);
        if(d<.33){
          // A narrow aureole in a broader scattering halo. Irregular wisps
          // cross the disc at the same speed as the surrounding air.
          vec2 veil=vec2(.245+(uv.x-.5)*.42+time*.00010,.293+(r.y-lunar.y)*1.2+(r.x-lunar.x)*.146);
          vec3 field=textureLod(panorama,veil,.98).rgb;
          float cirrus=smoothstep(.068,.212,field.r-field.g+.074)*
                       (1.-smoothstep(.047,.147,d));
          float rim=exp(-max(0.,d-radius)*116.);
          c+=vec3(.151,.213,.302)*exp(-d*14.6)+vec3(.218,.24,.27)*exp(-d*39.);
          c+=vec3(.096,.108,.124)*rim+vec3(.062,.071,.092)*cirrus;
          if(d<radius+aa){
            vec2 q=.5+.5*vec2(dot(r,east),dot(r,up))/radius;
            float light=textureLod(surface,q,clamp(log2(aa*7400.),0.,6.)).r;
            vec3 moon=vec3(.943,.926,.91)*light+vec3(.045,.054,.072);
            float limb=smoothstep(.7,1.,d/radius)*(.43+.24*(1.-light));
            float transmission=(1.-limb)*(.962-.177*cirrus);
            c=mix(c,moon,transmission*(1.-smoothstep(radius-aa,radius+aa,d)));
          }
        }
        gl_FragColor=vec4(c,1.);
      }`,
  })
  const mesh = new T.Mesh(new T.SphereGeometry(10, 28, 16), mat)
  mesh.frustumCulled = false
  // With depth writes disabled, drawing last avoids shading sky hidden by the city.
  mesh.renderOrder = 90
  return mesh
}
