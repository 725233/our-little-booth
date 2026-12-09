import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SphereGeometry,
  SplineCurve,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  type Object3D,
} from "three";
import { mulberry32 } from "../../canvas.ts";

/**
 * An original, fully procedural 3D strawberry "hood" (no external assets):
 * a plump, rounded berry that frames the face like a soft cap rather than a
 * giant costume.
 *
 * Units are face widths (cheek to cheek); the origin is the tracking anchor
 * between the cheekbones, +y up, +z out of the face. The body surrounds the
 * head (centre slightly behind the face), a soft rounded base sits just below
 * the chin and the curled calyx and stem sit on top. The face itself is shown through an opening
 * that the renderer cuts in 2D from the live face outline, so the person's
 * real features (eyes, mouth, expressions) are always visible.
 */

export interface CharacterModel {
  root: Group;
  /** Pivots driven by secondary motion (leaves sway, stem bobs). */
  calyx: Object3D;
  stem: Object3D;
  dispose(): void;
}

/**
 * Body profile (radius, height), bottom → top dimple. Widest at the shoulders
 * and tapering to a soft, rounded base (no pointed chin).
 */
const PROFILE: [number, number][] = [
  [0.0, -0.98],
  [0.12, -0.97],
  [0.26, -0.93],
  [0.4, -0.85],
  [0.52, -0.73],
  [0.62, -0.57],
  [0.7, -0.38],
  [0.76, -0.16],
  [0.795, 0.08],
  [0.8, 0.3],
  [0.775, 0.5],
  [0.71, 0.67],
  [0.6, 0.8],
  [0.45, 0.89],
  [0.28, 0.935],
  [0.12, 0.94],
  [0.0, 0.915],
];

/** Body centre sits behind the face so the berry wraps around the head. */
const BODY_OFFSET = new Vector3(0, 0.02, -0.26);
/** Average distance between seeds (face widths). */
const SEED_SPACING = 0.122;

/** Gentle lumps (real berries aren't perfect solids of revolution). */
const lump = (phi: number, y: number) => 1 + 0.018 * Math.sin(3 * phi + y * 1.7) + 0.012 * Math.sin(5 * phi - y * 2.3);

interface ProfileSample {
  r: number;
  y: number;
  /** Outward normal in the (r, y) plane. */
  nr: number;
  ny: number;
  /** Unit tangent (bottom → top). */
  tr: number;
  ty: number;
}

function sampleProfile(count: number): { points: Vector2[]; samples: ProfileSample[]; length: number } {
  const curve = new SplineCurve(PROFILE.map(([r, y]) => new Vector2(r, y)));
  const points = curve.getSpacedPoints(count - 1).map((p) => new Vector2(Math.max(0, p.x), p.y));
  points[0].x = 0;
  points[points.length - 1].x = 0;
  const samples = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    let tr = b.x - a.x;
    let ty = b.y - a.y;
    const l = Math.hypot(tr, ty) || 1;
    tr /= l;
    ty /= l;
    return { r: p.x, y: p.y, nr: ty, ny: -tr, tr, ty };
  });
  return { points, samples, length: curve.getLength() };
}

interface Seed {
  u: number;
  v: number;
  sample: ProfileSample;
  phi: number;
}

/**
 * Seeds spread evenly by surface area along a golden-angle spiral, with a
 * little jitter: organic, no visible rows, no bald patches or clumps.
 */
function layoutSeeds(samples: ProfileSample[]): Seed[] {
  const rand = mulberry32(20261209);
  const n = samples.length;
  // Cumulative surface area (∝ radius × arc length) from bottom to top.
  const area = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    area[i] = area[i - 1] + ((a.r + b.r) / 2) * Math.hypot(b.r - a.r, b.y - a.y);
  }
  // Leave the very base and the area under the calyx bare.
  const lo = area[Math.round(0.05 * (n - 1))];
  const hi = area[Math.round(0.86 * (n - 1))];
  const total = (hi - lo) * 2 * Math.PI;
  const count = Math.round(total / (SEED_SPACING * SEED_SPACING * 0.87));
  const golden = Math.PI * (3 - Math.sqrt(5));
  const seeds: Seed[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const target = lo + ((k + 0.5 + (rand() - 0.5) * 0.6) / count) * (hi - lo);
    while (j < n - 2 && area[j + 1] < target) j++;
    const t = (target - area[j]) / Math.max(1e-9, area[j + 1] - area[j]);
    const v = (j + Math.min(1, Math.max(0, t))) / (n - 1);
    const u = (((k * golden) / (2 * Math.PI) + (rand() - 0.5) * 0.004) % 1 + 1) % 1;
    const sample = samples[Math.round(v * (n - 1))];
    if (sample.r < 0.1) continue;
    seeds.push({ u, v, sample, phi: u * Math.PI * 2 });
  }
  return seeds;
}

