// A small renderer for the repository's own write-ups (docs/*.md): headings, paragraphs, lists,
// tables, bold, inline code and links. Read at build or revalidation time, never per visitor.
import { Fragment, type ReactNode } from "react";
import fs from "node:fs";
import path from "node:path";

export const mdSlug = (t: string) => t.toLowerCase().split(/[:(,]/)[0].replace(/[^a-z0-9 ]+/g, "").trim().replace(/\s+/g, "-");

function inline(t: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(t))) {
    if (m.index > last) out.push(t.slice(last, m.index));
    const g = m[0];
    if (g.startsWith("`")) out.push(<code key={`${key}-${i++}`}>{g.slice(1, -1)}</code>);
    else if (g.startsWith("**")) out.push(<b key={`${key}-${i++}`}>{inline(g.slice(2, -2), i)}</b>);
    else { const mm = /\[([^\]]+)\]\(([^)]+)\)/.exec(g)!; out.push(<a key={`${key}-${i++}`} href={mm[2]} rel="noopener">{mm[1]}</a>); }
    last = m.index + g.length;
  }
  if (last < t.length) out.push(t.slice(last));
  return out;
}

export function readDoc(file: string): string | null {
  try { return fs.readFileSync(path.join(process.cwd(), "docs", file), "utf8"); } catch { return null; }
}

export function Markdown({ src, skipTitle = true }: { src: string; skipTitle?: boolean }) {
  const lines = src.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0, n = 0;
  while (i < lines.length) {
    const L = lines[i];
    if (!L.trim()) { i++; continue; }
    if (L.startsWith("# ")) { if (!skipTitle) blocks.push(<h1 key={n++}>{inline(L.slice(2))}</h1>); i++; continue; }
    if (L.startsWith("## ")) { const t = L.slice(3); blocks.push(<h2 key={n++} id={mdSlug(t)}>{inline(t)}</h2>); i++; continue; }
    if (L.startsWith("### ")) { blocks.push(<h3 key={n++}>{inline(L.slice(4))}</h3>); i++; continue; }
    if (L.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) { rows.push(lines[i].split("|").slice(1, -1).map((c) => c.trim())); i++; }
      const [head, , ...body] = rows;
      blocks.push(
        <div className="tbl-wrap" key={n++}>
          <table className="tbl">
            <thead><tr>{head.map((h, j) => <th key={j}>{inline(h)}</th>)}</tr></thead>
            <tbody>{body.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className={k > 0 && /^[\d$.,/ kM%-]+$/.test(c) ? "num" : ""}>{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    const li = /^(\s*)(-|\d+\.) (.*)$/.exec(L);
    if (li) {
      const ordered = /\d/.test(li[2]);
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^(-|\d+\.) (.*)$/.exec(lines[i]);
        if (m) { items.push(m[2]); i++; }
        else if (/^\s+\S/.test(lines[i]) && items.length) { items[items.length - 1] += " " + lines[i].trim(); i++; }
        else break;
      }
      const Tag = ordered ? "ol" : "ul";
      blocks.push(<Tag key={n++}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</Tag>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#|\||- |\d+\. )/.test(lines[i])) { para.push(lines[i].trim()); i++; }
    blocks.push(<p key={n++}>{inline(para.join(" "))}</p>);
  }
  return <div className="prose-md">{blocks.map((b, k) => <Fragment key={k}>{b}</Fragment>)}</div>;
}
