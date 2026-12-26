import { type ReactNode, useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import Tip from "../../components/Tip";
import { inputCls } from "../../components/fields";
import { MAIN_TX, PARTS, PART_COLOR, num, won } from "../../domain";
import { DOW, aggregate } from "../../lib/analysis";
import { HEAT_HOURS, PER100, deep, deepInsights, hm, pct, per100 } from "../../lib/deep";
import { HELP } from "../../lib/help";
import { useSession } from "../../lib/session";
import { useAnalysis } from "./Layout";
import { Card, Insights } from "./ui";

const TX_COLORS = ["#0E6B78", "#2D5596", "#6A4C9C", "#B7791F", "#2F855A", "#C0352B"];
type Cell = ReactNode;
/** 이 화면의 표. 첫 칸은 줄의 이름이고 나머지는 오른쪽에 맞춘다. */
function Table({ head, rows, last, min = 0 }: { head: string[]; rows: Cell[][]; /** 마지막 줄은 합계 */ last?: boolean; min?: number }) {
  return (
    <div className="overflow-x-auto"><table className="w-full text-[15px]" style={min ? { minWidth: min } : undefined}>
      <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]"><tr>{head.map((h, i) => <th key={h} scope="col" className={`px-2.5 py-1.5 font-medium ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className={last && i === rows.length - 1 ? "border-t-2 border-t-[#10263A] font-semibold" : "border-t border-[#E6ECF0]"}>{r.map((c, j) => (j ? <td key={j} className="px-2.5 py-1.5 text-right tabular-nums">{c}</td> : <th key={j} scope="row" className="whitespace-nowrap px-2.5 py-1.5 text-left font-medium">{c}</th>))}</tr>)}</tbody>
    </table></div>
  );
}
const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-[15px] text-[#7C93A2] [word-break:keep-all]">{children}</p>;
const Figure = ({ label, value, sub }: { label: string; value: string; sub?: string }) => <div className="rounded-md bg-[#F5F8FA] px-3 py-2"><p className="text-[13px] text-[#5B7180]">{label}</p><p className="text-[20px] font-bold tabular-nums">{value}</p>{sub && <p className="text-[13px] text-[#7C93A2]">{sub}</p>}</div>;
const bars = (labels: string[], data: number[], color: string | string[], unit: string): ChartConfiguration => ({ type: "bar", data: { labels, datasets: [{ label: unit, data: data.map(v => Math.round(v * 10) / 10), backgroundColor: color, borderRadius: 4 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } });

/** 분석 더보기: 다른 세 화면에 없는 분석. 팀 전체, 치료실, 한 사람을 골라 본다. */
export default function More() {
  const { cfg, members, cur, prev, data } = useAnalysis(), { today } = useSession();
  const [sel, setSel] = useState("");
  const list = useMemo(() => members.filter(m => !sel || m.part === sel || String(m.id) === sel), [members, sel]);
  const d = useMemo(() => (data ? deep({ cur, prev, list, team: members, cfg, data, today }) : null), [cur, prev, list, members, cfg, data, today]);
  const team = useMemo(() => aggregate(cur.idx, members, cur.dates, cfg), [cur, members, cfg]);
  const charts = useMemo(() => {
    if (!d) return null;
    const hours = HEAT_HOURS.filter(h => d.missHour.get(h)?.of), dows = [1, 2, 3, 4, 5, 6, 0].filter(i => d.missDow[i].of);
    const on = d.people.filter(p => Object.keys(p.tx).length);
    const mix: ChartConfiguration = {
      type: "bar",
      data: { labels: on.map(p => p.m.name), datasets: MAIN_TX.map((t, i) => ({ label: t, data: on.map(p => { const s = Object.values(p.tx).reduce((a, b) => a + b, 0); return Math.round(((p.tx[t] ?? 0) / s) * 1000) / 10; }), backgroundColor: TX_COLORS[i % TX_COLORS.length] })) },
      options: { indexAxis: "y", plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } } }, scales: { x: { stacked: true, max: 100, ticks: { callback: v => `${v}%` } }, y: { stacked: true } } },
    };
    const weeks: ChartConfiguration = {
      type: "bar",
      data: { labels: d.weeks.map(w => `${Number(w.from.slice(5, 7))}/${Number(w.from.slice(8))}~`), datasets: [
        { type: "line", label: "미실시율(%)", data: d.weeks.map(w => Math.round(w.miss * 10) / 10), borderColor: "#C0352B", backgroundColor: "#C0352B", yAxisID: "y1", tension: 0, pointRadius: 3 },
        { type: "bar", label: "1인 1일 치료 환자(명)", data: d.weeks.map(w => Math.round(w.perDay * 10) / 10), backgroundColor: "#9FD0D6", yAxisID: "y", borderRadius: 3 },
      ] },
      options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true }, y1: { beginAtZero: true, position: "right", grid: { drawOnChartArea: false } } } },
    };
    const fee: ChartConfiguration = { type: "doughnut", data: { labels: d.fees.map(f => f[0]), datasets: [{ data: d.fees.map(f => Math.round(f[1])), backgroundColor: d.fees.map((_, i) => TX_COLORS[i]) }] }, options: { plugins: { legend: { position: "bottom" } } } };
    return { missHour: bars(hours.map(h => `${h}시`), hours.map(h => pct(d.missHour.get(h)!)), "#C0352B", "미실시율(%)"), missDow: bars(dows.map(i => DOW[i]), dows.map(i => pct(d.missDow[i])), "#D6889A", "미실시율(%)"), mix: on.length ? mix : null, weeks, fee, hasMiss: hours.length > 0 };
  }, [d]);

  const who = (
    <div className="flex flex-wrap items-center gap-3">
      <label htmlFor="deep-who" className="text-[15px] font-medium text-[#5B7180]">볼 사람</label>
      <select id="deep-who" value={sel} onChange={e => setSel(e.target.value)} className={`${inputCls} min-w-[220px]`}>
        <option value="">팀 전체</option>
        <optgroup label="치료실 전체">{PARTS.filter(p => members.some(m => m.part === p)).map(p => <option key={p} value={p}>{p}</option>)}</optgroup>
        {[...PARTS, "관리"].map(p => { const l = members.filter(m => m.part === p); return l.length ? <optgroup key={p} label={p}>{l.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup> : null; })}
      </select>
      <span className="text-[14px] text-[#7C93A2]">다른 화면에 없는 분석을 모았어요. 제목에 마우스를 대면 설명이 나와요.</span>
    </div>
  );
  if (!d || !charts || !d.a.pd) return <div className="grid gap-4">{who}<p className="rounded-lg bg-white p-8 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">이 기간에는 보고가 없어요. 기간을 바꿔 보세요.</p></div>;

  const dows = [1, 2, 3, 4, 5, 6, 0].filter(i => i && i < 6 ? true : d.dowDays[i]), avg = (i: number, h: string) => (d.dowDays[i] ? (d.heat.get(`${i}|${h}`) ?? 0) / d.dowDays[i] : 0);
  const peak = Math.max(...dows.flatMap(i => HEAT_HOURS.map(h => avg(i, h))), 0.1), people = d.people.filter(p => p.a.pd);
  const dot = (part: string, name: string) => <><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: PART_COLOR[part] }} />{name}</>;
  const slot = people.filter(p => p.slots.open), slotSum = slot.reduce((n, p) => ({ open: n.open + p.slots.open, used: n.used + p.slots.used, days: n.days + p.slots.days }), { open: 0, used: 0, days: 0 });
  const slotRow = (name: ReactNode, s: { open: number; used: number; days: number }): Cell[] => [name, `${num((s.used / s.open) * 100)}%`, `${num(s.open / s.days)}칸`, `${num((s.open - s.used) / s.days)}칸`];
  const send = (s: { sum: number; n: number; late: number; of: number }): Cell[] => [s.n ? hm(s.sum / s.n) : "-", s.of ? `${Math.round(((s.of - s.late) / s.of) * 100)}%` : "-"];
  type Load = NonNullable<typeof d.load>["busy"];
  const pair = (l1: string, x: Load, l2: string, y: Load) => <Table head={["구분", l1, l2]} rows={[["날 수", `${x.days}일`, `${y.days}일`], ["1인 1일 치료 환자", `${num(x.perDay)}명`, `${num(y.perDay)}명`], ["미실시율", `${num(x.miss)}%`, `${num(y.miss)}%`], ["환자 100명당 추가처방", `${num(x.extra)}명`, `${num(y.extra)}명`], ["환자 100명당 사건", `${num(x.inc)}건`, `${num(y.inc)}건`]]} />;
  const used = d.equip.filter(x => x.count || x.clash), nameOf = new Map(members.map(m => [m.id, m.name])), first = <K,>(m: Map<K, number>) => [...m].sort((a, b) => b[1] - a[1])[0];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {who}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title="더 찾아본 내용" sub="보고 내용으로 자동 정리"><Insights items={deepInsights(d)} /></Card>
        <Card title="요일·시간 붐빔표" sub="하루 평균 스케줄 환자(명)">
          <div className="overflow-x-auto"><table className="w-full min-w-[520px] table-fixed border-separate border-spacing-0.5 text-center text-[14px] tabular-nums">
            <thead><tr><th className="w-9" />{HEAT_HOURS.map(h => <th key={h} scope="col" className="py-1 text-[13px] font-medium text-[#5B7180]">{h}시</th>)}</tr></thead>
            <tbody>{dows.map(i => <tr key={i}><th scope="row" className="font-semibold">{DOW[i]}</th>{HEAT_HOURS.map(h => { const v = avg(i, h), t = v / peak; return <td key={h} title={`${DOW[i]}요일 ${h}시대 하루 평균 ${num(v)}명`} className="rounded py-1.5" style={{ background: v ? `rgb(14 107 120 / ${(0.08 + t * 0.82).toFixed(2)})` : "#F5F8FA", color: t > 0.55 ? "#fff" : "#10263A" }}>{v ? num(v) : <span className="text-[#B7C5CE]">0</span>}</td>; })}</tr>)}</tbody>
          </table></div>
        </Card>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
        <Card title="스케줄 가동률" sub="환자가 있는 칸의 비율">{slot.length ? <Table head={["이름", "가동률", "하루 칸", "하루 빈 칸"]} last={slot.length > 1} rows={[...slot.map(p => slotRow(dot(p.m.part, p.m.name), p.slots)), ...(slot.length > 1 ? [slotRow("합계", slotSum)] : [])]} /> : <Empty>시작 전 보고가 없어요.</Empty>}</Card>
        <Card title="시간대별 미실시율" sub="%">{charts.hasMiss ? <Chart config={charts.missHour} label="시간대별 미실시율" height={260} /> : <Empty>시작 전 보고가 없어요.</Empty>}</Card>
        <Card title="요일별 미실시율" sub="%">{charts.hasMiss ? <Chart config={charts.missDow} label="요일별 미실시율" height={260} /> : <Empty>시작 전 보고가 없어요.</Empty>}</Card>
        <Card title="환자 실인원과 재방문">
          <div className="grid grid-cols-2 gap-2">
            <Figure label="실제 환자" value={`${num(d.crowd.total)}명`} sub={`입원 ${num(d.crowd.inn)} · 외래 ${num(d.crowd.out)}`} />
            <Figure label="한 명당 치료" value={`${num(d.crowd.total ? d.crowd.visits / d.crowd.total : 0)}일`} />
            <Figure label="새 환자" value={d.crowd.fresh === null ? "-" : `${num(d.crowd.fresh)}명`} sub={d.crowd.fresh === null ? "비교 기간에 보고가 없어요" : d.crowd.total ? `전체의 ${Math.round((d.crowd.fresh / d.crowd.total) * 100)}%` : undefined} />
            <Figure label="여러 치료사가 본 환자" value={`${num(d.crowd.shared)}명`} />
          </div>
          <div className="mt-3"><Table head={["치료받은 날", "환자", "비율"]} rows={d.crowd.spread.map(s => [s.label, `${num(s.n)}명`, `${d.crowd.total ? Math.round((s.n / d.crowd.total) * 100) : 0}%`])} /></div>
        </Card>
        <Card title="바쁜 날과 한가한 날">{d.load ? pair("바쁜 날", d.load.busy, "한가한 날", d.load.calm) : <Empty>보고한 날이 6일보다 적어서 견줄 수 없어요. 기간을 늘려 보세요.</Empty>}</Card>
        <Card title="쉬는 사람이 있는 날">{d.off ? pair("휴가·반차 있음", d.off.off, "없음", d.off.full) : <Empty>휴가·반차가 있는 평일과 없는 평일이 모두 있어야 견줄 수 있어요.</Empty>}</Card>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card title="주별 흐름" sub="월요일부터 한 주씩"><Chart config={charts.weeks} label="주별 1인 1일 치료 환자와 미실시율" height={280} /></Card>
        <Card title="기간 끝 예상">{d.forecast ? <div className="grid gap-2">
          <Figure label="지금까지" value={`${num(d.forecast.sofar)}명`} sub={`근무일 하루 평균 ${num(d.forecast.daily)}명`} />
          <Figure label="남은 평일" value={`${d.forecast.left}일`} />
          <Figure label="기간 끝 예상 치료 환자" value={`약 ${num(d.forecast.end)}명`} />
        </div> : <Empty>아직 끝나지 않은 기간을 고르고, 보고한 평일이 3일 이상 있으면 예상을 보여 드려요.</Empty>}</Card>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
        <Card title="수가 구성" sub={`합계 ${won(d.feeSum)}`}>{d.fees.length ? <Chart config={charts.fee} label="수가 구성" height={260} /> : <Empty>환산할 금액이 없어요. 설정의 치료항목 수가를 확인해 주세요.</Empty>}</Card>
        <Card title="금액 대부분을 차지하는 항목" sub={d.items ? `${d.items}개 중 ${d.core.length}개` : undefined}>{d.core.length ? <div className="max-h-[260px] overflow-y-auto"><Table head={["치료항목", "금액", "누적"]} rows={d.core.map(c => [<span className="whitespace-normal [word-break:keep-all]">{c.label}</span>, won(c.money), `${Math.round(c.upto)}%`])} /></div> : <Empty>환산할 금액이 없어요.</Empty>}</Card>
        <Card title="업무 균형">{d.balance ? <div className="grid gap-2">
          <Figure label="하루 환자가 가장 많은 사람" value={`${d.balance.max.m.name} ${num(d.balance.max.v)}명`} />
          <Figure label="가장 적은 사람" value={`${d.balance.min.m.name} ${num(d.balance.min.v)}명`} />
          <Figure label="팀원 사이의 보통 차이" value={`±${num(d.balance.sd)}명`} sub={`평균 ${num(d.balance.mean)}명`} />
        </div> : <Empty>두 명 이상을 고르면 견줄 수 있어요.</Empty>}</Card>
      </div>
      <Card title="환자 100명당" sub="건">
        <Table min={640} last head={["이름", "치료 환자", ...PER100.map(x => x[0])]} rows={[...people.map(p => [dot(p.m.part, p.m.name), `${num(p.a.b.treated ?? 0)}명`, ...PER100.map(([, get]) => num(per100(p.a, get)))]), ["팀 전체", `${num(team.b.treated ?? 0)}명`, ...PER100.map(([, get]) => num(per100(team, get)))]]} />
      </Card>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card title="치료 종류 구성" sub="스케줄 기준">{charts.mix ? <Chart config={charts.mix} label="팀원별 치료 종류 구성" height={Math.max(200, people.length * 34 + 70)} /> : <Empty>시작 전 보고에 체크한 치료가 없어요.</Empty>}</Card>
        <Card title="보고 시간">
          <Table min={480} head={["이름", "시작 전 평균", "제때", "마감 평균", "제때 "]} rows={people.map(p => [dot(p.m.part, p.m.name), ...send(p.send.start), ...send(p.send.end)])} />
        </Card>
      </div>
      <Card title="장비 사용">
        {used.length ? <Table min={640} head={["장비", "사용", "환자", "쓴 날", "많이 쓴 시간", "많이 쓴 치료사", "겹침"]} rows={used.map(x => { const h = first(x.hours), s = first(x.staff); return [x.e.name, `${x.count}번`, `${x.names.size}명`, `${x.days.size}일`, h ? `${h[0]}시대 ${h[1]}번` : "-", s ? `${nameOf.get(s[0]) ?? ""} ${s[1]}번` : "-", x.clash ? <b className="text-[#B3261E]">{x.clash}번</b> : "0번"]; })} /> : <Empty>이 기간에는 「장비」에 체크한 환자가 없어요.</Empty>}
      </Card>
      <p className="text-[14px] text-[#7C93A2]"><Tip text={HELP["환자 실인원과 재방문"]}>환자는 이름으로 구별해요.</Tip> 이름이 같은 다른 환자는 한 명으로 세니, 동명이인은 이름 뒤에 {cfg.sameMark} 표시를 붙여 적어 주세요.</p>
    </div>
  );
}
