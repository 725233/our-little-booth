import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SplineCurve,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { mulberry32 } from "../../canvas.ts";
import type { CharacterModel } from "./strawberry.ts";

/**
 * Original, fully procedural fruit hoods (no external assets). Same
 * conventions as the strawberry: units are face widths, origin at the
 * tracking anchor between the cheekbones, +y up, +z out of the face; the face
 * shows through a window cut in 2D. Each fruit has its own silhouette and
 * signature detail rather than being a recoloured strawberry:
 *
 * - Blueberry: squat sphere, dusty bloom, five-pointed star crown.
 * - Peach: plump, heart-ish body with a soft cleft, fuzzy sheen, one leaf.
 * - Avocado: a halved, pear-shaped avocado; the face is the pit.
 * - Banana: a curved, ridged (pentagonal) banana with brown tips.
 */

type Disposable = { dispose(): void };

function tracker() {
  const list: Disposable[] = [];
  const keep = <T extends Disposable>(x: T): T => {
    list.push(x);
    return x;
  };
  return { keep, dispose: () => list.splice(0).forEach((d) => d.dispose()) };
}

/** Smooth lathe from a coarse (radius, height) profile, bottom → top. */
function smoothLathe(profile: [number, number][], samples: number, segments: number): LatheGeometry {
  const curve = new SplineCurve(profile.map(([r, y]) => new Vector2(r, y)));
  const points = curve.getSpacedPoints(samples - 1).map((p) => new Vector2(Math.max(0, p.x), p.y));
  points[0].x = 0;
  points[points.length - 1].x = 0;
  return new LatheGeometry(points, segments);
}

