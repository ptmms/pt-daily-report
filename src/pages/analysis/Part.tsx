import { useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import { PARTS, PART_COLOR, num } from "../../domain";
import { KPI, KPIS, aggregate, fmtU, josa, top } from "../../lib/analysis";
import { Card, Insights, KpiCard, RankList } from "./ui";
import { useAnalysis } from "./Layout";

const RADAR = ["perDay", "feePerDay", "score", "missRate", "endRate"];
const CARDS = ["treated", "perDay", "missRate", "feePerDay", "score", "endRate"];

export default function Part() {
  const { cfg, members, cur, prev } = useAnalysis();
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

  const chosen = r.parts.find(g => g.part === sel) ?? r.parts[0];
  const ins = useMemo(() => {
    const out: { tone: "good" | "bad" | "info"; text: string }[] = [];
    if (!chosen?.a.pd) return out;
    const a = chosen.a, t = r.team;
    const cmp = (k: string) => { const v = KPI[k].get(a), tv = KPI[k].get(t); if (!tv) return; const pp = KPI[k].unit === "%"; const d = pp ? v - tv : Math.round(((v - tv) / tv) * 100); if (Math.abs(d) < (pp ? 1 : 5)) return; const better = (d > 0) !== !!KPI[k].lower; out.push({ tone: better ? "good" : "bad", text: `${josa(KPI[k].label, "이", "가")} 팀 평균(${fmtU(tv, KPI[k].unit)})보다 ${pp ? `${num(Math.abs(d))}%p` : `${Math.abs(d)}%`} ${d > 0 ? "높아요" : "낮아요"} (${fmtU(v, KPI[k].unit)}).` }); };
    cmp("perDay"); cmp("feePerDay"); cmp("missRate"); cmp("score");
    const share = t.b.treated ? Math.round(((a.b.treated ?? 0) / t.b.treated) * 100) : 0;
    out.push({ tone: "info", text: `팀 전체 치료 환자의 ${share}%를 ${chosen.part}에서 봤어요(${chosen.list.length}명).` });
    const ppl = chosen.people.filter(x => x.a.pd).sort((x, y) => KPI.perDay.get(y.a) - KPI.perDay.get(x.a));
    if (ppl.length > 1) out.push({ tone: "info", text: `${chosen.part} 안에서 한 사람당 하루 환자는 ${ppl[0].m.name} ${num(KPI.perDay.get(ppl[0].a))}명 ~ ${ppl[ppl.length - 1].m.name} ${num(KPI.perDay.get(ppl[ppl.length - 1].a))}명이에요.` });
    const rs = top(a.reasons, 1)[0];
    if (rs) out.push({ tone: "info", text: `미실시 사유는 「${rs[0]}」${josa(rs[0], "이", "가").slice(rs[0].length)} 가장 많아요(${rs[1]}명).` });
    if (a.pd > a.ended) out.push({ tone: "bad", text: `마감 보고가 빠진 날이 ${a.pd - a.ended}번 있어요.` });
    return out;
  }, [chosen, r.team]);

  if (!r.team.pd) return <p className="rounded-lg bg-white p-8 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">이 기간에는 보고가 없어요. 기간을 바꿔 보세요.</p>;
  return (
    <div className="grid gap-4">
      <Card title="치료실 비교" sub="팀 전체 줄과 함께 봐요">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[15px]">
            <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]">
              <tr>
                <th className="px-3 py-2 text-left font-medium">치료실</th>
                <th className="px-3 py-2 text-right font-medium">인원</th>
                <th className="px-3 py-2 text-right font-medium">보고한 날</th>
                {KPIS.map(k => <th key={k.key} className="px-3 py-2 text-right font-medium" title={k.hint}>{k.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {[...r.parts.map(g => ({ key: g.part, color: PART_COLOR[g.part], n: g.list.length, a: g.a })), { key: "팀 전체", color: "#10263A", n: members.length, a: r.team }].map(row => (
                <tr key={row.key} onClick={() => row.key !== "팀 전체" && setSel(row.key)}
                  className={`border-t border-[#E6ECF0] ${row.key === "팀 전체" ? "border-t-2 border-t-[#10263A] font-semibold" : `cursor-pointer ${chosen?.part === row.key ? "bg-[#E3F0F2]" : "hover:bg-[#F7FAFB]"}`}`}>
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
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card title="1인 1일 치료 환자"><Chart config={r.charts.perDay} label="치료실별 1인 1일 치료 환자" height={260} /></Card>
        <Card title="팀 평균 대비" sub="팀 평균 = 100"><Chart config={r.charts.radar} label="치료실별 팀 평균 대비" height={260} /></Card>
        <Card title="환산 수가 비중"><Chart config={r.charts.fee} label="치료실별 수가 비중" height={260} /></Card>
      </div>
      <Card title="날짜별 1인 치료 환자" sub="그날 보고한 사람 기준"><Chart config={r.charts.trend} label="치료실별 날짜별 추이" /></Card>

      {chosen && (
        <section className="grid gap-4 rounded-lg bg-[#EAF2F5] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-[18px] font-bold">치료실 자세히</h2>
            {r.parts.map(g => (
              <button key={g.part} onClick={() => setSel(g.part)} aria-pressed={g.part === chosen.part}
                className={`rounded-full border px-3.5 py-1 text-[15px] font-medium ${g.part === chosen.part ? "border-transparent text-white" : "border-[#C9D6DE] bg-white text-[#3B5566]"}`}
                style={g.part === chosen.part ? { background: PART_COLOR[g.part] } : undefined}>{g.part}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {CARDS.map(k => <KpiCard key={k} k={KPI[k]} value={KPI[k].get(chosen.a)} compare={chosen.p?.pd ? KPI[k].get(chosen.p) : null} />)}
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Card title={`${chosen.part} 짚어 볼 점`}><Insights items={ins} /></Card>
            <Card title="팀원별" sub="한 사람당 하루 환자 많은 순">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-[15px]">
                  <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]"><tr>
                    <th className="px-3 py-2 text-left font-medium">이름</th>
                    {["perDay", "treated", "missRate", "fee", "score", "endRate"].map(k => <th key={k} className="px-3 py-2 text-right font-medium">{KPI[k].label}</th>)}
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
          <div className="grid gap-4 md:grid-cols-3">
            <Card title="미실시 사유"><RankList rows={top(chosen.a.reasons, 5)} unit="명" /></Card>
            <Card title="추가처방 치료항목"><RankList rows={top(chosen.a.rx, 5)} /></Card>
            <Card title="환자사건"><RankList rows={top(chosen.a.incidents, 5)} empty="환자사건이 없어요." /></Card>
          </div>
        </section>
      )}
    </div>
  );
}
