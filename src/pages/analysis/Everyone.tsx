import { useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import { PARTS, PART_COLOR } from "../../domain";
import { KPI, KPIS, aggregate, fmtU } from "../../lib/analysis";
import { useAnalysis } from "./Layout";
import { ActivityCard, Card } from "./ui";

/** 개인별 분석의 「팀원전체」. 모든 팀원을 한 표와 그래프로 견준다. 지표를 누르면 그 순서로 줄 세우고, 이름을 누르면 그 사람 화면으로 간다. */
export default function Everyone({ onPick }: { onPick: (id: number) => void }) {
  const { cfg, members, cur, prev, data, was } = useAnalysis();
  const [by, setBy] = useState("");
  const { all, team } = useMemo(() => ({
    team: aggregate(cur.idx, members, cur.dates, cfg),
    all: [...PARTS, "관리"].flatMap(part => members.filter(m => m.part === part)).map(m => ({ m, a: aggregate(cur.idx, [m], cur.dates, cfg), p: prev ? aggregate(prev.idx, [m], prev.dates, cfg) : null })),
  }), [cfg, members, cur, prev]);
  const k = KPI[by || "perDay"];
  const rows = useMemo(() => (by ? [...all].sort((x, y) => (y.a.pd ? 1 : 0) - (x.a.pd ? 1 : 0) || (KPI[by].get(y.a) - KPI[by].get(x.a)) * (KPI[by].lower ? -1 : 1)) : all), [all, by]);
  const chart = useMemo((): ChartConfiguration => {
    const list = rows.filter(x => x.a.pd), hasOld = list.some(x => x.p?.pd);
    return {
      type: "bar",
      data: { labels: list.map(x => x.m.name), datasets: [
        ...(hasOld ? [{ label: was, data: list.map(x => (x.p?.pd ? k.get(x.p) : 0)), backgroundColor: "#C9D6DE", borderRadius: 3 }] : []),
        { label: "이번 기간", data: list.map(x => k.get(x.a)), backgroundColor: list.map(x => PART_COLOR[x.m.part]), borderRadius: 3 },
      ] },
      options: { plugins: { legend: { display: hasOld, position: "bottom" } }, scales: { y: { beginAtZero: true } } },
    };
  }, [rows, k, was]);
  if (!team.pd) return <p className="rounded-lg bg-white p-8 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">이 기간에는 보고가 없어요. 기간을 바꿔 보세요.</p>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card title="팀원 전체 비교" sub="지표를 누르면 좋은 순서로 줄 세워요. 이름을 누르면 그 사람만 봐요">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-[15px]">
            <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]"><tr>
              <th className="sticky left-0 bg-[#F5F8FA] px-3 py-2 text-left font-medium"><button type="button" onClick={() => setBy("")} className={by ? "underline underline-offset-2" : "font-bold text-[#10263A]"}>이름</button></th>
              <th className="px-3 py-2 text-right font-medium">보고한 날</th>
              {KPIS.map(x => <th key={x.key} aria-sort={by === x.key ? (x.lower ? "ascending" : "descending") : undefined} className="px-3 py-2 text-right font-medium" title={x.hint}><button type="button" onClick={() => setBy(x.key)} className={`hover:underline ${by === x.key ? "font-bold text-[#0B5862]" : ""}`}>{x.label}{by === x.key && (x.lower ? " ▲" : " ▼")}</button></th>)}
            </tr></thead>
            <tbody>
              {rows.map(({ m, a }) => (
                <tr key={m.id} className="group border-t border-[#E6ECF0] hover:bg-[#F7FAFB]">
                  <th scope="row" className="sticky left-0 whitespace-nowrap bg-white px-3 py-2 text-left font-medium group-hover:bg-[#F7FAFB]"><button type="button" onClick={() => onPick(m.id)} className="underline-offset-4 hover:underline"><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: PART_COLOR[m.part] }} />{m.name}</button></th>
                  <td className="px-3 py-2 text-right tabular-nums">{a.pd}</td>
                  {KPIS.map(x => <td key={x.key} className={`px-3 py-2 text-right tabular-nums ${by === x.key ? "bg-[#EEF6F7] font-semibold" : ""}`}>{a.pd ? fmtU(x.get(a), x.unit) : <span className="text-[#C2CFD7]">-</span>}</td>)}
                </tr>
              ))}
              <tr className="border-t-2 border-t-[#10263A] font-semibold"><th scope="row" className="sticky left-0 bg-white px-3 py-2 text-left">팀 전체</th><td className="px-3 py-2 text-right tabular-nums">{team.pd}</td>{KPIS.map(x => <td key={x.key} className="px-3 py-2 text-right tabular-nums">{fmtU(x.get(team), x.unit)}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </Card>
      <Card title={k.label} sub={`팀원별(${k.unit})`}><Chart config={chart} label={`팀원별 ${k.label}`} height={300} /></Card>
      <ActivityCard data={data} members={members} a={team} />
    </div>
  );
}
