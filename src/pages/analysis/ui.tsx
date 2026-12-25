import { type ReactNode, useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import { type Config, type Member, dateKo, num, stayOf, won } from "../../domain";
import type { RangeData } from "../../lib/adminData";
import { activityEntries } from "../../lib/insights";
import { type Agg, type Kpi, KPIS, delta, fmtU, sumOf, top, withFee } from "../../lib/analysis";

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

/** 많은 순 목록 + 가로 막대. 세 번째 값(금액)이 있으면 함께 보인다. */
export function RankList({ rows, unit = "건", empty = "적힌 내용이 없어요." }: { rows: [string, number, number?][]; unit?: string; empty?: string }) {
  if (!rows.length) return <p className="py-4 text-center text-[15px] text-[#7C93A2]">{empty}</p>;
  const max = Math.max(...rows.map(r => r[1]), 1), total = rows.reduce((a, r) => a + r[1], 0);
  return (
    <ol className="grid gap-1.5">
      {rows.map(([l, v, money], i) => (
        <li key={l} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 text-[15px]">
          <span className="text-right text-[13px] text-[#8A9BA6]">{i + 1}</span>
          <div className="relative overflow-hidden rounded bg-[#F1F5F7] px-2 py-1">
            <div className="absolute inset-y-0 left-0 bg-[#CFE6EA]" style={{ width: `${(v / max) * 100}%` }} />
            <span className="relative [word-break:keep-all]">{l}</span>
          </div>
          <span className="text-right leading-tight tabular-nums"><b>{v.toLocaleString("ko-KR")}</b>{unit} <span className="text-[13px] text-[#8A9BA6]">{Math.round((v / total) * 100)}%</span>
            {money !== undefined && <span className={`block text-[13px] ${money ? "font-semibold text-[#8A5A00]" : "text-[#A3B3BD]"}`}>{money ? won(money) : "금액 없음"}</span>}</span>
        </li>
      ))}
    </ol>
  );
}

/** 치료항목과 금액. 합계는 목록에 다 안 나온 항목까지 더한 것이다. */
export function FeeRank({ title, count, fees, note, n = 6 }: { title: string; count: Map<string, number>; fees: Map<string, number>; note?: string; n?: number }) {
  return (
    <Card title={title} sub="건수와 금액">
      {count.size > 0 && <p className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 rounded-md bg-[#FFF8E8] px-2.5 py-1.5 text-[14px]"><span className="text-[#6B5B2E]">금액 합계</span><b className="text-[17px] tabular-nums text-[#8A5A00]">{won(sumOf(fees))}</b></p>}
      <RankList rows={withFee(top(count, n), fees)} />
      {note && count.size > 0 && <p className="mt-2 text-[13px] leading-snug text-[#7C93A2] [word-break:keep-all]">{note}</p>}
    </Card>
  );
}
/** 마감 보고의 기타 활동: 긍정·부정 건수, 근태확인에 반영한 점수, 적은 사유. */
export function ActivityCard({ data, members, a }: { data: RangeData | null; members: Member[]; a: Agg }) {
  const list = useMemo(() => activityEntries(data, members), [data, members]);
  const [kind, setKind] = useState<"" | "긍정" | "부정">(""), [all, setAll] = useState(false);
  const good = a.activities.get("긍정") ?? 0, bad = a.activities.get("부정") ?? 0, shown = list.filter(x => !kind || x.kind === kind);
  const box = (k: "긍정" | "부정", n: number, c: string) => <button type="button" aria-pressed={kind === k} onClick={() => setKind(kind === k ? "" : k)} className={`rounded-md px-4 py-2 text-left ${kind === k ? "bg-[#E3F0F2] outline-2 outline-[#0E6B78]" : "bg-[#F5F8FA] hover:bg-[#EAF2F5]"}`}><span className="block text-[13px] text-[#5B7180]">{k}</span><b className="text-[20px] tabular-nums" style={{ color: c }}>{n}</b>건</button>;
  return (
    <Card title="기타 활동" sub="마감 보고에 적은 활동과 팀장이 수락한 점수">
      {!list.length ? <p className="text-[15px] text-[#7C93A2]">이 기간에는 적은 기타 활동이 없어요.</p> : <>
        <div className="flex flex-wrap gap-2">
          {box("긍정", good, "#1F7A45")}{box("부정", bad, "#B3261E")}
          <p className="rounded-md bg-[#FFF8E8] px-4 py-2"><span className="block text-[13px] text-[#6B5B2E]">근태확인에 반영한 점수</span><b className="text-[20px] tabular-nums text-[#8A5A00]">{a.activityPoints > 0 ? "+" : ""}{num(a.activityPoints)}</b>점</p>
        </div>
        <ul className="mt-3 grid gap-2 md:grid-cols-2">
          {(all ? shown : shown.slice(0, 10)).map(v => (
            <li key={v.key} className={`rounded-md border px-3 py-2 text-[15px] ${v.kind === "긍정" ? "border-[#BFE3CB] bg-[#F3FBF6]" : "border-[#F3C5BF] bg-[#FEF6F5]"}`}>
              <div className="flex flex-wrap items-center gap-2"><b>{v.kind}</b>{members.length > 1 && <span>{v.name}</span>}<span className="text-[13px] text-[#6B8392]">{v.state}</span><span className="ml-auto text-[13px] text-[#6B8392]">{dateKo(v.date)}</span></div>
              <p className="mt-1 whitespace-pre-wrap break-words">{v.reason || <span className="text-[#7C93A2]">사유 없음</span>}</p>
            </li>
          ))}
        </ul>
        {shown.length > 10 && <button type="button" onClick={() => setAll(!all)} className="mt-2 text-[14px] font-medium text-[#0B5862] underline underline-offset-2">{all ? "줄여서 보기" : `${shown.length}건 모두 보기`}</button>}
      </>}
    </Card>
  );
}
export const stayNote = (cfg: Config) => `입원은 1일 처방금액 × 입원환자 평균 치료일수 ${stayOf(cfg)}일${cfg.stayDays ? "" : cfg.stayAuto ? "(시작 전 보고로 계산)" : "(아직 기록이 없어 1일)"}, 외래는 1일 처방금액 × 일수로 계산했어요.`;

/** 전년과 비교를 켰을 때: 올해와 작년 같은 기간을 나란히 놓는다. */
export function YearCompare({ a, p, dates, prevDates, unfinished }: { a: Agg; p: Agg | null; dates: string[]; prevDates: string[]; /** 아직 끝나지 않은 기간 */ unfinished: boolean }) {
  const y = dates[0].slice(0, 4), py = (prevDates[0] ?? "").slice(0, 4), sub = `${y}년과 ${py}년 같은 기간`;
  if (!p?.pd) return <Card title="전년과 비교" sub={sub}><p className="py-4 text-center text-[15px] text-[#7C93A2]">작년 같은 기간에는 보고가 없어요. 엑셀로 지난 보고를 올리면 비교할 수 있어요.</p></Card>;
  const n = Math.max(dates.length, prevDates.length), day = (l: string[], i: number) => l[i];
  // 기간이 길면 달마다, 짧으면 날마다 견준다.
  const months = n > 62, keys = months ? [...new Set(dates.map(d => d.slice(5, 7)))] : Array.from({ length: n }, (_, i) => String(i));
  const sum = (x: Agg, l: string[], k: string) => (months ? l.filter(d => d.slice(5, 7) === k) : [day(l, Number(k))]).reduce((t, d) => t + (x.byDate.get(d)?.treated ?? 0), 0);
  const label = (k: string) => { const d = dates[Number(k)] ?? prevDates[Number(k)]; return months ? `${Number(k)}월` : `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`; };
  const chart: ChartConfiguration = {
    type: "bar",
    data: { labels: keys.map(label), datasets: [
      { label: `${py}년`, data: keys.map(k => sum(p, prevDates, k)), backgroundColor: "#C9D6DE", borderRadius: 3 },
      { label: `${y}년`, data: keys.map(k => sum(a, dates, k)), backgroundColor: "#0E6B78", borderRadius: 3 },
    ] },
    options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
  };
  return (
    <Card title="전년과 비교" sub={sub}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <table className="w-full self-start text-[14px]">
          <thead className="bg-[#F5F8FA] text-[13px] text-[#5B7180]"><tr><th className="px-2 py-1.5 text-left font-medium">지표</th><th className="px-2 text-right font-medium">{py}년</th><th className="px-2 text-right font-medium">{y}년</th><th className="px-2 text-right font-medium">변화</th></tr></thead>
          <tbody>{KPIS.map(k => { const d = delta(k.get(a), k.get(p), k.unit), good = d.d ? (d.d > 0) !== !!k.lower : null; return (
            <tr key={k.key} className="border-t border-[#E6ECF0] tabular-nums"><th scope="row" className="px-2 py-1 text-left font-medium">{k.label}</th><td className="px-2 text-right text-[#5B7180]">{fmtU(k.get(p), k.unit)}</td><td className="px-2 text-right font-semibold">{fmtU(k.get(a), k.unit)}</td><td className={`px-2 text-right ${good === null ? "text-[#8A9BA6]" : good ? "text-[#1F7A45]" : "text-[#B3261E]"}`}>{d.text}</td></tr>
          ); })}</tbody>
        </table>
        <div className="min-w-0"><p className="mb-1 text-[13px] text-[#5B7180]">{months ? "달마다" : "날마다"} 치료 환자(명)</p><Chart config={chart} label="작년과 올해 치료 환자" height={320} />
          {unfinished && <p className="mt-1 text-[13px] text-[#7C93A2]">이 기간은 아직 끝나지 않아 올해 숫자는 오늘까지예요. 작년은 기간 전체예요.</p>}</div>
      </div>
    </Card>
  );
}
