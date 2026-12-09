import { Ban } from "lucide-react";
import type { BeautyId, ColorId, EffectId } from "@/lib/effects/catalog";
import { getFilter } from "@/lib/strip/filters";

/**
 * Hand-drawn (original) thumbnails, so the picker needs no 3D engine to show.
 * Every effect is drawn on the same little face, so the set reads as a family.
 */

function Face({ cx = 32, cy = 36, r = 11, skin = "#f4cdb8", blush = true }: { cx?: number; cy?: number; r?: number; skin?: string; blush?: boolean }) {
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx={r} ry={r * 1.12} fill={skin} />
      <circle cx={cx - r * 0.36} cy={cy - r * 0.1} r={r * 0.11} fill="#3a2228" />
      <circle cx={cx + r * 0.36} cy={cy - r * 0.1} r={r * 0.11} fill="#3a2228" />
      <path d={`M${cx - r * 0.3} ${cy + r * 0.38}q${r * 0.3} ${r * 0.26} ${r * 0.6} 0`} stroke="#3a2228" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      {blush && (
        <>
          <ellipse cx={cx - r * 0.6} cy={cy + r * 0.25} rx={r * 0.18} ry={r * 0.11} fill="#f49aa6" opacity="0.6" />
          <ellipse cx={cx + r * 0.6} cy={cy + r * 0.25} rx={r * 0.18} ry={r * 0.11} fill="#f49aa6" opacity="0.6" />
        </>
      )}
    </g>
  );
}

function Frame({ bg, children }: { bg: string; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden>
      <rect width="64" height="64" fill={bg} />
      {children}
    </svg>
  );
}

const faceWindow = <ellipse cx="32" cy="35" rx="10.5" ry="12.5" fill="#f4cdb8" />;

// ------------------------------------------------------------------ fruits

function Strawberry() {
  const seeds: [number, number, number][] = [
    [19, 26, -20], [45, 26, 20], [16, 36, -15], [48, 36, 15], [21, 46, -10], [43, 46, 10],
    [27, 53, -5], [37, 53, 5], [32, 57, 0], [25, 19, -10], [39, 19, 10],
  ];
  return (
    <Frame bg="#fbe7e9">
      <defs>
        <radialGradient id="th-sb" cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#ff6b78" />
          <stop offset="0.55" stopColor="#e0213a" />
          <stop offset="1" stopColor="#b3142b" />
        </radialGradient>
      </defs>
      <path d="M32 60C18 57 9 46 9.5 31 10 18 20 13 32 14 44 13 54 18 54.5 31 55 46 46 57 32 60Z" fill="url(#th-sb)" />
      {seeds.map(([x, y, r]) => (
        <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="1.1" ry="1.8" fill="#f2cf6a" transform={`rotate(${r} ${x} ${y})`} />
      ))}
      {faceWindow}
      <Face cy={35} r={10} />
      <path d="M32 15c-5-4-11-4-14-1 4 0 7 2 9 4-5-1-9 1-10 4 4-2 9-2 15-3 6 1 11 1 15 3-1-3-5-5-10-4 2-2 5-4 9-4-3-3-9-3-14 1Z" fill="#4fa646" />
      <path d="M32 14c0-3 1-5 3-7" stroke="#3f8f3a" strokeWidth="2.4" strokeLinecap="round" fill="none" />
    </Frame>
  );
}

function Blueberry() {
  return (
    <Frame bg="#e6e9fb">
      <defs>
        <radialGradient id="th-bb" cx="38%" cy="30%" r="80%">
          <stop offset="0" stopColor="#8a96dc" />
          <stop offset="0.6" stopColor="#4a59a8" />
          <stop offset="1" stopColor="#2c3270" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="35" r="24" fill="url(#th-bb)" />
      <circle cx="24" cy="22" r="5" fill="#dfe4ff" opacity="0.25" />
      {faceWindow}
      <Face cy={35} r={10} />
      <path d="M32 7l2.5 4.5 5-1-3 4.2 3.5 3.8-5 .2L32 23l-3-4.3-5-.2 3.5-3.8-3-4.2 5 1Z" fill="#4a3f72" />
      <circle cx="32" cy="14.5" r="2.2" fill="#241d3f" />
    </Frame>
  );
}

function Peach() {
  return (
    <Frame bg="#fff0e4">
      <defs>
        <radialGradient id="th-pe" cx="30%" cy="25%" r="85%">
          <stop offset="0" stopColor="#ff8f85" />
          <stop offset="0.45" stopColor="#ffb07a" />
          <stop offset="1" stopColor="#f7a560" />
        </radialGradient>
      </defs>
      <path d="M32 14C22 9 8 16 8.5 32 9 48 20 59 32 59S55 48 55.5 32C56 16 42 9 32 14Z" fill="url(#th-pe)" />
      <path d="M32 14c-2 3-2 6-1 9" stroke="#e0705c" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.7" />
      {faceWindow}
      <Face cy={36} r={10} />
      <path d="M32 14c0-3 1-5 2-6" stroke="#7a5233" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M34 9c5-4 11-3 13 0-4 3-9 3-13 0Z" fill="#5fb04c" />
    </Frame>
  );
}

