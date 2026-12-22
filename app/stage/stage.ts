// The 3D table: one plate per guest, one puffer and one spoon of Apfelmus per puffer eaten.
// It only draws when something moves, so a TV that shows it all evening stays cool.
import {
  BufferGeometry, Color, DirectionalLight, Euler, HemisphereLight, InstancedMesh, Material, Matrix4,
  Mesh, MeshPhysicalMaterial, NeutralToneMapping, Object3D, PMREMGenerator, PerspectiveCamera,
  PlaneGeometry, Quaternion, Scene, ShadowMaterial, Vector3, WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import {
  MASH_HEIGHT, PLATE_RADIUS, PLATE_TOP, PUFFER_HEIGHT,
  createMash, createPlate, createPuffer, createRandom,
} from './food'
import { CAMERA_ANGLE, LABEL_DEPTH, LAYER, layOutTable, stackHeight } from './layout'

export interface StageGuest {
  id: string
  /** One id per puffer, the oldest first. */
  puffers: string[]
}

/** Where a guest's name goes, in pixels: the middle of the space in front of the plate. */
export interface LabelSpot {
  id: string
  x: number
  y: number
  /** Pixels per unit, for the size of the text. */
  scale: number
}

const PUFFER_SHAPES = 6
const MASH_SHAPES = 4
const FALL_TIME = 520
const SPOON_TIME = 380
const MOVE_TIME = 900
const FALL_HEIGHT = 5
const MARGIN = 0.03

interface Layer {
  id: string
  shape: number
  mashShape: number
  puffer: Matrix4
  mash: Matrix4
  tint: Color
  /** When the puffer started to fall, or -Infinity if it was there from the beginning. */
  since: number
}

interface Plate {
  id: string
  layers: Layer[]
  from: Vector3
  to: Vector3
  movedAt: number
}

interface View {
  target: Vector3
  distance: number
}

const easeInOut = (t: number) => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
const progress = (now: number, since: number, duration: number) =>
  duration <= 0 ? 1 : Math.min(1, Math.max(0, (now - since) / duration))
const overshoot = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2

function hash(text: string): number {
  let value = 2166136261
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619)
  return value >>> 0
}

/** Many copies of one shape, drawn at once. Grows when it runs out of room. */
class Copies {
  private mesh: InstancedMesh
  private used = 0

  constructor(private scene: Scene, private geometry: BufferGeometry, private material: Material) {
    this.mesh = this.create(16)
  }

  private create(capacity: number) {
    const mesh = new InstancedMesh(this.geometry, this.material, capacity)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    this.scene.add(mesh)
    return mesh
  }

  begin() {
    this.used = 0
  }

  add(matrix: Matrix4, tint: Color) {
    if (this.used === this.mesh.instanceMatrix.count) {
      const old = this.mesh
      this.mesh = this.create(this.used * 2)
      const color = new Color()
      const copy = new Matrix4()
      for (let index = 0; index < this.used; index++) {
        old.getMatrixAt(index, copy)
        old.getColorAt(index, color)
        this.mesh.setMatrixAt(index, copy)
        this.mesh.setColorAt(index, color)
      }
      this.scene.remove(old)
      old.dispose()
    }
    this.mesh.setMatrixAt(this.used, matrix)
    this.mesh.setColorAt(this.used, tint)
    this.used++
  }

  end() {
    this.mesh.count = this.used
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  dispose() {
    this.mesh.dispose()
    this.geometry.dispose()
  }
}

const WHITE = new Color(1, 1, 1)
const UP = new Vector3(0, 1, 0)

export class Stage {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(9, 1, 5, 900)
  private sun = new DirectionalLight('#fff1da', 3.1)
  private materials: Material[]
  private plateCopies: Copies
  /** With all strands, for the puffer on top of a stack. */
  private topPuffers: Copies[]
  private buriedPuffers: Copies[]
  private heaps: Copies[]
  private pressedMash: Copies[]
  private environment: { dispose: () => void } | null = null

  private plates: Plate[] = []
  private view: View | null = null
  private viewFrom: View | null = null
  private viewTo: View | null = null
  private viewMovedAt = -Infinity
  private width = 0
  private height = 0
  private frame = 0
  private isFirst = true

