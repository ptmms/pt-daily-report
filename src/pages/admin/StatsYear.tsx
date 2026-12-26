import { useMemo } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import Tip from "../../components/Tip";
import { useRange } from "../../lib/adminData";
import { delta } from "../../lib/analysis";
import { EXTRA_STATS, isRate } from "../../lib/extraStats";
import { HELP, itemHelp } from "../../lib/help";
import { ALL_ITEMS, type Chosen, type Mode, type StatPick, type View, fmt, statView } from "./StatsView";

const WAS = "#C9D6DE", NOW = "#0E6B78";
const th = "px-2 py-1.5 text-right font-medium", td = "px-2 py-1.5 text-right";
/** 기간을 부르는 말. 해를 넘기면 두 해를 함께 적는다. */
const yearOf = (from: string, to: string) => { const a = from.slice(0, 4), b = to.slice(0, 4); return a === b ? `${a}년` : `${a}~${b}년`; };

type Props = { view: View; chosen: Chosen; mode: Mode; extra?: boolean; /** 아직 끝나지 않은 기간 */ unfinished: boolean; onItem?: (k: string) => void };

/** 통계의 「전년과 비교」: 모든 항목의 작년·올해 표와, 고른 항목의 치료실(팀원)별·날짜별 비교. 화면과 엑셀이 같이 쓴다. */
export function YearCard({ view, was, chosen, mode, extra, unfinished, onItem }: Props & { was: View }) {
  const c = useMemo(() => {
    const val = (v: View, g: View["total"], key: string, days?: string[]) => { const x = v.cell(g, key, days); return { v: mode === "sum" ? x.sum : x.avg, has: x.days > 0 || x.sum !== 0 }; };
    const rows = (extra ? EXTRA_STATS : view.items).map(i => ({ ...i, a: val(view, view.total, i.key).v, b: val(was, was.total, i.key).v }));
    const all = chosen.key === ALL_ITEMS, a = view.dates, b = was.dates;
    const groups = all ? [] : view.groups.map(g => { const old = was.groups.find(x => x.label === g.label); return { label: g.label, color: g.color, a: val(view, g, chosen.key), b: old ? val(was, old, chosen.key) : { v: 0, has: false } }; });
    // 두 달을 넘으면 달마다, 짧으면 날마다 견준다. 달은 해를 붙여 짝짓는다(해를 넘기는 기간도 섞이지 않게).
    const months = Math.max(a.length, b.length) > 62, by = (l: string[]) => { const m = new Map<string, string[]>(); for (const d of l) { const k = d.slice(0, 7), x = m.get(k); if (x) x.push(d); else m.set(k, [d]); } return m; };
    const am = by(a), bm = by(b), last = (k: string) => `${Number(k.slice(0, 4)) - 1}${k.slice(4)}`, many = am.size > 12;
    const spots = months ? [...am.keys()].map(k => ({ label: many ? `${k.slice(2, 4)}.${Number(k.slice(5))}` : `${Number(k.slice(5))}월`, a: am.get(k) ?? [], b: bm.get(last(k)) ?? [] }))
      : Array.from({ length: Math.max(a.length, b.length) }, (_, i) => { const d = a[i] ?? b[i]; return { label: `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`, a: a[i] ? [a[i]] : [], b: b[i] ? [b[i]] : [] }; });
    const flow = all ? [] : spots.map(s => ({ label: s.label, a: val(view, view.total, chosen.key, s.a).v, b: val(was, was.total, chosen.key, s.b).v }));
    return { all, rows, groups, flow, months, has: was.cell(was.total, "am830").days > 0 };
  }, [view, was, chosen.key, mode, extra]);
  const y = yearOf(view.dates[0], view.dates[view.dates.length - 1]), py = yearOf(was.dates[0], was.dates[was.dates.length - 1]);
  const bars = (l: { label: string; a: number; b: number }[]): ChartConfiguration => ({
    type: "bar",
    data: { labels: l.map(x => x.label), datasets: [{ label: py, data: l.map(x => x.b), backgroundColor: WAS, borderRadius: 3 }, { label: y, data: l.map(x => x.a), backgroundColor: NOW, borderRadius: 3 }] },
    options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true } } },
  });
  const change = (a: number, b: number, key: string) => { const d = delta(a, b, isRate(key) ? "%" : ""); return <span className={d.d > 0 ? "text-[#0B5862]" : d.d < 0 ? "text-[#9A5B00]" : "text-[#8A9BA6]"}>{d.d ? d.text : "변화 없음"}</span>; };
  const head = (first: string) => <thead className="bg-[#F5F8FA] text-[13px] text-[#5B7180]"><tr><th className="px-2 py-1.5 text-left font-medium">{first}</th><th className={th}>{py}</th><th className={th}>{y}</th><th className={th}>변화</th></tr></thead>;
  const how = mode === "sum" ? "합계" : "평균", who = view.groups.length === 1 ? view.groups[0].label : view.total.label;

  return (
    <section aria-label="전년과 비교" className="rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
      <h2 className="font-semibold"><Tip text={HELP["통계 전년과 비교"]}>전년과 비교</Tip> <span className="ml-1 text-[13px] font-normal text-[#7C93A2]">{y}과 {py} 같은 기간 · {who} · {how}</span></h2>
      {!c.has ? <p className="py-6 text-center text-[15px] text-[#7C93A2] [word-break:keep-all]">작년 같은 기간에는 보고가 없어요. 엑셀로 지난 보고를 올리면 비교할 수 있어요.</p> : (<>
        {unfinished && <p className="mt-1 text-[13px] text-[#7C93A2]">이 기간은 아직 끝나지 않아 {y} 숫자는 오늘까지예요. {py}은 기간 전체예요.</p>}
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <table className="w-full self-start text-[14px]">
            {head("항목")}
            <tbody>{c.rows.map(r => (
              <tr key={r.key} onClick={() => onItem?.(r.key)} className={`border-t border-[#E6ECF0] tabular-nums ${onItem ? "cursor-pointer" : ""} ${r.key === chosen.key ? "bg-[#E3F0F2]" : "hover:bg-[#F7FAFB]"}`}>
                <th scope="row" className="px-2 py-1.5 text-left font-medium"><Tip text={itemHelp(r.key, r.label)}>{r.label}</Tip></th>
                <td className={`${td} text-[#5B7180]`}>{fmt(r.b, r.key)}</td><td className={`${td} font-semibold`}>{fmt(r.a, r.key)}</td><td className={td}>{change(r.a, r.b, r.key)}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className="grid min-w-0 content-start gap-5">
            {c.all ? <figure><figcaption className="mb-1 text-[14px] font-semibold">항목별 {how} <span className="font-normal text-[#7C93A2]">환산 수가는 단위가 달라 빼요</span></figcaption>
              <Chart config={bars(c.rows.filter(r => r.key !== "fee"))} label="작년과 올해 항목별 비교" height={340} /></figure> : (<>
              {c.groups.length > 1 && <figure><figcaption className="mb-1 text-[14px] font-semibold">{chosen.label} {how} <span className="font-normal text-[#7C93A2]">비교하는 치료실·팀원마다</span></figcaption>
                <Chart config={bars(c.groups.map(g => ({ label: g.label, a: g.a.v, b: g.b.v })))} label={`작년과 올해 ${chosen.label} 비교`} height={260} /></figure>}
              <figure><figcaption className="mb-1 text-[14px] font-semibold">{chosen.label} {how} <span className="font-normal text-[#7C93A2]">{c.months ? "달마다" : "날마다"}</span></figcaption>
                <Chart config={bars(c.flow)} label={`작년과 올해 ${chosen.label} 흐름`} height={260} /></figure>
              {c.groups.length > 1 && <table className="w-full text-[14px]">
                {head(chosen.label)}
                <tbody>{c.groups.map(g => (
                  <tr key={g.label} className="border-t border-[#E6ECF0] tabular-nums">
                    <th scope="row" className="px-2 py-1.5 text-left font-medium" style={{ color: g.color }}>{g.label}</th>
                    <td className={`${td} text-[#5B7180]`}>{g.b.has ? fmt(g.b.v, chosen.key) : "기록 없음"}</td><td className={`${td} font-semibold`}>{g.a.has ? fmt(g.a.v, chosen.key) : "기록 없음"}</td><td className={td}>{g.a.has && g.b.has ? change(g.a.v, g.b.v, chosen.key) : "-"}</td>
                  </tr>
                ))}</tbody>
              </table>}
            </>)}
          </div>
        </div>
      </>)}
    </section>
  );
}

/** 켰을 때만 작년 자료를 읽는다. */
export default function StatsYear({ from, to, pick, ...rest }: Props & { from: string; to: string; pick: StatPick }) {
  const { data, error, stale } = useRange(from, to);
  const was = useMemo(() => (data && !stale ? statView(data, from, to, pick) : null), [data, stale, from, to, pick]);
  if (!was) return error ? <p role="alert" className="rounded-lg bg-white p-4 text-[#A42A22] shadow-[0_0_0_1px_#DCE5EA]">작년 자료를 읽지 못했어요. {error}</p> : <div className="h-[260px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" />;
  return <YearCard {...rest} was={was} />;
}
