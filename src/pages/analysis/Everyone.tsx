import { useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import Tip from "../../components/Tip";
import { PARTS, PART_COLOR, itemLabel, num, personColors } from "../../domain";
import { HOURS, KPI, KPIS, aggregate, fmtU } from "../../lib/analysis";
import { KPI_HELP } from "../../lib/help";
import { compareTo, partInsights, personInsights, pointRows, teamInsights, weekdaysOf } from "../../lib/insights";
import { useSession } from "../../lib/session";
import { useCap } from "../../lib/xl/cap";
import { useAnalysis } from "./Layout";
import { COMPARE_ITEMS } from "./Person";
import { ActivityCard, Card, FeeRanks, Insights, KpiCard, MissedRank, VoiceList, YearCompare } from "./ui";

const CARDS = ["treated", "perDay", "missRate", "extra", "fee", "feePerDay", "score", "endRate"];
const RANKED = ["perDay", "feePerDay", "score", "missRate"];

/** 개인별 분석의 「팀원전체」와 치료실 전체(part). 한 사람 화면에 나오는 것을 모두 합쳐서, 또 사람마다 나란히 보여 준다. 지표를 누르면 그 순서로 줄 세우고, 이름을 누르면 그 사람 화면으로 간다. */
export default function Everyone({ part, onPick }: { part: string; onPick: (id: number) => void }) {
  const { cfg, members, cur, prev, data, yearly, was, unfinished } = useAnalysis(), { today } = useSession(), cap = useCap();
  const [by, setBy] = useState("");
  const g = useMemo(() => {
    const team = aggregate(cur.idx, members, cur.dates, cfg);
    const each = [...PARTS, "관리"].flatMap(p => members.filter(m => m.part === p)).map(m => ({ m, a: aggregate(cur.idx, [m], cur.dates, cfg), p: prev ? aggregate(prev.idx, [m], prev.dates, cfg) : null }));
    const all = part ? each.filter(x => x.m.part === part) : each, list = all.map(x => x.m);
    const a = part ? aggregate(cur.idx, list, cur.dates, cfg) : team, p = prev ? aggregate(prev.idx, list, prev.dates, cfg) : null;
    const cmp = compareTo(each.filter(x => x.a.pd), team);
    const rooms = part ? [] : PARTS.map(r => ({ part: r as string, list: members.filter(m => m.part === r) })).filter(r => r.list.length).map(r => ({ part: r.part, a: aggregate(cur.idx, r.list, cur.dates, cfg) }));
    const ins = part ? partInsights({ part, list, a, people: all }, team) : teamInsights(a, p, rooms, was);
    const weekdays = weekdaysOf(cur.dates, today);
    const says = all.filter(x => x.a.pd).map(x => ({ m: x.m, a: x.a, items: personInsights(x.m.id, x.a, x.p, cmp, weekdays, was) }));
    return { team, all, list, a, p, ins, says };
  }, [cfg, members, cur, prev, part, was, today]);
  const { team, all, list, a, p } = g;
  const label = part || "팀 전체";

  const charts = useMemo(() => {
    const on = all.filter(x => x.a.pd), colors = personColors(data?.members ?? list, cfg.personColors), color = (m: { id: number; part: string }) => colors.get(m.id) ?? PART_COLOR[m.part];
    const stack = (labels: string[], get: (x: (typeof on)[number], l: string) => number, across: boolean): ChartConfiguration => ({
      type: "bar", data: { labels, datasets: on.map(x => ({ label: x.m.name, data: labels.map(l => Math.round(get(x, l) * 10) / 10), backgroundColor: color(x.m), borderRadius: 2 })) },
      options: { indexAxis: across ? "y" : "x", plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } } }, scales: { x: { stacked: true, beginAtZero: true }, y: { stacked: true, beginAtZero: true } } },
    });
    const trend: ChartConfiguration = {
      type: "line",
      data: { labels: cur.dates.map(d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`), datasets: [
        ...on.map(x => ({ label: x.m.name, data: cur.dates.map(d => { const y = x.a.byDate.get(d); return y?.pd ? y.treated : null; }), borderColor: color(x.m), backgroundColor: color(x.m), borderWidth: 1.5, spanGaps: true, pointRadius: 2, tension: 0 })),
        { label: `${label} 1인 평균`, data: cur.dates.map(d => { const y = a.byDate.get(d); return y?.pd ? y.treated / y.pd : null; }), borderColor: "#10263A", backgroundColor: "#10263A", borderDash: [5, 4], borderWidth: 2.5, spanGaps: true, pointRadius: 0, tension: 0 },
      ] },
      options: { plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } } }, scales: { y: { beginAtZero: true } } },
    };
    const base = part ? team : p?.pd ? p : null, day = (x: typeof a, k: string) => (x.pd ? (x.m[k] ?? 0) / x.pd : 0);
    const items: ChartConfiguration = {
      type: "bar",
      data: { labels: COMPARE_ITEMS.map(k => itemLabel(cfg, k)), datasets: [
        { label: `${label} 1인 하루 평균`, data: COMPARE_ITEMS.map(k => day(a, k)), backgroundColor: part ? PART_COLOR[part] : "#0E6B78", borderRadius: 3 },
        ...(base ? [{ label: part ? "팀 1인 하루 평균" : was, data: COMPARE_ITEMS.map(k => day(base, k)), backgroundColor: "#C9D6DE", borderRadius: 3 }] : []),
      ] },
      options: { indexAxis: "y", plugins: { legend: { position: "bottom" } }, scales: { x: { beginAtZero: true } } },
    };
    const pts = new Map(on.map(x => [x.m.id, new Map(pointRows(x.a, cfg))])), ptLabels = pointRows(a, cfg).map(x => x[0]);
    return { trend, items, points: ptLabels.length ? stack(ptLabels, (x, l) => pts.get(x.m.id)!.get(l) ?? 0, true) : null, hours: stack(HOURS, (x, l) => x.a.hours.get(l) ?? 0, false) };
  }, [all, list, a, p, team, part, label, cfg, cur, data, was]);

  const k = KPI[by || "perDay"];
  const rows = useMemo(() => (by ? [...all].sort((x, y) => (y.a.pd ? 1 : 0) - (x.a.pd ? 1 : 0) || (KPI[by].get(y.a) - KPI[by].get(x.a)) * (KPI[by].lower ? -1 : 1)) : all), [all, by]);
  const chart = useMemo((): ChartConfiguration => {
    const l = rows.filter(x => x.a.pd), hasOld = l.some(x => x.p?.pd);
    return {
      type: "bar",
      data: { labels: l.map(x => x.m.name), datasets: [
        ...(hasOld ? [{ label: was, data: l.map(x => (x.p?.pd ? k.get(x.p) : 0)), backgroundColor: "#C9D6DE", borderRadius: 3 }] : []),
        { label: "이번 기간", data: l.map(x => k.get(x.a)), backgroundColor: l.map(x => PART_COLOR[x.m.part]), borderRadius: 3 },
      ] },
      options: { plugins: { legend: { display: hasOld, position: "bottom" } }, scales: { y: { beginAtZero: true } } },
    };
  }, [rows, k, was]);
  if (!a.pd) return <p className="rounded-lg bg-white p-8 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">이 기간에는 보고가 없어요. 기간을 바꿔 보세요.</p>;
  const total = (name: string, x: typeof a, top: boolean) => <tr key={name} className={`font-semibold ${top ? "border-t-2 border-t-[#10263A]" : "border-t border-[#E6ECF0] text-[#5B7180]"}`}><th scope="row" className="sticky left-0 whitespace-nowrap bg-white px-3 py-2 text-left">{name}</th>{[x.pd, x.started, x.ended].map((n, i) => <td key={i} className="px-3 py-2 text-right tabular-nums">{n}</td>)}{KPIS.map(y => <td key={y.key} className="px-3 py-2 text-right tabular-nums">{fmtU(y.get(x), y.unit)}</td>)}</tr>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {CARDS.map((c, i) => <KpiCard key={c} k={KPI[c]} value={KPI[c].get(a)} compare={p?.pd ? KPI[c].get(p) : null} compareLabel={was} strong={i === 0} />)}
      </div>
      {yearly && prev && <YearCompare a={a} p={p} dates={cur.dates} prevDates={prev.dates} unfinished={unfinished} />}
      <Card title="팀원 비교" sub="지표를 누르면 좋은 순서로 줄 세워요. 이름을 누르면 그 사람만 봐요">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1240px] text-[15px]">
            <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]"><tr>
              <th className="sticky left-0 bg-[#F5F8FA] px-3 py-2 text-left font-medium"><button type="button" onClick={() => setBy("")} className={by ? "underline underline-offset-2" : "font-bold text-[#10263A]"}>이름</button></th>
              {([["보고한 날", "시작 전 보고나 마감 보고를 하나라도 낸 날 수예요."], ["시작 전", "시작 전 보고를 낸 날 수예요."], ["마감", "마감 보고를 낸 날 수예요."]]).map(([l, h]) => <th key={l} className="px-3 py-2 text-right font-medium"><Tip text={h}>{l}</Tip></th>)}
              {KPIS.map(x => <th key={x.key} aria-sort={by === x.key ? (x.lower ? "ascending" : "descending") : undefined} className="px-3 py-2 text-right font-medium"><Tip inner text={KPI_HELP[x.key]}><button type="button" onClick={() => setBy(x.key)} className={`hover:underline ${by === x.key ? "font-bold text-[#0B5862]" : ""}`}>{x.label}{by === x.key && (x.lower ? " ▲" : " ▼")}</button></Tip></th>)}
            </tr></thead>
            <tbody>
              {rows.map(({ m, a: x }) => (
                <tr key={m.id} className="group border-t border-[#E6ECF0] hover:bg-[#F7FAFB]">
                  <th scope="row" className="sticky left-0 whitespace-nowrap bg-white px-3 py-2 text-left font-medium group-hover:bg-[#F7FAFB]"><button type="button" onClick={() => onPick(m.id)} className="underline-offset-4 hover:underline"><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: PART_COLOR[m.part] }} />{m.name}</button></th>
                  {[x.pd, x.started, x.ended].map((n, i) => <td key={i} className="px-3 py-2 text-right tabular-nums">{n}</td>)}
                  {KPIS.map(y => <td key={y.key} className={`px-3 py-2 text-right tabular-nums ${by === y.key ? "bg-[#EEF6F7] font-semibold" : ""}`}>{x.pd ? fmtU(y.get(x), y.unit) : <span className="text-[#C2CFD7]">-</span>}</td>)}
                </tr>
              ))}
              {part && total(`${part} 전체`, a, true)}
              {total("팀 전체", team, !part)}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title={k.label} sub={`팀원별(${k.unit}) · 위 표에서 지표를 고를 수 있어요`} help={KPI_HELP[k.key]}><Chart config={chart} label={`팀원별 ${k.label}`} height={280} /></Card>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title="한눈에 보기" sub={part ? "팀 평균과 비교" : `${was}과 비교`}><Insights items={g.ins} /></Card>
        <Card title="지표별 상위 3명">
          <div className="grid gap-2 sm:grid-cols-2">
            {RANKED.map(c => (
              <div key={c} className="rounded-md bg-[#F5F8FA] px-3 py-2">
                <p className="text-[13px] text-[#5B7180]"><Tip text={KPI_HELP[c]}>{KPI[c].label}{KPI[c].lower ? " (낮은 순)" : ""}</Tip></p>
                <ol className="mt-1 grid gap-0.5 text-[15px]">
                  {all.filter(x => x.a.pd).sort((x, y) => (KPI[c].get(y.a) - KPI[c].get(x.a)) * (KPI[c].lower ? -1 : 1)).slice(0, 3).map((x, i) => <li key={x.m.id} className="flex gap-2"><b className="w-4 text-[#0B5862]">{i + 1}</b><span>{x.m.name}</span><span className="ml-auto tabular-nums">{fmtU(KPI[c].get(x.a), KPI[c].unit)}</span></li>)}
                </ol>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <Card title="날짜별 치료 환자" sub={`점선은 ${label} 1인 평균. 아래 이름을 누르면 숨기거나 보여요`}><Chart config={charts.trend} label="날짜별 치료 환자" height={320} /></Card>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card title="항목별 하루 평균" sub={part ? "팀 1인 평균과 비교" : `${was}과 비교`}><Chart config={charts.items} label="항목별 하루 평균" height={340} /></Card>
        <Card title="평가 점수 구성" sub={`합계 ${num(a.score)}점 · 팀원별로 쌓은 막대`}>{charts.points ? <Chart config={charts.points} label="평가 점수 구성" height={340} /> : <p className="py-8 text-center text-[#7C93A2]">점수가 없어요.</p>}</Card>
        <Card title="시간대별 스케줄 환자" sub="팀원별로 쌓은 막대"><Chart config={charts.hours} label="시간대별 환자" height={300} /></Card>
        <MissedRank a={a} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 lg:grid-cols-3"><FeeRanks a={a} cfg={cfg} /></div>
      <Card title="팀원별 한눈에 보기" sub="이름을 누르면 펼쳐져요">
        <div className="grid items-start gap-2 md:grid-cols-2">
          {g.says.map(({ m, a: x, items }) => (
            <details key={m.id} open={cap || undefined} className="rounded-md border border-[#DCE5EA] px-3 py-2 open:bg-[#FAFCFD]">
              <summary className="cursor-pointer text-[15px]"><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: PART_COLOR[m.part] }} /><b>{m.name}</b><span className="ml-2 text-[14px] text-[#5B7180]">하루 {num(KPI.perDay.get(x))}명 · 미실시율 {num(KPI.missRate.get(x))}% · {num(KPI.score.get(x))}점</span></summary>
              <div className="mt-2"><Insights items={items} /></div>
            </details>
          ))}
        </div>
      </Card>
      <VoiceList key={part} members={list} />
      <ActivityCard members={list} />
    </div>
  );
}
