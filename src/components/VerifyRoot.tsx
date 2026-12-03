"use client";
import { useState } from "react";
import { merkleRoot, webHash } from "@/lib/model/merkle";

export function VerifyRoot({ archive, root }: { archive: string; root: string }) {
  const [st, setSt] = useState<{ k: "idle" | "busy" | "ok" | "error"; text?: string }>({ k: "idle" });
  const run = async () => {
    setSt({ k: "busy" });
    try {
      const r = await fetch(`/api/v1/record?archive=${encodeURIComponent(archive)}`);
      if (!r.ok) throw new Error("The archived board could not be loaded.");
      const j = (await r.json()) as { leaves: unknown[] };
      const got = await merkleRoot(j.leaves, webHash);
      setSt(got.root === root
        ? { k: "ok", text: `Recomputed in your browser from ${j.leaves.length} archived ratings: ${got.root.slice(0, 20)}… matches the memo.` }
        : { k: "error", text: `Mismatch: recomputed ${got.root.slice(0, 20)}…, memo says ${root.slice(0, 20)}…` });
    } catch (e) {
      setSt({ k: "error", text: (e as Error).message });
    }
  };
  return (
    <div>
      <button className="btn sm" onClick={run} disabled={st.k === "busy"}>{st.k === "busy" ? "Hashing…" : "Verify in this browser"}</button>
      {st.text && <p className="status" data-k={st.k} role="status" style={{ marginTop: 8 }}>{st.text}</p>}
    </div>
  );
}
