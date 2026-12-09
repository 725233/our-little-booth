import {
  Box3,
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NeutralToneMapping,
  NoBlending,
  PlaneGeometry,
  ShaderMaterial,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Texture,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { LookId } from "./catalog";
import { effectsDiagnostics } from "./diagnostics";
import type { FacePose } from "./face-pose";
import { GRADE_FRAGMENT, GRADE_VERTEX, gradeUniforms } from "./grade-shader";
import { buildAvocado, buildBanana, buildBlueberry, buildPeach } from "./models/fruits";
import { buildStrawberry, type CharacterModel } from "./models/strawberry";
import type { CharacterRendererLike, GradeOptions, GradeSettings, RenderedRegion, RenderOptions, SecondaryMotion } from "./runtime";

/** Source canvases kept as GPU textures (two feeds × frame + overlay, with room to spare). */
const MAX_GRADE_TEXTURES = 6;

/** Room for secondary motion (sway, bob) around the model's rest bounds. */
const BOUNDS_SLACK = 1.06;
/** How far past the frame edges (fraction of its longer side) a look may extend. */
const MAX_HEADROOM = 0.5;

interface LoadedModel {
  model: CharacterModel;
  /** Rest-pose bounding-box corners in face widths, origin at the anchor. */
  corners: Vector3[];
}

const BUILDERS: Record<LookId, (opts: { lowPower: boolean }) => CharacterModel> = {
  strawberry: buildStrawberry,
  blueberry: buildBlueberry,
  peach: buildPeach,
  avocado: buildAvocado,
  banana: buildBanana,
};

/**
 * One WebGL renderer shared by every feed on the page (WebGL contexts are a
 * scarce resource). Each feed renders into the bottom-left `width`×`height`
 * region of a grow-only canvas, which the caller copies out immediately, so
 * two participants never force a resize per frame.
 *
 * Rendering is orthographic in frame pixels: the model is placed at the
 * tracked anchor, scaled to the face width and rotated with the head.
 */
export class CharacterRenderer implements CharacterRendererLike {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(0, 1, 0, -1, -1e5, 1e5);
  private readonly models = new Map<LookId, LoadedModel>();
  private readonly corner = new Vector3();
  private readonly pixel = new Uint8Array(4);
  private readonly gradeScene = new Scene();
  private readonly gradeCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly gradeMaterial = new ShaderMaterial({
    vertexShader: GRADE_VERTEX,
    fragmentShader: GRADE_FRAGMENT,
    uniforms: {
      tSource: { value: null },
      uSize: { value: [1, 1] },
      uBrightness: { value: 0 },
      uContrast: { value: 1 },
      uSaturation: { value: 1 },
      uWarmth: { value: 0 },
      uRosy: { value: 0 },
      uFade: { value: 0 },
      uSepia: { value: 0 },
      uGrain: { value: 0 },
      uVignette: { value: 0 },
      uSeed: { value: 0 },
      uSmooth: { value: 0 },
      uGlow: { value: 0 },
      uWarm: { value: 0 },
      uFace: { value: [0, 0, 1, 1] },
      uFaceAngle: { value: 0 },
      uFaceSize: { value: 1 },
      uHasFace: { value: 0 },
    },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly gradeQuad = new Mesh(new PlaneGeometry(2, 2), this.gradeMaterial);
  /** Insertion-ordered, so the oldest texture is released first. */
  private readonly gradeTextures = new Map<HTMLCanvasElement, CanvasTexture>();
  private readonly envTexture: Texture;
  private readonly lowPower: boolean;
  private width = 0;
  private height = 0;
  private lost = false;
  private disposed = false;
  /** Called once if the GPU context is lost. */
  onLost: (() => void) | null = null;

  private constructor(renderer: WebGLRenderer, lowPower: boolean) {
    this.renderer = renderer;
    this.lowPower = lowPower;
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.autoClear = false;

    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.envTexture = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.5;

    // Lights live in view space (they don't turn with the head), like a room.
    // Soft and broad, like a ring light: gentle gradients, small highlights.
    this.scene.add(new HemisphereLight("#fff6f0", "#8a2a35", 1.25));
    const key = new DirectionalLight("#fff3e8", 1.65);
    key.position.set(-0.4, 0.8, 1);
    const rim = new DirectionalLight("#ffe0e6", 0.8);
    rim.position.set(0.7, 0.4, -0.6);
    const fill = new DirectionalLight("#ffeef2", 0.7);
    fill.position.set(0.6, -0.25, 1);
    this.scene.add(key, rim, fill);

    this.gradeQuad.frustumCulled = false;
    this.gradeScene.add(this.gradeQuad);
    renderer.compile(this.gradeScene, this.gradeCamera);

    renderer.domElement.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.lost = true;
      this.onLost?.();
    });
  }

  /** Throws if WebGL isn't available (callers fall back to "no effects"). */
  static create({ lowPower }: { lowPower: boolean }): CharacterRenderer {
    const canvas = document.createElement("canvas");
    const renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: !lowPower,
      premultipliedAlpha: true,
      // The canvas is never on screen; we copy from it right after drawing.
      preserveDrawingBuffer: true,
      powerPreference: lowPower ? "low-power" : "default",
    });
    return new CharacterRenderer(renderer, lowPower);
  }

  private model(look: LookId): LoadedModel {
    let loaded = this.models.get(look);
    if (!loaded) {
      const model = BUILDERS[look]({ lowPower: this.lowPower });
      model.root.updateMatrixWorld(true);
      const { min, max } = new Box3().setFromObject(model.root);
      const corners: Vector3[] = [];
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) corners.push(new Vector3(x, y, z).multiplyScalar(BOUNDS_SLACK));
        }
      }
      model.root.visible = false;
      this.scene.add(model.root);
      loaded = { model, corners };
      this.models.set(look, loaded);
    }
    return loaded;
  }

  /** Build and compile a look ahead of time so its first frame doesn't stall. */
  prepare(look: LookId): void {
    if (this.lost || this.disposed) return;
    const { model } = this.model(look);
    model.root.visible = true;
    this.renderer.compile(this.scene, this.camera);
    model.root.visible = false;
  }

  private ensureSize(w: number, h: number) {
    if (w > this.width || h > this.height) {
      this.width = Math.max(this.width, w);
      this.height = Math.max(this.height, h);
      this.renderer.setSize(this.width, this.height, false);
    }
  }

  private gradeTexture(source: HTMLCanvasElement): CanvasTexture {
    let texture = this.gradeTextures.get(source);
    if (texture && texture.userData.w === source.width && texture.userData.h === source.height) {
      this.gradeTextures.delete(source); // re-insert as most recent
    } else {
      texture?.dispose();
      this.gradeTextures.delete(source);
      texture = new CanvasTexture(source);
      texture.userData.w = source.width;
      texture.userData.h = source.height;
      texture.generateMipmaps = true; // the glow reads a low mip level
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
    }
    this.gradeTextures.set(source, texture);
    while (this.gradeTextures.size > MAX_GRADE_TEXTURES) {
      const [oldest, t] = this.gradeTextures.entries().next().value!;
      t.dispose();
      this.gradeTextures.delete(oldest);
    }
    texture.needsUpdate = true;
    return texture;
  }

  grade(source: HTMLCanvasElement, settings: GradeSettings, options: GradeOptions): RenderedRegion | null {
    if (this.lost || this.disposed) return null;
    const w = source.width;
    const h = source.height;
    if (w < 1 || h < 1) return null;
    this.ensureSize(w, h);
    const u = this.gradeMaterial.uniforms;
    u.tSource.value = this.gradeTexture(source);
    u.uSize.value = [w, h];
    for (const [key, value] of Object.entries(gradeUniforms(settings, options))) u[key].value = value;
    u.uSeed.value = Math.random() * 100;
    const face = options.face;
    u.uHasFace.value = face ? 1 : 0;
    if (face) {
      u.uFace.value = [face.x, face.y, face.rx, face.ry];
      u.uFaceAngle.value = face.angle;
      u.uFaceSize.value = face.size;
    }
    const r = this.renderer;
    r.setViewport(0, 0, w, h);
    r.setScissor(0, 0, w, h);
    r.setScissorTest(true);
    r.render(this.gradeScene, this.gradeCamera);
    r.setScissorTest(false);
    return { source: r.domElement, sx: 0, sy: this.height - h, sw: w, sh: h, x: 0, y: 0, width: w, height: h };
  }

  render(look: LookId, pose: FacePose, motion: SecondaryMotion, options: RenderOptions): RenderedRegion | null {
    if (this.lost || this.disposed) return null;
    const { model, corners } = this.model(look);
    const root = model.root;
    root.quaternion.set(pose.rotation[0], pose.rotation[1], pose.rotation[2], pose.rotation[3]);

    // Screen rect of the rotated bounds: only the area around the character
    // is rendered, and it may reach past the frame edges (headroom).
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of corners) {
      const p = this.corner.copy(c).applyQuaternion(root.quaternion);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, -p.y);
      maxY = Math.max(maxY, -p.y);
    }
    const { frameWidth: fw, frameHeight: fh, scale } = options;
    const margin = Math.max(fw, fh) * MAX_HEADROOM;
    const x0 = Math.floor(Math.max(-margin, pose.x + minX * pose.size));
    const y0 = Math.floor(Math.max(-margin, pose.y + minY * pose.size));
    const x1 = Math.ceil(Math.min(fw + margin, pose.x + maxX * pose.size));
    const y1 = Math.ceil(Math.min(fh + margin, pose.y + maxY * pose.size));
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    const w = Math.max(1, Math.round((x1 - x0) * scale));
    const h = Math.max(1, Math.round((y1 - y0) * scale));
    this.ensureSize(w, h);

    // Orthographic in frame pixels (y flipped), cropped to the rect.
    const cam = this.camera;
    cam.left = x0;
    cam.right = x1;
    cam.top = -y0;
    cam.bottom = -y1;
    cam.updateProjectionMatrix();

    for (const [id, m] of this.models) m.model.root.visible = id === look;
    root.position.set(pose.x, -pose.y, 0);
    root.scale.setScalar(pose.size);
    model.calyx.rotation.set(motion.pitch * 0.35, 0, motion.roll * 0.35);
    model.stem.rotation.set(motion.pitch, 0, motion.roll);

    const r = this.renderer;
    r.setViewport(0, 0, w, h);
    r.setScissor(0, 0, w, h);
    r.setScissorTest(true);
    r.clear(true, true, true);
    r.render(this.scene, cam);
    r.setScissorTest(false);
    if (process.env.NODE_ENV !== "production") {
      const { geometries, textures } = r.info.memory;
      effectsDiagnostics.gpu = { geometries, textures, programs: r.info.programs?.length ?? 0 };
    }
    if (options.sync) {
      // Reading one pixel waits for the GPU, so the caller's timing includes
      // GPU work. Sampled occasionally by the caller, never every frame.
      const gl = r.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel);
    }

    // GL's origin is bottom-left; in canvas pixels the region is at the bottom.
    return { source: r.domElement, sx: 0, sy: this.height - h, sw: w, sh: h, x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.onLost = null; // forceContextLoss below is intentional
    for (const { model } of this.models.values()) model.dispose();
    this.models.clear();
    this.envTexture.dispose();
    this.gradeTextures.forEach((t) => t.dispose());
    this.gradeTextures.clear();
    this.gradeQuad.geometry.dispose();
    this.gradeMaterial.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
