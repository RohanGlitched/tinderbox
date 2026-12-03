"use client";
import Link from "next/link";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="wrap" style={{ padding: "72px 24px 90px" }}>
      <p className="eyebrow">Something went wrong</p>
      <h1 className="hero-h" style={{ marginTop: 14, fontSize: 40, maxWidth: "20ch" }}>This page could not be drawn</h1>
      <p className="lede" style={{ marginTop: 14, maxWidth: "60ch", fontSize: 16 }}>The ratings are stored and sealed, so nothing is lost. Try again, or open the board or the health page.</p>
      <div className="row" style={{ marginTop: 22 }}>
        <button type="button" className="btn primary" onClick={() => reset()}>Try again</button>
        <Link className="btn" href="/board">Open the board</Link>
        <a className="btn" href="/api/v1/health">Health</a>
      </div>
    </div>
  );
}
