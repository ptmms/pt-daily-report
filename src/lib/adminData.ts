import { useCallback, useEffect, useRef, useState } from "react";
import { shiftOf, type ActivityMark, type Config, activityPoints, type DayInput, type EndReport, type Fills, type HalfLeave, type Leave, type Member, type StartReport, dueNow, fillOf, fixFill, halfOf, isLate, mergeConfig, normalizeStart, onLeave, reportExpected, todayKst, withHalf } from "../domain";
import { api } from "./api";

export type ReportRow = { work_date: string; member_id: number; kind: "start" | "end"; data: StartReport | EndReport; submitted_at: string; updated_at: string; edited_by: string };
export type InstructionRow = { id: number; work_date: string; member_id: number; text: string; sent_by: string; sent_at: string; reply: string; reply_at: string | null };
export type RangeData = {
  members: Member[]; reports: ReportRow[]; attendance: { work_date: string; member_id: number; score: number }[]; config: Config;
  /** 현황판 추가 항목에 넣은 값 */ board: { work_date: string; member_id: number; item_id: string; value: number }[];
  instructions: InstructionRow[]; leaves: Leave[]; halves: HalfLeave[]; /** 기타 활동 점수의 수락 기록 */ activities: ActivityMark[]; /** 날마다의 평균(meanFills) */ fills?: Fills; version?: string;
};

// 같은 기간을 다시 열면 지난번 결과를 먼저 보여 주고 뒤에서 새로 읽는다.
const memo = new Map<string, RangeData>();

/** 기간의 자료를 한 번 읽는다. 빠진 칸은 처음 값으로 채운다. */
export async function fetchRange(from: string, to: string): Promise<RangeData> {
  const r = await api<RangeData>(`/api/admin/range?from=${from}&to=${to}`);
  return { ...r, board: r.board ?? [], instructions: r.instructions ?? [], leaves: r.leaves ?? [], halves: r.halves ?? [], config: mergeConfig(r.config) };
}

/**
 * 기간의 보고서를 불러온다. poll 초마다 「바뀐 게 있는지」만 짧게 묻고, 바뀌었을 때만 전체를 다시 읽는다.
 * 새로 읽는 동안에도 보던 내용은 그대로 둔다.
 */
export function useRange(from: string, to: string, poll = 0) {
  const key = `${from}|${to}`;
  const [data, setData] = useState<RangeData | null>(() => memo.get(key) ?? null);
  const [shownKey, setShownKey] = useState(key);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef(key);
  latest.current = key;

  const load = useCallback(async (onlyIfChanged = false) => {
    const k = `${from}|${to}`, have = memo.get(k);
    if (onlyIfChanged && have?.version) {
      const v = await api<{ version: string }>(`/api/admin/version?from=${from}&to=${to}`).catch(() => null);
      if (!v || v.version === have.version) return;
    }
    setBusy(true);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const d = await fetchRange(from, to);
        memo.set(`${from}|${to}`, d);
        if (latest.current === `${from}|${to}`) { setData(d); setShownKey(`${from}|${to}`); setError(""); }
        break;
      } catch (e) {
        if (attempt === 2 && latest.current === `${from}|${to}`) setError((e as Error).message);
        else await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
    setBusy(false);
  }, [from, to]);

  useEffect(() => {
    const m = memo.get(`${from}|${to}`);
    if (m) { setData(m); setShownKey(`${from}|${to}`); }
    load(!!m);
    if (!poll) return;
    const check = () => { if (document.visibilityState === "visible") load(true); };
    const t = setInterval(check, poll * 1000);
    // 다른 창에 있다가 돌아오면 바로 한 번 확인한다.
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, [load, poll, from, to]);

  // 팀장에게 새 소식이 오면(components/LeaderNews) 기다리지 않고 바로 다시 읽는다.
  useEffect(() => {
    const now = () => load(true);
    window.addEventListener("pt:news", now);
    return () => window.removeEventListener("pt:news", now);
  }, [load]);

  // 보고 마감 시각(DUE)이 지나면 바뀐 보고가 없어도 점수를 다시 계산한다.
  useEffect(() => {
    let last = JSON.stringify(dueNow());
    const t = setInterval(() => { const k = JSON.stringify(dueNow()); if (k !== last) { last = k; setData(d => d && { ...d }); } }, 20_000);
    return () => clearInterval(t);
  }, []);

  const reload = useCallback(() => load(false), [load]);
  return { data, error, reload, busy, stale: shownKey !== key };
}

/** (날짜, 사람) 별 하루 입력. future 를 끄면 미리 낸 앞날의 보고는 넣지 않는다(기간 합계와 점수는 그날이 되어야 더한다). */
export function dayIndex(d: RangeData, future = true) {
  const today = todayKst();
  const map = new Map<string, DayInput & { startRow?: ReportRow; endRow?: ReportRow; mark?: ActivityMark }>();
  const key = (date: string, id: number) => `${date}|${id}`;
  const get = (date: string, id: number) => { const k = key(date, id); if (!map.has(k)) map.set(k, {}); return map.get(k)!; };
  for (const r of d.reports) {
    if (!future && r.work_date > today) continue;
    const x = get(r.work_date, r.member_id);
    if (r.kind === "start") { x.start = normalizeStart(r.data); x.startRow = r; } else { x.end = r.data as EndReport; x.endRow = r; }
    if (isLate(r)) x.late = { ...x.late, [r.kind]: true };
  }
  for (const a of d.attendance) get(a.work_date, a.member_id).attendance = a.score;
  for (const b of d.board) { const x = get(b.work_date, b.member_id); (x.board ??= {})[b.item_id] = b.value; }
  for (const k of d.activities ?? []) { const x = map.get(key(k.work_date, k.member_id)); if (x?.end) { x.mark = k; x.activity = activityPoints(k, x.end); } }
  // 휴가·미제출은 보고가 없는 날에도 알아야 해서, 처음 물을 때 채워 둔다.
  const worked = new Set(d.reports.map(r => r.work_date)), byId = new Map(d.members.map(m => [m.id, m]));
  return {
    get: (date: string, id: number) => {
      const x = get(date, id), m = byId.get(id);
      if (x.leave === undefined) { x.part = m?.part; x.leave = onLeave(d.leaves, id, date); x.shift = m && shiftOf(date, m, { worked, leave: x.leave, ended: !!x.end }); x.avg = fillOf(d.fills, date, m, x.end, x.shift, d.config); x.fill = fixFill(x.avg, x.board); x.expected = m && withHalf(reportExpected(date, m, worked), halfOf(d.halves, id, date)); }
      return x;
    },
  };
}

/** 현황판·분석에 나오는 사람. 팀장은 그 기간에 보고를 낸 경우에만 넣는다. */
export const reportingMembers = (members: Member[], reports: { member_id: number }[] = []) => {
  const wrote = new Set(reports.map(r => r.member_id));
  return members.filter(m => m.active !== 0 && (m.role !== "leader" || wrote.has(m.id)));
};

/** 화면 위쪽에 잠깐 뜨는 「새로 읽는 중」 표시. 내용은 지우지 않는다. */
export const refreshingCls = "pointer-events-none fixed right-4 top-16 z-40 rounded-full bg-[#10263A]/85 px-3 py-1 text-[13px] text-white transition-opacity";
