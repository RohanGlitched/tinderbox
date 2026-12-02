import { CLASSES, CLASS_INDEX, type ClassId } from "./model/params";

export function usd(x: number | null | undefined, opts: { exact?: boolean } = {}) {
  if (x == null || !Number.isFinite(x)) return "—";
  const a = Math.abs(x);
  const s = x < 0 ? "−" : "";
  if (opts.exact) return `${s}$${Math.round(a).toLocaleString("en-US")}`;
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(a >= 1e10 ? 0 : 2)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e4) return `${s}$${Math.round(a / 1e3)}k`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}k`;
  return `${s}$${Math.round(a)}`;
}

export function pct(x: number | null | undefined, digits = 1, signed = false) {
  if (x == null || !Number.isFinite(x)) return "—";
  const v = x * 100;
  const s = signed && v > 0 ? "+" : v < 0 ? "−" : "";
  return `${s}${Math.abs(v).toFixed(digits)}%`;
}

export function move(x: number, side: "up" | "down", digits = 1) {
  return `${side === "up" ? "+" : "−"}${(x * 100).toFixed(digits)}%`;
}

export function kfmt(k: number) {
  if (!Number.isFinite(k)) return "∞";
  return k >= 100 ? Math.round(k).toString() : k >= 10 ? k.toFixed(1) : k.toFixed(2);
}

export const label = (c: ClassId) => CLASSES[CLASS_INDEX[c]].label;
export const sideWord = (s: "up" | "down") => (s === "up" ? "short squeeze" : "long cascade");
export const sideArrow = (s: "up" | "down") => (s === "up" ? "▲" : "▼");

export function utc(t: number | null | undefined, withDate = true) {
  if (!t) return "—";
  const d = new Date(t);
  const hm = d.toISOString().slice(11, 16);
  if (!withDate) return `${hm} UTC`;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}, ${hm} UTC`;
}

export function age(from: number, now: number) {
  const m = Math.max(0, Math.round((now - from) / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

export function short(addr: string, n = 4) {
  return addr.length > 2 * n + 3 ? `${addr.slice(0, n)}…${addr.slice(-n)}` : addr;
}
