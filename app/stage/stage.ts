// The 3D table: one plate per guest, one puffer and one spoon of Apfelmus per puffer eaten.
// How the puffers fall was worked out beforehand (see physics.ts); here the recording is played.
// It only draws when something moves, so a TV that shows it all evening stays cool.
import {
  BufferGeometry, Color, DirectionalLight, HemisphereLight, InstancedBufferAttribute, InstancedMesh, Material, Matrix4,
  Mesh, MeshDepthMaterial, MeshPhysicalMaterial, NeutralToneMapping, Object3D, PMREMGenerator, PerspectiveCamera,
  PlaneGeometry, Quaternion, Scene, ShadowMaterial, SphereGeometry, Vector3, WebGLRenderer,
} from 'three'
import type { WebGLProgramParametersWithUniforms } from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { createPlate, createPuffer } from './food.ts'
import { CAMERA_ANGLE, LABEL_DEPTH, heapHeight, layOutTable } from './layout.ts'
import type { Pose } from './physics.ts'
import type { Pile } from './piles.ts'
import { Puddle } from './sauce.ts'
import { BEND_GLSL, FRAME_RATE, PLATE_RADIUS, PLATE_TOP, PUFFER_SHAPES, SAUCE_SPOT, clamp, createRandom, mix } from './shapes.ts'

export interface StageGuest {
  id: string
  count: number
  /** The count that plates and camera make room for. It changes less often, so the table stays still while puffers fall. */
  placedCount: number
}

/** Where a guest's name goes, in pixels: the middle of the space in front of the plate. */
export interface LabelSpot {
  id: string
  x: number
  y: number
  /** Pixels per unit, for the size of the text. */
  scale: number
}

const POUR_TIME = 420
const MOVE_TIME = 900
const MARGIN = 0.03

interface Plate {
  id: string
  /** The heap of this guest. Everybody has another one. */
  pile: Pile
  /** The plate is turned a little, so that not every puddle is in the same place. */
  turn: Quaternion
  tints: Color[]
  count: number
  placedCount: number
  /** So many puffers lie still, and the next one is this many frames into its fall (0 when there is none). */
  settled: number
  frame: number
  /** Spoons that were poured, and how many of them have already spread out. */
  poured: number
  spread: number
  /** How much of the last spoon still stands out of the puddle. */
  heap: number
  /** From 0 to 1 while a spoonful falls. */
  pour: number | null
  puddle: Puddle
  sauce: Mesh
  shown: string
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

function hash(text: string): number {
  let value = 2166136261
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619)
  return value >>> 0
}