function Avocado() {
  return (
    <Frame bg="#eef6e0">
      <path d="M32 5c-7 0-9 9-12 16-4 9-12 14-12 25C8 56 19 61 32 61s24-5 24-15c0-11-8-16-12-25-3-7-5-16-12-16Z" fill="#2f4a1b" />
      <path d="M32 8c-5 0-7 8-10 15-4 8-11 13-11 23 0 8 10 12 21 12s21-4 21-12c0-10-7-15-11-23-3-7-5-15-10-15Z" fill="#cfe27e" />
      <ellipse cx="32" cy="42" rx="15" ry="13" fill="#f3efa6" opacity="0.8" />
      <ellipse cx="32" cy="41" rx="11.5" ry="12.5" fill="#7a4a22" />
      <Face cy={41} r={9.5} />
    </Frame>
  );
}

function Banana() {
  return (
    <Frame bg="#fff8d9">
      <defs>
        <linearGradient id="th-bn" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe678" />
          <stop offset="1" stopColor="#f1c22c" />
        </linearGradient>
      </defs>
      <path d="M40 4c3 1 4 3 3 5 3 9 9 17 9 29 0 13-9 22-21 22-6 0-12-2-16-7 6 1 7-1 5-5-3-5-6-11-5-19 1-10 9-17 18-20 2-2 4-4 7-5Z" fill="url(#th-bn)" />
      <path d="M40 4c2 0 4 1 3 5" stroke="#5a3b1d" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      <circle cx="44" cy="44" r="1" fill="#9b6a2a" />
      <circle cx="47" cy="30" r="0.8" fill="#9b6a2a" />
      <ellipse cx="31" cy="36" rx="10.5" ry="12.5" fill="#f4cdb8" />
      <Face cx={31} cy={36} r={10} />
    </Frame>
  );
}

// ------------------------------------------------------------------ animals

function Bunny() {
  return (
    <Frame bg="#fdeff3">
      {[-1, 1].map((s) => (
        <g key={s} transform={`rotate(${s * 12} ${32 + s * 6} 24)`}>
          <ellipse cx={32 + s * 6} cy="13" rx="5" ry="12" fill="#fffdfb" stroke="#ead7d4" strokeWidth="0.8" />
          <ellipse cx={32 + s * 6} cy="14" rx="2.4" ry="8.5" fill="#f9b6c4" />
        </g>
      ))}
      <Face cy={40} r={13} />
      <path d="M30 40.5h4l-2 2.2Z" fill="#f59ab0" />
    </Frame>
  );
}

function Kitty() {
  return (
    <Frame bg="#fff1e6">
      {[-1, 1].map((s) => (
        <g key={s}>
          <path d={`M${32 + s * 13} 31L${32 + s * 15} 13L${32 + s * 3} 25Z`} fill="#e39a5e" strokeLinejoin="round" />
          <path d={`M${32 + s * 11.5} 27L${32 + s * 13} 17L${32 + s * 6} 24Z`} fill="#ffc6cf" />
        </g>
      ))}
      <Face cy={40} r={13} />
      <path d="M30 40.5h4l-2 2.2Z" fill="#e98a9c" />
      {[-1, 1].map((s) => (
        <g key={s} stroke="#5a3a3c" strokeWidth="0.7" strokeLinecap="round">
          <path d={`M${32 + s * 5} 42l${s * 9} -2`} />
          <path d={`M${32 + s * 5} 43.5l${s * 9.5} 0.5`} />
          <path d={`M${32 + s * 5} 45l${s * 9} 2.5`} />
        </g>
      ))}
    </Frame>
  );
}

function Puppy() {
  return (
    <Frame bg="#f6ecdf">
      <Face cy={38} r={13} />
      {[-1, 1].map((s) => (
        <path key={s} d={`M${32 + s * 9} 25c${s * 9} -3 ${s * 13} 6 ${s * 11} 19-1 4-5 4-6 0-1-5-3-12-5-19Z`} fill="#8b5a33" />
      ))}
      <ellipse cx="32" cy="39.5" rx="3.2" ry="2.2" fill="#2a1c1e" />
      <ellipse cx="31" cy="38.8" rx="1" ry="0.5" fill="#fff" opacity="0.7" />
    </Frame>
  );
}

