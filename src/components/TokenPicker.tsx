"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function TokenPicker({ current, options }: { current: string; options: { coin: string; label: string }[] }) {
  const router = useRouter();
  // old links carried ?coin=...: forward them to the static per-market page, keeping the other settings
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = q.get("coin");
    if (c && c !== current && options.some((o) => o.coin === c)) {
      q.delete("coin");
      const rest = q.toString();
      router.replace(`/spark/${c}${rest ? `?${rest}` : ""}`);
    }
  }, [current, options, router]);
  return (
    <label className="field">
      Market
      <select className="input" value={current} onChange={(e) => router.push(`/spark/${e.target.value}`)}>
        {options.map((o) => <option key={o.coin} value={o.coin}>{o.label}</option>)}
      </select>
    </label>
  );
}
