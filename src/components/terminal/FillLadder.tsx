"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LadderChart } from "./LadderChart";
import type { ClassId } from "@/lib/model/params";

const useIso = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** The ladder chart sized to the room its panel has, so the panel is never half empty. A skeleton shows until it is measured. */
export function FillLadder(p: { curve: [number, number][]; q: number; spark: number; side: "up" | "down"; cls: ClassId }) {
  const box = useRef<HTMLDivElement>(null);
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  useIso(() => {
    const el = box.current;
    if (!el) return;
    const m = () => { const w = el.clientWidth, h = el.clientHeight; if (w > 40 && h > 40) setDim((d) => (d && Math.abs(d.w - w) < 1 && Math.abs(d.h - h) < 1 ? d : { w: Math.round(w), h: Math.round(h) })); };
    m();
    const ro = new ResizeObserver(m);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="ladder-fill" data-ready={dim ? "1" : "0"}>
      {dim ? <LadderChart {...p} W={dim.w} H={dim.h} /> : <div className="ladder-skel" aria-hidden="true" />}
    </div>
  );
}
