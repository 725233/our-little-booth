/**
 * Vector sticker shapes drawn directly on canvas, so they look identical on
 * every OS (emoji would not) and stay crisp at export resolution.
 * Each function draws a shape centred on (0, 0) fitting a box of `size`.
 */

export type ShapeKind = "heart" | "star" | "sparkle" | "cherry" | "bow" | "flower";

export function heartPath(ctx: CanvasRenderingContext2D, size: number): void {
  const s = size / 2;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.85);
  ctx.bezierCurveTo(-s * 1.15, s * 0.05, -s * 0.85, -s * 0.95, 0, -s * 0.45);
  ctx.bezierCurveTo(s * 0.85, -s * 0.95, s * 1.15, s * 0.05, 0, s * 0.85);
  ctx.closePath();
}

function starPath(ctx: CanvasRenderingContext2D, size: number): void {
  const outer = size / 2;
  const inner = outer * 0.45;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function sparklePath(ctx: CanvasRenderingContext2D, size: number): void {
  const s = size / 2;
  const k = s * 0.16;
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(k, -k, s, 0);
  ctx.quadraticCurveTo(k, k, 0, s);
  ctx.quadraticCurveTo(-k, k, -s, 0);
  ctx.quadraticCurveTo(-k, -k, 0, -s);
  ctx.closePath();
}

/**
 * Paint a filled shape with a thick white "die-cut sticker" outline and a soft
 * shadow. `draw` receives the path builder so the outline and fill match.
 */
function stickerFill(
  ctx: CanvasRenderingContext2D,
  size: number,
  buildPath: () => void,
  fill: string,
) {
  ctx.save();
  ctx.shadowColor = "rgba(58, 34, 40, 0.22)";
  ctx.shadowBlur = size * 0.12;
  ctx.shadowOffsetY = size * 0.04;
  buildPath();
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.14;
  ctx.strokeStyle = "#fffdf9";
  ctx.stroke();
  ctx.restore();

  buildPath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawCherry(ctx: CanvasRenderingContext2D, size: number, color: string) {
  const r = size * 0.22;
  const left = { x: -size * 0.2, y: size * 0.22 };
  const right = { x: size * 0.22, y: size * 0.26 };
  const top = { x: size * 0.08, y: -size * 0.42 };

  // Stems with a white outline, then green.
  const stems = () => {
    ctx.beginPath();
    ctx.moveTo(left.x, left.y - r * 0.8);
    ctx.quadraticCurveTo(-size * 0.12, -size * 0.2, top.x, top.y);
    ctx.moveTo(right.x, right.y - r * 0.8);
    ctx.quadraticCurveTo(size * 0.2, -size * 0.1, top.x, top.y);
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#fffdf9";
  ctx.lineWidth = size * 0.12;
  stems();
  ctx.stroke();
  ctx.strokeStyle = "#5f7d4f";
  ctx.lineWidth = size * 0.045;
  stems();
  ctx.stroke();

  // Leaf.
  ctx.beginPath();
  ctx.ellipse(top.x + size * 0.13, top.y + size * 0.02, size * 0.13, size * 0.06, -0.5, 0, Math.PI * 2);
  ctx.fillStyle = "#7fa36b";
  ctx.fill();
  ctx.restore();

  for (const c of [left, right]) {
    stickerFill(
      ctx,
      size,
      () => {
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      },
      color,
    );
    // Highlight.
    ctx.beginPath();
    ctx.ellipse(c.x - r * 0.35, c.y - r * 0.35, r * 0.25, r * 0.15, -0.7, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.fill();
  }
}

function drawBow(ctx: CanvasRenderingContext2D, size: number, color: string) {
  const s = size / 2;
  const path = () => {
    ctx.beginPath();
    // Left loop.
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-s * 0.4, -s * 0.75, -s * 1.05, -s * 0.55, -s * 0.9, -s * 0.05);
    ctx.bezierCurveTo(-s * 0.8, s * 0.35, -s * 0.35, s * 0.25, 0, 0);
    // Right loop.
    ctx.bezierCurveTo(s * 0.35, s * 0.25, s * 0.8, s * 0.35, s * 0.9, -s * 0.05);
    ctx.bezierCurveTo(s * 1.05, -s * 0.55, s * 0.4, -s * 0.75, 0, 0);
    // Tails.
    ctx.moveTo(-s * 0.08, s * 0.05);
    ctx.lineTo(-s * 0.5, s * 0.95);
    ctx.lineTo(-s * 0.25, s * 0.85);
    ctx.lineTo(-s * 0.05, s * 1.0);
    ctx.lineTo(s * 0.08, s * 0.05);
    ctx.moveTo(s * 0.08, s * 0.05);
    ctx.lineTo(s * 0.5, s * 0.95);
    ctx.lineTo(s * 0.25, s * 0.85);
    ctx.lineTo(s * 0.05, s * 1.0);
    ctx.closePath();
  };
  stickerFill(ctx, size, path, color);
  // Knot.
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.18, s * 0.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(58, 34, 40, 0.18)";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.02, s * 0.15, s * 0.16, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawFlower(ctx: CanvasRenderingContext2D, size: number, color: string) {
  const s = size / 2;
  const petals = () => {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      const cx = Math.cos(a) * s * 0.5;
      const cy = Math.sin(a) * s * 0.5;
      ctx.moveTo(cx + s * 0.42, cy);
      ctx.arc(cx, cy, s * 0.42, 0, Math.PI * 2);
    }
  };
  stickerFill(ctx, size, petals, color);
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.3, 0, Math.PI * 2);
  ctx.fillStyle = "#f2c46d";
  ctx.fill();
}

export function drawShape(
  ctx: CanvasRenderingContext2D,
  kind: ShapeKind,
  x: number,
  y: number,
  size: number,
  rotation: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((rotation * Math.PI) / 180);
  switch (kind) {
    case "heart":
      stickerFill(ctx, size, () => heartPath(ctx, size), color);
      break;
    case "star":
      stickerFill(ctx, size, () => starPath(ctx, size), color);
      break;
    case "sparkle":
      stickerFill(ctx, size, () => sparklePath(ctx, size), color);
      break;
    case "cherry":
      drawCherry(ctx, size, color);
      break;
    case "bow":
      drawBow(ctx, size, color);
      break;
    case "flower":
      drawFlower(ctx, size, color);
      break;
  }
  ctx.restore();
}