/** Vertical gradient texture with optional extra painting; canvas y = 0 is the top. */
function paintTexture(size: number, stops: [number, string][], extra?: (c: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  const g = c.createLinearGradient(0, size, 0, 0);
  for (const [o, color] of stops) g.addColorStop(o, color);
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  extra?.(c, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function speckle(c: CanvasRenderingContext2D, size: number, seed: number, count: number, colors: string[], rMin: number, rMax: number, yMax = 1) {
  const rand = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = rand() * size;
    const y = rand() * size * yMax;
    const r = size * (rMin + rand() * (rMax - rMin));
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colors[i % colors.length]);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** A soft, rounded leaf lying in the XZ plane (tip along +x), cupped and curved. */
function leaf(length: number, width: number, curl: number, colors: [string, string, string]): BufferGeometry {
  const segL = 16;
  const segW = 8;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const [base, mid, edge] = colors.map((c) => new Color(c));
  const tmp = new Color();
  for (let i = 0; i <= segL; i++) {
    const s = i / segL;
    const half = (width / 2) * Math.sin(Math.PI * Math.pow(s, 0.8)) * (1 - 0.15 * s);
    for (let j = 0; j <= segW; j++) {
      const t = (j / segW) * 2 - 1;
      const x = s * length;
      const z = t * half;
      const y = curl * s * s * length + Math.abs(t) * half * 0.35;
      pos.push(x, y, z);
      tmp.copy(base).lerp(mid, s).lerp(edge, Math.abs(t) * 0.6);
      if (Math.abs(t) < 0.12) tmp.lerp(edge, 0.35);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const row = segW + 1;
  for (let i = 0; i < segL; i++) {
    for (let j = 0; j < segW; j++) {
      const a = i * row + j;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function stemMesh(keep: <T extends Disposable>(x: T) => T, points: [number, number, number][], radius: number, color: string): Mesh {
  const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
  const geometry = keep(new TubeGeometry(curve, 16, radius, 10, false));
  const mesh = new Mesh(geometry, keep(new MeshStandardMaterial({ color, roughness: 0.75, metalness: 0 })));
  const cap = new Mesh(keep(new SphereGeometry(radius, 10, 6)), mesh.material);
  cap.position.copy(curve.getPoint(1));
  mesh.add(cap);
  return mesh;
}

// ------------------------------------------------------------------ blueberry

export function buildBlueberry({ lowPower }: { lowPower: boolean }): CharacterModel {
  const { keep, dispose } = tracker();
  const root = new Group();
  const body = new Group();
  body.position.set(0, 0.0, -0.26);
  root.add(body);

  const geometry = keep(
    smoothLathe(
      [
        [0, -0.84],
        [0.3, -0.81],
        [0.55, -0.68],
        [0.73, -0.45],
        [0.82, -0.15],
        [0.84, 0.12],
        [0.8, 0.38],
        [0.68, 0.6],
        [0.48, 0.75],
        [0.26, 0.8],
        [0.12, 0.76],
        [0, 0.73],
      ],
      lowPower ? 48 : 72,
      lowPower ? 48 : 80,
    ),
  );
  const map = keep(
    paintTexture(
      lowPower ? 256 : 512,
      [
        [0, "#131936"],
        [0.45, "#1f2c5a"],
        [0.8, "#2b3d72"],
        [1, "#35497f"],
      ],
      (c, size) => {
        // Dusty "bloom": broad powdery patches, a few rubbed-off darker spots,
        // and fine speckle, so it reads as a real blueberry and not a ball.
        speckle(c, size, 11, 60, ["rgba(170, 192, 228, 0.3)", "rgba(150, 170, 215, 0.22)"], 0.05, 0.12);
        speckle(c, size, 23, 18, ["rgba(22, 20, 60, 0.35)"], 0.03, 0.07, 0.85);
        speckle(c, size, 37, 420, ["rgba(215, 225, 250, 0.25)", "rgba(30, 30, 80, 0.2)"], 0.004, 0.012);
      },
    ),
  );
  const skin = keep(
    lowPower
      ? new MeshStandardMaterial({ map, roughness: 0.78, metalness: 0 })
      : new MeshPhysicalMaterial({ map, roughness: 0.78, metalness: 0, sheen: 0.45, sheenRoughness: 0.65, sheenColor: new Color("#9fb3df"), specularIntensity: 0.2 }),
  );
  body.add(new Mesh(geometry, skin));

  // Star crown: five pointed sepals flaring up round a deep dimple. Set on
  // the top-front and tipped toward the camera so it reads face-on.
  // (The tilt lives on a mount: the calyx itself is animated by the renderer.)
  const mount = new Group();
  mount.position.set(0, 0.66, 0.36);
  mount.rotation.x = 0.7;
  mount.scale.setScalar(1.3);
  body.add(mount);
  const calyx = new Group();
  mount.add(calyx);
  const star = new Shape();
  const points = 5;
  for (let i = 0; i <= points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? 0.3 : 0.11;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) star.moveTo(x, y);
    else star.lineTo(x, y);
  }
  const starGeometry = keep(new ShapeGeometry(star, 6));
  starGeometry.rotateX(-Math.PI / 2);
  const sp = starGeometry.attributes.position as BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const d = Math.hypot(sp.getX(i), sp.getZ(i));
    sp.setY(i, 0.01 + 1.1 * d * d);
  }
  starGeometry.computeVertexNormals();
  calyx.add(new Mesh(starGeometry, keep(new MeshStandardMaterial({ color: "#56486e", roughness: 0.9, side: DoubleSide }))));
  // Raised rim of the crown, then the dark hole inside it.
  const rim = new Mesh(keep(new TorusGeometry(0.1, 0.035, 10, 28)), keep(new MeshStandardMaterial({ color: "#3d3560", roughness: 0.85 })));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.045;
  calyx.add(rim);
  const dimple = new Mesh(keep(new SphereGeometry(0.085, 16, 8)), keep(new MeshStandardMaterial({ color: "#16112b", roughness: 0.95 })));
  dimple.scale.set(1, 0.3, 1);
  dimple.position.y = 0.035;
  calyx.add(dimple);
  const stem = new Group();
  calyx.add(stem);

  return { root, calyx, stem, dispose };
}

// ------------------------------------------------------------------ peach

export function buildPeach({ lowPower }: { lowPower: boolean }): CharacterModel {
  const { keep, dispose } = tracker();
  const root = new Group();
  const body = new Group();
  body.position.set(0, 0.02, -0.26);
  root.add(body);

  const geometry = keep(
    smoothLathe(
      [
        [0, -0.86],
        [0.26, -0.83],
        [0.5, -0.72],
        [0.68, -0.52],
        [0.8, -0.25],
        [0.85, 0.05],
        [0.84, 0.32],
        [0.76, 0.56],
        [0.6, 0.74],
        [0.38, 0.84],
        [0.16, 0.86],
        [0, 0.8],
      ],
      lowPower ? 56 : 84,
      lowPower ? 56 : 96,
    ),
  );
  // The cleft: a soft groove down the front, deepest near the top.
  const pos = geometry.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const phi = Math.atan2(x, z);
    const depth = 0.075 * Math.exp(-((phi / 0.2) ** 2)) * Math.min(1, Math.max(0, (y + 0.6) / 1.1));
    pos.setXYZ(i, x * (1 - depth), y, z * (1 - depth));
  }
  geometry.computeVertexNormals();
  const map = keep(
    paintTexture(
      lowPower ? 256 : 512,
      [
        [0, "#f9b36b"],
        [0.35, "#ffb977"],
        [0.7, "#ff9a7c"],
        [1, "#f2737a"],
      ],
      (c, size) => {
        // Rosy blush on one cheek of the fruit, fuzz speckle everywhere.
        const g = c.createRadialGradient(size * 0.3, size * 0.25, 0, size * 0.3, size * 0.25, size * 0.45);
        g.addColorStop(0, "rgba(232, 72, 90, 0.55)");
        g.addColorStop(1, "rgba(232, 72, 90, 0)");
        c.fillStyle = g;
        c.fillRect(0, 0, size, size);
        speckle(c, size, 23, 300, ["rgba(255, 230, 200, 0.12)", "rgba(220, 90, 80, 0.08)"], 0.006, 0.03);
      },
    ),
  );
  const skin = keep(
    lowPower
      ? new MeshStandardMaterial({ map, roughness: 0.85, metalness: 0 })
      : new MeshPhysicalMaterial({ map, roughness: 0.82, metalness: 0, sheen: 1, sheenRoughness: 0.35, sheenColor: new Color("#ffe6d6"), specularIntensity: 0.3 }),
  );
  body.add(new Mesh(geometry, skin));

  const calyx = new Group();
  calyx.position.set(0, 0.82, 0);
  body.add(calyx);
  const stem = new Group();
  calyx.add(stem);
  stem.add(stemMesh(keep, [[0, -0.02, 0], [0.01, 0.07, 0], [0.04, 0.13, 0]], 0.03, "#7a5233"));
  const leafGeometry = keep(leaf(0.52, 0.26, 0.35, ["#3c8a3a", "#5fb04c", "#8fd06a"]));
  const leafMesh = new Mesh(leafGeometry, keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.65, side: DoubleSide })));
  leafMesh.position.set(0.03, 0.08, 0);
  leafMesh.rotation.set(0.25, -0.5, 0.35);
  calyx.add(leafMesh);

  return { root, calyx, stem, dispose };
}

// ------------------------------------------------------------------ avocado

/** Silhouette half-width of the avocado at height y (pear shape). */
const AVOCADO_PROFILE: [number, number][] = [
  [0, -0.98],
  [0.36, -0.94],
  [0.62, -0.8],
  [0.79, -0.56],
  [0.86, -0.26],
  [0.84, 0.04],
  [0.74, 0.32],
  [0.6, 0.58],
  [0.47, 0.82],
  [0.36, 1.02],
  [0.22, 1.16],
  [0, 1.2],
];

export function buildAvocado({ lowPower }: { lowPower: boolean }): CharacterModel {
  const { keep, dispose } = tracker();
  const root = new Group();
  const body = new Group();
  body.position.set(0, 0, -0.32);
  root.add(body);

  // Back half: the pebbly skin dome (seen at the edges and when turning).
  const shell = keep(smoothLathe(AVOCADO_PROFILE, lowPower ? 48 : 72, lowPower ? 40 : 64));
  // Only the back half: the front is the flat cut face below.
  const sp = shell.attributes.position as BufferAttribute;
  for (let i = 0; i < sp.count; i++) sp.setZ(i, Math.min(0, sp.getZ(i)));
  shell.computeVertexNormals();
  const skinMap = keep(
    paintTexture(
      lowPower ? 256 : 512,
      [
        [0, "#2c4219"],
        [0.5, "#3a5620"],
        [1, "#2f4a1b"],
      ],
      (c, size) => speckle(c, size, 31, 500, ["rgba(110, 140, 60, 0.35)", "rgba(15, 25, 8, 0.35)"], 0.004, 0.018),
    ),
  );
  const skinMaterial = keep(new MeshStandardMaterial({ map: skinMap, roughness: 0.9, metalness: 0, side: DoubleSide }));
  const back = new Mesh(shell, skinMaterial);
  back.scale.set(1, 1, 0.75);
  body.add(back);

  // The cut face: a thin dark rind, then the creamy flesh.
  const outline = new SplineCurve(AVOCADO_PROFILE.map(([r, y]) => new Vector2(r, y))).getSpacedPoints(48);
  const shapeOf = (scale: number) => {
    const s = new Shape();
    const pts = [...outline.map((p) => new Vector2(p.x * scale, p.y * scale)), ...outline.slice().reverse().map((p) => new Vector2(-p.x * scale, p.y * scale))];
    s.setFromPoints(pts);
    return s;
  };
  const rind = new Mesh(keep(new ShapeGeometry(shapeOf(1), 2)), keep(new MeshStandardMaterial({ color: "#26391a", roughness: 0.9 })));
  rind.position.z = 0.002;
  body.add(rind);
  const fleshCanvas = document.createElement("canvas");
  fleshCanvas.width = fleshCanvas.height = lowPower ? 256 : 512;
  {
    const size = fleshCanvas.width;
    const c = fleshCanvas.getContext("2d")!;
    // Texture spans x, y ∈ [−1.3, 1.3]; the pit (face) sits at y ≈ −0.05.
    const cx = size / 2;
    const cy = size / 2 + (0.05 / 2.6) * size;
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, size * 0.42);
    g.addColorStop(0, "#fbf2a8");
    g.addColorStop(0.45, "#eaec94");
    g.addColorStop(0.75, "#b9d968");
    g.addColorStop(1, "#7fae3c");
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
  }
  const fleshMap = keep(new CanvasTexture(fleshCanvas));
  fleshMap.colorSpace = SRGBColorSpace;
  fleshMap.repeat.set(1 / 2.6, 1 / 2.6);
  fleshMap.offset.set(0.5, 0.5);
  const flesh = new Mesh(keep(new ShapeGeometry(shapeOf(0.93), 2)), keep(new MeshStandardMaterial({ map: fleshMap, roughness: 0.55, metalness: 0 })));
  flesh.position.z = 0.006;
  body.add(flesh);

  const calyx = new Group();
  calyx.position.set(0, 1.18, -0.05);
  body.add(calyx);
  const stem = new Group();
  calyx.add(stem);
  stem.add(stemMesh(keep, [[0, -0.03, 0], [0.0, 0.05, 0], [0.03, 0.1, 0]], 0.035, "#5b3b22"));

  return { root, calyx, stem, dispose };
}

// ------------------------------------------------------------------ banana

export function buildBanana({ lowPower }: { lowPower: boolean }): CharacterModel {
  const { keep, dispose } = tracker();
  const root = new Group();
  const body = new Group();
  body.position.set(0, 0, -0.28);
  root.add(body);

  // A curved spine (bowing to one side) from the dark tip to the stem.
  // A real crescent: tip and stem both curl out to the same side, so the
  // banana reads as a banana even though the face fills its middle.
  const spine = new CatmullRomCurve3([
    new Vector3(0.66, -1.42, 0),
    new Vector3(0.22, -1.04, 0),
    new Vector3(-0.08, -0.38, 0),
    new Vector3(-0.1, 0.3, 0),
    new Vector3(0.1, 0.94, 0),
    new Vector3(0.44, 1.34, 0),
    new Vector3(0.62, 1.56, 0),
  ]);
  const NECK = 0.86;
  const radiusAt = (t: number) => {
    // Long tapering ends and a plump middle; then the stalk, flaring at its cut end.
    if (t > NECK) return 0.085 + 0.035 * Math.pow((t - NECK) / (1 - NECK), 3);
    const body = Math.sin(Math.PI * (t / NECK));
    return 0.06 + 0.76 * Math.pow(body, 0.85);
  };
  const segL = lowPower ? 60 : 96;
  const segR = lowPower ? 40 : 64;
  const frames = spine.computeFrenetFrames(segL, false);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const yellow = new Color("#f8d74a");
  const green = new Color("#b9cc48");
  const brown = new Color("#5a3b1d");
  const spot = new Color("#9b6a2a");
  const tmp = new Color();
  const rand = mulberry32(77);
  const spots = Array.from({ length: 26 }, () => [rand() * 0.75 + 0.08, rand() * Math.PI * 2, 0.012 + rand() * 0.02] as const);
  const p = new Vector3();
  for (let i = 0; i <= segL; i++) {
    const t = i / segL;
    spine.getPointAt(t, p);
    const n = frames.normals[i];
    const b = frames.binormals[i];
    const r = radiusAt(t);
    for (let j = 0; j <= segR; j++) {
      const a = (j / segR) * Math.PI * 2;
      // Five flat faces with soft edges (a rounded pentagon), like a real banana.
      const sector = (Math.PI * 2) / 5;
      const local = (((a % sector) + sector) % sector) - sector / 2;
      const pentagon = Math.cos(sector / 2) / Math.cos(local);
      const k = r * (0.93 + 0.07 * Math.cos(5 * a)) * (1 + (pentagon - 1) * 0.6);
      const cx = Math.cos(a);
      const sx = Math.sin(a);
      pos.push(p.x + k * (cx * n.x + sx * b.x), p.y + k * (cx * n.y + sx * b.y), p.z + k * (cx * n.z + sx * b.z));
      tmp.copy(yellow);
      // Darker, slightly green ridge lines.
      const ridge = Math.pow(Math.max(0, Math.cos(5 * a)), 24);
      tmp.lerp(green, ridge * 0.45);
      if (t > 0.74) tmp.lerp(green, Math.min(1, (t - 0.74) / 0.12) * 0.8);
      if (t > NECK) tmp.copy(green).lerp(brown, Math.min(1, (t - NECK) / 0.1));
      if (t < 0.06) tmp.lerp(brown, 1 - t / 0.06);
      for (const [st, sa, sr] of spots) {
        const d = Math.hypot((t - st) * 3.4, Math.atan2(Math.sin(a - sa), Math.cos(a - sa)) * r * 0.5);
        if (d < sr * 3) tmp.lerp(spot, 0.6 * (1 - d / (sr * 3)));
      }
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const row = segR + 1;
  for (let i = 0; i < segL; i++) {
    for (let j = 0; j < segR; j++) {
      const a = i * row + j;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const geometry = keep(new BufferGeometry());
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  const material = keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, side: DoubleSide }));
  body.add(new Mesh(geometry, material));
  // Rounded caps at both ends.
  const capMaterial = keep(new MeshStandardMaterial({ color: brown, roughness: 0.8 }));
  for (const [t, r] of [
    [0, 0.065],
    [1, 0.12],
  ] as const) {
    const cap = new Mesh(keep(new SphereGeometry(r, 12, 8)), capMaterial);
    cap.position.copy(spine.getPointAt(t));
    body.add(cap);
  }

  const calyx = new Group();
  const stem = new Group();
  calyx.add(stem);
  body.add(calyx);
  return { root, calyx, stem, dispose };
}
