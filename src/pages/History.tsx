import { useEffect, useState } from "react";
import { type ActivityMark, type EndReport, activityPoints, HALF_LABEL, type HalfLeave, type Leave, type StartReport, dateKo, datesBetween, halfOf, onLeave, reportExpected, shiftMonth, periodRange, fee, hasSevere, isLate, metrics, num, score, timeKo, withHalf, won } from "../domain";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

type Row = { work_date: string; kind: "start" | "end"; data: unknown; submitted_at: string; updated_at: string; edited_by: string };

export default function History() {
  const { config, me, today } = useSession();
  const [info, setInfo] = useState<{ leaves: Leave[]; halves: HalfLeave[]; worked: Set<string>; created_at?: string }>({ leaves: [], halves: [], worked: new Set() });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [att, setAtt] = useState<Record<string, number>>({});
  const [board, setBoard] = useState<Record<string, Record<string, number>>>({});
  const [marks, setMarks] = useState(new Map<string, ActivityMark>());
  const [error, setError] = useState("");
  // 한 달치만 불러온다. day 를 고르면 그달에서 그날만 보인다.
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState("");
  // 기간별: 시작일과 종료일을 직접 고른다(1년까지).
  const [span, setSpan] = useState<{ from: string; to: string } | null>(null);
  const go = (m: string) => { setMonth(m); setDay(""); setSpan(null); };
  const [from, to] = span ? periodRange("custom", "", span.from, span.to) : periodRange("month", month, "", ""), query = span ? `from=${from}&to=${to}` : `month=${month}`;

  useEffect(() => {
    let live = true;
    setError("");
    api<{ reports: Row[]; attendance: { work_date: string; score: number }[]; board: { work_date: string; item_id: string; value: number }[]; leaves: Leave[]; halves: HalfLeave[]; worked: string[]; activities: ActivityMark[]; created_at?: string }>(`/api/reports/history?${query}`)
      .then(r => {
        if (!live) return;
        setInfo({ leaves: r.leaves, halves: r.halves, worked: new Set(r.worked), created_at: r.created_at }); setRows(r.reports); setBoard(r.board.reduce<Record<string, Record<string, number>>>((o, b) => { (o[b.work_date] ??= {})[b.item_id] = b.value; return o; }, {})); setMarks(new Map(r.activities.map(a => [a.work_date, a]))); setAtt(Object.fromEntries(r.attendance.map(a => [a.work_date, a.score]))); })
      .catch(e => { if (live) { setRows([]); setError(e.message); } });
    return () => { live = false; setRows(null); };
  }, [query]);

  const reported = new Set((rows ?? []).map(r => r.work_date));
  const half = (d: string) => (me ? halfOf(info.halves, me.id, d) : undefined);
  const expectedOn = (d: string) => (me ? withHalf(reportExpected(d, { role: me.role, created_at: info.created_at }, info.worked), half(d)) : undefined);
  const isExpected = (d: string) => { const x = expectedOn(d); return !!x && (x.start || x.end); };
  const isLeave = (d: string) => !!me && onLeave(info.leaves, me.id, d);
  // 보고한 날에, 휴가·반차인 날(앞날 포함)과 보고를 안 낸 날(오늘까지)도 같이 보여 준다.
  const days = datesBetween(from, to).filter(d => (day ? d === day : true) && (reported.has(d) || isLeave(d) || !!half(d) || (d <= today && isExpected(d)))).reverse();
  const nav = "h-10 rounded-md border px-4 text-[15px] font-semibold tabular-nums";
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="text-[26px] font-bold tracking-[-0.02em]">내 보고 이력</h1>
      <p className="mt-1 text-[15px] text-[#5B7180]">고른 달이나 기간의 보고를 날짜별로 모아 봤어요. 점수와 수가는 팀장이 정한 기준으로 계산돼요.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {([-1, 0, 1] as const).map(n => { const m = shiftMonth(month, n), y = m.slice(0, 4) !== today.slice(0, 4) ? `${m.slice(0, 4)}년 ` : "";
          return <button key={n} type="button" aria-current={n === 0 && !day && !span ? "date" : undefined} onClick={() => go(m)} aria-label={`${m.slice(0, 4)}년 ${Number(m.slice(5))}월${n ? "로 옮기기" : " 전체 보기"}`}
            className={`${nav} ${n ? "border-[#C9D6DE] bg-white text-[#5B7180] hover:border-[#0E6B78]" : day || span ? "border-[#0E6B78] bg-white text-[#0B5862]" : "border-[#0E6B78] bg-[#0E6B78] text-white"}`}>{n < 0 && "‹ "}{y}{Number(m.slice(5))}월{n > 0 && " ›"}</button>; })}
        {month !== today.slice(0, 7) && <button type="button" onClick={() => go(today.slice(0, 7))} className={`${nav} border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]`}>이번 달</button>}
        <button type="button" aria-pressed={!!span} onClick={() => { setDay(""); setSpan(span ? null : { from: `${month}-01`, to: from <= today && today <= to ? today : to }); }}
          className={`${nav} ${span ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>기간별</button>
        {span && <span className="flex items-center gap-1.5">
          <input type="date" aria-label="시작일" value={span.from} onChange={e => /^20\d\d-/.test(e.target.value) && setSpan({ ...span, from: e.target.value })} className="h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[15px]" />~
          <input type="date" aria-label="종료일" value={span.to} onChange={e => /^20\d\d-/.test(e.target.value) && setSpan({ ...span, to: e.target.value })} className="h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[15px]" />
        </span>}
        <label className="ml-auto flex items-center gap-2 text-sm font-medium text-[#3B5566]">날짜 선택
          <input type="date" value={day} onChange={e => { const d = e.target.value; if (d && !/^20\d\d-/.test(d)) return; setSpan(null); if (d) setMonth(d.slice(0, 7)); setDay(d); }} className="h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[15px]" />
        </label>
        {day && <button type="button" onClick={() => setDay("")} className={`${nav} border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]`}>{Number(month.slice(5))}월 전체 보기</button>}
      </div>
      {!rows && !error && <p className="mt-10 text-center text-[#5B7180]">불러오는 중이에요…</p>}
      {error && <p role="alert" className="mt-4 text-[#A42A22]">{error}</p>}
      {rows && !error && !days.length && <p className="mt-10 rounded-lg bg-white p-8 text-center text-[#5B7180] shadow-[0_0_0_1px_#DCE5EA]">{day ? `${dateKo(day)}에는` : span ? "이 기간에는" : `${Number(month.slice(5))}월에는`} 보고가 없어요.</p>}
      {rows && days.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]">
          <table className="w-full min-w-[780px] text-[15px]">
            <thead className="bg-[#F5F8FA] text-left text-sm text-[#5B7180]">
              <tr>
                <th className="px-4 py-3 font-medium">날짜</th><th className="px-3 py-3 text-center font-medium">시작 전</th><th className="px-3 py-3 text-center font-medium">마감</th>
                <th className="px-3 py-3 text-right font-medium">스케줄</th><th className="px-3 py-3 text-right font-medium">추가처방</th>
                <th className="px-3 py-3 text-center font-medium">3D</th><th className="px-3 py-3 text-center font-medium">TETRAX</th><th className="px-3 py-3 text-right font-medium">상담</th>
                <th className="px-3 py-3 text-right font-medium">환산 수가</th><th className="px-4 py-3 text-right font-medium">점수</th>
              </tr>
            </thead>
            <tbody>
              {days.map(d => {
                const s = rows!.find(r => r.work_date === d && r.kind === "start");
                const e = rows!.find(r => r.work_date === d && r.kind === "end");
                const day = { start: s?.data as StartReport, end: e?.data as EndReport, attendance: att[d], board: board[d], activity: activityPoints(marks.get(d), e?.data), part: me?.part, leave: isLeave(d), expected: expectedOn(d), late: { start: !!s && isLate(s), end: !!e && isLate(e) } };
                const late = (k: "start" | "end") => !day.leave && day.expected?.[k] && day.late[k] && <span className="ml-1.5 rounded bg-[#FDECEA] px-1.5 py-0.5 text-xs text-[#A42A22]">늦음</span>;
                // 쉬는 날이면 보고를 안 낸 것과 헷갈리지 않게 휴가라고 적고, 그래도 보낸 보고는 시각을 아래에 둔다.
                const cell = (k: "start" | "end", r?: Row) => {
                  // 반차는 휴가 메뉴에 넣은 것과 일일 보고에서 켠 반휴를 함께 본다.
                  const part = k === "start" ? "am" : "pm";
                  const rest = day.leave ? "휴가" : half(d) === part || (k === "start" ? day.start?.halfAm : day.start?.halfPm) ? HALF_LABEL[part] : "";
                  const time = r && <>{timeKo(r.updated_at)}{late(k)}</>;
                  if (rest) return <><span className={`rounded px-2 py-0.5 font-medium ${day.leave ? "bg-[#FCE8EF] text-[#8A1F44]" : "bg-[#FFF4DC] text-[#7A5200]"}`}>{rest}</span>{time && <span className="mt-0.5 block text-xs text-[#7C93A2]">{time}</span>}</>;
                  return time ?? (d <= today && day.expected?.[k] ? <span className="text-[#A42A22]">안 냄</span> : "—");
                };
                const m = metrics(day, config);
                return (
                  <tr key={d} className="border-t border-[#E6ECF0]">
                    <td className="px-4 py-3 font-medium">{dateKo(d)}{hasSevere(day.end) && <span className="ml-2 rounded bg-[#C0352B] px-1.5 py-0.5 text-xs text-white">위해사건</span>}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-center text-sm text-[#3B5566]">{cell("start", s)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-center text-sm text-[#3B5566]">{cell("end", e)}{e?.edited_by && <span className="block text-xs text-[#A86A00]">{e.edited_by} 수정</span>}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{m.schedule}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{m.extra}</td>
                    <td className="px-3 py-3 text-center tabular-nums">{m.d3}</td>
                    <td className="px-3 py-3 text-center tabular-nums">{m.tetrax}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{m.consult}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{won(fee(day, config))}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{num(score(day, config))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