/** Albedo and bump maps share the seed layout so seeds sit in their dimples. */
function paintSkin(seeds: Seed[], length: number, size: number): { map: CanvasTexture; bump: CanvasTexture } {
  const color = document.createElement("canvas");
  const bump = document.createElement("canvas");
  color.width = bump.width = size;
  color.height = bump.height = size;
  const c = color.getContext("2d")!;
  const b = bump.getContext("2d")!;

  // Canvas y = 0 is the top of the berry (textures are flipped on upload).
  const g = c.createLinearGradient(0, size, 0, 0);
  g.addColorStop(0, "#c21f34");
  g.addColorStop(0.2, "#d9293d");
  g.addColorStop(0.5, "#e8383f");
  g.addColorStop(0.78, "#ec4446");
  g.addColorStop(0.9, "#ef5f55");
  g.addColorStop(0.97, "#f49a85");
  g.addColorStop(1, "#f6b79c");
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);

  // Soft mottling so the skin isn't plastic-flat.
  const rand = mulberry32(7);
  for (let i = 0; i < 700; i++) {
    const x = rand() * size;
    const y = rand() * size * 0.94;
    const r = size * (0.008 + rand() * 0.028);
    const light = rand() > 0.45;
    const spot = c.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, light ? "rgba(255, 150, 140, 0.08)" : "rgba(150, 10, 40, 0.07)");
    spot.addColorStop(1, "rgba(0, 0, 0, 0)");
    c.fillStyle = spot;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  b.fillStyle = "rgb(150, 150, 150)";
  b.fillRect(0, 0, size, size);
  // Fine surface grain so highlights break up softly instead of looking glossy.
  for (let i = 0; i < size * 6; i++) {
    const shade = 138 + Math.floor(rand() * 24);
    b.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
    b.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
  }

  for (const seed of seeds) {
    const rx = (0.03 / (2 * Math.PI * Math.max(0.15, seed.sample.r))) * size;
    const ry = (0.042 / length) * size;
    const y = (1 - seed.v) * size;
    for (const shift of [-size, 0, size]) {
      const x = seed.u * size + shift;
      if (x < -rx * 2 || x > size + rx * 2) continue;
      // Dimple shading on the albedo: darker pit, lighter lower lip.
      c.save();
      c.translate(x, y);
      c.scale(rx, ry);
      const pit = c.createRadialGradient(0, -0.15, 0, 0, 0, 1);
      pit.addColorStop(0, "rgba(140, 10, 34, 0.42)");
      pit.addColorStop(0.65, "rgba(150, 14, 36, 0.18)");
      pit.addColorStop(1, "rgba(150, 14, 36, 0)");
      c.fillStyle = pit;
      c.beginPath();
      c.arc(0, 0, 1, 0, Math.PI * 2);
      c.fill();
      c.restore();

      b.save();
      b.translate(x, y);
      b.scale(rx * 1.1, ry * 1.1);
      const hole = b.createRadialGradient(0, 0, 0, 0, 0, 1);
      hole.addColorStop(0, "rgb(70, 70, 70)");
      hole.addColorStop(0.7, "rgb(120, 120, 120)");
      hole.addColorStop(1, "rgb(150, 150, 150)");
      b.fillStyle = hole;
      b.beginPath();
      b.arc(0, 0, 1, 0, Math.PI * 2);
      b.fill();
      b.restore();
    }
  }

  const map = new CanvasTexture(color);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = RepeatWrapping;
  map.anisotropy = 4;
  const bumpMap = new CanvasTexture(bump);
  bumpMap.wrapS = RepeatWrapping;
  return { map, bump: bumpMap };
}

/** Interpolated profile sample at arc distance `d` from the top. */
function profileFromTop(samples: ProfileSample[], length: number, d: number): ProfileSample {
  const n = samples.length;
  const f = Math.max(0, Math.min(n - 1, n - 1 - (d / length) * (n - 1)));
  const i = Math.floor(f);
  const j = Math.min(n - 1, i + 1);
  const t = f - i;
  const a = samples[i];
  const b = samples[j];
  const mix = (x: number, y: number) => x + (y - x) * t;
  return { r: mix(a.r, b.r), y: mix(a.y, b.y), nr: mix(a.nr, b.nr), ny: mix(a.ny, b.ny), tr: mix(a.tr, b.tr), ty: mix(a.ty, b.ty) };
}

