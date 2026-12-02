"use client";
import { useLayoutEffect, useState } from "react";
import { CLASSES, CLASS_INDEX, type ClassId } from "@/lib/model/params";

const CX = 210;
const CY = 214;
const RO = 192;
const RI = 74;
const BOUNDS = [0, 0.5, 1.5, 4, 10, 25];

/** pointer position across the dial (0 = far left) from the class and the exact k */
export function dialFraction(cls: ClassId, k: number) {
  const i = CLASS_INDEX[cls];
  let t = 0.5;
  if (Number.isFinite(k) && k > 0) {
    if (i === 0) t = k / BOUNDS[1];
    else t = (Math.log(k) - Math.log(BOUNDS[i])) / (Math.log(BOUNDS[i + 1]) - Math.log(BOUNDS[i]));
  } else if (!Number.isFinite(k)) t = 0.95;
  t = Math.min(0.92, Math.max(0.08, t));
  return (i + t) / 5;
}

const pt = (r: number, deg: number) => [CX + r * Math.cos((deg * Math.PI) / 180), CY - r * Math.sin((deg * Math.PI) / 180)];

function wedge(i: number) {
  const a0 = 180 - i * 36;
  const a1 = a0 - 36;
  const [x0, y0] = pt(RO, a0);
  const [x1, y1] = pt(RO, a1);
  const [x2, y2] = pt(RI, a1);
  const [x3, y3] = pt(RI, a0);
  return `M${x0} ${y0} A${RO} ${RO} 0 0 1 ${x1} ${y1} L${x2} ${y2} A${RI} ${RI} 0 0 0 ${x3} ${y3} Z`;
}

export function Dial({ cls, k, title }: { cls: ClassId; k: number; title: string }) {
  const [animate, setAnimate] = useState(true);
  useLayoutEffect(() => {
    try {
      if (sessionStorage.getItem("tbx-dial")) setAnimate(false);
      else sessionStorage.setItem("tbx-dial", "1");
    } catch {
      setAnimate(false);
    }
  }, []);
  const f = dialFraction(cls, k);
  const to = f * 180 - 90;
  return (
    <svg className="dial" viewBox="0 0 420 236" role="img" aria-label={title} data-animate={animate}
      style={{ ["--from" as string]: "-88deg", ["--to" as string]: `${to}deg` }}>
      {CLASSES.map((c, i) => {
        const mid = 180 - i * 36 - 18;
        const [lx, ly] = pt((RO + RI) / 2 + 4, mid);
        const words = c.label.split(" ");
        return (
          <g key={c.id}>
            <path d={wedge(i)} fill={`var(--c-${c.id})`} stroke="var(--ash-raised)" strokeWidth="3" />
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" fontSize="14" fontWeight={600}
              fill={`var(--c-${c.id}-ink)`} style={{ fontFamily: "var(--font-body)" }}>
              {words.length > 1 ? (
                <>
                  <tspan x={lx} dy="-0.55em">{words[0]}</tspan>
                  <tspan x={lx} dy="1.15em">{words[1]}</tspan>
                </>
              ) : c.label}
            </text>
          </g>
        );
      })}
      <g className="dial-pointer" style={{ transform: `rotate(${to}deg)` }}>
        <path d={`M${CX - 7} ${CY} L${CX} ${CY - RO + 6} L${CX + 7} ${CY} Z`} fill="var(--pine)" />
      </g>
      <circle cx={CX} cy={CY} r="16" fill="var(--pine)" />
      <circle cx={CX} cy={CY} r="5" fill="var(--ash-raised)" />
    </svg>
  );
}
