import { type Config, type DayInput, MAIN_TX, OTHER, type RxRow, SEVERE_INCIDENTS, itemTimes, makeSlots, normalizeEnd, normalizeStart, num, rxTimes, won } from "../domain";

/**
 * 「더보기」 통계: 보고 내용에서 계산해 내는 항목.
 * 하루 한 사람마다 기본 수(base)를 세어 더하고, 비율 항목은 더한 뒤에 나눈다.
 */
type Base = Record<string, number>;

export function baseCounts(day: DayInput, cfg: Config): Base {
  const b: Base = {};
  const add = (k: string, n = 1) => { b[k] = (b[k] ?? 0) + n; };
  if (day.start) {
    const s = normalizeStart(day.start);
    add("startDay");
    if (s.halfAm) add("half", 0.5);
    if (s.halfPm) add("half", 0.5);
    if (s.lunchOn) add("lunchOn");
    for (const slot of makeSlots(s.interval, cfg.lunch)) {
      if ((slot.part === "am" && s.halfAm) || (slot.part === "pm" && s.halfPm) || (slot.part === "lunch" && !s.lunchOn)) continue;
      for (const p of s.slots[slot.time] ?? []) {
        if (!p.name.trim()) continue;
        add("sch"); add(`sch_${slot.part}`);
        if (p.type === "외래") add("schOut");
        if (p.type === "입원") add("schIn");
        for (const t of p.tx) if (MAIN_TX.includes(t)) add(`tx_${t}`);
      }
    }
  }
  if (day.end) {
    const e = normalizeEnd(day.end);
    add("endDay");
    const named = <T extends { name: string }>(rows: T[]) => rows.filter(r => r.name.trim());
    for (const [key, rows] of [["missed", named(e.missed)], ["extra", named(e.extra)], ["sat", named(e.saturday)]] as const) {
      for (const r of rows) {
        const n = "items" in r ? rxTimes(r as RxRow, cfg) : r.bid ? 2 : 1;
        add(key, n);
        if (r.bid) add("bid");
        if (r.type === "외래") add(`${key}Out`, n);
        if (r.type === "입원") add(`${key}In`, n);
      }
    }
    const price = new Map(cfg.fees.map(f => [f.name.trim(), f.price]));
    const priceOf = (it: string, etc: string) => price.get(it === OTHER ? etc.trim() : it.trim()) ?? 0;
    for (const r of named(e.saturday)) {
      for (const it of r.items) { const n = itemTimes(r, it, cfg); add("satItems", n); add("satFee", priceOf(it, r.etc) * n); }
    }
    const lunch = named(e.lunch);
    add("lunch", lunch.length);
    for (const r of lunch) { add("lunchItems", r.items.length); for (const it of r.items) add("lunchFee", priceOf(it, r.etc)); }
    add("lunchStaff", lunch.filter(r => r.staff).length);
    const inc = e.incidents.filter(i => i.kind);
    add("inc", inc.length);
    add("incSevere", inc.filter(i => SEVERE_INCIDENTS.includes(i.kind)).length);
    add("incReported", inc.filter(i => i.reported).length);
    const fb = e.feedback.filter(f => f.name || f.reason);
    add("praise", fb.filter(f => f.kind === "칭찬").length);
    add("fb", fb.length);
    const cs = named(e.consults);
    add("consult", cs.length);
    add("exp", cs.filter(c => c.always).length);
    add("auto", (Number(e.d3) || 0) + (Number(e.tetrax) || 0));
  }
  add("treated", (b.sch ?? 0) + (b.extra ?? 0) + (b.sat ?? 0) + (b.lunch ?? 0));
  return b;
}

export type ExtraStat = { key: string; label: string; unit: string; group: string; num: string; den?: string; note?: string };

