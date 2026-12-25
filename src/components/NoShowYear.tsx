import type { ChartConfiguration } from "chart.js";
import { datesBetween, num } from "../domain";
import type { NoShow } from "../noshow";
import Chart from "./Chart";
import { NoShowDelta, type NoShowStat } from "./NoShowDelta";

/** 부도율관리의 「전년과 비교」: 지표 표와, 달마다(짧은 기간은 날마다) 부도횟수 그래프. */
export default function NoShowYear({ stats, now, was, dates, wasDates, unfinished }: { stats: NoShowStat[]; now: NoShow[]; was: NoShow[]; dates: [string, string]; wasDates: [string, string]; unfinished: boolean }) {
  const y = `${dates[0].slice(0, 4)}년`, py = `${wasDates[0].slice(0, 4)}년`, a = datesBetween(...dates), b = datesBetween(...wasDates), months = a.length > 62;
  const keys = months ? [...new Set(a.map(d => d.slice(5, 7)))] : a.map((_, i) => String(i));
  const count = (l: NoShow[], days: string[]) => { const m = new Map<string, number>(), at = new Map(days.map((d, i) => [d, String(i)])); for (const x of l) { const k = months ? x.date.slice(5, 7) : at.get(x.date); if (k !== undefined) m.set(k, (m.get(k) ?? 0) + x.times); } return keys.map(k => m.get(k) ?? 0); };
  const chart: ChartConfiguration = {
    type: "bar",
    data: { labels: keys.map(k => (months ? `${Number(k)}월` : `${Number(a[Number(k)].slice(5, 7))}/${Number(a[Number(k)].slice(8))}`)), datasets: [
      { label: py, data: count(was, b), backgroundColor: "#C9D6DE", borderRadius: 3 }, { label: y, data: count(now, a), backgroundColor: "#A9446B", borderRadius: 3 },
    ] },
    options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
  };
  return (
    <section aria-label="전년과 비교" className="mt-3 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
      <h2 className="font-semibold">전년과 비교 <span className="ml-1 text-[13px] font-normal text-[#7C93A2]">{y}과 {py} 같은 기간</span></h2>
      {!was.length && <p className="mt-2 text-[15px] text-[#7C93A2]">작년 같은 기간에는 부도 기록이 없어요. 엑셀 업로드로 지난 기록을 넣으면 비교할 수 있어요.</p>}
      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <table className="w-full self-start text-[15px]">
          <thead className="bg-[#F5F8FA] text-[13px] text-[#5B7180]"><tr><th className="px-2 py-1.5 text-left font-medium">지표</th><th className="px-2 text-right font-medium">{py}</th><th className="px-2 text-right font-medium">{y}</th><th className="px-2 text-right font-medium">변화</th></tr></thead>
          <tbody>{stats.map(s => <tr key={s.label} className="border-t border-[#E6ECF0] tabular-nums"><th scope="row" className="px-2 py-1.5 text-left font-medium">{s.label}</th><td className="px-2 text-right text-[#5B7180]">{num(s.was)}{s.unit}</td><td className="px-2 text-right font-semibold">{num(s.now)}{s.unit}</td><td className="px-2 text-right"><NoShowDelta s={s} /></td></tr>)}</tbody>
        </table>
        <div className="min-w-0"><p className="mb-1 text-[13px] text-[#5B7180]">{months ? "달마다" : "날마다"} 부도횟수(회)</p><Chart config={chart} label="작년과 올해 부도횟수" height={240} />
          {unfinished && <p className="mt-1 text-[13px] text-[#7C93A2]">이 기간은 아직 끝나지 않아 올해 숫자는 오늘까지예요. 작년은 기간 전체예요.</p>}</div>
      </div>
    </section>
  );
}