  /** Throws when the browser has no WebGL, or only a slow one without a graphics card. */
  constructor(canvas: HTMLCanvasElement, private onLabels: (labels: LabelSpot[]) => void, private isStill: () => boolean) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true })
    // Some browsers do not admit that the processor does the drawing, which takes seconds per picture.
    const gl = this.renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    if (info && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)))) {
      this.renderer.dispose()
      throw new Error('3D without a graphics card is too slow')
    }
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.toneMappingExposure = 1.02
    this.renderer.shadowMap.enabled = true

    this.surround()
    this.scene.environmentIntensity = 0.38

    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.012
    this.sun.shadow.radius = 5
    this.scene.add(this.sun, this.sun.target, new HemisphereLight('#dfe8ff', '#7a4a1c', 0.55))

    const table = new Mesh(new PlaneGeometry(600, 600), new ShadowMaterial({ color: '#050d2c', opacity: 0.55 }))
    table.rotation.x = -Math.PI / 2
    table.receiveShadow = true
    this.scene.add(table)

    // A little oil on the crust, and a wet shine on the Apfelmus.
    const crust = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, clearcoat: 0.28, clearcoatRoughness: 0.42 })
    const mash = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, emissive: '#6b4a10', emissiveIntensity: 0.16 })
    const enamel = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.12 })
    this.materials = [crust, mash, enamel, table.material]

    const each = <T>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index))
    this.plateCopies = new Copies(this.scene, createPlate(), enamel)
    this.topPuffers = each(PUFFER_SHAPES, index => new Copies(this.scene, createPuffer(index + 1, false), crust))
    this.buriedPuffers = each(PUFFER_SHAPES, index => new Copies(this.scene, createPuffer(index + 1, true), crust))
    this.heaps = each(MASH_SHAPES, index => new Copies(this.scene, createMash(index + 1, false), mash))
    this.pressedMash = each(MASH_SHAPES, index => new Copies(this.scene, createMash(index + 1, true), mash))

    // After sleep or a driver reset the graphics card has forgotten everything that was drawn into a texture.
    canvas.addEventListener('webglcontextrestored', () => {
      this.surround()
      this.draw()
    })
  }

  /** The bright room that shines on the oil and the enamel. */
  private surround() {
    this.environment?.dispose()
    const generator = new PMREMGenerator(this.renderer)
    const room = generator.fromScene(new RoomEnvironment(), 0.03)
    generator.dispose()
    this.environment = room
    this.scene.environment = room.texture
  }

  private get copies(): Copies[] {
    return [this.plateCopies, ...this.topPuffers, ...this.buriedPuffers, ...this.heaps, ...this.pressedMash]
  }

  setSize(width: number, height: number) {
    if (!width || !height) return
    this.width = width
    this.height = height
    // Sharp, but never more than about four million pixels.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(4e6 / (width * height))))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.arrange(true)
  }

  /** Shows these guests, the best first. New puffers fall from above. */
  setGuests(guests: StageGuest[]) {
    const now = performance.now()
    const known = new Map(this.plates.map(plate => [plate.id, plate]))
    this.plates = guests.map((guest) => {
      const plate = known.get(guest.id)
      const layers = new Map(plate?.layers.map(layer => [layer.id, layer]))
      return {
        id: guest.id,
        from: plate?.from ?? new Vector3(NaN),
        to: plate?.to ?? new Vector3(NaN),
        movedAt: plate?.movedAt ?? -Infinity,
        layers: this.stack(guest, id => layers.get(id)?.since ?? (this.isFirst || this.isStill() ? -Infinity : now)),
      }
    })
    if (guests.length) this.isFirst = false
    this.arrange(false)
  }

  /** Piles up the puffers by hand: turned, a bit crooked, never quite in the middle. */
  private stack(guest: StageGuest, since: (id: string) => number): Layer[] {
    let leanX = 0
    let leanZ = 0
    return guest.puffers.map((id, index) => {
      const random = createRandom(hash(id))
      const off = () => random() - 0.5
      leanX = (leanX + off() * 0.17) * 0.86
      leanZ = (leanZ + off() * 0.17) * 0.86
      const base = PLATE_TOP + index * LAYER
      const size = 1 + off() * 0.13
      const tilt = new Quaternion().setFromEuler(new Euler(off() * 0.11, 0, off() * 0.11))
      const turned = (angle: number) => tilt.clone().multiply(new Quaternion().setFromAxisAngle(UP, angle))
      const shade = 1 + off() * 0.3
      return {
        id,
        shape: Math.floor(random() * PUFFER_SHAPES),
        mashShape: Math.floor(random() * MASH_SHAPES),
        tint: new Color(shade, shade * (1 + off() * 0.05), shade * (1 + off() * 0.08)),
        puffer: new Matrix4().compose(
          new Vector3(leanX, base + PUFFER_HEIGHT / 2, leanZ), turned(random() * Math.PI * 2), new Vector3(size, 1, size),
        ),
        mash: new Matrix4().compose(
          new Vector3(leanX + off() * 0.14, base + PUFFER_HEIGHT * 0.93, leanZ + off() * 0.14),
          turned(random() * Math.PI * 2), new Vector3(1, 1, 1),
        ),
        since: since(id),
      }
    })
  }

  /** Sends plates and camera to where they belong now. */
  private arrange(atOnce: boolean) {
    if (!this.width || !this.plates.length) return this.draw()
    const now = performance.now()
    const { spots } = layOutTable(this.plates.map(plate => plate.layers.length), this.width / this.height)

    this.plates.forEach((plate, index) => {
      const { x, z } = spots[index]!
      if (plate.to.x === x && plate.to.z === z) return
      const isNew = Number.isNaN(plate.to.x)
      plate.from = isNew || atOnce ? new Vector3(x, 0, z) : this.position(plate, now)
      plate.to = new Vector3(x, 0, z)
      plate.movedAt = isNew || atOnce || this.isStill() ? -Infinity : now
    })

    const view = this.fit()
    this.viewFrom = this.view && !atOnce ? { target: this.view.target.clone(), distance: this.view.distance } : view
    this.viewTo = view
    this.viewMovedAt = this.viewFrom === view || this.isStill() ? -Infinity : now
    this.draw()
  }

  private position(plate: Plate, now: number): Vector3 {
    const t = progress(now, plate.movedAt, MOVE_TIME)
    const place = plate.from.clone().lerp(plate.to, easeInOut(t))
    // Lifted a little, the way one hands a plate across the table.
    place.y = Math.sin(t * Math.PI) * 0.8
    return place
  }

  private aim(view: View) {
    const back = new Vector3(0, Math.sin(CAMERA_ANGLE), Math.cos(CAMERA_ANGLE))
    this.camera.position.copy(view.target).addScaledVector(back, view.distance)
    this.camera.lookAt(view.target)
    this.camera.updateMatrixWorld()
  }

  /** The closest view that shows every plate, stack and name. */
  private fit(): View {
    const points = this.plates.flatMap(({ to, layers }) => {
      const top = stackHeight(layers.length)
      const front = to.z + PLATE_RADIUS + LABEL_DEPTH
      return [
        new Vector3(to.x - PLATE_RADIUS - 0.1, 0, front), new Vector3(to.x + PLATE_RADIUS + 0.1, 0, front),
        new Vector3(to.x - PLATE_RADIUS, 0.2, to.z), new Vector3(to.x + PLATE_RADIUS, 0.2, to.z),
        new Vector3(to.x, 0.2, to.z - PLATE_RADIUS), new Vector3(to.x, top, to.z - 1.1),
        new Vector3(to.x - 1, top, to.z), new Vector3(to.x + 1, top, to.z),
      ]
    })
    const view: View = { target: new Vector3(), distance: 100 }
    const right = new Vector3(1, 0, 0)
    const up = new Vector3(0, Math.cos(CAMERA_ANGLE), -Math.sin(CAMERA_ANGLE))
    const room = 1 - MARGIN * 2
    for (let round = 0; round < 14; round++) {
      this.aim(view)
      const seen = points.map(point => point.clone().project(this.camera))
      const xs = seen.map(point => point.x)
      const ys = seen.map(point => point.y)
      const [left, rightmost, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      const half = Math.tan(this.camera.fov * Math.PI / 360) * view.distance
      view.target.addScaledVector(right, (left + rightmost) / 2 * half * this.camera.aspect)
      view.target.addScaledVector(up, (bottom + top) / 2 * half)
      view.distance *= Math.max((rightmost - left) / 2, (top - bottom) / 2) / room
      // Two or three plates should not fill the whole screen.
      view.distance = Math.max(view.distance, 58)
    }
    return view
  }

  private draw = () => {
    if (!this.frame) this.frame = requestAnimationFrame(this.render)
  }

  private render = () => {
    this.frame = 0
    if (!this.width || !this.viewTo || !this.viewFrom) return
    const now = performance.now()
    let isMoving = false

    const viewShare = progress(now, this.viewMovedAt, MOVE_TIME)
    isMoving ||= viewShare < 1
    this.view = {
      target: this.viewFrom.target.clone().lerp(this.viewTo.target, easeInOut(viewShare)),
      distance: this.viewFrom.distance + (this.viewTo.distance - this.viewFrom.distance) * easeInOut(viewShare),
    }
    this.aim(this.view)
    this.lightUp()

    for (const copies of this.copies) copies.begin()
    const labels: LabelSpot[] = []
    for (const plate of this.plates) {
      const place = this.position(plate, now)
      isMoving ||= progress(now, plate.movedAt, MOVE_TIME) < 1
      isMoving = this.drawPlate(plate, place, now) || isMoving
      labels.push(this.label(plate.id, place))
    }
    for (const copies of this.copies) copies.end()

    this.renderer.render(this.scene, this.camera)
    this.onLabels(labels)
    if (isMoving) this.draw()
    // Nothing follows the last picture, so wait until the graphics card is done with it.
    // Otherwise the browser may show it half finished, for example without the plates.
    else this.renderer.getContext().finish()
  }

  private drawPlate(plate: Plate, place: Vector3, now: number): boolean {
    const move = new Matrix4().makeTranslation(place)
    const matrix = new Matrix4()
    let isMoving = false
    this.plateCopies.add(move, WHITE)

    plate.layers.forEach((layer, index) => {
      const fall = progress(now, layer.since, FALL_TIME)
      const spoon = progress(now, layer.since + FALL_TIME, SPOON_TIME)
      isMoving ||= spoon < 1
      const above = plate.layers[index + 1]
      const isCovered = above !== undefined && progress(now, above.since, FALL_TIME) === 1

      // It falls, and gives a little when it lands.
      const landing = Math.sin(Math.min(1, spoon * 2) * Math.PI) * (fall === 1 ? 0.16 : 0)
      matrix.makeTranslation(0, (1 - fall ** 2) * FALL_HEIGHT, 0).multiply(move).multiply(layer.puffer)
      if (landing) matrix.multiply(new Matrix4().makeScale(1 + landing * 0.25, 1 - landing, 1 + landing * 0.25))
      const shapes = isCovered ? this.buriedPuffers : this.topPuffers
      shapes[layer.shape]!.add(matrix, layer.tint)

      if (spoon > 0) {
        matrix.copy(move).multiply(layer.mash)
        if (spoon < 1) {
          const size = Math.max(0.01, overshoot(spoon))
          matrix.multiply(new Matrix4().makeTranslation(0, (1 - spoon) ** 2 * 1.2, 0)).multiply(new Matrix4().makeScale(size, size, size))
        }
        const spoons = isCovered ? this.pressedMash : this.heaps
        spoons[layer.mashShape]!.add(matrix, WHITE)
      }
    })
    return isMoving
  }

  /** Late light from the back left, wide enough for the whole table. */
  private lightUp() {
    const xs = this.plates.map(plate => plate.to.x)
    const zs = this.plates.map(plate => plate.to.z)
    const middle = new Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2)
    const tallest = Math.max(...this.plates.map(plate => stackHeight(plate.layers.length)))
    const reach = Math.hypot(Math.max(...xs) - middle.x, Math.max(...zs) - middle.z) + PLATE_RADIUS + tallest * 0.6 + 1
    this.sun.position.copy(middle).add(new Vector3(-0.62, 1.15, -0.5).multiplyScalar(40))
    this.sun.target.position.copy(middle)
    const { camera } = this.sun.shadow
    if (camera.right === reach) return
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 5, far: 110 })
    camera.updateProjectionMatrix()
  }

  private label(id: string, place: Vector3): LabelSpot {
    const toPixels = (point: Vector3) => {
      point.project(this.camera)
      return { x: (point.x + 1) / 2 * this.width, y: (1 - point.y) / 2 * this.height }
    }
    const z = place.z + PLATE_RADIUS + LABEL_DEPTH / 2
    const middle = toPixels(new Vector3(place.x, 0, z))
    const side = toPixels(new Vector3(place.x + 1, 0, z))
    return { id, x: middle.x, y: middle.y, scale: side.x - middle.x }
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.copies.forEach(copies => copies.dispose())
    this.materials.forEach(material => material.dispose())
    this.scene.traverse((object: Object3D) => { if (object instanceof Mesh) object.geometry.dispose() })
    this.environment?.dispose()
    this.renderer.dispose()
  }
}