/**
 * A sepal draped over the berry's shoulder: broad with a rounded tip, cupped
 * across its width, with a gently curving midrib and a soft wavy edge. It
 * follows the surface (by arc length from the top, offset along the surface
 * normal, so it never sinks into the lumps) and its tip curls up and away.
 */
function leafGeometry(
  samples: ProfileSample[],
  profileLength: number,
  angle: number,
  length: number,
  width: number,
  lift: number,
  curl: number,
  rand: () => number,
): BufferGeometry {
  const segL = 26;
  const segW = 10;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const base = new Color("#2f7d35");
  const mid = new Color("#4fa646");
  const edge = new Color("#86c968");
  const vein = new Color("#a9dc8a");
  const tmp = new Color();
  const bend = (rand() - 0.5) * 0.5; // the midrib curves a little sideways
  const wave = 0.5 + rand();
  const sa = Math.sin(angle);
  const ca = Math.cos(angle);

  for (let i = 0; i <= segL; i++) {
    const s = i / segL;
    // Rounded outline: wide early, soft round tip (no needle points).
    const half = (width / 2) * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, 0.12 + s * 0.7))) * Math.sqrt(Math.max(0, 1 - Math.pow(s, 2.5)));
    const p = profileFromTop(samples, profileLength, 0.015 + s * length);
    const k = lump(angle, p.y);
    const flare = curl * Math.pow(Math.max(0, s - 0.35), 2.2);
    const midline = bend * s * s * width;
    for (let j = 0; j <= segW; j++) {
      const t = (j / segW) * 2 - 1;
      const lateral = t * half + midline;
      const ripple = 0.006 * Math.sin(s * 11 * wave + t * 2) * Math.abs(t);
      // Cupped: edges lift off the surface; the midrib dips slightly.
      const off = 0.022 + lift + flare + t * t * half * 0.28 - (1 - Math.abs(t)) * 0.006 + ripple;
      positions.push(
        p.r * k * sa + ca * lateral + p.nr * sa * off,
        p.y + p.ny * off,
        p.r * k * ca - sa * lateral + p.nr * ca * off,
      );
      const across = Math.abs(t);
      tmp.copy(base).lerp(mid, Math.min(1, s * 2)).lerp(edge, Math.min(1, across * across * 0.6 + s * s * 0.35));
      if (across < 0.12 && s > 0.04 && s < 0.9) tmp.lerp(vein, 0.4 * (1 - s));
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const row = segW + 1;
  for (let i = 0; i < segL; i++) {
    for (let j = 0; j < segW; j++) {
      const a = i * row + j;
      indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildStrawberry({ lowPower }: { lowPower: boolean }): CharacterModel {
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const root = new Group();
  const body = new Group();
  body.position.copy(BODY_OFFSET);
  body.rotation.y = Math.PI; // texture seam to the back
  root.add(body);

  // --- body
  const { points, samples, length } = sampleProfile(lowPower ? 72 : 110);
  const lathe = keep(new LatheGeometry(points, lowPower ? 56 : 88));
  // Gentle lumps (real berries aren't perfect solids of revolution).
  const pos = lathe.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = lump(Math.atan2(x, z), y);
    pos.setXYZ(i, x * k, y, z * k);
  }
  pos.needsUpdate = true;

  const seeds = layoutSeeds(samples);
  const skin = paintSkin(seeds, length, lowPower ? 512 : 1024);
  keep(skin.map);
  keep(skin.bump);
  const bodyMaterial = keep(
    lowPower
      ? new MeshStandardMaterial({ map: skin.map, bumpMap: skin.bump, bumpScale: 1.6, roughness: 0.62, metalness: 0 })
      : new MeshPhysicalMaterial({
          map: skin.map,
          bumpMap: skin.bump,
          bumpScale: 1.8,
          roughness: 0.6,
          metalness: 0,
          specularIntensity: 0.55,
          clearcoat: 0.12,
          clearcoatRoughness: 0.55,
          sheen: 0.5,
          sheenRoughness: 0.6,
          sheenColor: new Color("#ffb3b3"),
        }),
  );
  body.add(new Mesh(lathe, bodyMaterial));

  // --- seeds, instanced, each sitting in its dimple along the surface
  const seedGeometry = keep(new SphereGeometry(1, lowPower ? 7 : 10, lowPower ? 5 : 8));
  const seedMaterial = keep(new MeshStandardMaterial({ roughness: 0.55, metalness: 0.0 }));
  const seedMesh = new InstancedMesh(seedGeometry, seedMaterial, seeds.length);
  const m = new Matrix4();
  const basis = new Matrix4();
  const scale = new Matrix4();
  const rand = mulberry32(99);
  const gold = new Color("#d9a843");
  const pale = new Color("#efcf7e");
  const green = new Color("#cbd56a");
  const c = new Color();
  seeds.forEach((seed, i) => {
    const { sample, phi } = seed;
    const sx = Math.sin(phi);
    const sz = Math.cos(phi);
    const normal = new Vector3(sample.nr * sx, sample.ny, sample.nr * sz).normalize();
    const along = new Vector3(sample.tr * sx, sample.ty, sample.tr * sz).normalize();
    const side = new Vector3().crossVectors(along, normal).normalize();
    const k = lump(phi, sample.y);
    const p = new Vector3(sample.r * sx * k, sample.y, sample.r * sz * k).addScaledVector(normal, 0.003);
    basis.makeBasis(side, along, normal);
    const s = 0.8 + rand() * 0.4;
    scale.makeScale(0.0105 * s, 0.02 * s, 0.008 * s);
    m.copy(basis).multiply(scale).setPosition(p);
    seedMesh.setMatrixAt(i, m);
    c.copy(gold).lerp(pale, rand() * 0.6);
    if (seed.v > 0.68) c.lerp(green, Math.min(0.6, (seed.v - 0.68) * 2.5));
    seedMesh.setColorAt(i, c);
  });
  seedMesh.instanceMatrix.needsUpdate = true;
  if (seedMesh.instanceColor) seedMesh.instanceColor.needsUpdate = true;
  body.add(seedMesh);
  disposables.push({ dispose: () => seedMesh.dispose() });

  // --- calyx (sepals), pivoting at the top so it can sway
  const top = new Vector3(0, samples[samples.length - 1].y, 0);
  const calyx = new Group();
  calyx.position.copy(top);
  body.add(calyx);
  const leafMaterial = keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0, side: DoubleSide }));
  const leafRand = mulberry32(4242);
  const outer = 7;
  for (let i = 0; i < outer; i++) {
    const angle = (i / outer) * Math.PI * 2 + (leafRand() - 0.5) * 0.25;
    const geometry = keep(
      leafGeometry(samples, length, angle, 0.6 + leafRand() * 0.1, 0.5 + leafRand() * 0.08, 0, 0.12 + leafRand() * 0.1, leafRand),
    );
    geometry.translate(-top.x, -top.y, -top.z);
    calyx.add(new Mesh(geometry, leafMaterial));
  }
  const inner = 5;
  for (let i = 0; i < inner; i++) {
    const angle = ((i + 0.5) / inner) * Math.PI * 2 + (leafRand() - 0.5) * 0.3;
    const geometry = keep(leafGeometry(samples, length, angle, 0.34 + leafRand() * 0.06, 0.34, 0.03, 0.22, leafRand));
    geometry.translate(-top.x, -top.y, -top.z);
    calyx.add(new Mesh(geometry, leafMaterial));
  }

  // --- stem
  const stem = new Group();
  stem.position.copy(top);
  body.add(stem);
  const stemCurve = new CatmullRomCurve3([
    new Vector3(0, -0.02, 0),
    new Vector3(0.0, 0.1, 0.0),
    new Vector3(0.03, 0.19, -0.01),
    new Vector3(0.1, 0.26, -0.02),
  ]);
  const stemGeometry = keep(new TubeGeometry(stemCurve, 20, 0.045, lowPower ? 8 : 12, false));
  const stemMaterial = keep(new MeshStandardMaterial({ color: "#3f8f3a", roughness: 0.72, metalness: 0 }));
  stem.add(new Mesh(stemGeometry, stemMaterial));
  const capGeometry = keep(new SphereGeometry(0.045, 12, 8));
  const cap = new Mesh(capGeometry, keep(new MeshStandardMaterial({ color: "#7cbf5c", roughness: 0.7 })));
  cap.position.copy(stemCurve.getPoint(1));
  cap.scale.set(1, 0.55, 1);
  stem.add(cap);

  return {
    root,
    calyx,
    stem,
    dispose() {
      disposables.forEach((d) => d.dispose());
      disposables.length = 0;
    },
  };
}

