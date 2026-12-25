import { useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import { inputCls } from "../../components/fields";
import { voiceEntries } from "../../components/VoicePopup";
import { PARTS, PART_COLOR, dateKo, itemLabel, num } from "../../domain";
import { HOURS, KPI, aggregate, fmtU, top } from "../../lib/analysis";
import { compareTo, personInsights, pointRows, weekdaysOf } from "../../lib/insights";
import { useSession } from "../../lib/session";
import { ActivityCard, Card, FeeRank, YearCompare, stayNote, Insights, KpiCard, RankList } from "./ui";
import Everyone from "./Everyone";
import { useAnalysis } from "./Layout";

const CARDS = ["treated", "perDay", "missRate", "extra", "fee", "feePerDay", "score", "endRate"];
const RANKED = ["perDay", "feePerDay", "score", "missRate"];
/** 팀원 선택에서 「팀원전체」 */
const ALL = -1;
const COMPARE_ITEMS = ["schedule", "missed", "extra", "saturday", "lunch", "consult", "experience", "d3", "tetrax"] as const;

export default function Person() {
  const { cfg, members, cur, prev, data, yearly, was, unfinished } = useAnalysis();
  const { today } = useSession();
  const [id, setId] = useState<number>(0);
  const me = members.find(m => m.id === id) ?? [...PARTS, "관리"].flatMap(part => members.filter(m => m.part === part))[0];

  const everyone = id === ALL;
  const mine = useMemo(() => (me ? [me] : []), [me]);
  const r = useMemo(() => {
    if (!me || everyone) return null;
    const a = aggregate(cur.idx, [me], cur.dates, cfg);
    const p = prev ? aggregate(prev.idx, [me], prev.dates, cfg) : null;
    const team = aggregate(cur.idx, members, cur.dates, cfg);
    const people = members.map(m => ({ m, a: aggregate(cur.idx, [m], cur.dates, cfg) })).filter(x => x.a.pd);
    const { perPerson, rank } = compareTo(people, team);
    const lbl = cur.dates.map(d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`);
    const trend: ChartConfiguration = {
      type: "line",
      data: { labels: lbl, datasets: [
        { label: me.name, data: cur.dates.map(d => (a.byDate.get(d)?.pd ? a.byDate.get(d)!.treated : null)), borderColor: PART_COLOR[me.part], backgroundColor: PART_COLOR[me.part], spanGaps: true, pointRadius: 3, tension: 0 },
        { label: "팀 1인 평균", data: cur.dates.map(d => { const x = team.byDate.get(d); return x?.pd ? x.treated / x.pd : null; }), borderColor: "#9AACB8", backgroundColor: "#9AACB8", borderDash: [5, 4], spanGaps: true, pointRadius: 0, tension: 0 },
      ] },
      options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true } } },
    };
    const items: ChartConfiguration = {
      type: "bar",
      data: { labels: COMPARE_ITEMS.map(k => itemLabel(cfg, k)), datasets: [
        { label: `${me.name} (하루 평균)`, data: COMPARE_ITEMS.map(k => (a.pd ? (a.m[k] ?? 0) / a.pd : 0)), backgroundColor: PART_COLOR[me.part], borderRadius: 3 },
        { label: "팀 1인 하루 평균", data: COMPARE_ITEMS.map(k => (team.pd ? (team.m[k] ?? 0) / team.pd : 0)), backgroundColor: "#C9D6DE", borderRadius: 3 },
      ] },
      options: { indexAxis: "y", plugins: { legend: { position: "bottom" } }, scales: { x: { beginAtZero: true } } },
    };
    const pts = pointRows(a, cfg);
    const points: ChartConfiguration = {
      type: "bar",
      data: { labels: pts.map(x => x[0]), datasets: [{ label: "점수", data: pts.map(x => Math.round(x[1] * 10) / 10), backgroundColor: pts.map(x => (x[1] < 0 ? "#C0352B" : "#2F855A")), borderRadius: 3 }] },
      options: { indexAxis: "y", plugins: { legend: { display: false } } },
    };
    const hours: ChartConfiguration = {
      type: "bar",
      data: { labels: HOURS, datasets: [{ label: "스케줄 환자", data: HOURS.map(h => a.hours.get(h) ?? 0), backgroundColor: PART_COLOR[me.part], borderRadius: 4 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
    };
    // 평일(월~금) 중 보고를 낸 날
    const weekdays = weekdaysOf(cur.dates, today);

    const ins = personInsights(me.id, a, p, { perPerson, rank }, weekdays, was);
    const voices = data ? voiceEntries(data.reports.filter(x => x.member_id === me.id), [me]) : [];
    return { a, p, perPerson, rank, ins, voices, weekdays, charts: { trend, items, points, hours } };
  }, [me, cfg, members, cur, prev, data, today, was, everyone]);

  if (!me) return <p className="rounded-lg bg-white p-8 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">이 기간에 보고한 팀원이 없어요.</p>;
  const who = (
    <>
        <label htmlFor="who" className="text-[15px] font-medium text-[#5B7180]">팀원</label>
        <select id="who" value={everyone ? ALL : me.id} onChange={e => setId(Number(e.target.value))} className={`${inputCls} min-w-[220px]`}>
          <option value={ALL}>팀원전체</option>
          {[...PARTS, "관리"].map(part => {
            const list = members.filter(m => m.part === part);
            return list.length ? <optgroup key={part} label={part}>{list.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup> : null;
          })}
        </select>
    </>
  );
  if (!r) return <div className="grid grid-cols-[minmax(0,1fr)] gap-4"><div className="flex flex-wrap items-center gap-3">{who}</div><Everyone onPick={setId} /></div>;
  const { a, p } = r;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {who}
        <span className="rounded-full px-3 py-0.5 text-[14px] font-semibold text-white" style={{ background: PART_COLOR[me.part] }}>{me.part}</span>
        <span className="text-[14px] text-[#5B7180]">보고한 날 {a.pd}일 · 시작 전 {a.started}일 · 마감 {a.ended}일{r.weekdays ? ` · 평일 ${r.weekdays}일` : ""}</span>
      </div>
      {!a.pd ? <p className="rounded-lg bg-white p-8 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">{me.name} 님은 이 기간에 보고가 없어요.</p> : <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {CARDS.map((k, i) => <KpiCard key={k} k={KPI[k]} value={KPI[k].get(a)} compare={p?.pd ? KPI[k].get(p) : null} compareLabel={was} strong={i === 0} />)}
        </div>
        {yearly && prev && <YearCompare a={a} p={p} dates={cur.dates} prevDates={prev.dates} unfinished={unfinished} />}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card title="한눈에 보기" sub={`팀 평균·${was}과 비교`}>
            <Insights items={r.ins} />
            <div className="mt-4 grid grid-cols-2 gap-2">
              {RANKED.map(k => { const rk = r.rank(k, me.id); return (
                <div key={k} className="rounded-md bg-[#F5F8FA] px-3 py-2">
                  <p className="text-[13px] text-[#5B7180]">{KPI[k].label} 순위</p>
                  <p className="text-[18px] font-bold tabular-nums">{rk.n}<span className="text-[14px] font-normal text-[#5B7180]">위 / {rk.of}명</span></p>
                  <p className="text-[13px] text-[#7C93A2]">팀 평균 {fmtU(r.perPerson(k), KPI[k].unit)}</p>
                </div>
              ); })}
            </div>
          </Card>
          <Card title="날짜별 치료 환자" sub="점선은 팀 1인 평균"><Chart config={r.charts.trend} label="날짜별 치료 환자" /></Card>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="항목별 하루 평균" sub="팀 1인 평균과 비교"><Chart config={r.charts.items} label="항목별 팀 평균 비교" height={320} /></Card>
          <Card title="평가 점수 구성" sub={`합계 ${num(a.score)}점`}>
            {r.charts.points.data.labels?.length ? <Chart config={r.charts.points} label="평가 점수 구성" height={320} /> : <p className="py-8 text-center text-[#7C93A2]">점수가 없어요.</p>}
          </Card>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="시간대별 스케줄 환자"><Chart config={r.charts.hours} label="시간대별 환자" height={220} /></Card>
          <Card title="미실시 사유"><RankList rows={top(a.reasons, 5)} unit="명" /></Card>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <FeeRank title="추가처방 치료항목" count={a.rx} fees={a.rxFee} note={stayNote(cfg)} n={5} />
          <FeeRank title="토요외래 치료항목" count={a.sat} fees={a.satFee} n={5} />
          <FeeRank title="점심시간 치료항목" count={a.lunch} fees={a.lunchFee} n={5} />
        </div>
        <Card title="칭찬·불만·환자사건" sub={`${r.voices.length}건`}>
          {!r.voices.length ? <p className="text-[15px] text-[#7C93A2]">이 기간에는 없어요.</p> : (
            <ul className="grid gap-2 md:grid-cols-2">
              {r.voices.map(v => (
                <li key={v.key} className={`rounded-md border px-3 py-2 text-[15px] ${v.severe ? "border-[#C0352B] bg-[#FFF5F4]" : v.kind === "칭찬" ? "border-[#BFE3CB] bg-[#F3FBF6]" : v.kind === "불만" ? "border-[#F3C5BF] bg-[#FEF6F5]" : "border-[#EFD9A6] bg-[#FFFBEF]"}`}>
                  <div className="flex flex-wrap items-center gap-2"><b>{v.kind === "사건" ? "환자사건" : v.kind}</b><span>{v.title}</span><span className="ml-auto text-[13px] text-[#6B8392]">{dateKo(v.date)}</span></div>
                  {v.body && <p className="mt-1 whitespace-pre-wrap [word-break:keep-all]">{v.body}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <ActivityCard key={me.id} data={data} members={mine} a={a} />
      </>}
    </div>
  );
}
