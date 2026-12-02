"use client";
import { useRouter } from "next/navigation";

export function TokenPicker({ current, options }: { current: string; options: { coin: string; label: string }[] }) {
  const router = useRouter();
  return (
    <label className="field">
      Market
      <select className="input" value={current} onChange={(e) => router.push(`/spark?coin=${e.target.value}`)}>
        {options.map((o) => <option key={o.coin} value={o.coin}>{o.label}</option>)}
      </select>
    </label>
  );
}
