import { type PointerEvent as ReactPointerEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { won } from "../domain";
import { useCap } from "../lib/xl/cap";

export type RankRow = { label: string; count: number; people: number; money?: number };
type By = "money" | "count" | "people";
const BY: [By, string][] = [["money", "금액"], ["count", "건수"], ["people", "인원"]];
/** 한 번에 보이는 줄 수 */
const SHOWN = 5;

/** 금액·건수·인원으로 줄 세우는 목록. 다섯 줄이 보이고, 나머지는 끌거나 굴려서 본다. 금액이 없는 목록(미실시 사유)은 건수와 인원만 고른다. */
export default function SortRank({ label, rows, empty = "적힌 내용이 없어요.", note }: { label: string; rows: RankRow[]; empty?: string; note?: ReactNode }) {
  const [by, setBy] = useState<By>("count"), [down, setDown] = useState(true);
  const paid = rows.some(r => r.money !== undefined);
  const list = useMemo(() => [...rows].sort((a, b) => ((b[by] ?? 0) - (a[by] ?? 0)) * (down ? 1 : -1) || a.label.localeCompare(b.label, "ko")), [rows, by, down]);
  const cap = useCap(), box = useRef<HTMLOListElement>(null), held = useRef<{ y: number; top: number } | null>(null);
  if (!rows.length) return <p className="py-4 text-center text-[15px] text-[#7C93A2]">{empty}</p>;
  const max = Math.max(...rows.map(r => r[by] ?? 0), 1), total = rows.reduce((n, r) => n + (r[by] ?? 0), 0), row = 46, more = !cap && rows.length > SHOWN;
  // 터치는 원래 끌어서 굴러가므로 마우스만 따로 다룬다.
  const grab = (e: ReactPointerEvent<HTMLOListElement>) => { if (e.pointerType !== "mouse" || e.button !== 0 || !more) return; held.current = { y: e.clientY, top: box.current!.scrollTop }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: ReactPointerEvent) => { if (held.current) box.current!.scrollTop = held.current.top - (e.clientY - held.current.y); };
  const text = (r: RankRow, k: By) => (k === "money" ? (r.money ? won(r.money) : "금액 없음") : `${r[k].toLocaleString("ko-KR")}${k === "count" ? "건" : "명"}`);
  return (
    <div>
      {!cap && <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[13px]">
        <div role="radiogroup" aria-label={`${label} 정렬 기준`} className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
          {BY.filter(([k]) => paid || k !== "money").map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={by === k} onClick={() => setBy(k)} className={`border-l border-[#C9D6DE] px-2.5 py-1 first:border-l-0 ${by === k ? "bg-[#0E6B78] font-semibold text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{l}</button>)}
        </div>
        <button type="button" onClick={() => setDown(!down)} title={down ? "눌러서 적은 것부터 보기" : "눌러서 많은 것부터 보기"} className="rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 hover:border-[#0E6B78]">{down ? "내림차순 ▼" : "오름차순 ▲"}</button>
      </div>}
      <ol ref={box} tabIndex={more ? 0 : undefined} aria-label={label} onPointerDown={grab} onPointerMove={move} onPointerUp={() => { held.current = null; }} onPointerCancel={() => { held.current = null; }}
        style={{ maxHeight: cap ? undefined : row * SHOWN }} className={`overflow-y-auto overscroll-contain [scrollbar-width:thin] ${more ? "cursor-grab select-none pr-1.5 active:cursor-grabbing" : ""}`}>
        {list.map((r, i) => (
          <li key={r.label} style={{ height: row }} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 text-[15px]">
            <span className="text-right text-[13px] text-[#8A9BA6]">{i + 1}</span>
            <div className="relative overflow-hidden rounded bg-[#F1F5F7] px-2 py-1" title={r.label}>
              <div className="absolute inset-y-0 left-0 bg-[#CFE6EA]" style={{ width: `${((r[by] ?? 0) / max) * 100}%` }} />
              <span className="relative block truncate">{r.label}</span>
            </div>
            <span className="text-right leading-tight tabular-nums"><b className={by === "money" ? "text-[#8A5A00]" : ""}>{text(r, by)}</b> <span className="text-[13px] text-[#8A9BA6]">{total ? Math.round(((r[by] ?? 0) / total) * 100) : 0}%</span>
              <span className="block text-[12px] text-[#6B8392]">{BY.filter(([k]) => k !== by && (paid || k !== "money")).map(([k]) => text(r, k)).join(" · ")}</span></span>
          </li>
        ))}
      </ol>
      {more && <p className="mt-1.5 text-center text-[13px] text-[#7C93A2]">전체 {rows.length}개 · 끌어서 더 볼 수 있어요</p>}
      {note}
    </div>
  );
}
