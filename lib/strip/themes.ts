export type FramePattern = "none" | "dots" | "gingham" | "sprockets";

export interface FrameTheme {
  id: string;
  name: string;
  background: string;
  /** Caption, date and brand colour. */
  ink: string;
  /** Secondary text / small ornaments. */
  accent: string;
  pattern: FramePattern;
  patternColor?: string;
}

export const FRAME_THEMES: FrameTheme[] = [
  { id: "cream", name: "Warm cream", background: "#fbf4ea", ink: "#3a2228", accent: "#c8243b", pattern: "none" },
  {
    id: "blush",
    name: "Blush dots",
    background: "#f8dfe2",
    ink: "#7a2a3a",
    accent: "#c8243b",
    pattern: "dots",
    patternColor: "rgba(255, 253, 249, 0.85)",
  },
  { id: "cherry", name: "Cherry red", background: "#c8243b", ink: "#fff6ee", accent: "#ffd9de", pattern: "none" },
  {
    id: "gingham",
    name: "Strawberry milk",
    background: "#fffdf9",
    ink: "#9e1a2d",
    accent: "#e3909d",
    pattern: "gingham",
    patternColor: "rgba(239, 184, 192, 0.32)",
  },
  { id: "paper", name: "Soft white", background: "#fffdf9", ink: "#3a2228", accent: "#e3909d", pattern: "none" },
  {
    id: "film",
    name: "Film noir",
    background: "#1f1719",
    ink: "#f5e9dc",
    accent: "#efb8c0",
    pattern: "sprockets",
    patternColor: "#fbf4ea",
  },
];

export function getTheme(id: string): FrameTheme {
  return FRAME_THEMES.find((t) => t.id === id) ?? FRAME_THEMES[0];
}
