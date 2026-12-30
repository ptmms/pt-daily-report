import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import EndReportForm from "../../components/EndReportForm";
import ExcelTools from "../../components/ExcelTools";
import { AskDelete, OFF, SURE } from "../../components/fields";
import MemberRecords from "../../components/MemberRecords";
import VoicePopup from "../../components/VoicePopup";
import ScheduleEditor from "../../components/ScheduleEditor";
import {
  type ActivityMark, activityBasis, activityProposal, boardKey, type Config, type DayInput, type EndReport, DUTY_KEYS, DUTY_LABEL, type DutyKey, type FillKey, FILL_KEYS, type FillSum, fillPeriod, isDoer, lunchOnDuty, ITEM_KEYS, ITEM_LABEL, ITEM_NO, type Member, PARTS, PART_COLOR, SEVERE_INCIDENTS,
  type StartReport, HALF_LABEL, addDays, autoDuties, boardMetrics, boardOff, dutyId, duties, fillId, halfOf, dateKo, datesBetween, emptyEnd, emptyStart, fee, hasSevere, isHidden, itemLabel, itemPoints, metrics, normalizeEnd, normalizeStart, num, onLeave, round1, timeKo, won,
} from "../../domain";
import { api } from "../../lib/api";
import { ask } from "../../lib/ask";
import { type InstructionRow, type ReportRow, dayIndex, refreshingCls, reportingMembers, useRange } from "../../lib/adminData";
import { useSession } from "../../lib/session";
import { readKeep, useDraft, writeKeep } from "../../lib/draft";
import PeriodPicker, { usePeriod } from "../../components/PeriodPicker";
import { useActivityGate } from "../../components/ActivityGate";
import { FillRuleButton } from "../../components/FillRule";
import CumScore from "./CumScore";
import ActivityDecision from "../../components/ActivityDecision";
import { EXTRA_STATS, addBase, baseCounts, extraValue, fmtExtra } from "../../lib/extraStats";

type Day = DayInput & { startRow?: ReportRow; endRow?: ReportRow; mark?: ActivityMark };
/** 팀장이 아직 확인하지 않은(또는 수락한 뒤 내용이 바뀐) 기타 활동이 있는가 */
/** 기타 활동 줄: 위는 긍정, 아래는 부정 */
function TwoLines({ good, bad }: { good: number | string; bad: number | string }) {
  const show = (v: number | string, color: string) => <span className={v === 0 ? "text-[#C2CFD7]" : color}>{typeof v === "number" ? num(v) : v}</span>;
  return <span className="inline-grid gap-0.5 text-right leading-tight tabular-nums [button[aria-expanded=true]_&_span]:text-white">{show(good, "text-[#1F7A45]")}{show(bad, "text-[#B3261E]")}</span>;
}
/** 건수와 점수: 1 (3점) */
/** 보고나 입력으로 생긴 점수의 글자색(옅은 붉은색). 0점과 아직 안 보낸 사람의 값은 기본값이라 원래 색을 두고, 빼는 점수는 더 진한 붉은색이다. */
const SCORE = "text-[#CF5650]";
const Both = ({ n, p, zero = true }: { n: React.ReactNode; p: number; /** 둘 다 0 이면 옅게 */ zero?: boolean }) => (
  <span className={`whitespace-nowrap ${zero && !p && (n === 0 || n === "0") ? "text-[#A9BAC5]" : ""}`}>{n} <span className={`text-[13px] font-normal ${p < 0 ? "text-[#B3261E]" : p ? SCORE : "text-[#A9BAC5]"}`}>({num(p)}점)</span></span>
);
/** 「보고 보내지 않음·미실시 없음」 줄의 값. 보고를 보낸 사람은 위 항목들과 같은 보통 글씨, 아직 안 보낸 사람은 옅은 글씨로 적는다. */
const DutyValue = ({ n, p, sent, only }: { n: number; p: number; sent: boolean; /** 점수만 */ only?: boolean }) => (
  <span className={`whitespace-nowrap font-normal ${sent ? "" : "text-[#A9BAC5]"}`}>{!only && <>{num(n)} </>}<span className={`text-[13px] ${p < 0 ? "text-[#B3261E]" : !sent ? "" : p ? SCORE : "text-[#0B5862]"}`}>({num(p)}점)</span></span>
);
const waiting = (d?: Day) => { const b = d?.end ? activityBasis(d.end) : ""; return !!b && d!.mark?.basis !== b; };

/** 현황판과 누적점수를 오가는 단추 */
const VIEWS = [["board", "현황판"], ["cum", "누적점수"]] as const;
type BoardView = (typeof VIEWS)[number][0];
function ViewTabs({ view, onView }: { view: BoardView; onView: (v: BoardView) => void }) {
  return (
    <div data-xl="skip" role="group" aria-label="현황판 보기" className="inline-flex shrink-0 overflow-hidden rounded-md border border-[#0E6B78]">
      {VIEWS.map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => view !== k && onView(k)}
        className={`px-3.5 py-1.5 text-[15px] font-semibold ${view === k ? "bg-[#0E6B78] text-white" : "bg-white text-[#0B5862] hover:bg-[#E3F0F2]"}`}>{l}</button>)}
    </div>
  );
}

export default function Dashboard({ fixed }: { /** 엑셀에 옮기려고 정해진 기간만 그릴 때 */ fixed?: { from: string; to: string } }) {
  const [view, setView] = useState<BoardView>("board");
  if (view === "cum" && !fixed) return <CumScore tabs={<ViewTabs view={view} onView={setView} />} />;
  return <Board fixed={fixed} onCum={() => setView("cum")} />;
}