function Bear() {
  return (
    <Frame bg="#f3e8de">
      {[-1, 1].map((s) => (
        <g key={s}>
          <circle cx={32 + s * 12} cy="22" r="6.5" fill="#9a6640" />
          <circle cx={32 + s * 12} cy="22" r="3.6" fill="#e9bb93" />
        </g>
      ))}
      <Face cy={39} r={13} />
    </Frame>
  );
}

// ------------------------------------------------------------------ romantic

function heart(x: number, y: number, r: number, fill: string) {
  return (
    <path
      key={`${x}-${y}`}
      d={`M${x} ${y + r * 0.9}C${x - r * 1.25} ${y} ${x - r * 0.95} ${y - r * 0.95} ${x} ${y - r * 0.38}C${x + r * 0.95} ${y - r * 0.95} ${x + r * 1.25} ${y} ${x} ${y + r * 0.9}Z`}
      fill={fill}
    />
  );
}

function sparkle(x: number, y: number, r: number, fill = "#ffd76a") {
  return (
    <path
      key={`${x}-${y}`}
      d={`M${x} ${y - r}Q${x + r * 0.15} ${y - r * 0.15} ${x + r} ${y}Q${x + r * 0.15} ${y + r * 0.15} ${x} ${y + r}Q${x - r * 0.15} ${y + r * 0.15} ${x - r} ${y}Q${x - r * 0.15} ${y - r * 0.15} ${x} ${y - r}Z`}
      fill={fill}
    />
  );
}

function Hearts() {
  return (
    <Frame bg="#fde8ee">
      <Face cy={38} r={13} />
      {heart(12, 20, 5, "#ef4d6f")}
      {heart(52, 14, 4, "#f7869f")}
      {heart(54, 34, 5.5, "#d92b4b")}
      {heart(10, 42, 3.5, "#f7869f")}
      {heart(46, 54, 3, "#ef4d6f")}
    </Frame>
  );
}

function HeartCrown() {
  return (
    <Frame bg="#fdeef2">
      <Face cy={40} r={13} />
      <path d="M15 27Q32 13 49 27" stroke="#7fb56a" strokeWidth="1.4" fill="none" />
      {heart(17, 25, 3.4, "#f7a1b5")}
      {heart(24, 20, 4, "#ee5c7e")}
      {heart(32, 17.5, 5, "#e23655")}
      {heart(40, 20, 4, "#ee5c7e")}
      {heart(47, 25, 3.4, "#f7a1b5")}
    </Frame>
  );
}

function Blush() {
  return (
    <Frame bg="#fff0f2">
      <defs>
        <radialGradient id="th-bl">
          <stop offset="0" stopColor="#ff7896" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ff8aa5" stopOpacity="0" />
        </radialGradient>
      </defs>
      <Face cy={34} r={17} blush={false} />
      <ellipse cx="21" cy="39" rx="6" ry="4" fill="url(#th-bl)" />
      <ellipse cx="43" cy="39" rx="6" ry="4" fill="url(#th-bl)" />
    </Frame>
  );
}

function Sparkles() {
  return (
    <Frame bg="#fbf3e2">
      <Face cy={38} r={13} />
      {sparkle(13, 18, 5)}
      {sparkle(51, 22, 4, "#fff4c4")}
      {sparkle(53, 46, 3)}
      {sparkle(10, 44, 3.5, "#fff4c4")}
      {sparkle(40, 10, 3)}
    </Frame>
  );
}

function Ribbons() {
  const bow = (x: number, rot: number) => (
    <g key={x} transform={`rotate(${rot} ${x} 22)`}>
      <path d={`M${x} 22c-3-5-9-5-9 0s6 5 9 0Z`} fill="#f28aa8" />
      <path d={`M${x} 22c3-5 9-5 9 0s-6 5-9 0Z`} fill="#f28aa8" />
      <circle cx={x} cy="22" r="1.8" fill="#e46f92" />
    </g>
  );
  return (
    <Frame bg="#fdecf1">
      <Face cy={39} r={13} />
      {bow(18, -20)}
      {bow(46, 20)}
    </Frame>
  );
}

// ------------------------------------------------------------------ accessories

function Sunglasses() {
  return (
    <Frame bg="#ece9f3">
      <Face cy={36} r={15} />
      <rect x="15" y="30" width="15" height="9" rx="3.5" fill="#24181d" />
      <rect x="34" y="30" width="15" height="9" rx="3.5" fill="#24181d" />
      <path d="M30 32q2-1.5 4 0" stroke="#24181d" strokeWidth="1.6" fill="none" />
      <path d="M18 32.5l3-1.5M37 32.5l3-1.5" stroke="#fff" strokeOpacity="0.6" strokeWidth="1" strokeLinecap="round" />
    </Frame>
  );
}