export const EXTRA_STATS: ExtraStat[] = [
  { key: "x:treated", group: "환자", label: "총 치료 환자", unit: "명", num: "treated", note: "스케줄+추가처방+토요외래+점심" },
  { key: "x:schOut", group: "환자", label: "외래 환자 (스케줄)", unit: "명", num: "schOut" },
  { key: "x:schIn", group: "환자", label: "입원 환자 (스케줄)", unit: "명", num: "schIn" },
  { key: "x:outRate", group: "환자", label: "외래 비율 (스케줄)", unit: "%", num: "schOut", den: "sch" },
  { key: "x:am", group: "환자", label: "오전 환자", unit: "명", num: "sch_am" },
  { key: "x:pm", group: "환자", label: "오후 환자", unit: "명", num: "sch_pm" },
  { key: "x:lunchSlot", group: "환자", label: "점심시간 칸 환자", unit: "명", num: "sch_lunch" },
  ...MAIN_TX.map(t => ({ key: `x:tx_${t}`, group: "치료", label: `${t} 치료`, unit: "건", num: `tx_${t}` })),
  { key: "x:missRate", group: "치료", label: "미실시율", unit: "%", num: "missed", den: "sch", note: "미실시 ÷ 스케줄" },
  { key: "x:missRateIn", group: "치료", label: "미실시율 (입원)", unit: "%", num: "missedIn", den: "schIn", note: "미실시 입원 ÷ 스케줄 입원" },
  { key: "x:missRateOut", group: "치료", label: "미실시율 (외래)", unit: "%", num: "missedOut", den: "schOut", note: "미실시 외래 ÷ 스케줄 외래" },
  { key: "x:missedIn", group: "치료", label: "미실시 입원", unit: "명", num: "missedIn" },
  { key: "x:missedOut", group: "치료", label: "미실시 외래", unit: "명", num: "missedOut" },
  { key: "x:extraIn", group: "치료", label: "추가처방 입원", unit: "명", num: "extraIn" },
  { key: "x:extraOut", group: "치료", label: "추가처방 외래", unit: "명", num: "extraOut" },
  { key: "x:bid", group: "치료", label: "BID 환자", unit: "명", num: "bid", note: "미실시·추가처방·토요외래" },
  { key: "x:lunchPeople", group: "점심·토요", label: "점심시간 치료 인원", unit: "명", num: "lunch" },
  { key: "x:lunchItems", group: "점심·토요", label: "점심시간 치료 건수", unit: "건", num: "lunchItems", note: "고른 치료항목 수" },
  { key: "x:lunchFee", group: "점심·토요", label: "점심시간 치료 금액", unit: "원", num: "lunchFee", note: "설정의 수가로 환산" },
  { key: "x:lunchStaff", group: "점심·토요", label: "교직원 점심 치료", unit: "명", num: "lunchStaff" },
  { key: "x:satPeople", group: "점심·토요", label: "토요 치료 인원", unit: "명", num: "sat", note: "BID는 2명" },
  { key: "x:satItems", group: "점심·토요", label: "토요 치료 건수", unit: "건", num: "satItems", note: "고른 치료항목 수, BID는 2배" },
  { key: "x:satFee", group: "점심·토요", label: "토요 치료 금액", unit: "원", num: "satFee", note: "설정의 수가로 환산" },
  { key: "x:auto", group: "치료", label: "업무자동화 합계", unit: "건", num: "auto", note: "3D+TETRAX" },
  { key: "x:incSevere", group: "안전·만족", label: "위해·적신호사건", unit: "건", num: "incSevere" },
  { key: "x:incRate", group: "안전·만족", label: "사건 보고서 작성률", unit: "%", num: "incReported", den: "inc" },
  { key: "x:praiseRate", group: "안전·만족", label: "칭찬 비율", unit: "%", num: "praise", den: "fb", note: "칭찬 ÷ (칭찬+불만)" },
  { key: "x:expRate", group: "안전·만족", label: "환자경험 설명률", unit: "%", num: "exp", den: "consult", note: "환자경험 ÷ 상담" },
  { key: "x:startDay", group: "근무", label: "시작 전 보고 일수", unit: "일", num: "startDay" },
  { key: "x:endDay", group: "근무", label: "마감 보고 일수", unit: "일", num: "endDay" },
  { key: "x:half", group: "근무", label: "반휴", unit: "일", num: "half", note: "반휴 한 번 = 0.5일" },
  { key: "x:lunchOn", group: "근무", label: "점심시간 운영", unit: "일", num: "lunchOn" },
];
export const EXTRA_BY_KEY = new Map(EXTRA_STATS.map(s => [s.key, s]));
export const isExtra = (key: string) => key.startsWith("x:");
export const isRate = (key: string) => !!EXTRA_BY_KEY.get(key)?.den;

/** 더한 기본 수로 항목 값을 낸다. 비율은 %(0~100). */
export function extraValue(key: string, sum: Base) {
  const s = EXTRA_BY_KEY.get(key);
  if (!s) return 0;
  if (!s.den) return sum[s.num] ?? 0;
  const d = sum[s.den] ?? 0;
  return d ? ((sum[s.num] ?? 0) / d) * 100 : 0;
}

export const addBase = (into: Base, b: Base) => { for (const [k, v] of Object.entries(b)) into[k] = (into[k] ?? 0) + v; return into; };
export const fmtExtra = (key: string, v: number) => (isRate(key) ? `${num(v)}%` : EXTRA_BY_KEY.get(key)?.unit === "원" ? won(v) : num(v));
