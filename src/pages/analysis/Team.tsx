import { useMemo } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import { MAIN_TX, PARTS, PART_COLOR } from "../../domain";
import { DOW, HOURS, KPI, KPIS, aggregate, fmtU, top } from "../../lib/analysis";
import { teamInsights } from "../../lib/insights";
import { ActivityCard, Card, FeeRank, YearCompare, stayNote, Insights, KpiCard, RankList } from "./ui";
import { useAnalysis } from "./Layout";

const CARDS = ["treated", "perDay", "missRate", "extra", "fee", "feePerDay", "score", "endRate"];

export default function Team() {
  const { cfg, members, cur, prev, data, yearly, was, unfinished } = useAnalysis();
  const r = useMemo(() => {
    const a = aggregate(cur.idx, members, cur.dates, cfg);
    const p = prev ? aggregate(prev.idx, members, prev.dates, cfg) : null;
    const parts = [...PARTS, "관리"].map(part => ({ part, list: members.filter(m => m.part === part) })).filter(g => g.list.length)
      .map(g => ({ ...g, a: aggregate(cur.idx, g.list, cur.dates, cfg) }));

    const ins = teamInsights(a, p, parts, was);
    if (!a.pd) return { a, p, parts, ins, charts: null };

    const lbl = cur.dates.map(d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`);
    const trend: ChartConfiguration = {
      type: "bar",
      data: {
        labels: lbl,
        datasets: [
          { type: "bar", label: "치료 환자(명)", data: cur.dates.map(d => a.byDate.get(d)?.treated ?? 0), backgroundColor: "#9FD0D6", yAxisID: "y", borderRadius: 3 },
          { type: "line", label: "환산 수가(원)", data: cur.dates.map(d => a.byDate.get(d)?.fee ?? 0), borderColor: "#B7791F", backgroundColor: "#B7791F", yAxisID: "y1", pointRadius: 2, tension: 0 },
        ],
      },
      options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, y1: { beginAtZero: true, position: "right", grid: { drawOnChartArea: false } } } },
    };
    const dow: ChartConfiguration = {
      type: "bar",
      data: { labels: [1, 2, 3, 4, 5, 6].map(i => `${DOW[i]}`), datasets: [{ label: "한 사람당 치료 환자", data: [1, 2, 3, 4, 5, 6].map(i => (a.dow[i].days ? a.dow[i].sum / a.dow[i].days : 0)), backgroundColor: "#2D5596", borderRadius: 4 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } },
    };
    const hours: ChartConfiguration = {
      type: "bar",
      data: { labels: HOURS, datasets: [{ label: "스케줄 환자", data: HOURS.map(h => a.hours.get(h) ?? 0), backgroundColor: HOURS.map(h => (h === "12시" || h === "13시" ? "#E8B4C0" : "#0E6B78")), borderRadius: 4 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
    };
    const mix: ChartConfiguration = {
      type: "doughnut",
      data: { labels: ["스케줄", "추가처방", "토요외래", "점심시간"], datasets: [{ data: [a.b.sch ?? 0, a.b.extra ?? 0, a.b.sat ?? 0, a.b.lunch ?? 0], backgroundColor: ["#0E6B78", "#2D5596", "#B7791F", "#D53F8C"] }] },
      options: { plugins: { legend: { position: "bottom" } } },
    };
    const tx: ChartConfiguration = {
      type: "bar",
      data: { labels: [...MAIN_TX, "외래", "입원"], datasets: [{ label: "스케줄", data: [...MAIN_TX.map(t => a.b[`tx_${t}`] ?? 0), a.b.schOut ?? 0, a.b.schIn ?? 0], backgroundColor: [...MAIN_TX.map(() => "#2F855A"), "#D6889A", "#B5536B"], borderRadius: 4 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
    };
    const share: ChartConfiguration = {
      type: "doughnut",
      data: { labels: parts.map(g => g.part), datasets: [{ data: parts.map(g => g.a.b.treated ?? 0), backgroundColor: parts.map(g => PART_COLOR[g.part]) }] },
      options: { plugins: { legend: { position: "bottom" } } },
    };
    return { a, p, parts, ins, charts: { trend, dow, hours, mix, tx, share } };
  }, [cfg, members, cur, prev, was]);

  const { a, p, charts } = r;
  if (!charts) return <p className="rounded-lg bg-white p-8 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">이 기간에는 보고가 없어요. 기간을 바꿔 보세요.</p>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {CARDS.map((k, i) => <KpiCard key={k} k={KPI[k]} value={KPI[k].get(a)} compare={p?.pd ? KPI[k].get(p) : null} compareLabel={was} strong={i === 0} />)}
      </div>
      {yearly && prev && <YearCompare a={a} p={p} dates={cur.dates} prevDates={prev.dates} unfinished={unfinished} />}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title="한눈에 보기" sub="보고 내용으로 자동 정리">
          <Insights items={r.ins} />
        </Card>
        <Card title="날짜별 치료 환자와 수가"><Chart config={charts.trend} label="날짜별 치료 환자와 수가" /></Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card title="요일별 바쁜 정도" sub="한 사람당 하루 치료 환자"><Chart config={charts.dow} label="요일별 치료 환자" height={240} /></Card>
        <Card title="시간대별 스케줄 환자" sub="분홍은 점심시간"><Chart config={charts.hours} label="시간대별 환자" height={240} /></Card>
        <Card title="치료 환자 구성"><Chart config={charts.mix} label="치료 환자 구성" height={240} /></Card>
        <Card title="치료별·외래/입원" sub="스케줄 기준"><Chart config={charts.tx} label="치료별 환자" height={240} /></Card>
        <Card title="치료실별 치료 환자 비중"><Chart config={charts.share} label="치료실별 비중" height={240} /></Card>
        <Card title="안전·만족">
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[["칭찬", a.m.praise ?? 0, "#1F7A45"], ["불만", a.m.complaint ?? 0, "#B3261E"], ["환자사건", a.m.incident ?? 0, "#7A5200"]].map(([l, v, c]) => (
              <div key={l as string} className="rounded-md bg-[#F5F8FA] py-3"><dt className="text-[14px] text-[#5B7180]">{l}</dt><dd className="text-[24px] font-bold tabular-nums" style={{ color: c as string }}>{v}</dd></div>
            ))}
          </dl>
          <div className="mt-3"><RankList rows={top(a.incidents)} empty="환자사건이 없어요." /></div>
        </Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card title="미실시 사유"><RankList rows={top(a.reasons)} unit="명" /></Card>
        <FeeRank title="추가처방 치료항목" count={a.rx} fees={a.rxFee} note={stayNote(cfg)} />
        <FeeRank title="토요외래 치료항목" count={a.sat} fees={a.satFee} />
        <FeeRank title="점심시간 치료항목" count={a.lunch} fees={a.lunchFee} />
      </div>
      <ActivityCard data={data} members={members} a={a} />
      <Card title="전체 지표" sub={`${was}과 비교`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-[15px]">
            <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]"><tr><th className="px-3 py-2 text-left font-medium">지표</th><th className="px-3 py-2 text-right font-medium">이번 기간</th><th className="px-3 py-2 text-right font-medium">{was}</th><th className="px-3 py-2 text-left font-medium">설명</th></tr></thead>
            <tbody>
              {KPIS.map(k => (
                <tr key={k.key} className="border-t border-[#E6ECF0]">
                  <th scope="row" className="px-3 py-1.5 text-left font-medium">{k.label}</th>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtU(k.get(a), k.unit)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-[#5B7180]">{p?.pd ? fmtU(k.get(p), k.unit) : "-"}</td>
                  <td className="px-3 py-1.5 text-[14px] text-[#7C93A2]">{k.hint ?? (k.perDay ? "보고가 있는 날 한 사람당" : "")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
