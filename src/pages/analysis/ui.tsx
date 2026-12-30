import { type ReactNode, useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import { ACTIVITY_PERIODS, type Config, type Member, dateKo, num, rxDaysOf, stayOf, won } from "../../domain";
import { type PendingActivity, acceptActivities, signed, useActivityGate } from "../../components/ActivityGate";
import Tip from "../../components/Tip";
import { HELP, KPI_HELP } from "../../lib/help";
import SortRank from "../../components/SortRank";
import { useSession } from "../../lib/session";
import PeriodPicker from "../../components/PeriodPicker";
import { useCap } from "../../lib/xl/cap";
import { useAnalysis } from "./Layout";
import { voiceEntries } from "../../components/VoicePopup";
import { activityEntries } from "../../lib/insights";
import { type Agg, type Kpi, type RxLists, KPIS, delta, fmtU, rankRows, sumOf } from "../../lib/analysis";

export const PALETTE = ["#0E6B78", "#2D5596", "#6A4C9C", "#B7791F", "#2F855A", "#C0352B", "#4A5568", "#D53F8C", "#3182CE", "#805AD5"];

/** help 를 주지 않으면 제목으로 설명을 찾는다(lib/help). */
export function Card({ title, sub, children, className = "", help = HELP[title], side, closed }: { title: string; sub?: string; children: ReactNode; className?: string; help?: string; /** 제목 오른쪽 끝 */ side?: ReactNode; /** 제목만 보인다 */ closed?: boolean }) {
  return (
    <section className={`rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] ${className}`}>
      {side ? <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold"><Tip text={help}>{title}</Tip>{sub && <span className="ml-2 text-[13px] font-normal text-[#7C93A2]">{sub}</span>}</h2>{side}</div> : <h2 className="font-semibold"><Tip text={help}>{title}</Tip>{sub && <span className="ml-2 text-[13px] font-normal text-[#7C93A2]">{sub}</span>}</h2>}
      {!closed && <div className="mt-3">{children}</div>}
    </section>
  );
}

/** 숫자 카드. 비교 값이 있으면 좋아졌는지(초록)·나빠졌는지(빨강)를 함께 보여 준다. */
export function KpiCard({ k, value, compare, compareLabel = "지난 기간", strong }: { k: Kpi; value: number; compare?: number | null; compareLabel?: string; strong?: boolean }) {
  const dl = compare == null ? null : delta(value, compare, k.unit);
  const good = dl && dl.d !== 0 ? (dl.d > 0) !== !!k.lower : null;
  return (
    <div className={`rounded-lg p-3.5 shadow-[0_0_0_1px_#DCE5EA] ${strong ? "bg-[#10263A] text-white" : "bg-white"}`}>
      <p className={`text-[14px] ${strong ? "text-white/75" : "text-[#5B7180]"}`} ><Tip text={KPI_HELP[k.key]}>{k.label}</Tip></p>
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

/** 많은 순 목록 + 가로 막대 */
export function RankList({ rows, unit = "건", empty = "적힌 내용이 없어요." }: { rows: [string, number][]; unit?: string; empty?: string }) {
  if (!rows.length) return <p className="py-4 text-center text-[15px] text-[#7C93A2]">{empty}</p>;
  const max = Math.max(...rows.map(r => r[1]), 1), total = rows.reduce((a, r) => a + r[1], 0);
  return (
    <ol className="grid gap-1.5">
      {rows.map(([l, v], i) => (
        <li key={l} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 text-[15px]">
          <span className="text-right text-[13px] text-[#8A9BA6]">{i + 1}</span>
          <div className="relative overflow-hidden rounded bg-[#F1F5F7] px-2 py-1">
            <div className="absolute inset-y-0 left-0 bg-[#CFE6EA]" style={{ width: `${(v / max) * 100}%` }} />
            <span className="relative [word-break:keep-all]">{l}</span>
          </div>
          <span className="text-right leading-tight tabular-nums"><b>{v.toLocaleString("ko-KR")}</b>{unit} <span className="text-[13px] text-[#8A9BA6]">{Math.round((v / total) * 100)}%</span></span>
        </li>
      ))}
    </ol>
  );
}

const RX_TITLE = { rx: "추가처방 치료항목", sat: "토요외래 치료항목", lunch: "점심시간 치료항목" } as const;
const RX_VIEWS = ["전체", "입원", "외래"] as const;
const rxOf = (x: RxLists, kind: keyof typeof RX_TITLE) => ({ count: x[kind], who: x.who[kind], fees: x[`${kind}Fee`] });

/** 치료항목과 금액. 전체·입원·외래로 나누어 본다. 합계는 목록에 다 안 나온 항목까지 더한 것이다. */
export function FeeRank(p: { a: Agg; kind: keyof typeof RX_TITLE; note?: string }) {
  // 엑셀에는 단추로 바꿔 보는 세 가지를 모두 차례로 넣는다.
  return useCap() ? <Card title={RX_TITLE[p.kind]} sub="금액·건수·인원"><div className="grid gap-4">{RX_VIEWS.map(v => <FeeView key={v} {...p} only={v} />)}</div></Card> : <FeeView {...p} />;
}
function FeeView({ a, kind, note, only }: { a: Agg; kind: keyof typeof RX_TITLE; note?: string; only?: (typeof RX_VIEWS)[number] }) {
  const [view, setView] = useState<(typeof RX_VIEWS)[number]>(only ?? "전체"), title = RX_TITLE[kind];
  const { count, fees, rows, rest } = useMemo(() => {
    const x = rxOf(view === "전체" ? a : a.byType[view], kind), all = sumOf(a[kind]);
    return { ...x, rows: rankRows(x.count, x.who, x.fees), rest: all - sumOf(a.byType.입원[kind]) - sumOf(a.byType.외래[kind]) };
  }, [a, kind, view]);
  if (only) return (
    <div>
      <p className="mb-1 flex justify-between gap-2 rounded-md bg-[#FFF8E8] px-2.5 py-1.5 text-[14px]"><b className="text-[#10263A]">{only}</b>{count.size > 0 && <span className="font-semibold text-[#8A5A00]">금액 합계 {won(sumOf(fees))}</span>}</p>
      <SortRank label={title} rows={rows} empty={only === "전체" ? undefined : `${only}로 적은 내용이 없어요.`} />
      {only === "전체" && note && count.size > 0 && <p className="mt-2 text-[13px] leading-snug text-[#7C93A2] [word-break:keep-all]">{note}</p>}
    </div>
  );
  return (
    <Card title={title} sub="금액·건수·인원">
      <div role="radiogroup" aria-label={`${title} 입원·외래`} className="mb-2 grid grid-cols-3 overflow-hidden rounded-md border border-[#C9D6DE] text-[14px]">
        {RX_VIEWS.map(v => <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={`border-l border-[#C9D6DE] py-1 font-medium first:border-l-0 ${view === v ? "bg-[#10263A] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{v}</button>)}
      </div>
      {count.size > 0 && <p className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 rounded-md bg-[#FFF8E8] px-2.5 py-1.5 text-[14px]"><span className="text-[#6B5B2E]">금액 합계</span><b className="text-[17px] tabular-nums text-[#8A5A00]">{won(sumOf(fees))}</b></p>}
      <SortRank label={title} rows={rows} empty={view === "전체" ? undefined : `${view}로 적은 내용이 없어요.`} />
      {rest > 0 && <p className="mt-2 text-[13px] leading-snug text-[#7C93A2] [word-break:keep-all]">입원·외래를 적지 않은 {num(rest)}건은 「전체」에만 들어가요.</p>}
      {note && count.size > 0 && <p className="mt-2 text-[13px] leading-snug text-[#7C93A2] [word-break:keep-all]">{note}</p>}
    </Card>
  );
}
/** 마감 보고의 기타 활동. 긍정과 부정으로 나누어 치료사 이름과 건수를 보이고, 이름을 누르면 그 사람의 내용이 펼쳐진다. 기간은 이 칸에서 따로 고른다. */
export function ActivityCard({ members }: { members: Member[] }) {
  const { act: { span, data, error, reload } } = useAnalysis(), { leader } = useSession(), cap = useCap();
  const [open, setOpen] = useState<Record<string, number>>({}), [busy, setBusy] = useState(""), [failed, setFailed] = useState("");
  const { sides, points, total, pending } = useMemo(() => {
    const list = activityEntries(data, members);
    const side = (kind: string) => {
      const rows = list.filter(x => x.kind === kind);
      return { rows, who: members.map(m => ({ m, rows: rows.filter(x => x.memberId === m.id) })).filter(x => x.rows.length) };
    };
    return { sides: { 긍정: side("긍정"), 부정: side("부정") }, points: list.reduce((n, x) => n + x.points, 0), total: list.length, pending: list.flatMap((x): PendingActivity[] => (x.first && x.waiting ? [{ memberId: x.memberId, name: x.name, date: x.date, points: x.plan, basis: x.basis }] : [])) };
  }, [data, members]);
  const gate = useActivityGate(pending, Object.values(open).some(Boolean), reload);
  const accept = async (key: string, item: PendingActivity) => {
    setBusy(key); setFailed("");
    try { await acceptActivities([item]); reload(); } catch (e) { setFailed((e as Error).message); reload(); } finally { setBusy(""); }
  };
  const toggle = (kind: string, id: number) => { const next = open[kind] === id ? 0 : id, go = () => setOpen(o => ({ ...o, [kind]: next })); if (open[kind]) gate.close(go); else go(); };
  return (
    <Card title="기타 활동" sub="이름을 누르면 내용이 펼쳐져요. 기간은 위쪽 기간과 따로 골라요">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PeriodPicker p={span} periods={ACTIVITY_PERIODS} small />
        {total > 0 && <span className="rounded-md bg-[#FFF8E8] px-3 py-1.5 text-[14px] text-[#6B5B2E]">근태확인에 반영한 점수 <b className="text-[16px] tabular-nums text-[#8A5A00]">{points > 0 ? "+" : ""}{num(points)}</b>점</span>}
      </div>
      {failed && <p role="alert" className="mt-2 text-[14px] text-[#A42A22]">{failed}</p>}
      {gate.dialog}
      {error && !data ? <p className="mt-3 text-[15px] text-[#A42A22]">{error}</p> : (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {([["긍정", "border-[#BFE3CB] bg-[#F3FBF6]", "#1F7A45"], ["부정", "border-[#F3C5BF] bg-[#FEF6F5]", "#B3261E"]] as const).map(([kind, box, color]) => {
            const { rows, who } = sides[kind], pick = who.find(x => x.m.id === open[kind]) ?? (members.length === 1 ? who[0] : undefined);
            return (
              <section key={kind} aria-label={`기타 활동 ${kind}`} className={`rounded-lg border p-3 ${box}`}>
                <h3 className="font-semibold" style={{ color }}>{kind} <span className="tabular-nums">{rows.length}건</span></h3>
                {!who.length ? <p className="mt-2 text-[15px] text-[#7C93A2]">이 기간에는 없어요.</p> : <div className="mt-2 flex flex-wrap gap-1.5">
                  {who.map(x => <button key={x.m.id} type="button" aria-expanded={pick === x} onClick={() => toggle(kind, x.m.id)}
                    className={`rounded-md border px-3 py-1 text-[15px] ${pick === x ? "border-transparent font-semibold text-white" : "border-[#C9D6DE] bg-white hover:border-[#10263A]"}`} style={pick === x ? { background: color } : undefined}>{x.m.name} <span className="tabular-nums">{x.rows.length}</span></button>)}
                </div>}
                {cap && who.length > 0 && <ul className="mt-2 grid gap-1.5">{who.flatMap(x => x.rows.map(v => <li key={v.key} className="rounded-md bg-white px-3 py-1.5 text-[15px]"><p className="flex gap-x-2 text-[13px] text-[#6B8392]"><b>{x.m.name}</b><span>{dateKo(v.date)}</span><span className="ml-auto">{v.state}</span></p><p>{v.reason || "사유 없음"}</p></li>))}</ul>}
                {!cap && pick && <ul className="mt-2 grid max-h-72 gap-1.5 overflow-y-auto">
                  {pick.rows.map(v => (
                    <li key={v.key} className="rounded-md bg-white px-3 py-1.5 text-[15px]">
                      <p className="flex flex-wrap gap-x-2 text-[13px] text-[#6B8392]"><span>{dateKo(v.date)}</span><span className="ml-auto">{v.state}</span></p>
                      <p className="whitespace-pre-wrap break-words">{v.reason || <span className="text-[#7C93A2]">사유 없음</span>}</p>
                      {leader && v.waiting && <button type="button" disabled={busy === v.key} onClick={() => accept(v.key, { memberId: v.memberId, name: v.name, date: v.date, points: v.plan, basis: v.basis })} title="근태확인 점수에 더해요. 점수를 고치려면 현황판의 기타 활동에서 바꿔요"
                        className="mb-0.5 mt-1.5 rounded-md bg-[#0E6B78] px-4 py-1 text-[14px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-50">{busy === v.key ? "수락하는 중…" : `수락 (${v.several ? "그날 합계 " : ""}${signed(v.plan)})`}</button>}
                    </li>
                  ))}
                </ul>}
              </section>
            );
          })}
        </div>
      )}
    </Card>
  );
}
/** 치료항목 세 칸 */
export const FeeRanks = ({ a, cfg }: { a: Agg; cfg: Config }) => <><FeeRank a={a} kind="rx" note={stayNote(cfg)} /><FeeRank a={a} kind="sat" /><FeeRank a={a} kind="lunch" /></>;
/** 칭찬·불만·환자사건의 내용. 여러 사람이면 이름을 함께 적는다. */
export function VoiceList({ members }: { members: Member[] }) {
  const { data } = useAnalysis(), cap = useCap(), [more, setAll] = useState(false), all = more || cap;
  const voices = useMemo(() => { const ids = new Set(members.map(m => m.id)); return data ? voiceEntries(data.reports.filter(x => ids.has(x.member_id)), members) : []; }, [data, members]);
  return (
    <Card title="칭찬·불만·환자사건" sub={`${voices.length}건`}>
      {!voices.length ? <p className="text-[15px] text-[#7C93A2]">이 기간에는 없어요.</p> : (
        <ul className="grid gap-2 md:grid-cols-2">
          {(all ? voices : voices.slice(0, 12)).map(v => (
            <li key={v.key} className={`rounded-md border px-3 py-2 text-[15px] ${v.severe ? "border-[#C0352B] bg-[#FFF5F4]" : v.kind === "칭찬" ? "border-[#BFE3CB] bg-[#F3FBF6]" : v.kind === "불만" ? "border-[#F3C5BF] bg-[#FEF6F5]" : "border-[#EFD9A6] bg-[#FFFBEF]"}`}>
              <div className="flex flex-wrap items-center gap-2"><b>{v.kind === "사건" ? "환자사건" : v.kind}</b>{members.length > 1 && <span className="font-medium text-[#0B5862]">{v.who}</span>}<span>{v.title}</span><span className="ml-auto text-[13px] text-[#6B8392]">{dateKo(v.date)}</span></div>
              {v.body && <p className="mt-1 whitespace-pre-wrap [word-break:keep-all]">{v.body}</p>}
            </li>
          ))}
        </ul>
      )}
      {!cap && voices.length > 12 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="mt-2 w-full rounded-md border border-[#C9D6DE] py-1.5 text-[15px] font-medium text-[#0B5862] hover:border-[#0E6B78]">{all ? "접기 ▲" : `${voices.length - 12}건 더 보기 ▼`}</button>}
    </Card>
  );
}
/** 미실시 사유. 금액은 없고 건수(BID 는 2건)와 인원으로 본다. */
export function MissedRank({ a }: { a: Agg }) {
  const rows = useMemo(() => rankRows(a.reasons, a.who.reasons), [a]);
  return <Card title="미실시 사유" sub="건수·인원"><SortRank label="미실시 사유" rows={rows} /></Card>;
}
export const stayNote = (cfg: Config) => `입원은 1일 처방금액 × ${cfg.stayMode === "discharge" && rxDaysOf(cfg) ? `추가처방 후 퇴원일까지의 평균 ${rxDaysOf(cfg)}일` : `입원환자 평균 치료일수 ${stayOf(cfg)}일${cfg.stayDays ? "" : cfg.stayAuto ? "(시작 전 보고로 계산)" : "(아직 기록이 없어 1일)"}`}, 외래는 1일 처방금액 × 일수로 계산했어요.`;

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