function RoundGlasses() {
  return (
    <Frame bg="#eef1ec">
      <Face cy={36} r={15} />
      <circle cx="25" cy="34.5" r="6.5" fill="#d2e6ff" fillOpacity="0.25" stroke="#c9963a" strokeWidth="1.4" />
      <circle cx="39" cy="34.5" r="6.5" fill="#d2e6ff" fillOpacity="0.25" stroke="#c9963a" strokeWidth="1.4" />
      <path d="M31.5 34q.5-1.5 1 0" stroke="#c9963a" strokeWidth="1.4" fill="none" />
    </Frame>
  );
}

function Moustache() {
  return (
    <Frame bg="#f2ece6">
      <Face cy={34} r={16} />
      <path d="M32 40.5c-3-3-8-3-11 0-1.5 1.5-3.5 1-4-1 0 4 4 6 8 5 3-.5 5-2 7-3 2 1 4 2.5 7 3 4 1 8-1 8-5-.5 2-2.5 2.5-4 1-3-3-8-3-11 0Z" fill="#3d281c" />
    </Frame>
  );
}

function Crown() {
  return (
    <Frame bg="#f7f0de">
      <Face cy={41} r={13} />
      <path d="M19 28l-1-12 7 6 7-10 7 10 7-6-1 12Z" fill="#f3c64a" stroke="#c98f1c" strokeWidth="0.8" strokeLinejoin="round" />
      <circle cx="32" cy="24" r="1.8" fill="#e0334f" />
      <circle cx="25" cy="25" r="1.3" fill="#4f8de0" />
      <circle cx="39" cy="25" r="1.3" fill="#43b07c" />
    </Frame>
  );
}

const THUMBS: Record<EffectId, () => React.ReactElement> = {
  strawberry: Strawberry,
  blueberry: Blueberry,
  peach: Peach,
  avocado: Avocado,
  banana: Banana,
  bunny: Bunny,
  cat: Kitty,
  puppy: Puppy,
  bear: Bear,
  hearts: Hearts,
  "heart-crown": HeartCrown,
  blush: Blush,
  sparkles: Sparkles,
  ribbons: Ribbons,
  sunglasses: Sunglasses,
  "round-glasses": RoundGlasses,
  moustache: Moustache,
  crown: Crown,
};

function NoneThumb() {
  return (
    <span className="grid h-full w-full place-items-center bg-paper text-ink-soft">
      <Ban className="size-5" aria-hidden />
    </span>
  );
}

export function EffectThumbnail({ item }: { item: EffectId | null }) {
  if (!item) return <NoneThumb />;
  const Thumb = THUMBS[item];
  return <Thumb />;
}

/** A tiny "photo" (sky, hair, face) that shows what a colour look does. */
function Portrait() {
  return (
    <Frame bg="#9cc9e8">
      <rect y="44" width="64" height="20" fill="#e98fa0" />
      <ellipse cx="32" cy="34" rx="15" ry="16" fill="#5b3a2c" />
      <Face cy={34} r={11.5} />
      <path d="M18 64c0-9 6-13 14-13s14 4 14 13Z" fill="#f2c94c" />
    </Frame>
  );
}

const COLOR_CSS: Record<ColorId, string> = {
  film: getFilter("film").css,
  peach: getFilter("peach").css,
  dreamy: getFilter("dreamy").css,
  vintage: getFilter("vintage").css,
  mono: getFilter("seoul").css,
};

export function ColorThumbnail({ color }: { color: ColorId | null }) {
  if (!color) return <NoneThumb />;
  return (
    <span className="block h-full w-full" style={{ filter: COLOR_CSS[color] }}>
      <Portrait />
    </span>
  );
}

export function BeautyThumbnail({ id }: { id: BeautyId }) {
  return (
    <span className="relative block h-full w-full overflow-hidden">
      <span className="block h-full w-full" style={{ filter: id === "smooth" ? "blur(0.4px) saturate(1.05)" : id === "glow" ? "brightness(1.12) contrast(0.92)" : "sepia(0.25) saturate(1.2)" }}>
        <Portrait />
      </span>
      {id === "glow" && <span className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(255,255,255,0.55),transparent_60%)]" />}
      {id === "warm" && <span className="absolute inset-0 bg-[linear-gradient(160deg,rgba(255,190,110,0.45),transparent_70%)]" />}
      {id === "smooth" && (
        <svg viewBox="0 0 64 64" className="absolute inset-0 h-full w-full" aria-hidden>
          {sparkle(48, 16, 4, "#ffffff")}
          {sparkle(15, 22, 2.5, "#ffffff")}
        </svg>
      )}
    </span>
  );
}