/** Lets a material bend every copy in its own way. */
function bendable<T extends Material>(material: T): T {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 bendA;\nattribute vec4 bendB;\n${BEND_GLSL}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 slope = bendAt(position.xz, bendA, bendB);
        objectNormal = normalize(vec3(objectNormal.x - slope.y * objectNormal.y, objectNormal.y, objectNormal.z - slope.z * objectNormal.y));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.y += bendAt(position.xz, bendA, bendB).x;`)
  }
  material.customProgramCacheKey = () => 'bendable'
  return material
}

/** Many copies of one shape, drawn at once. */
class Copies {
  private mesh!: InstancedMesh
  private capacity = 0
  private used = 0
  private bends: [InstancedBufferAttribute, InstancedBufferAttribute] | null = null

  constructor(private scene: Scene, private geometry: BufferGeometry, private material: Material, private shadowMaterial?: Material) {
    this.reserve(12)
  }

  reserve(count: number) {
    if (count <= this.capacity) return
    if (this.capacity) {
      this.scene.remove(this.mesh)
      this.mesh.dispose()
      this.geometry.dispose()
    }
    this.capacity = Math.ceil(count * 1.5)
    if (this.shadowMaterial) {
      this.bends = [new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4), new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4)]
      this.geometry.setAttribute('bendA', this.bends[0])
      this.geometry.setAttribute('bendB', this.bends[1])
    }
    this.mesh = new InstancedMesh(this.geometry, this.material, this.capacity)
    if (this.shadowMaterial) this.mesh.customDepthMaterial = this.shadowMaterial
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }

  begin() {
    this.used = 0
  }

  add(matrix: Matrix4, tint: Color, pose?: Pose) {
    this.mesh.setMatrixAt(this.used, matrix)
    this.mesh.setColorAt(this.used, tint)
    if (pose) {
      this.bends?.[0].setXYZW(this.used, pose[7]!, pose[8]!, pose[9]!, pose[10]!)
      this.bends?.[1].setXYZW(this.used, pose[11]!, pose[12]!, pose[13]!, 0)
    }
    this.used++
  }

  end() {
    this.mesh.count = this.used
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
    this.bends?.forEach((attribute) => { attribute.needsUpdate = true })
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
  private sun = new DirectionalLight('#fffaf3', 3.15)
  private materials: Material[]
  private mash: Material
  private plateCopies: Copies
  private puffers: Copies[]
  private spoonfuls: Copies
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
  private drawnAt: number | null = null

  /** Throws when the browser has no WebGL, or only a slow one without a graphics card. */
  constructor(canvas: HTMLCanvasElement, private onLabels: (labels: LabelSpot[]) => void, private isStill: () => boolean, private piles: Pile[]) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true })
    // Some browsers do not admit that the processor does the drawing, which takes seconds per picture.
    const gl = this.renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    if (info && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)))) {
      this.renderer.dispose()
      throw new Error('3D without a graphics card is too slow')
    }
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.toneMappingExposure = 0.98
    this.renderer.shadowMap.enabled = true

    this.surround()
    this.scene.environmentIntensity = 0.34

    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.012
    this.sun.shadow.radius = 3.5
    this.scene.add(this.sun, this.sun.target, new HemisphereLight('#f2f5fb', '#6b5138', 0.3))

    const table = new Mesh(new PlaneGeometry(600, 600), new ShadowMaterial({ color: '#03060f', opacity: 0.42 }))
    table.rotation.x = -Math.PI / 2
    table.receiveShadow = true
    this.scene.add(table)

    // A little oil on the crust, a wet shine on the Apfelmus, and a silky glaze on the plates.
    const crust = bendable(new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.68, clearcoat: 0.18, clearcoatRoughness: 0.45 }))
    const crustShadow = bendable(new MeshDepthMaterial())
    const glaze = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, clearcoat: 0.2, clearcoatRoughness: 0.35 })
    this.mash = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.45, clearcoatRoughness: 0.3 })
    const spoonful = new MeshPhysicalMaterial({ color: '#e1d098', roughness: 0.45, clearcoat: 0.45, clearcoatRoughness: 0.3 })
    this.materials = [crust, crustShadow, glaze, this.mash, spoonful, table.material]

    this.plateCopies = new Copies(this.scene, createPlate(), glaze)
    this.puffers = PUFFER_SHAPES.map((_, shape) => new Copies(this.scene, createPuffer(shape), crust, crustShadow))
    this.spoonfuls = new Copies(this.scene, new SphereGeometry(0.17, 24, 16), spoonful)

    // After sleep or a driver reset the graphics card has forgotten everything that was drawn into a texture.
    canvas.addEventListener('webglcontextrestored', () => {
      this.surround()
      this.draw()
    })
  }

  /** The bright room that shines on the oil and the glaze. */
  private surround() {
    this.environment?.dispose()
    const generator = new PMREMGenerator(this.renderer)
    const room = generator.fromScene(new RoomEnvironment(), 0.03)
    generator.dispose()
    this.environment = room
    this.scene.environment = room.texture
  }

  private get copies(): Copies[] {
    return [this.plateCopies, ...this.puffers, this.spoonfuls]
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

  /** Shows these guests in this order. New puffers fall from above, and those taken back rise again. */
  setGuests(guests: StageGuest[]) {
    const known = new Map(this.plates.map(plate => [plate.id, plate]))
    const isAtOnce = this.isFirst || this.isStill()
    const staying = new Set(guests.map(guest => guest.id))
    for (const plate of this.plates) {
      if (staying.has(plate.id)) continue
      this.scene.remove(plate.sauce)
      plate.puddle.dispose()
      known.delete(plate.id)
    }
    // Always in the same order, so that a guest keeps the same heap after a reload.
    for (const { id } of [...guests].sort((a, b) => a.id < b.id ? -1 : 1)) {
      if (!known.has(id)) known.set(id, this.lay(id, [...known.values()]))
    }
    this.plates = guests.map((guest) => {
      const plate = known.get(guest.id)!
      plate.count = Math.min(guest.count, plate.pile.size)
      plate.placedCount = Math.min(guest.placedCount, plate.pile.size)
      if (isAtOnce) {
        plate.settled = plate.poured = plate.spread = plate.count
        plate.frame = plate.heap = 0
        plate.pour = null
      }
      return plate
    })
    // Room for every puffer that can lie on the table, whichever shapes it takes.
    const needed = PUFFER_SHAPES.map(() => 0)
    for (const { pile, count, settled } of this.plates) {
      for (const drop of pile.drops.slice(0, Math.max(count, settled + 1))) needed[drop.shape]!++
    }
    this.puffers.forEach((copies, shape) => copies.reserve(needed[shape]!))
    this.plateCopies.reserve(guests.length)
    this.spoonfuls.reserve(guests.length)
    if (guests.length) this.isFirst = false
    this.arrange(false)
  }

  /** Puts down a new plate, with a heap that no other guest has while there are enough of them. */
  private lay(id: string, others: Plate[]): Plate {
    const seed = hash(id)
    const random = createRandom(seed)
    const uses = this.piles.map(pile => others.filter(other => other.pile === pile).length)
    const fewest = Math.min(...uses)
    let choice = seed % this.piles.length
    while (uses[choice] !== fewest) choice = (choice + 1) % this.piles.length
    const pile = this.piles[choice]!
    const puddle = new Puddle(seed % 1000)
    const sauce = new Mesh(puddle.geometry, this.mash)
    sauce.castShadow = true
    sauce.receiveShadow = true
    sauce.frustumCulled = false
    this.scene.add(sauce)
    return {
      id, pile, puddle, sauce,
      turn: new Quaternion().setFromAxisAngle(UP, mix(-0.75, 0.55, random())),
      tints: pile.drops.map(() => {
        const shade = mix(0.84, 1.1, random())
        return new Color(shade, shade * mix(0.9, 1.02, random()), shade * mix(0.82, 1.05, random()))
      }),
      count: 0, placedCount: 0, settled: 0, frame: 0, poured: 0, spread: 0, heap: 0, pour: null, shown: '',
      from: new Vector3(NaN), to: new Vector3(NaN), movedAt: -Infinity,
    }
  }

  /** Sends plates and camera to where they belong now. */
  private arrange(atOnce: boolean) {
    if (!this.width || !this.plates.length) return this.draw()
    const now = performance.now()
    const { spots } = layOutTable(this.plates.map(plate => plate.placedCount), this.width / this.height)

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
    const points = this.plates.flatMap(({ to, placedCount }) => {
      const top = heapHeight(placedCount)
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
    const passed = this.drawnAt === null ? 0 : Math.min(100, now - this.drawnAt)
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
      isMoving = this.advance(plate, passed) || isMoving
      this.drawPlate(plate, place)
      labels.push(this.label(plate.id, place))
    }
    for (const copies of this.copies) copies.end()

    this.renderer.render(this.scene, this.camera)
    this.onLabels(labels)
    this.drawnAt = isMoving ? now : null
    if (isMoving) this.draw()
    // Nothing follows the last picture, so wait until the graphics card is done with it.
    // Otherwise the browser may show it half finished, for example without the plates.
    else this.renderer.getContext().finish()
  }

  /** Moves the food on one plate on by some milliseconds. Returns whether there is more to come. */
  private advance(plate: Plate, passed: number): boolean {
    const { pile, count } = plate
    const isFalling = count > plate.settled
    if (isFalling || plate.frame > 0) {
      const length = pile.framesOf(plate.settled + 1)
      // Several at once fall faster, one after the other.
      const waiting = Math.max(0, count - plate.settled - 1)
      const step = passed / 1000 * FRAME_RATE
      plate.frame += isFalling ? step * (1 + waiting * 0.8) : -step * 2.2
      if (plate.frame >= length) {
        plate.settled++
        plate.frame = 0
      }
      plate.frame = Math.max(0, plate.frame)
    } else if (count < plate.settled) {
      plate.settled--
      plate.frame = pile.framesOf(plate.settled + 1)
    }

    const due = Math.min(count, plate.settled + (isFalling && plate.frame > 9 ? 1 : 0))
    if (plate.poured > due) plate.poured = due
    if (plate.pour !== null) {
      plate.pour += passed / POUR_TIME
      if (plate.pour >= 1) {
        plate.pour = null
        plate.poured = Math.min(due, plate.poured + 1)
        plate.heap = 1
      }
    } else if (plate.poured < due) {
      plate.pour = 0
    }
    // Thick sauce sinks slowly.
    const rest = Math.exp(-passed / 420)
    plate.spread = plate.poured + (plate.spread - plate.poured) * rest
    plate.heap *= rest
    if (Math.abs(plate.spread - plate.poured) < 0.004) plate.spread = plate.poured
    if (plate.heap < 0.01) plate.heap = 0

    return plate.settled !== count || plate.frame > 0 || plate.pour !== null || plate.poured !== count
      || plate.spread !== plate.poured || plate.heap > 0
  }

  private drawPlate(plate: Plate, place: Vector3) {
    const { pile, settled, frame } = plate
    const base = new Matrix4().compose(place, plate.turn, new Vector3(1, 1, 1))
    const matrix = new Matrix4()
    this.plateCopies.add(base, WHITE)

    const poses = frame > 0 ? pile.poses(settled + 1, frame) : pile.poses(settled)
    poses.forEach((pose, index) => {
      const { shape, size } = pile.drops[index]!
      // A puffer in the air grows out of nothing in its first moments.
      const scale = size * (index === settled ? clamp(frame / 2.5, 0.01) : 1)
      matrix.compose(new Vector3(pose[0], pose[1], pose[2]), new Quaternion(pose[3], pose[4], pose[5], pose[6]), new Vector3(scale, scale, scale)).premultiply(base)
      this.puffers[shape]!.add(matrix, plate.tints[index]!, pose)
    })

    plate.sauce.visible = plate.spread > 0.02
    if (plate.sauce.visible) {
      const look = `${plate.spread} ${plate.heap}`
      if (look !== plate.shown) plate.puddle.update(plate.spread, plate.heap)
      plate.shown = look
      plate.sauce.matrixAutoUpdate = false
      plate.sauce.matrix.copy(base)
      plate.sauce.matrixWorldNeedsUpdate = true
    }
    if (plate.pour !== null) {
      const height = mix(2, PLATE_TOP + 0.15, plate.pour ** 2)
      matrix.compose(new Vector3(SAUCE_SPOT.x, height, SAUCE_SPOT.z), new Quaternion(), new Vector3(1, 1.1, 1).multiplyScalar(clamp(plate.pour * 5, 0.01))).premultiply(base)
      this.spoonfuls.add(matrix, WHITE)
    }
  }

  /** Soft light from the back right, so that the Apfelmus is never in the shade. Wide enough for the whole table. */
  private lightUp() {
    const xs = this.plates.map(plate => plate.to.x)
    const zs = this.plates.map(plate => plate.to.z)
    const middle = new Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2)
    const tallest = Math.max(...this.plates.map(plate => heapHeight(plate.count)))
    const reach = Math.hypot(Math.max(...xs) - middle.x, Math.max(...zs) - middle.z) + PLATE_RADIUS + tallest * 0.6 + 1
    this.sun.position.copy(middle).add(new Vector3(0.85, 1.05, -0.45).multiplyScalar(40))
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
    this.plates.forEach(plate => plate.puddle.dispose())
    this.materials.forEach(material => material.dispose())
    this.scene.traverse((object: Object3D) => { if (object instanceof Mesh) object.geometry.dispose() })
    this.environment?.dispose()
    this.renderer.dispose()
  }
}
