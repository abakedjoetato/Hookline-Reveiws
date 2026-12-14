"use client";

import * as React from "react";
import { OverlayCard, OVERLAY_KEYFRAMES, type OverlayLayout } from "./OverlayCard";
import type { OverlayStyle } from "@/lib/overlay-styles";

/**
 * A live, scaled-down overlay card for picking a design. Shows a sample song
 * on a stream-like backdrop so see-through designs read the way they will in OBS.
 */
export function OverlayPreview({
  style,
  layout,
  showTier,
}: {
  style: OverlayStyle;
  layout: OverlayLayout;
  showTier: boolean;
}) {
  const boxRef = React.useRef<HTMLDivElement>(null);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const [scale, setScale] = React.useState(0.5);
  const [height, setHeight] = React.useState(0);

  React.useLayoutEffect(() => {
    const fit = () => {
      const box = boxRef.current;
      const card = cardRef.current;
      if (!box || !card) return;
      const s = Math.min(1, (box.clientWidth - 16) / card.scrollWidth);
      setScale(s);
      setHeight(card.scrollHeight * s + 16);
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (boxRef.current) ro.observe(boxRef.current);
    if (cardRef.current) ro.observe(cardRef.current);
    return () => ro.disconnect();
  }, [style, layout, showTier]);

  return (
    <div
      ref={boxRef}
      className="relative overflow-hidden rounded-lg border border-zinc-800"
      style={{
        height: height || undefined,
        background:
          "radial-gradient(circle at 20% 30%, #3b2a5c 0, transparent 55%), radial-gradient(circle at 80% 70%, #1d3b4f 0, transparent 50%), #121218",
      }}
      aria-label="Overlay preview"
    >
      <style>{OVERLAY_KEYFRAMES}</style>
      <div
        ref={cardRef}
        className="absolute left-2 top-2 w-max origin-top-left"
        style={{ transform: `scale(${scale})` }}
      >
        <OverlayCard
          key={`${style}-${layout}`}
          style={style}
          layout={layout}
          songName="Midnight Signal"
          artistName="Nova Lights"
          tier={showTier ? { name: "VIP Review", color: "#8b5cf6", priority: true } : null}
          accent="#8b5cf6"
          artwork={[]}
        />
      </div>
    </div>
  );
}
