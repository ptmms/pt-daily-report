import type { ReactNode } from "react";
import { type Kpi, delta, fmtU } from "../../lib/analysis";

export const PALETTE = ["#0E6B78", "#2D5596", "#6A4C9C", "#B7791F", "#2F855A", "#C0352B", "#4A5568", "#D53F8C", "#3182CE", "#805AD5"];

export function Card({ title, sub, children, className = "" }: { title: string; sub?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] ${className}`}>
      <h2 className="font-semibold">{title}{sub && <span className="ml-2 text-[13px] font-normal text-[#7C93A2]">{sub}</span>}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** 숫자 카드. 비교 값이 있으면 좋아졌는지(초록)·나빠졌는지(빨강)를 함께 보여 준다. */
export function KpiCard({ k, value, compare, compareLabel = "지난 기간", strong }: { k: Kpi; value: number; compare?: number | null; compareLabel?: string; strong?: boolean }) {
  const dl = compare == null ? null : delta(value, compare, k.unit);
  const good = dl && dl.d !== 0 ? (dl.d > 0) !== !!k.lower : null;
  return (
    <div className={`rounded-lg p-3.5 shadow-[0_0_0_1px_#DCE5EA] ${strong ? "bg-[#10263A] text-white" : "bg-white"}`}>
      <p className={`text-[14px] ${strong ? "text-white/75" : "text-[#5B7180]"}`} title={k.hint}>{k.label}</p>
      <p className="mt-0.5 text-[24px] font-bold tabular-nums tracking-[-0.02em]">{fmtU(value, k.unit)}</p>
      {dl && (
        <p className={`mt-0.5 text-[13px] tabular-nums ${good == null ? (strong ? "text-white/60" : "text-[#8A9BA6]") : good ? (strong ? "text-[#8FE3B0]" : "text-[#1F7A45]") : strong ? "text-[#FFB4AA]" : "text-[#B3261E]"}`}>
          {compareLabel} {fmtU(compare!, k.unit)} · {dl.text}
        </p>
      )}
    </div>
  );
}

export function Insights({ items }: { items: { tone: "good" | "bad" | "info"; text: string }[] }) {
  if (!items.length) return <p className="text-[15px] text-[#7C93A2]">이 기간에는 짚을 만한 내용이 아직 없어요.</p>;
  const dot = { good: "bg-[#2F855A]", bad: "bg-[#C0352B]", info: "bg-[#2D5596]" };
  return (
    <ul className="grid gap-2">
      {items.map((it, i) => (
        <li key={i} className="flex gap-2.5 text-[15px] leading-relaxed [word-break:keep-all]">
          <span className={`mt-2 size-2 shrink-0 rounded-full ${dot[it.tone]}`} aria-hidden />{it.text}
        </li>
      ))}
    </ul>
  );
}

/** 많은 순 목록 + 가로 막대. */
export function RankList({ rows, unit = "건", empty = "적힌 내용이 없어요." }: { rows: [string, number][]; unit?: string; empty?: string }) {
  if (!rows.length) return <p className="py-4 text-center text-[15px] text-[#7C93A2]">{empty}</p>;
  const max = Math.max(...rows.map(r => r[1]), 1), total = rows.reduce((a, r) => a + r[1], 0);
  return (
    <ol className="grid gap-1.5">
      {rows.map(([l, v], i) => (
        <li key={l} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 text-[15px]">
          <span className="text-right text-[13px] text-[#8A9BA6]">{i + 1}</span>
          <div className="relative overflow-hidden rounded bg-[#F1F5F7] px-2 py-1">
            <div className="absolute inset-y-0 left-0 bg-[#CFE6EA]" style={{ width: `${(v / max) * 100}%` }} />
            <span className="relative [word-break:keep-all]">{l}</span>
          </div>
          <span className="tabular-nums"><b>{v.toLocaleString("ko-KR")}</b>{unit} <span className="text-[13px] text-[#8A9BA6]">{Math.round((v / total) * 100)}%</span></span>
        </li>
      ))}
    </ol>
  );
}
