"use client";
import { useState, type ReactNode } from "react";

/** On phones the body is folded behind a button; on wider screens it is always open. Pure CSS does the switch, so there is no layout jump. */
export function MFold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`mfold${open ? " open" : ""}`}>
      <button type="button" className="mfold-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Hide" : label}</button>
      <div className="mfold-body">{children}</div>
    </div>
  );
}
