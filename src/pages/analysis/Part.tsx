import { useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import { PARTS, PART_COLOR } from "../../domain";
import { KPI, KPIS, aggregate, fmtU, top } from "../../lib/analysis";
import { partInsights } from "../../lib/insights";
import { ActivityCard, Card, FeeRanks, YearCompare, Insights, KpiCard, MissedRank, RankList } from "./ui";
import Tip from "../../components/Tip";
import { HELP, KPI_HELP } from "../../lib/help";
import { useCap } from "../../lib/xl/cap";
import { useAnalysis } from "./Layout";

const RADAR = ["perDay", "feePerDay", "score", "missRate", "endRate"];
const CARDS = ["treated", "perDay", "missRate", "feePerDay", "score", "endRate"];

export default function Part() {
  const { cfg, members, cur, prev, yearly, was, unfinished } = useAnalysis(), cap = useCap();
  const [sel, setSel] = useState("");
  const r = useMemo(() => {
    const team = aggregate(cur.idx, members, cur.dates, cfg);
    const parts = [...PARTS, "관리"].map(part => ({ part, list: members.filter(m => m.part === part) })).filter(g => g.list.length).map(g => ({
      ...g, a: aggregate(cur.idx, g.list, cur.dates, cfg), p: prev ? aggregate(prev.idx, g.list, prev.dates, cfg) : null,
      people: g.list.map(m => ({ m, a: aggregate(cur.idx, [m], cur.dates, cfg) })),
    }));
    const lbl = cur.dates.map(d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`);
    const perDay: ChartConfiguration = {
      type: "bar",
      data: { labels: parts.map(g => g.part), datasets: [
        { label: "1인 1일 치료 환자(명)", data: parts.map(g => KPI.perDay.get(g.a)), backgroundColor: parts.map(g => PART_COLOR[g.part]), borderRadius: 4 },
      ] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } },
    };
    // 팀 평균을 100으로 놓고 비교한다. 미실시율은 낮을수록 좋으니 뒤집는다.
    const idxOf = (k: string, v: number) => { const t = KPI[k].get(team); if (!t) return 100; return KPI[k].lower ? Math.max(0, 200 - (v / t) * 100) : (v / t) * 100; };
    const radar: ChartConfiguration = {
      type: "radar",
      data: { labels: RADAR.map(k => (KPI[k].lower ? `${KPI[k].label}(낮을수록 바깥)` : KPI[k].label)), datasets: parts.filter(g => g.a.pd).map(g => ({
        label: g.part, data: RADAR.map(k => Math.round(idxOf(k, KPI[k].get(g.a)))), borderColor: PART_COLOR[g.part], backgroundColor: `${PART_COLOR[g.part]}22`, pointRadius: 3,
      })) },
      options: { plugins: { legend: { position: "bottom" } }, scales: { r: { min: 0, suggestedMax: 150, ticks: { display: false, stepSize: 50 } } } },
    };
    const trend: ChartConfiguration = {
      type: "line",
      data: { labels: lbl, datasets: parts.map(g => ({ label: g.part, data: cur.dates.map(d => { const x = g.a.byDate.get(d); return x?.pd ? x.treated / x.pd : null; }), borderColor: PART_COLOR[g.part], backgroundColor: PART_COLOR[g.part], spanGaps: true, pointRadius: 2, tension: 0 })) },
      options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true } } },
    };
    const fee: ChartConfiguration = {
      type: "doughnut",
      data: { labels: parts.map(g => g.part), datasets: [{ data: parts.map(g => g.a.fee), backgroundColor: parts.map(g => PART_COLOR[g.part]) }] },
      options: { plugins: { legend: { position: "bottom" } } },
    };
    return { team, parts, charts: { perDay, radar, trend, fee } };
  }, [cfg, members, cur, prev]);

  const one = r.parts.find(g => g.part === sel) ?? r.parts[0];
  // 엑셀에는 모든 치료실을 차례로 넣는다.
  const detail = useMemo(() => (cap ? r.parts : one ? [one] : []).map(g => ({ chosen: g, ins: partInsights(g, r.team) })), [cap, one, r]);

  if (!r.team.pd) return <p className="rounded-lg bg-white p-8 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">이 기간에는 보고가 없어요. 기간을 바꿔 보세요.</p>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card title="치료실 비교" sub="팀 전체 줄과 함께 봐요">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[15px]">
            <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]">
              <tr>
                <th className="px-3 py-2 text-left font-medium">치료실</th>
                <th className="px-3 py-2 text-right font-medium">인원</th>
                <th className="px-3 py-2 text-right font-medium">보고한 날</th>
                {KPIS.map(k => <th key={k.key} className="px-3 py-2 text-right font-medium" ><Tip text={KPI_HELP[k.key]}>{k.label}</Tip></th>)}
              </tr>
            </thead>
            <tbody>
              {[...r.parts.map(g => ({ key: g.part, color: PART_COLOR[g.part], n: g.list.length, a: g.a })), { key: "팀 전체", color: "#10263A", n: members.length, a: r.team }].map(row => (
                <tr key={row.key} onClick={() => row.key !== "팀 전체" && setSel(row.key)}
                  className={`border-t border-[#E6ECF0] ${row.key === "팀 전체" ? "border-t-2 border-t-[#10263A] font-semibold" : `cursor-pointer ${!cap && one?.part === row.key ? "bg-[#E3F0F2]" : "hover:bg-[#F7FAFB]"}`}`}>
                  <th scope="row" className="px-3 py-2 text-left"><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: row.color }} />{row.key}</th>
                  <td className="px-3 py-2 text-right tabular-nums">{row.n}명</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.a.pd}</td>
                  {KPIS.map(k => <td key={k.key} className="px-3 py-2 text-right tabular-nums">{fmtU(k.get(row.a), k.unit)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card title="1인 1일 치료 환자"><Chart config={r.charts.perDay} label="치료실별 1인 1일 치료 환자" height={260} /></Card>
        <Card title="팀 평균 대비" sub="팀 평균 = 100"><Chart config={r.charts.radar} label="치료실별 팀 평균 대비" height={260} /></Card>
        <Card title="환산 수가 비중"><Chart config={r.charts.fee} label="치료실별 수가 비중" height={260} /></Card>
      </div>
      <Card title="날짜별 1인 치료 환자" sub="그날 보고한 사람 기준"><Chart config={r.charts.trend} label="치료실별 날짜별 추이" /></Card>

      {detail.map(({ chosen, ins }) => (
        <section key={cap ? chosen.part : "one"} className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-lg bg-[#EAF2F5] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-[18px] font-bold"><Tip text={HELP["치료실 자세히"]}>치료실 자세히</Tip></h2>
            {r.parts.map(g => (
              <button key={g.part} onClick={() => setSel(g.part)} aria-pressed={g.part === chosen.part}
                className={`rounded-full border px-3.5 py-1 text-[15px] font-medium ${g.part === chosen.part ? "border-transparent text-white" : "border-[#C9D6DE] bg-white text-[#3B5566]"}`}
                style={g.part === chosen.part ? { background: PART_COLOR[g.part] } : undefined}>{g.part}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {CARDS.map(k => <KpiCard key={k} k={KPI[k]} value={KPI[k].get(chosen.a)} compare={chosen.p?.pd ? KPI[k].get(chosen.p) : null} compareLabel={was} />)}
          </div>
          {yearly && prev && <YearCompare a={chosen.a} p={chosen.p} dates={cur.dates} prevDates={prev.dates} unfinished={unfinished} />}
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Card title={`${chosen.part} 짚어 볼 점`} help={HELP["짚어 볼 점"]}><Insights items={ins} /></Card>
            <Card title="팀원별" sub="한 사람당 하루 환자 많은 순">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-[15px]">
                  <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]"><tr>
                    <th className="px-3 py-2 text-left font-medium">이름</th>
                    {["perDay", "treated", "missRate", "fee", "score", "endRate"].map(k => <th key={k} className="px-3 py-2 text-right font-medium"><Tip text={KPI_HELP[k]}>{KPI[k].label}</Tip></th>)}
                  </tr></thead>
                  <tbody>
                    {[...chosen.people].sort((x, y) => KPI.perDay.get(y.a) - KPI.perDay.get(x.a)).map(({ m, a }) => (
                      <tr key={m.id} className="border-t border-[#E6ECF0]">
                        <th scope="row" className="px-3 py-1.5 text-left font-medium">{m.name}</th>
                        {["perDay", "treated", "missRate", "fee", "score", "endRate"].map(k => <td key={k} className="px-3 py-1.5 text-right tabular-nums">{a.pd ? fmtU(KPI[k].get(a), KPI[k].unit) : <span className="text-[#C2CFD7]">보고 없음</span>}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 lg:grid-cols-3">
            <MissedRank a={chosen.a} />
            <FeeRanks a={chosen.a} cfg={cfg} />
            <Card title="환자사건"><RankList rows={top(chosen.a.incidents, cap ? 99 : 5)} empty="환자사건이 없어요." /></Card>
          </div>
          <ActivityCard key={chosen.part} members={chosen.list} />
        </section>
      ))}
    </div>
  );
}