function Board({ fixed, onCum }: { fixed?: { from: string; to: string }; onCum: () => void }) {
  const { me, today, admin, leader, can } = useSession();
  // 고치다 만 칸이 있으면(창이 꺼졌거나 다른 메뉴에 다녀온 경우) 그날 그 칸을 다시 펴 준다.
  const [left] = useState(() => (admin && me && !fixed ? readKeep<{ date: string; key: string; memberId: number }>(me.id, "board-open") : null));
  const span = usePeriod("day", 30, left && left.date !== today ? left.date : "", fixed), { from, to } = span;
  const single = from === to;
  const { data, error, reload, busy, stale } = useRange(from, to, 20);
  const [open, setOpen] = useState<{ key: string; memberId: number } | null>(left);
  const [picked, setPicked] = useState<number[]>([]);
  /** 「수정·삭제」를 연 사람 */
  const [records, setRecords] = useState<Member | null>(null);
  const [more, setMore] = useState(!!fixed);
  const [countError, setCountError] = useState("");
  const page = useRef<HTMLElement>(null);
  // 지시사항은 하루 단위: 일별이면 그날, 기간이면 오늘로 보낸다.
  const sendDate = single ? from : today;
  // 휴가 표시: 일별이면 그날, 기간이면 오늘(기간 안에 있을 때)을 기준으로 한다.
  const leaveDate = single ? from : from <= today && today <= to ? today : "";
  const togglePick = (id: number) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  const view = useMemo(() => {
    if (!data) return null;
    const idx = dayIndex(data, from === to);
    const isOff = (id: number, d = leaveDate) => !!d && onLeave(data.leaves, id, d);
    // 팀장은 보고한 날에만 나오지만, 휴가면 휴가 표시를 위해 넣는다.
    const reporting = new Set(reportingMembers(data.members, data.reports).map(m => m.id));
    const members = data.members.filter(m => (reporting.has(m.id) || (m.active !== 0 && isOff(m.id))) && !data.config.boardHidden.includes(m.id));
    const groups = [...PARTS, "관리"].map(p => ({ part: p, list: members.filter(m => m.part === p) })).filter(g => g.list.length);
    const ordered = groups.flatMap(g => g.list);
    const dates = datesBetween(from, to);
    const per = new Map(ordered.map(m => {
      const days = dates.map(d => ({ date: d, day: idx.get(d, m.id) as Day }));
      const sum: Record<string, number> = {};
      const base: Record<string, number> = {};
      const points: Record<string, number> = {}, duty: Record<DutyKey, number> = { noStart: 0, noEnd: 0, noMissed: 0 };
      let f = 0, started = 0, ended = 0;
      for (const { day } of days) {
        if (day.startRow) started++;
        if (day.endRow) ended++;
        for (const [k, v] of Object.entries(itemPoints(day, data.config))) points[k] = round1((points[k] ?? 0) + v);
        for (const [k, n] of Object.entries(duties(day, data.config))) duty[k as DutyKey] += n;
        // 보고가 없는 날은 미제출 점수, 부여한 평균, 팀장이 아래쪽 추가 항목에 넣은 것만 더한다.
        if (!day.start && !day.end && day.attendance == null) {
          for (const it of day.board ? data.config.boardItems : []) sum[boardKey(it.id)] = (sum[boardKey(it.id)] ?? 0) + (day.board![it.id] ?? 0);
          for (const [k, v] of Object.entries(day.fill ?? {})) sum[k] = (sum[k] ?? 0) + v;
          continue;
        }
        for (const [k, v] of Object.entries(boardMetrics(day, data.config))) sum[k] = (sum[k] ?? 0) + v;
        addBase(base, baseCounts(day, data.config));
        f += fee(day, data.config);
      }
      // 기간: 업무자동화와 점심시간 치료는 하루 평균으로 적고, 합계에는 휴가인 날을 본인의 하루 평균으로 채운다.
      const avg = days.length > 1 ? fillPeriod(days.map(x => x.day), data.config) : {};
      for (const [k, x] of Object.entries(avg)) { sum[k] = (sum[k] ?? 0) + x.offN; points[k] = round1((points[k] ?? 0) + x.offP); }
      const acts = days.flatMap(x => (x.day.end ? normalizeEnd(x.day.end).activities : []));
      return [m.id, { good: acts.filter(x => x.kind === "긍정").length, bad: acts.filter(x => x.kind === "부정").length, days, avg, m: sum, base, fee: f, /** 항목마다의 점수. 총 평가 점수는 이것의 합계 */ points, duty, score: round1(Object.values(points).reduce((a, b) => a + b, 0)), started, ended }];
    }));
    const off = new Set(ordered.filter(m => isOff(m.id)).map(m => m.id));
    const half = new Map(ordered.flatMap(m => { const h = leaveDate && halfOf(data.halves, m.id, leaveDate); return h ? [[m.id, h] as const] : []; }));
    const offNext = new Set(ordered.filter(m => off.has(m.id) && isOff(m.id, addDays(leaveDate, 1))).map(m => m.id));
    // 휴가자는 보고할 사람 수에서 뺀다(그래도 보고를 냈으면 넣는다).
    const due = (k: "started" | "ended") => ordered.filter(m => !off.has(m.id) || per.get(m.id)![k]).length;
    // 적용인원에서 뺄 휴가자: 기간이면 평일 내내 휴가인 사람만. 휴가인데도 마감 보고를 냈으면 넣는다. 팀장은 휴가 표시만 하려고 나온 것이라 처음부터 세지 않는다.
    const work = dates.filter(d => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w > 0 && w < 6; }), span = work.length ? work : dates;
    const absent = ordered.filter(m => !per.get(m.id)!.ended && span.every(d => isOff(m.id, d)));
    const away = absent.filter(m => m.role !== "leader").length, all = ordered.length - (absent.length - away);
    return { groups, ordered, per, config: data.config, idx, off, offNext, half, due, /** 적용인원의 처음 수 */ all, away, /** 이 줄의 적용인원에서 뺄 휴가자 수 */ awayOf: (key: string) => absent.filter(m => m.role !== "leader" && boardOff(key, m.part)).length };
  }, [data, from, to, leaveDate]);

  async function saveAttendance(memberId: number, raw: string) {
    await api(`/api/admin/attendance/${memberId}/${from}`, { method: "PUT", json: { score: raw === "" ? null : Number(raw) } });
    reload();
  }
  async function saveBoard(memberId: number, item: string, raw: string) {
    const v = raw.replace(/^[−–]/, "-");
    try {
      if (v !== "" && !Number.isFinite(Number(v))) throw new Error("추가 항목에는 숫자만 적어 주세요");
      await api(`/api/admin/board-score/${memberId}/${from}/${encodeURIComponent(item)}`, { method: "PUT", json: { value: v === "" ? null : Number(v) } }); setCountError("");
    } catch (e) { setCountError((e as Error).message); }
    reload();
  }

  const rows: { key: string; label: string; no?: string }[] = [
    ...ITEM_KEYS.filter(k => k !== "attendance").map(k => ({ key: k as string, label: view ? itemLabel(view.config, k) : ITEM_LABEL[k], no: ITEM_NO[k] })),
    ...(view?.config.items ?? []).map(it => ({ key: `custom:${it.id}`, label: it.label })),
  ].filter(r => !view || (!isHidden(view.config, r.key) && (!view.ordered.length || view.ordered.some(m => !isHidden(view.config, r.key, m.part) || view.per.get(m.id)!.m[r.key]))));
  const severe = view && single ? view.ordered.filter(m => hasSevere(view.per.get(m.id)!.days[0]?.day.end)) : [];
  const pending = view && !isHidden(view.config, "activity") ? view.ordered.filter(m => view.per.get(m.id)!.days.some(x => waiting(x.day))) : [];
  const toAccept = pending.flatMap(m => view!.per.get(m.id)!.days.filter(x => waiting(x.day)).map(({ date, day }) => ({ memberId: m.id, name: m.name, date, points: activityProposal(normalizeEnd(day.end!).activities), basis: activityBasis(day.end) })));
  // 기타 활동을 펴 둔 채 닫거나 다른 칸을 열면, 수락 전인 것을 먼저 묻는다.
  const gate = useActivityGate(toAccept, open?.key === "activity", reload);
  const show = (next: typeof open) => (next?.key === "activity" ? setOpen(next) : gate.close(() => setOpen(next)));
  const cols = (view?.ordered.length ?? 0) + 4;
  // 엑셀: 보고 있는 현황판(더보기 통계까지 펴서)과, 올릴 때 읽는 자료 시트
  const make = async () => {
    if (!data || !page.current) return;
    const [x, { copyScreen }] = await Promise.all([import("../../lib/excel"), import("../../lib/xl/frame")]);
    flushSync(() => setMore(true));
    try { x.download([await copyScreen(page.current, "현황판"), ...x.buildWorkbook(data, from, to)], `물리치료팀_업무보고_${from}_${to}.xlsx`); }
    finally { setMore(more); }
  };
  // 평균 = 합계 ÷ 적용인원(반영값). 반영값 = 지정값(줄마다 적은 수, 없으면 맨 위의 수) − 휴가자. 휴가자는 줄에 따라 일부 치료실만 뺀다(boardOff).
  const topCount = view ? view.config.boardCounts["*"] ?? view.all : 1;
  const people = (key: string) => Math.max(1, (view?.config.boardCounts[key] ?? topCount) - (view?.awayOf(key) ?? 0));
  async function saveCount(key: string, raw: string) {
    try { await api("/api/admin/board-count", { method: "PUT", json: { key, count: raw === "" ? null : Number(raw) } }); setCountError(""); }
    catch (e) { setCountError((e as Error).message); }
    reload();
  }
  /** 줄마다의 적용인원 칸. 팀장만 고친다. */
  const countCell = (key: string, name: string) => (
    <td className="px-1.5 py-1 text-center tabular-nums text-[#3B5566]">
      <span className="inline-flex items-center gap-0.5 whitespace-nowrap" title={`반영값 ${people(key)}명 = 지정값 ${view?.config.boardCounts[key] ?? topCount}명 − 휴가자 ${view?.awayOf(key) ?? 0}명${boardOff(key, "작업치료실") ? "" : "(운동치료실·통증물리실만)"}`}>
        <b className="min-w-4 text-right font-semibold text-[#10263A]">{people(key)}</b><span className="text-[#8A9BA6]">/</span>
        {leader ? <CountInput name={`${name} 적용인원`} value={view?.config.boardCounts[key]} fallback={topCount} onSave={v => saveCount(key, v)} /> : <span>{view?.config.boardCounts[key] ?? topCount}</span>}
      </span>
    </td>
  );

  const th = "sticky left-0 z-10 bg-white px-3 py-1.5 text-left font-medium whitespace-nowrap";
  const td = "border-l border-[#E6ECF0] px-2 py-1.5 text-right tabular-nums";
  /** 휴가인 날의 칸. 전체스케줄의 휴가와 같은 빗금이다(여러 날을 볼 때는 이름 칸만 칠한다). */
  const rest = (id: number) => (single && view?.off.has(id) ? OFF : "");
  /** 여러 날을 볼 때의 근태·추가 항목·보고 보내지 않음: 팀장이 누르면 「수정·삭제」 창에서 날짜를 골라 적고 고치고 지운다. */
  const byDay = (m: Member, name: string, node: React.ReactNode) => (leader && !fixed && !single ? (
    <button type="button" aria-haspopup="dialog" aria-label={`${m.name} ${name} 날짜 골라 고치기`} title="누르면 날짜를 골라 적고 고치고 지워요" onClick={() => gate.close(() => { setOpen(null); setRecords(m); })}
      className="-mx-1 rounded px-1 hover:bg-[#D3E8EC]">{node}</button>) : node);
  const muted = <span className="text-[#C2CFD7]">0</span>;

  return (
    <main ref={page} className="mx-auto max-w-[1500px] px-4 py-4 sm:px-6">
      {gate.dialog}
      {busy && data && <span data-xl="skip" className={refreshingCls} aria-live="polite">새 보고 확인 중</span>}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <h1 className="text-[22px] font-bold tracking-[-0.02em]">통합 현황판</h1>
        {!fixed && <ViewTabs view="board" onView={() => gate.close(onCum)} />}
        <PeriodPicker p={span} small onPeriod={() => show(null)} />
        {can("excel") && <div data-xl="skip" className="ml-auto"><ExcelTools from={from} to={to} canUpload={admin} onImported={reload} make={make} disabled={!view || stale} /></div>}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-6 gap-y-1 text-[15px]">
        
        {view && single && <>
          <span>시작 전 보고 <b className="tabular-nums">{view.ordered.filter(m => view.per.get(m.id)!.started).length}</b>/{view.due("started")}명</span>
          <span>마감 보고 <b className="tabular-nums">{view.ordered.filter(m => view.per.get(m.id)!.ended).length}</b>/{view.due("ended")}명</span>
        </>}
        {view && view.off.size > 0 && <span className="text-[#7A5200]">{single ? "" : "오늘 "}휴가 <b className="tabular-nums">{view.off.size}</b>명 <span className="text-[13px]">(○는 다음 날도 휴가)</span></span>}
        {!single && <span className="text-[#5B7180]">기간 합계예요. 업무자동화와 점심시간 치료는 하루 평균도 함께 보여요.</span>}
        {view && FILL_KEYS.some(k => view.config.roomFill[k] && !view.config.hidden.includes(k)) && <FillRuleButton config={view.config} members={data!.members} canSet={leader} />}
        {view && data && <VoicePopup reports={data.reports} members={data.members} />}
        {pending.length > 0 && <button type="button" onClick={() => setOpen({ key: "activity", memberId: pending[0].id })} className="rounded-md bg-[#FFE3A3] px-3 py-0.5 font-semibold text-[#5E4500] hover:brightness-95">기타 활동 수락 전: {pending.map(m => m.name).join(", ")}</button>}
        {severe.length > 0 && <span className="rounded-md bg-[#C0352B] px-3 py-0.5 font-semibold text-white">위해·적신호사건 {severe.map(m => m.name).join(", ")}</span>}
        <span data-xl="skip" className="text-[14px] text-[#6B8392]">「건수 (점수)」예요. 숫자를 누르면 그 아래에 내용이 펼쳐져요{admin ? ". 그 자리에서 고치거나 지울 수 있어요" : ""}.</span>
      </div>
      {countError && <p role="alert" className="mt-2 text-[#A42A22]">{countError}</p>}
      {error && !data && <p className="mt-4 text-[#A42A22]">{error}</p>}
      {admin && view && (
        <InstructionPanel date={sendDate} members={view.ordered} picked={picked} setPicked={setPicked}
          sent={(data?.instructions ?? []).filter(i => i.work_date === sendDate)} onSent={reload} />
      )}

      {!view ? <div className="mt-3 h-[480px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" /> : (
        <div className={`mt-3 overflow-x-auto rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA] transition-opacity ${stale ? "opacity-60" : ""}`}>
          <table className="w-full min-w-[960px] border-collapse text-[15px]">
            <thead>
              <tr>
                <th rowSpan={2} className="sticky left-0 z-10 bg-[#10263A] px-3 py-2 text-left text-sm font-medium text-white">보고 항목</th>
                {view.groups.map(g => (
                  <th key={g.part} colSpan={g.list.length} className="border-l border-white/30 px-3 py-1.5 text-sm font-semibold text-white" style={{ background: PART_COLOR[g.part] }}>{g.part}</th>
                ))}
                <th rowSpan={2} className="border-l border-white/30 bg-[#10263A] px-3 py-2 text-right text-sm font-medium text-white">합계</th>
                <th rowSpan={2} className="bg-[#10263A] px-3 py-2 text-right text-sm font-medium text-white">평균</th>
                <th rowSpan={2} className="border-l border-white/30 bg-[#10263A] px-1.5 py-1.5 text-center text-sm font-medium text-white" title="평균은 합계 ÷ 반영값이에요. 반영값은 지정값에서 휴가자를 뺀 수예요. 지정값은 칸마다 따로 적을 수 있고, 업무자동화와 점심시간 치료는 운동치료실과 통증물리실의 휴가자만 빼요">
                  <span className="block whitespace-nowrap">적용인원</span>
                  <span className="block whitespace-nowrap text-[12px] font-normal text-white/75">반영값 / 지정값</span>
                  <span className="mt-0.5 inline-flex items-center gap-1 tabular-nums"><b className="min-w-4 text-right">{people("*")}</b><span className="text-white/60">/</span>
                    {leader ? <CountInput name="모든 항목 적용인원" value={view.config.boardCounts["*"]} fallback={view.all} onSave={v => saveCount("*", v)} /> : <span>{topCount}</span>}</span>
                  {view.away > 0 && <span className="mt-0.5 block whitespace-nowrap text-[12px] text-[#FFE3A3]">휴가 {view.away}명 뺌</span>}
                </th>
              </tr>
              <tr>
                {view.ordered.map(m => {
                  const p = view.per.get(m.id)!, d = p.days[0]?.day, off = view.off.has(m.id), offNext = view.offNext.has(m.id);
                  const offMark = off && (
                    <span className="mr-1 inline-flex items-center gap-0.5 whitespace-nowrap text-[13px] font-semibold text-[#7A5200]" title={offNext ? "다음 날도 휴가예요" : undefined}>
                      {offNext && <span role="img" aria-label="다음 날도" className="inline-block h-[7px] w-[7px] rounded-full border-[1.5px] border-[#B9770E]" />}휴가
                    </span>
                  );
                  const h = !off && view.half.get(m.id), halfMark = h && <span className="mr-1 whitespace-nowrap text-[12px] font-semibold text-[#7A5200]" title={HALF_LABEL[h]}>{h === "am" ? "오전" : "오후"}반차</span>;
                  return (
                    <th key={m.id} className={`border-l border-[#E6ECF0] px-3 py-1.5 text-right align-bottom ${off || h ? "bg-[#FFF4DC]" : ""}`} style={{ boxShadow: `inset 0 3px 0 ${PART_COLOR[m.part]}` }}>
                      {admin ? (
                        <button type="button" data-xl="keep" aria-pressed={picked.includes(m.id)} onClick={() => togglePick(m.id)} title="눌러서 지시사항 받을 사람으로 고르기"
                          className={`-mx-1.5 inline-flex items-center gap-1 rounded px-1.5 text-[15px] font-semibold underline decoration-dotted underline-offset-4 ${picked.includes(m.id) ? "bg-[#FCE7A8] text-[#5E4500]" : "hover:bg-[#FFF4D0]"}`}>
                          {picked.includes(m.id) && <span aria-hidden>✓</span>}{offMark}{halfMark}{m.name}
                        </button>
                      ) : <span className="block text-[15px] font-semibold">{offMark}{halfMark}{m.name}</span>}
                      <span className={`block text-xs font-normal ${p.ended ? "text-[#0B6B4F]" : "text-[#9AACB8]"}`}>
                        {single ? (d?.endRow ? `마감 ${timeKo(d.endRow.updated_at).split(" ").pop()}` : off ? "보고 안 함" : "마감 전") : `마감 ${p.ended}일`}
                      </span>
                      {leader && !fixed && <button type="button" data-xl="skip" aria-haspopup="dialog" aria-label={`${m.name} 보고 수정·삭제`} onClick={() => gate.close(() => { setOpen(null); setRecords(m); })} title={`${m.name}님의 보고를 고치거나 지워요. 지난 날짜도 돼요`}
                        className="mt-0.5 rounded border border-[#C9D6DE] bg-white px-1.5 text-[12px] font-medium leading-5 text-[#3B5566] hover:border-[#0E6B78] hover:text-[#0B5862]">수정·삭제</button>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {/* 항목 없이 저절로 붙는 점수. 설정에서 점수를 정한 것만 보인다. */}
              {DUTY_KEYS.filter(k => view.config.weights[k]).map(k => {
                const n = view.ordered.reduce((a, m) => a + view.per.get(m.id)!.duty[k], 0), q = view.ordered.reduce((a, m) => a + (view.per.get(m.id)!.points[k] ?? 0), 0);
                return (
                  <tr key={k} className="border-t border-[#E6ECF0] bg-[#F5F8FA]">
                    <th scope="row" className={`${th} bg-[#F5F8FA]`}><span className="mr-2 inline-block w-5" /><span className="inline-block align-middle leading-tight">{DUTY_LABEL[k]}<span className="block text-[12px] font-normal text-[#5B7180]">옅은 글씨는 아직 안 보낸 사람</span></span></th>
                    {view.ordered.map(m => { const p = view.per.get(m.id)!; const sent = k === "noStart" ? p.started : p.ended, tip = `${k === "noStart" ? "시작 전 보고" : "마감 보고"} ${!sent ? "안 보냄" : single ? "보냄" : `${sent}일 보냄`}`;
                      if (!single || !leader) return <td key={m.id} className={`${td} ${rest(m.id)}`} title={tip}>{byDay(m, DUTY_LABEL[k], <DutyValue n={p.duty[k]} p={p.points[k] ?? 0} sent={!!sent} />)}</td>;
                      const day = p.days[0].day, v = day.board?.[dutyId(k)], auto = Number(autoDuties(day, view.config)[k]);
                      return (
                        <td key={m.id} className={`border-l border-[#E6ECF0] px-2 py-1 ${rest(m.id)}`}>
                          <span className="flex items-center justify-end gap-1">
                          <input key={`${from}-${m.id}-${v ?? ""}`} aria-label={`${m.name} ${DUTY_LABEL[k]}`} title={`${tip}. 저절로 센 값은 ${auto}이에요. 1은 있음, 0은 없음이고, 비우면 저절로 센 값으로 돌아가요`} inputMode="numeric" defaultValue={v ?? ""} placeholder={String(auto)} maxLength={1}
                            onChange={e => { e.target.value = e.target.value.replace(/\D/g, ""); }}
                            onBlur={e => { if (e.target.value !== String(v ?? "")) saveBoard(m.id, dutyId(k), e.target.value); }}
                            onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                            className={`h-7 w-7 rounded border border-[#C9D6DE] bg-white px-1 text-center tabular-nums outline-none focus:border-[#0E6B78] [&:not(:placeholder-shown)]:border-[#0E6B78] [&:not(:placeholder-shown)]:bg-[#E3F3F5] ${sent ? "placeholder:text-[#10263A]!" : "placeholder:text-[#A9BAC5]!"}`} />
                          <DutyValue only n={p.duty[k]} p={p.points[k] ?? 0} sent={!!sent} /></span>
                        </td>
                      ); })}
                    <td className={`${td} font-semibold`}><Both n={num(n)} p={q} /></td><td className="px-2 py-2 text-right tabular-nums"><Both n={num(n / people(k))} p={q / people(k)} /></td>{countCell(k, DUTY_LABEL[k])}
                  </tr>
                );
              })}
              {rows.map(r => {
                const vals = view.ordered.map(m => view.per.get(m.id)!.m[r.key] ?? 0);
                const sum = vals.reduce((a, b) => a + b, 0), pts = view.ordered.map(m => view.per.get(m.id)!.points[r.key] ?? 0), ptSum = round1(pts.reduce((a, b) => a + b, 0));
                const byAvg = !single && FILL_KEYS.includes(r.key as FillKey) && view.config.roomFill[r.key as FillKey], avgs = byAvg ? view.ordered.map(m => view.per.get(m.id)!.avg[r.key as FillKey]) : [], avgN = avgs.reduce((a, x) => a + (x?.perN ?? 0), 0), avgP = avgs.reduce((a, x) => a + (x?.perP ?? 0), 0);
                const each = view.ordered.map(m => view.per.get(m.id)!), acts = { good: each.reduce((n, x) => n + x.good, 0), bad: each.reduce((n, x) => n + x.bad, 0) };
                const openHere = open?.key === r.key ? view.ordered.find(m => m.id === open.memberId) : undefined;
                return (
                  <Fragment key={r.key}>
                    <tr className={`border-t border-[#E6ECF0] ${openHere ? "bg-[#E3F0F2]" : "hover:bg-[#F7FAFB]"}`}>
                      <th scope="row" className={`${th} ${openHere ? "bg-[#E3F0F2]" : ""}`}><span className="mr-2 inline-block w-5 text-right text-sm text-[#7C93A2]">{r.no}</span>{r.key === "activity" ? <span className="inline-flex items-center gap-3 align-middle">{r.label}<TwoLines good="긍정" bad="부정" /></span> : byAvg ? <span className="inline-block align-middle leading-tight">{r.label}<span className="block text-[12px] font-normal text-[#5B7180]">하루 평균, 작은 글씨는 기간 합계</span></span> : r.label}</th>
                      {view.ordered.map((m, i) => {
                        const d = view.per.get(m.id)!.days[0]?.day;
                        const filled = view.per.get(m.id)!.days.some(x => x.day.fill?.[r.key as FillKey] !== undefined);
                        // 평균은 조금만 달라져도 보이게 소수 둘째 자리까지 적는다.
                        let shown: React.ReactNode = filled ? (Math.round(vals[i] * 100) / 100).toLocaleString("ko-KR") : num(vals[i]);
                        if (r.key === "am830" && single) shown = d?.end ? (normalizeEnd(d.end).am830 || <span className="text-[#C2CFD7]">—</span>) : <span className="text-[#C2CFD7]">—</span>;
                        if (r.key === "incident" && view.per.get(m.id)!.days.some(x => x.day.end?.incidents?.some(y => SEVERE_INCIDENTS.includes(y.kind))))
                          shown = <span className="rounded bg-[#C0352B] px-2 py-0.5 font-semibold text-white">{vals[i]} 위해</span>;
                        if (r.key !== "activity" && !(r.key === "am830" && single && !d?.end)) shown = avgs[i] ? <DayAvg x={avgs[i]!} n={vals[i]} p={pts[i]} /> : <Both n={shown} p={pts[i]} />;
                        if (r.key === "schedule" && single && d?.start && (d.start.halfAm || d.start.halfPm))
                          shown = <span className="inline-flex items-center gap-1.5"><span className="rounded bg-[#FFF4DC] px-1.5 text-xs font-semibold text-[#7A5200]">{d.leave ? "휴가" : d.start.halfAm && d.start.halfPm ? "오전·오후반휴" : d.start.halfAm ? "오전반휴" : "오후반휴"}</span>{shown}</span>;
                        if (r.key === "activity") shown = <TwoLines good={view.per.get(m.id)!.good} bad={view.per.get(m.id)!.bad} />;
                        if (r.key === "activity" && view.per.get(m.id)!.days.some(x => waiting(x.day)))
                          shown = <span className="inline-flex items-center gap-1.5"><span className="rounded bg-[#FFE3A3] px-1.5 text-xs font-semibold text-[#7A5200]">수락 전</span>{shown}</span>;
                        const edited = filled && view.per.get(m.id)!.days.some(x => x.day.fill?.[r.key as FillKey] !== x.day.avg?.[r.key as FillKey]);
                        // 이 치료실에서 감춘 항목이고 적힌 것도 없으면 0 대신 빈 표시
                        if (!vals[i] && isHidden(view.config, r.key, m.part)) shown = <span className="text-[#C2CFD7]" title="이 치료실의 보고에는 없는 항목이에요">—</span>;
                        const on = openHere?.id === m.id;
                        return (
                          <td key={m.id} className={`border-l border-[#E6ECF0] p-0 ${rest(m.id)}`}>
                            <button type="button" aria-expanded={on} title={avgs[i] ? `일한 날 ${avgs[i]!.days}일의 하루 평균이에요${avgs[i]!.offN ? ". 기간 합계에는 휴가인 날을 이 평균으로 채웠어요" : ""}` : filled ? edited ? "평균 대신 고친 값이에요" : r.key === "lunch" && !view.per.get(m.id)!.days.some(x => x.day.end && lunchOnDuty(normalizeEnd(x.day.end))) ? "당일근무가 아니어서 그날의 평균을 받았어요" : r.key === "lunch" || isDoer(view.config, r.key as FillKey, m) ? "그날의 평균보다 적어서 평균까지 올렸어요" : "이 항목을 맡지 않아서 그날의 평균을 받았어요" : r.key === "activity" ? "수락한 점수는 아래 근태확인에 들어가요" : undefined} onClick={() => show(on ? null : { key: r.key, memberId: m.id })}
                              className={`block w-full px-2 py-1.5 text-right tabular-nums ${on ? "bg-[#0E6B78] font-semibold text-white [&_span]:text-white" : "hover:bg-[#D3E8EC]"}`}>{filled && single && <span className="mr-1 rounded bg-[#E9E3F5] px-1 text-[11px] font-semibold text-[#5B3F8C]">{edited ? "고침" : "평균"}</span>}{shown}</button>
                          </td>
                        );
                      })}
                      <td className={`${td} font-semibold`}>{r.key === "activity" ? <TwoLines good={acts.good} bad={acts.bad} /> : byAvg ? <TwoSums a={<Both n={num2(avgN)} p={avgP} />} b={<Both n={num(sum)} p={ptSum} />} /> : <Both n={num(sum)} p={ptSum} />}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-[#3B5566]">{r.key === "activity" ? <TwoLines good={acts.good / people(r.key)} bad={acts.bad / people(r.key)} /> : byAvg ? <TwoSums a={<Both n={num2(avgN / people(r.key))} p={avgP / people(r.key)} />} b={<Both n={num(sum / people(r.key))} p={ptSum / people(r.key)} />} /> : <Both n={num(sum / people(r.key))} p={ptSum / people(r.key)} />}</td>
                      {countCell(r.key, r.label)}
                    </tr>
                    {openHere && (
                      <tr className="border-t border-[#0E6B78]/30 bg-[#F2F8F9]">
                        <td colSpan={cols} className="p-0">
                          <div className="sticky left-0 max-w-[min(100%,calc(100vw-3rem))] px-4 py-3">
                            <ItemDetail member={openHere} itemKey={r.key} label={r.label} config={view.config} canEdit={admin}
                              days={view.per.get(openHere.id)!.days} single={single} onSaved={reload} onClose={() => show(null)} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              <tr className="border-t border-[#E6ECF0] bg-[#FBF8EF]">
                <th scope="row" className={`${th} bg-[#FBF8EF]`}><span className="mr-2 inline-block w-5 text-right text-sm text-[#7C93A2]">{ITEM_NO.attendance}</span>근태확인 <span className="text-sm text-[#8A7A4A]">{single && admin ? "팀장 입력 + 수락한 기타 활동" : ""}</span></th>
                {view.ordered.map(m => {
                  const p = view.per.get(m.id)!, att = p.days[0]?.day.attendance;
                  return single && admin ? (
                    <td key={m.id} className={`border-l border-[#E6ECF0] px-2 py-1 ${rest(m.id)}`}>
                      <input key={`${from}-${m.id}-${att ?? ""}`} aria-label={`${m.name} 근태 점수`} inputMode="decimal"
                        defaultValue={att ?? ""} placeholder="점수"
                        onBlur={e => { if (e.target.value.trim() !== String(att ?? "")) saveAttendance(m.id, e.target.value.trim()); }}
                        onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        className="w-full rounded border border-[#E0D6B8] bg-white px-2 py-1 text-right tabular-nums outline-none focus:border-[#0E6B78]" />
                      {(!!p.days[0]?.day.activity || !!p.points.attendance) && <span className="mt-0.5 block text-right text-[12px] tabular-nums text-[#5E4500]">{!!p.days[0]?.day.activity && <>활동 {p.days[0].day.activity! > 0 ? "+" : ""}{num(p.days[0].day.activity!)} = </>}<Both n={<b>{num(p.m.attendance ?? 0)}</b>} p={p.points.attendance ?? 0} /></span>}
                    </td>
                  ) : <td key={m.id} className={`${td} ${rest(m.id)}`}>{byDay(m, "근태확인", <Both n={num(p.m.attendance ?? 0)} p={p.points.attendance ?? 0} />)}</td>;
                })}
                {(() => { const s = view.ordered.reduce((a, m) => a + (view.per.get(m.id)!.m.attendance ?? 0), 0); const q = view.ordered.reduce((a, m) => a + (view.per.get(m.id)!.points.attendance ?? 0), 0); return <><td className={`${td} font-semibold`}><Both n={num(s)} p={q} /></td><td className="px-2 py-2 text-right tabular-nums"><Both n={num(s / people("attendance"))} p={q / people("attendance")} /></td>{countCell("attendance", "근태확인")}</>; })()}
              </tr>
              {view.config.boardItems.map(it => {
                const key = boardKey(it.id), vals = view.ordered.map(m => view.per.get(m.id)!.m[key] ?? 0), s = vals.reduce((a, b) => a + b, 0), pts = view.ordered.map(m => view.per.get(m.id)!.points[key] ?? 0), q = pts.reduce((a, b) => a + b, 0);
                return (
                  <tr key={key} className="border-t border-[#E6ECF0] bg-[#FBF8EF]">
                    <th scope="row" className={`${th} bg-[#FBF8EF]`}><span className="mr-2 inline-block w-5" />{it.label} <span className="text-sm text-[#8A7A4A]">{it.weight === 1 ? "" : `× ${num(it.weight)}점`}</span></th>
                    {view.ordered.map((m, i) => {
                      const v = view.per.get(m.id)!.days[0]?.day.board?.[it.id];
                      return single && admin ? (
                        <td key={m.id} className={`border-l border-[#E6ECF0] px-2 py-1 ${rest(m.id)}`}>
                          <input key={`${from}-${m.id}-${v ?? ""}`} aria-label={`${m.name} ${it.label}`} inputMode="decimal" defaultValue={v ?? ""} placeholder="점수" maxLength={8}
                            onBlur={e => { if (e.target.value.trim() !== String(v ?? "")) saveBoard(m.id, it.id, e.target.value.trim()); }}
                            onKeyDown={e => e.key === "Enter" && e.currentTarget.blur()}
                            className="w-full rounded border border-[#E0D6B8] bg-white px-2 py-1 text-right tabular-nums outline-none focus:border-[#0E6B78]" />
                          {!!pts[i] && <span className="mt-0.5 block text-right text-[12px]"><Both n={num(vals[i])} p={pts[i]} /></span>}
                        </td>
                      ) : <td key={m.id} className={`${td} ${rest(m.id)}`}>{byDay(m, it.label, <Both n={num(vals[i])} p={pts[i]} />)}</td>;
                    })}
                    <td className={`${td} font-semibold`}><Both n={num(s)} p={q} /></td><td className="px-2 py-2 text-right tabular-nums"><Both n={num(s / people(key))} p={q / people(key)} /></td>{countCell(key, it.label)}
                  </tr>
                );
              })}
            </tbody>
            {more && (
              <tbody>
                <tr className="border-t-2 border-[#C9D6DE] bg-[#F5F8FA]">
                  <th colSpan={cols} className="px-3 py-1.5 text-left text-sm font-semibold text-[#5B7180]">
                    <span className="sticky left-3">더보기 · 보고 내용으로 계산한 통계 <span className="font-normal">(비율의 합계 칸은 모두 더해서 낸 비율이에요)</span></span>
                  </th>
                </tr>
                {EXTRA_STATS.map(x => {
                  const vals = view.ordered.map(m => extraValue(x.key, view.per.get(m.id)!.base));
                  const all = view.ordered.reduce((a, m) => addBase(a, view.per.get(m.id)!.base), {} as Record<string, number>);
                  const total = extraValue(x.key, all);
                  return (
                    <tr key={x.key} className="border-t border-[#E6ECF0] hover:bg-[#F7FAFB]">
                      <th scope="row" className={th} title={x.note}><span className="mr-2 inline-block w-5" />{x.label}{x.note && <span className="ml-1.5 text-[13px] font-normal text-[#7C93A2]">{x.note}</span>}</th>
                      {vals.map((v, i) => <td key={i} className={`${td} ${rest(view.ordered[i].id)}`}>{v ? fmtExtra(x.key, v) : muted}</td>)}
                      <td className={`${td} font-semibold`}>{fmtExtra(x.key, total)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-[#3B5566]">{(() => { const use = x.den ? vals.filter((_, i) => view.per.get(view.ordered[i].id)!.base[x.den!]) : vals; return fmtExtra(x.key, use.reduce((a, b) => a + b, 0) / (x.den ? Math.max(1, use.length) : people(x.key))); })()}</td>
                      {x.den ? <td className="text-center text-[#C2CFD7]" title="비율의 평균은 값이 있는 사람만으로 내요">—</td> : countCell(x.key, x.label)}
                    </tr>
                  );
                })}
              </tbody>
            )}
            <tfoot>
              {([["fee", "환산 수가", (id: number) => view.per.get(id)!.fee, won], ["score", "총 평가 점수", (id: number) => view.per.get(id)!.score, num]] as const).map(([key, label, get, fmt]) => {
                const vals = view.ordered.map(m => get(m.id)), tone = (v: number) => (key !== "score" || !v ? "" : v > 0 ? SCORE : "text-[#B3261E]");
                const sum = vals.reduce((a, b) => a + b, 0);
                return (
                  <tr key={label} className="border-t-2 border-[#10263A] bg-[#EEF4F7] font-semibold">
                    <th scope="row" className={`${th} bg-[#EEF4F7]`}>{label}</th>
                    {vals.map((v, i) => <td key={i} className={`${td} ${rest(view.ordered[i].id)} ${tone(v)}`}>{fmt(v)}</td>)}
                    <td className={`${td} ${tone(sum)}`}>{fmt(sum)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${tone(sum)}`}>{fmt(sum / people(key))}</td>
                    {countCell(key, label)}
                  </tr>
                );
              })}
            </tfoot>
          </table>
          <button type="button" data-xl="skip" aria-expanded={more} onClick={() => setMore(v => !v)}
            className="sticky left-0 block w-full max-w-[calc(100vw-2rem)] border-t border-[#E6ECF0] px-4 py-2.5 text-center text-[15px] font-semibold text-[#0E6B78] hover:bg-[#EEF6F7]">
            {more ? "접기 ▲" : `더보기 ▼ 계산한 통계 ${EXTRA_STATS.length}개`}
          </button>
        </div>
      )}
      {records && view && (() => {
        const dates = (view.per.get(records.id)?.days ?? []).filter(x => x.day.startRow || x.day.endRow || x.day.attendance != null || x.day.board).map(x => x.date), past = dates.filter(d => d <= today);
        return <MemberRecords key={records.id} member={records} first={single ? from : past[past.length - 1] ?? dates[0] ?? (to < today ? to : today)} dates={dates} onSaved={reload} onClose={() => { setRecords(null); reload(); }}
          editor={(kind, date, day, saved) => <DayItem key={`${date}-${kind}-${(kind === "start" ? day.startRow : day.endRow)?.updated_at ?? "none"}`} member={records} itemKey={ALL} config={view.config} canEdit date={date} day={day as Day} kind={kind} onSaved={saved} showDate={false} />} />;
      })()}
    </main>
  );
}

const num2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString("ko-KR");
const TwoSums = ({ a, b }: { a: React.ReactNode; b: React.ReactNode }) => <span className="inline-grid justify-items-end leading-tight"><span>{a}</span><span className="whitespace-nowrap text-[12px] font-normal text-[#5B7180]">합계 {b}</span></span>;
/** 기간의 업무자동화·점심시간 치료 한 칸: 하루 평균, 그 아래 기간 합계 */
const DayAvg = ({ x, n, p }: { x: FillSum; n: number; p: number }) => (n || x.perN ? <TwoSums a={<Both n={num2(x.perN)} p={x.perP} />} b={<Both n={num(n)} p={p} />} /> : <Both n="0" p={0} />);

/** 적용인원 한 칸. 비우면 처음 수(표에 나온 사람 수나 맨 위에 정한 수)로 돌아간다. */
function CountInput({ name, value, fallback, onSave }: { name: string; value?: number; fallback: number; onSave: (v: string) => void }) {
  return (
    <input key={value ?? ""} aria-label={name} title={`${name} (비우면 ${fallback}명${name.startsWith("모든") ? "" : ". 맨 위의 지정값이에요"})`} inputMode="numeric" defaultValue={value ?? ""} placeholder={String(fallback)} maxLength={3}
      onChange={e => { e.target.value = e.target.value.replace(/\D/g, ""); }} onBlur={e => { if (e.target.value !== String(value ?? "")) onSave(e.target.value); }}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      className="h-6 w-9 rounded border border-[#C9D6DE] bg-white px-1 text-center text-[14px] font-semibold tabular-nums text-[#10263A] outline-none placeholder:font-normal placeholder:text-[#5B7180] focus:border-[#0E6B78] [&:not(:placeholder-shown)]:border-[#0E6B78] [&:not(:placeholder-shown)]:bg-[#E3F3F5]" />
  );
}

/** DayItem 의 항목 자리에 넣으면 보고 전체를 고친다(「수정·삭제」 창). */
const ALL = "*";
/** 펼친 줄: 한 사람의 한 항목을 날짜별로 보여 주고, 관리자는 그 자리에서 고친다. */
function ItemDetail({ member, itemKey, label, config, canEdit, days, single, onSaved, onClose }: {
  member: Member; itemKey: string; label: string; config: Config; canEdit: boolean;
  days: { date: string; day: Day }[]; single: boolean; onSaved: () => void; onClose: () => void;
}) {
  const { today } = useSession(), kind = itemKey === "schedule" ? "start" : "end";
  const k = itemKey as FillKey, filled = days.filter(x => x.day.avg?.[k] !== undefined);
  const [upTo, setUpTo] = useState(31);
  // 기간으로 볼 때 값이 없는 지난 날에도 적을 수 있게, 고른 날을 펴 준다.
  const [added, setAdded] = useState<string[]>([]), [pick, setPick] = useState("");
  const first = days[0]?.date ?? "", end = days[days.length - 1]?.date ?? "", last = kind === "end" && end > today ? today : end;
  const shown = single ? days : days.filter(({ date, day }) => added.includes(date) || (metrics(day, config)[itemKey] ?? 0) !== 0 || day.avg?.[k] !== undefined || (itemKey === "am830" && day.end && normalizeEnd(day.end).am830));
  return (
    <div>
      <div className="mb-2 flex items-center gap-3">
        <h3 className="text-[16px] font-semibold"><span style={{ color: PART_COLOR[member.part] }}>{member.name}</span> · {label}</h3>
        {!single && <span className="text-[14px] text-[#5B7180]">{filled.length ? "평균이 들어가거나 " : ""}값이 있는 날 {shown.length}일</span>}
        {filled.length > 0 && <span className="text-[14px] text-[#5B3F8C]">{single ? `${k === "lunch" && !filled.some(x => x.day.end && lunchOnDuty(normalizeEnd(x.day.end))) ? "당일근무가 아니어서" : k === "lunch" || isDoer(config, k, member) ? "그날의 평균보다 적어서" : "이 항목을 맡지 않아서"} 그날의 평균(${filled[0].day.avg![k]!})이 들어갔어요.` : `그날의 평균이 들어간 날이 ${filled.length}일이에요.`}{canEdit ? " 아래 값을 고쳐 저장하면 평균 대신 그 값이 들어가요." : ""}</span>}
        {!single && canEdit && first <= last && <span data-xl="skip" className="ml-auto inline-flex items-center gap-1.5 text-[14px]">
          <input type="date" aria-label={`${label} 적을 날짜`} value={pick} min={first} max={last} onChange={e => setPick(e.target.value)} className="h-8 rounded-md border border-[#C9D6DE] bg-white px-2" />
          <button type="button" disabled={!pick || pick < first || pick > last} onClick={() => { setAdded(a => [...a, pick]); setUpTo(n => Math.max(n, days.length)); setPick(""); }} className="h-8 rounded-md border border-[#0E6B78] bg-white px-3 font-semibold text-[#0B5862] hover:bg-[#E3F0F2] disabled:opacity-40">이 날짜에 적기</button>
        </span>}
        <button data-xl="skip" onClick={onClose} className={`${single || !canEdit ? "ml-auto " : ""}rounded-md border border-[#C9D6DE] bg-white px-3 py-1 text-[14px]`}>접기</button>
      </div>
      {!shown.length && <p className="text-[15px] text-[#5B7180]">이 기간에는 적힌 내용이 없어요.</p>}
      <div className="grid gap-2">
        {shown.slice(0, upTo).map(({ date, day }) => {
          const row = kind === "start" ? day.startRow : day.endRow;
          return <DayItem key={`${date}-${row?.updated_at ?? "none"}`} {...{ member, itemKey, config, canEdit, date, day, kind, onSaved }} showDate={!single} />;
        })}
      </div>
      {shown.length > upTo && <button type="button" data-xl="skip" onClick={() => setUpTo(n => n + 31)} className="mt-2 w-full rounded-md border border-[#C9D6DE] bg-white py-1.5 text-[14px] font-semibold text-[#0B5862] hover:border-[#0E6B78]">남은 {shown.length - upTo}일 더 보기</button>}
    </div>
  );
}

function clearItem(e: EndReport, key: string): EndReport {
  const x = { ...e, custom: { ...e.custom } };
  if (key === "am830") x.am830 = "";
  else if (key === "d3" || key === "tetrax") x[key] = 0;
  else if (key === "praise") x.feedback = e.feedback.filter(f => f.kind !== "칭찬");
  else if (key === "complaint") x.feedback = e.feedback.filter(f => f.kind !== "불만");
  else if (key === "incident") x.incidents = [];
  else if (key === "activity") x.activities = [];
  else if (key === "consult" || key === "experience") x.consults = [];
  else if (key === "missed" || key === "extra" || key === "saturday" || key === "lunch") { x[key] = []; if (key === "lunch") delete x.lunchDuty; }
  else if (key.startsWith("custom:")) delete x.custom[key.slice(7)];
  return x;
}

function DayItem({ member, itemKey, config, canEdit, date, day, kind, onSaved, showDate }: {
  member: Member; itemKey: string; config: Config; canEdit: boolean; date: string; day: Day; kind: "start" | "end"; onSaved: () => void; showDate: boolean;
}) {
  const { me: self, leader } = useSession(), me = self!.id, row = kind === "start" ? day.startRow : day.endRow;
  // 고치다 만 내용. 그 사이 보고가 바뀌었으면(at 이 다르면) 새 보고를 덮지 않도록 쓰지 않는다.
  const name = `board.${member.id}.${date}.${itemKey}`, at = row?.updated_at ?? "";
  const [kept] = useState(() => { const k = canEdit ? readKeep<{ at: string; data: unknown }>(me, name) : null; return k?.at === at ? k.data : null; });
  const [start, setStart] = useState<StartReport>(kept && kind === "start" ? normalizeStart(kept) : day.start ? normalizeStart(day.start) : emptyStart());
  const [end, setEnd] = useState<EndReport>(kept && kind === "end" ? normalizeEnd(kept as EndReport) : day.end ? normalizeEnd(day.end) : emptyEnd());
  const [dirty, setDirty] = useState(!!kept);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const deleting = useRef(false);
  const drop = async (go: () => void) => {
    if (!await ask(`${SURE}\n지우면 바로 저장돼요.${dirty ? " 고치던 다른 내용도 함께 저장돼요." : ""}`)) return;
    deleting.current = true;
    try { go(); } finally { deleting.current = false; }
  };
  const change = (data: StartReport | EndReport) => {
    if (kind === "start") setStart(data as StartReport); else setEnd(data as EndReport);
    // 「삭제」로 지운 줄은 다시 저장을 누르지 않아도 되게 바로 저장한다. 아직 보고가 없는 날은 적던 칸에서만 지운다.
    if (deleting.current && row) { save(data, "지우고 저장했어요"); return; }
    setDirty(true); writeKeep(me, name, { at, data }); if (itemKey !== ALL) writeKeep(me, "board-open", { date, key: itemKey, memberId: member.id });
  };
  const forget = () => { setDirty(false); writeKeep(me, name, null); writeKeep(me, "board-open", null); };
  const undo = () => { forget(); setStart(day.start ? normalizeStart(day.start) : emptyStart()); setEnd(day.end ? normalizeEnd(day.end) : emptyEnd()); };

  // 다른 치료실의 평균이 들어가는 항목: 지금 들어간 값, 그날의 평균, 보고에 적은 값
  const fk = itemKey as FillKey, avg = day.avg?.[fk], used = day.fill?.[fk], typed = avg === undefined ? 0 : metrics(day, config)[fk] ?? 0, isFixed = avg !== undefined && day.board?.[fillId(fk)] !== undefined;
  async function setFill(value: number | null) {
    setBusy(true); setMsg({});
    try { await api(`/api/admin/board-score/${member.id}/${date}/${encodeURIComponent(fillId(fk))}`, { method: "PUT", json: { value } }); setMsg({ ok: value === null ? "평균으로 되돌렸어요" : "저장했어요" }); onSaved(); }
    catch (e) { setMsg({ error: (e as Error).message }); } finally { setBusy(false); }
  }

  async function save(data: StartReport | EndReport, ok: string, toAvg = false) {
    setBusy(true); setMsg({});
    try {
      await api(`/api/admin/reports/${member.id}/${date}/${kind}`, { method: "PUT", json: { data, ...(toAvg && { toAvg: itemKey }) } });
      setMsg({ ok }); forget(); onSaved();
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  const clear = async () => {
    if (!await ask(`${SURE}\n${member.name}님 ${dateKo(date)}의 이 항목 내용이 지워져요.`)) return;
    if (kind === "start") { const s = { ...emptyStart(), interval: start.interval }; setStart(s); save(s, "이 항목을 지웠어요"); }
    else { const e = clearItem(end, itemKey); setEnd(e); save(e, "이 항목을 지웠어요", true); }
  };

  return (
    <div className="rounded-md bg-white px-3 py-2 shadow-[0_0_0_1px_#DCE5EA]">
      <p className="mb-1 flex flex-wrap items-center gap-x-3 text-[13px] text-[#5B7180]">
        {showDate && <b className="text-[14px] text-[#10263A]">{dateKo(date)}</b>}
        <span>{row ? `${timeKo(row.updated_at)} 저장${row.edited_by ? ` · ${row.edited_by} 수정` : ""}` : "아직 보고 없음"}</span>
      </p>
      {avg !== undefined && (
        <p className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded bg-[#F4F0FA] px-2 py-1 text-[14px] text-[#5B3F8C]">
          <span>현황판에 들어간 값 <b>{used}</b> {isFixed ? `(고친 값, 평균은 ${avg})` : "(평균)"}</span>
          {canEdit && isFixed && <button type="button" data-xl="skip" disabled={busy} onClick={() => setFill(null)} className="rounded border border-[#C9BCE3] bg-white px-2 text-[13px] font-semibold hover:border-[#5B3F8C]">평균으로 되돌리기</button>}
          {canEdit && !isFixed && typed > 0 && <button type="button" data-xl="skip" disabled={busy || dirty} onClick={() => setFill(typed)} className="rounded border border-[#C9BCE3] bg-white px-2 text-[13px] font-semibold hover:border-[#5B3F8C]">보고에 적은 {num(typed)}을(를) 쓰기</button>}
        </p>
      )}
      <AskDelete value={drop}><fieldset disabled={!canEdit || busy}>
        {kind === "start"
          ? <ScheduleEditor value={start} onChange={change} config={config} />
          : <EndReportForm value={end} onChange={change} config={config} only={itemKey === ALL ? undefined : itemKey} />}
      </fieldset></AskDelete>
      {itemKey === "activity" && <ActivityDecision key={`${day.mark?.state}|${day.mark?.points}`} end={day.end} mark={day.mark} memberId={member.id} date={date} leader={leader} unsaved={dirty} onSaved={onSaved} />}
      {canEdit && (
        <div data-xl="skip" className="mt-2 flex flex-wrap items-center gap-2">
          <span aria-live="polite" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? (dirty ? "고친 내용이 있어요" : "")}</span>
          <span className="ml-auto" />
          {dirty && <button onClick={undo} disabled={busy} className="rounded-md border border-[#C9D6DE] bg-white px-3 py-1.5 text-[14px] hover:border-[#0E6B78]">고친 내용 버리기</button>}
          {row && itemKey !== ALL && <button onClick={clear} disabled={busy} className="rounded-md border border-[#E3C3C0] bg-white px-3 py-1.5 text-[14px] text-[#A42A22] hover:bg-[#FDECEA]">이 항목 삭제</button>}
          <button onClick={() => save(kind === "start" ? start : end, "저장했어요")} disabled={busy || !dirty}
            className={`rounded-md bg-[#0E6B78] px-5 py-1.5 text-[14px] font-semibold text-white disabled:opacity-40`}>저장</button>
        </div>
      )}
    </div>
  );
}

/** 팀장 지시사항 보내기. 현황판의 이름을 눌러 받을 사람을 고르거나 「전체 선택」. 보낸 것과 회신도 여기서 본다. */
function InstructionPanel({ date, members, picked, setPicked, sent, onSent }: {
  date: string; members: Member[]; picked: number[]; setPicked: (ids: number[]) => void; sent: InstructionRow[]; onSent: () => void;
}) {
  const [text, setText] = useDraft("instruct", "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [showSent, setShowSent] = useState(false);
  // 이 브라우저에서 이미 본 회신(id:회신시각). 처음 보는 회신이 있으면 목록을 펼치고 「새 회신」 표시를 붙인다.
  const [seen] = useState(readSeen);
  const fresh = sent.filter(i => i.reply && i.reply_at && !seen.has(`${i.id}:${i.reply_at}`));
  const freshKey = fresh.map(i => i.id).join(",");
  useEffect(() => {
    if (!fresh.length) return;
    setShowSent(true);
    writeSeen([...readSeen(), ...fresh.map(i => `${i.id}:${i.reply_at}`)]);
  }, [freshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = members.length > 0 && members.every(m => picked.includes(m.id));
  const nameOf = (id: number) => members.find(m => m.id === id)?.name ?? "(명단에 없음)";
  const replied = sent.filter(i => i.reply).length;

  async function send() {
    setBusy(true); setMsg({});
    try {
      const r = await api<{ count: number }>("/api/admin/instructions", { method: "POST", json: { date, memberIds: picked, text } });
      setMsg({ ok: `${r.count}명에게 보냈어요` }); setText(""); setPicked([]); setShowSent(true); onSent();
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  async function remove(i: InstructionRow) {
    if (!await ask(`${SURE}\n${nameOf(i.member_id)}님에게 보낸 지시사항이 지워져요.`)) return;
    await api(`/api/admin/instructions/${i.id}`, { method: "DELETE" }).catch(e => setMsg({ error: (e as Error).message }));
    onSent();
  }

  return (
    <section data-xl="skip" aria-label="팀장 지시사항 보내기" className="mt-3 overflow-hidden rounded-lg border border-[#E8C86A] bg-[#FFF8E1]">
      <div className="flex flex-wrap items-center gap-2 bg-[#FCE7A8] px-3 py-1.5">
        <h2 className="text-[15px] font-bold text-[#5E4500]">팀장 지시사항 · {dateKo(date)}</h2>
        <button type="button" aria-pressed={all} onClick={() => setPicked(all ? [] : members.map(m => m.id))}
          className={`rounded-md border px-2.5 py-0.5 text-[13px] font-semibold ${all ? "border-[#5E4500] bg-[#5E4500] text-white" : "border-[#C9A646] bg-white text-[#5E4500]"}`}>
          {all ? "전체 선택 풀기" : "전체 선택"}
        </button>
        <span className="text-[13px] text-[#7A5E12]">
          {picked.length ? `받는 사람: ${members.filter(m => picked.includes(m.id)).map(m => m.name).join(", ")}` : "표 위쪽 이름을 누르면 받을 사람으로 골라져요"}
        </span>
        {sent.length > 0 && (
          <button type="button" onClick={() => setShowSent(s => !s)} className="ml-auto text-[13px] font-semibold text-[#5E4500] underline underline-offset-2">
            {fresh.length > 0 && <span className="mr-1.5 rounded-full bg-[#D93025] px-2 py-0.5 text-[12px] text-white no-underline">새 회신 {fresh.length}</span>}
            보낸 지시사항 {sent.length}건 · 회신 {replied}건 {showSent ? "접기" : "보기"}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-start gap-2 p-2.5">
        <textarea aria-label="지시사항 내용" rows={2} value={text} onChange={e => setText(e.target.value)} placeholder="지시사항을 적어 주세요"
          className="min-w-[16rem] flex-1 resize-y rounded-md border border-[#E0CD8F] bg-white px-2.5 py-1.5 text-[15px] outline-none focus:border-[#0E6B78]" />
        <div className="grid gap-1">
          <button type="button" onClick={send} disabled={busy || !text.trim() || !picked.length}
            className="rounded-md bg-[#0E6B78] px-4 py-2 text-[15px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-40">
            {busy ? "보내는 중…" : picked.length ? `${picked.length}명에게 보내기` : "보내기"}
          </button>
          <span aria-live="polite" className={`text-[13px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? ""}</span>
        </div>
      </div>
      {showSent && sent.length > 0 && (
        <ul className="grid gap-1.5 border-t border-[#F0DFA8] p-2.5">
          {sent.map(i => (
            <li key={i.id} className={`grid gap-0.5 rounded-md bg-white px-3 py-2 text-[14px] ${fresh.includes(i) ? "shadow-[0_0_0_2px_#D93025]" : "shadow-[0_0_0_1px_#F0DFA8]"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <b>{nameOf(i.member_id)}</b>
                {fresh.includes(i) && <span className="rounded-full bg-[#D93025] px-2 text-[12px] font-semibold text-white">새 회신</span>}
                <span className="text-[12px] text-[#8A7A4A]">{timeKo(i.sent_at)}</span>
                <button type="button" onClick={() => remove(i)} className="ml-auto text-[12px] text-[#A42A22] hover:underline">지우기</button>
              </div>
              <p className="whitespace-pre-wrap text-[#10263A] [word-break:keep-all]">{i.text}</p>
              <p className={`whitespace-pre-wrap rounded px-2 py-1 [word-break:keep-all] ${i.reply ? "bg-[#E4F5EA] text-[#1F4D33]" : "bg-[#F5F8FA] text-[#8A9BA6]"}`}>
                {i.reply ? `회신 (${timeKo(i.reply_at ?? "")}): ${i.reply}` : "아직 회신 없음"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const SEEN = "pt.seenReplies";
function readSeen() { try { return new Set<string>(JSON.parse(localStorage.getItem(SEEN) ?? "[]")); } catch { return new Set<string>(); } }
function writeSeen(l: string[]) { try { localStorage.setItem(SEEN, JSON.stringify([...new Set(l)].slice(-300))); } catch { /* 막힌 저장소 */ } }
