import * as T from 'three'
import { streetLightField } from './streetLight.ts'
import { model, texture, uDriver, uMotion, uTime, uStreetLight } from './assets.ts'
import { TrafficArt } from './trafficArt.ts'
import { RivalArt } from './rivals.ts'
import { Promenade } from './promenade.ts'
import { Trees } from './trees.ts'
import { createBay } from './bay.ts'
import { City, type RoadUser } from './city.ts'
import { Parking } from './parking.ts'
import { Ground } from './ground.ts'
import { sky } from './sky.ts'
import { Coupe } from './vehicle.ts'
import { Halos, Guidance } from './effects.ts'
import { Drizzle } from './drizzle.ts'
import { Trails } from './trails.ts'
import type { Race } from './races.ts'
import { Finish } from './post.ts'
import type { Car } from './physics.ts'
import { angleDiff, clamp, distance, point } from './world.ts'

export const graphicsModes = ['Auto', 'Ultra', 'Fast'] as const
export type GraphicsMode = (typeof graphicsModes)[number]

export class GameView {
  renderer: T.WebGLRenderer
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(56, 1, 0.105, 3000)
  reflectionCamera = new T.PerspectiveCamera()
  cube = new T.WebGLCubeRenderTarget(256, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter })
  probe = new T.CubeCamera(0.26, 1800, this.cube)
  mirror = new T.WebGLRenderTarget(2, 2, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter })
  fx: Finish
  city!: City
  trafficArt!: TrafficArt
  promenade!: Promenade
  trees!: Trees
  ground!: Ground
  parking!: Parking
  player!: Coupe
  halos = new Halos()
  course = new Guidance()
  trails = new Trails()
  drizzle = new Drizzle()
  garage = false
  rivals: RivalArt[] = []
  camYaw = 0
  orbit = 0
  mode = 0
  rear = false
  shake = 0
  field = 56
  step = 0
  preset: GraphicsMode = 'Auto'
  quality = 1
  lastProbe = point(Infinity, Infinity)
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.renderer.info.autoReset = false
    this.fx = new Finish(this.renderer)
    this.resize()
  }
  async init(progress: (fraction: number) => void = () => {}) {
    // Fetch the entire scene in parallel. The final quarter of the loading
    // bar covers world assembly, shader compilation and the first frame.
    let complete = 0,
      total = 0
    function asset<A>(promise: Promise<A>) {
      total++
      return promise.then((value) => {
        progress(0.04 + 0.7 * (++complete / total))
        return value
      })
    }
    const [
      kit,
      gantry,
      modelCar,
      facades,
      shops,
      signs,
      asphalt,
      backdrop,
      relief,
      trafficKit,
      lowCar,
      canopy,
      rivalKit,
      promenadeKit,
    ] = await Promise.all([
      asset(model('city')),
      asset(model('gantry')),
      asset(model('coupe')),
      asset(texture('facades')),
      asset(texture('shops')),
      asset(texture('signs')),
      asset(texture('asphalt')),
      asset(sky()),
      asset(texture('relief')),
      asset(model('traffic')),
      asset(model('coupe-low')),
      asset(Trees.load()),
      asset(model('rivals')),
      asset(model('promenade')),
      asset(createBay(this.scene)),
    ])
    this.scene.add(backdrop)
    this.city = new City(this.scene, kit, gantry, facades, shops, signs)
    this.trafficArt = new TrafficArt(this.scene, trafficKit)
    this.parking = new Parking(this.city)
    uStreetLight.value = streetLightField(this.city, this.parking)
    // The camera and its road reflection see these nearby figures. Keep
    // them out of the rotating, low-resolution paint reflection probe.
    this.camera.layers.enable(1)
    this.promenade = new Promenade(this.scene, this.city, promenadeKit)
    this.trees = new Trees(this.scene, this.city.list.Tree.data, ...canopy)
    this.city.list.Tree.data = []
    this.ground = new Ground(this.scene, asphalt, relief, this.mirror.texture, this.parking.rows)
    this.player = new Coupe(modelCar, this.cube.texture, lowCar)
    this.scene.add(this.player.root, this.halos.mesh, this.course.group, this.trails.group, this.drizzle.mesh)
    for (let i = 0; i < 2; i++) {
      const rival = new RivalArt(rivalKit, this.cube.texture, i)
      this.rivals.push(rival)
      this.scene.add(rival.root)
    }
    this.renderer.setRenderTarget(this.fx.target)
    progress(0.84)
    await this.renderer.compileAsync(this.scene, this.camera)
    progress(0.96)
    this.renderer.setRenderTarget(null)
  }
  graphics(mode: GraphicsMode) {
    this.preset = mode
    this.quality = 1
    this.resize()
  }
  resize() {
    const high = this.preset === 'Ultra',
      fast = this.preset === 'Fast'
    const pixels = high ? 3686400 : fast ? 983040 : 1835008
    const densityLimit = high ? 2 : fast ? 1.25 : 1.65
    const w0 = Math.max(1, innerWidth),
      h0 = Math.max(1, innerHeight)
    const dpr = Math.min(devicePixelRatio, densityLimit, Math.sqrt(pixels / (w0 * h0)))
    const outputW = Math.max(2, Math.floor(w0 * dpr)),
      outputH = Math.max(2, Math.floor(h0 * dpr))
    // Keep the swapchain at the display resolution while Auto adjusts the
    // scene. Resizing the browser's composited canvas can stall Metal.
    const canvas = this.renderer.domElement
    if (canvas.width !== outputW || canvas.height !== outputH) this.renderer.setSize(outputW, outputH, false)
    const w = Math.max(2, Math.floor(w0 * dpr * this.quality)),
      h = Math.max(2, Math.floor(h0 * dpr * this.quality))
    // Changing the sample count recompiles the entire graphics pipeline on
    // some Metal backends. Only change it on an explicit preset switch.
    const samples = fast ? 0 : 4
    if (this.fx.target.samples !== samples) this.fx.target.dispose()
    this.fx.target.samples = samples
    this.fx.resize(w, h)
    const mirrorScale = high ? 0.69 : fast ? 0.38 : this.quality < 0.9 ? 0.44 : 0.52
    this.mirror.setSize(Math.max(1, Math.floor(w * mirrorScale)), Math.max(1, Math.floor(h * mirrorScale)))
    this.camera.aspect = w0 / h0
    this.camera.updateProjectionMatrix()
  }
  private position(car: Car, dt: number) {
    const cam = this.camera,
      speed = car.speed
    const slip =
      car.forwardSpeed > 6 ? clamp(angleDiff(Math.atan2(car.vx, -car.vz), car.yaw), -0.92, 0.92) : 0
    const target = car.yaw + slip * 0.38
    this.camYaw += angleDiff(target, this.camYaw) * (1 - Math.exp(-dt * (6.17 + speed * 0.044)))
    const yaw = this.camYaw + this.orbit + (this.rear ? Math.PI : 0)
    const x = Math.sin(yaw),
      z = -Math.cos(yaw)
    const hood = this.mode === 2 && !this.rear
    const far = this.mode === 1
    const desired = (hood ? 68 : far ? 59 : 55) + Math.min(10, speed * 0.163) + (car.boosting ? 7 : 0)
    this.field += (desired - this.field) * (1 - Math.exp(-dt * 4.6))
    cam.fov = this.field
    if (cam.view?.enabled) cam.clearViewOffset()
    const portrait = clamp((1.34 - cam.aspect) * 1.19)
    // Leave room to see the next lane beside the car on a tall phone.
    const narrow = clamp((0.79 - cam.aspect) / 0.34)
    const back = (far ? 8.32 : 6.38) + 1.74 * portrait + 1.28 * narrow
    const elevation = (far ? 3.27 : 2.06) + 0.19 * portrait + 0.38 * narrow
    if (this.garage) {
      const az = car.yaw - 0.785 + this.orbit
      const dx = Math.sin(az),
        dz = -Math.cos(az)
      // Match the garage CSS layout, including tall tablets. Fit the horizontal
      // bounding circle across a full turn and shift the optical centre, so
      // turning the car won't clip the nose or drift into the paint controls.
      const wide = innerWidth > 790 && cam.aspect > 1.4
      cam.fov = wide ? 49 : 55
      const room = wide ? 0.616 : 0.897
      const slope = Math.tan((cam.fov * Math.PI) / 360) * cam.aspect * room
      const radius = Math.max(wide ? 5.42 : 6.12, 2.535 * Math.hypot(1, 1 / slope))
      cam.position.set(car.x - radius * dx, 1.57, car.z - radius * dz)
      cam.lookAt(car.x, 0.78, car.z)
      const left = wide ? -0.143 * innerWidth : 0
      const top = wide ? -0.01 : innerHeight < 550 ? 0.081 : 0.051
      cam.setViewOffset(innerWidth, innerHeight, left, top * innerHeight, innerWidth, innerHeight)
    } else if (hood) {
      this.camYaw = car.yaw
      cam.position.set(car.x + x * 0.62, 1.37, car.z + z * 0.62)
      cam.lookAt(car.x + x * 24, 1.04, car.z + z * 24)
    } else {
      cam.position.set(car.x - back * x, elevation + Math.random() * this.shake, car.z - back * z)
      cam.lookAt(car.x + x * 6.1, 0.91 + (far ? -0.67 : 0), car.z + z * 6.1)
    }
    cam.rotateZ(clamp(-car.yawRate * 0.011, -0.023, 0.023) + (Math.random() - 0.5) * this.shake * 0.08)
    this.shake *= Math.exp(-dt * 8.1)
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
  }
  render(car: Car, traffic: RoadUser[], dt: number, race: Race | null = null) {
    uTime.value += dt
    uDriver.value.set(car.x, car.z, Math.sin(car.yaw), Math.cos(car.yaw))
    uMotion.value.set(+car.braking, +car.boosting, car.speed, +(car.gear === -1))
    this.position(car, dt)
    const renderer = this.renderer
    renderer.info.reset()
    const fast = this.preset === 'Fast' || this.quality < 0.79
    const viewRange = fast ? 0.82 : this.quality < 0.9 ? 0.925 : 1
    this.city.select(car, this.camera, viewRange)
    this.promenade.select(car, this.camera, viewRange)
    this.trees.select(car, viewRange, this.city.cone)
    this.trafficArt.setTraffic(this.parking.nearby(car, traffic))
    const moving = race ? race.rivals : traffic
    this.ground.update(car, moving)
    this.halos.update(car, this.city.lights, traffic)
    this.course.update(race)
    this.trails.update(car, dt, moving)
    this.drizzle.update(car.vx, car.vz, this.fx.target.height, fast)
    for (const opponent of this.rivals) opponent.root.visible = false
    this.drizzle.mesh.visible = this.trails.group.visible = false
    this.player.showroom = this.garage
    this.player.pose(car, dt)
    this.player.root.visible = this.ground.group.visible = false
    const cam = this.camera
    const probePeriod = car.speed < 0.33 ? 9 : fast ? 4 : this.quality < 0.95 ? 3 : 2
    // Never sample the cubemap while rendering into one of its faces.
    this.trafficArt.reflections(null)
    if (distance(this.lastProbe, car) > 80) {
      this.city.forProbe(true)
      this.trees.forProbe(true)
      this.probe.position.set(car.x, 1.13, car.z)
      this.probe.update(renderer, this.scene)
      this.lastProbe = point(car.x, car.z)
    } else if (this.step % probePeriod === 0) {
      this.city.forProbe(true)
      this.trees.forProbe(true)
      this.probe.position.set(car.x, 1.13, car.z)
      this.probe.updateMatrixWorld()
      const face = (this.step / probePeriod) % 6
      renderer.setRenderTarget(this.cube, face)
      renderer.render(this.scene, this.probe.children[face] as T.Camera)
      this.lastProbe = point(car.x, car.z)
    }
    this.city.forProbe(false)
    this.trees.forProbe(false)
    this.trafficArt.reflections(this.cube.texture)
    if (race)
      for (const [i, state] of race.rivals.entries()) {
        const opponent = this.rivals[i]
        opponent.root.visible = distance(car, state) < 200
        opponent.setLowDetail(true)
        opponent.pose(state.x, state.z, state.yaw, state.speed, dt)
      }
    const mirror = this.reflectionCamera
    mirror.copy(cam)
    mirror.position.y *= -1
    const dir = cam.getWorldDirection(new T.Vector3())
    dir.y *= -1
    mirror.lookAt(mirror.position.clone().add(dir))
    mirror.updateMatrixWorld()
    this.ground.vp.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse)
    // Include the coupe in the puddles, but never in its own cubemap.
    this.player.root.visible = true
    this.player.setLowDetail(true)
    renderer.setRenderTarget(this.mirror)
    renderer.render(this.scene, mirror)
    this.player.setLowDetail(false)
    if (race) {
      for (const [i, state] of race.rivals.entries())
        this.rivals[i].setLowDetail(distance(car, state) > (fast ? 24 : 45))
    }
    this.drizzle.mesh.visible = !this.garage
    this.ground.group.visible = this.trails.group.visible = true
    renderer.setRenderTarget(this.fx.target)
    renderer.render(this.scene, cam)
    this.fx.show(renderer, cam, dt)
    this.step++
  }
}
