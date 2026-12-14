/** Stream overlay card designs a host can pick (?style=…). */
export type OverlayStyle = "glass" | "aurora" | "visualizer" | "neon" | "vinyl" | "chrome";

export const OVERLAY_STYLES: { id: OverlayStyle; label: string; blurb: string }[] = [
  { id: "glass", label: "Glass", blurb: "Frosted see-through panel" },
  { id: "aurora", label: "Aurora", blurb: "Glows in the artwork's colors" },
  { id: "visualizer", label: "Visualizer", blurb: "Dancing equalizer bars" },
  { id: "neon", label: "Neon", blurb: "Glowing neon sign" },
  { id: "vinyl", label: "Vinyl", blurb: "Spinning record and sleeve" },
  { id: "chrome", label: "Chrome", blurb: "Glossy black with a light sweep" },
];

/** Priority tier colors (same slots as the tier editor). */
const TIER_HEX: Record<string, string> = {
  TIER_COLOR_1: "#8b5cf6", // Violet Glow
  TIER_COLOR_2: "#f59e0b", // Amber Gold
  TIER_COLOR_3: "#10b981", // Emerald Green
  TIER_COLOR_4: "#f43f5e", // Rose Ruby
};

export function tierHex(colorSlot?: string | null): string {
  return (colorSlot && TIER_HEX[colorSlot]) || TIER_HEX.TIER_COLOR_1;
}
