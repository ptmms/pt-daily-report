import { type Config, type DayInput, type EndReport, type Member, ITEM_KEYS, PATIENT_TYPES, addDays, boardPoints, dutyPoints, extraPoints, fee, itemTimes, lunchGroup, makeSlots, metrics, nameKey, normalizeEnd, normalizeStart, num, priceOf, score, stayOf, slotPatients, won } from "../domain";
import { breakdown, itemName, pick } from "./breakdown";
import { addBase, baseCounts } from "./extraStats";

type Base = Record<string, number>;
type Index = { get: (date: string, id: number) => DayInput };

export const datesOf = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
const hasData = (d: DayInput) => !!(d.start || d.end || d.attendance != null);
const bump = (m: Map<string, number>, src: Map<string, number>) => { for (const [k, v] of src) m.set(k, (m.get(k) ?? 0) + v); };

/** 치료항목 세 목록(추가처방·토요외래·점심시간)의 건수, 인원, 금액 */
export type RxLists = {
  rx: Map<string, number>; sat: Map<string, number>; lunch: Map<string, number>;
  /** 치료항목별 금액. 추가처방의 입원은 1일 금액 × 입원환자 평균 치료일수, 외래는 1일 금액 × 일수다. */
  rxFee: Map<string, number>; satFee: Map<string, number>; lunchFee: Map<string, number>;
  /** 목록의 항목마다 겹치지 않게 센 환자(이름) */
  who: Record<"reasons" | "rx" | "sat" | "lunch", Map<string, Set<string>>>;
};
export type RxType = "외래" | "입원";
const rxLists = (): RxLists => ({ rx: new Map(), sat: new Map(), lunch: new Map(), rxFee: new Map(), satFee: new Map(), lunchFee: new Map(), who: { reasons: new Map(), rx: new Map(), sat: new Map(), lunch: new Map() } });
/** 외래·입원으로 나눌 때의 구분. 토요외래는 구분을 적지 않으므로 모두 외래로 본다. */
const only = (e: EndReport, t: RxType): EndReport => ({ ...e, missed: [], extra: e.extra.filter(r => r.type === t), saturday: e.saturday.filter(r => (r.type || "외래") === t), lunch: e.lunch.filter(r => r.type === t) });

export type Agg = RxLists & {
  b: Base; m: Base; fee: number; score: number; pd: number; started: number; ended: number;
  hours: Map<string, number>; dow: { sum: number; days: number }[];
  byDate: Map<string, { treated: number; fee: number; pd: number }>;
  reasons: Map<string, number>; /** 치료항목 목록을 외래와 입원으로 나눈 것 */ byType: Record<RxType, RxLists>; incidents: Map<string, number>; /** 기타 활동 긍정·부정 건수 */ activities: Map<string, number>; /** 근태확인에 반영한 기타 활동 점수 */ activityPoints: number;
  points: Base;
};

/** 하루 한 사람의 치료항목 금액을 항목 이름(순위 목록과 같은 이름)별로 더한다. */
function itemFees(day: DayInput, cfg: Config, a: RxLists) {
  if (!day.end) return;
  const e = normalizeEnd(day.end), stay = stayOf(cfg);
  const add = (m: Map<string, number>, group: string, it: string, etc: string, times: number) => { const v = priceOf(cfg, group, it, etc) * times; if (v) { const k = itemName(it, etc, group); m.set(k, (m.get(k) ?? 0) + v); } };
  for (const r of e.extra) if (r.name.trim()) for (const it of r.items) add(a.rxFee, r.group, it, r.etc, itemTimes(r, it, cfg) * (r.type === "입원" ? stay : r.type === "외래" ? Math.max(1, r.days) : 1));
  for (const r of e.saturday) if (r.name.trim()) for (const it of r.items) add(a.satFee, r.group, it, r.etc, itemTimes(r, it, cfg));
  for (const r of e.lunch) if (r.name.trim()) { const g = lunchGroup(r, cfg); for (const it of r.items) add(a.lunchFee, g, it, r.etc, 1); }
}

/** 항목마다 어떤 환자가 있었는지. 같은 환자는 기간 안에서 한 명으로 센다. 항목 이름은 breakdown 과 같다. */
function itemPeople(day: DayInput, cfg: Config, a: RxLists) {
  if (!day.end) return;
  const e = normalizeEnd(day.end), add = (m: Map<string, Set<string>>, k: string, name: string) => { const s = m.get(k); if (s) s.add(name); else m.set(k, new Set([name])); };
  for (const r of e.missed) if (r.name.trim()) add(a.who.reasons, r.reason ? pick(r.reason, r.etc) : "사유 없음", nameKey(r.name));
  const items = (m: Map<string, Set<string>>, r: { name: string; items: string[]; etc: string }, group: string) => { if (r.name.trim()) for (const k of r.items.length ? r.items.map(it => itemName(it, r.etc, group)) : ["항목 안 고름"]) add(m, k, nameKey(r.name)); };
  for (const r of e.extra) items(a.who.rx, r, r.group);
  for (const r of e.saturday) items(a.who.sat, r, r.group);
  for (const r of e.lunch) items(a.who.lunch, r, lunchGroup(r, cfg));
}

const TYPES = PATIENT_TYPES as readonly RxType[];
function addLists(a: RxLists, day: DayInput, cfg: Config) {
  bump(a.rx, breakdown(day, cfg, "extra", "items")); bump(a.sat, breakdown(day, cfg, "saturday", "items")); bump(a.lunch, breakdown(day, cfg, "lunch", "items"));
  itemFees(day, cfg, a);
}

/** 사람 여러 명, 날짜 여러 날의 보고를 한 번에 더한다. pd 는 보고가 있는 사람-일 수. */
export function aggregate(idx: Index, members: Member[], dates: string[], cfg: Config): Agg {
  const a: Agg = {
    b: {}, m: {}, fee: 0, score: 0, pd: 0, started: 0, ended: 0, hours: new Map(), dow: Array.from({ length: 7 }, () => ({ sum: 0, days: 0 })),
    ...rxLists(), byType: { 외래: rxLists(), 입원: rxLists() }, byDate: new Map(), reasons: new Map(), incidents: new Map(), activities: new Map(), activityPoints: 0, points: {},
  };
  const w = cfg.weights;
  for (const d of dates) {
    const dayRow = { treated: 0, fee: 0, pd: 0 };
    const dw = new Date(`${d}T00:00:00Z`).getUTCDay();
    for (const mem of members) {
      const day = idx.get(d, mem.id);
      const add = (k: string, v: number) => { if (v) a.points[k] = (a.points[k] ?? 0) + v; };
      for (const [k, v] of Object.entries(dutyPoints(day, cfg))) add(k, v);
      for (const [k, v] of boardPoints(day, cfg)) { add(k, v); if (!hasData(day)) a.m[k] = (a.m[k] ?? 0) + (day.board?.[k.slice(6)] ?? 0); }
      // 보고가 없는 날은 미제출 점수만 더하고, 보고한 날 수에는 넣지 않는다.
      if (!hasData(day)) { a.score += score(day, cfg); continue; }
      const b = baseCounts(day, cfg), m = metrics(day, cfg), f = fee(day, cfg), s = score(day, cfg);
      addBase(a.b, b); addBase(a.m, m);
      a.fee += f; a.score += s; a.pd++;
      if (day.start) a.started++;
      if (day.end) a.ended++;
      dayRow.treated += b.treated ?? 0; dayRow.fee += f; dayRow.pd++;
      a.dow[dw].sum += b.treated ?? 0; a.dow[dw].days++;
      if (day.start) {
        const st = normalizeStart(day.start);
        for (const slot of makeSlots(st.interval, cfg.lunch)) {
          const n = slotPatients(st, slot).length;
          if (n) { const h = `${slot.time.slice(0, 2)}시`; a.hours.set(h, (a.hours.get(h) ?? 0) + n); }
        }
      }
      bump(a.reasons, breakdown(day, cfg, "missed", "reason"));
      addLists(a, day, cfg); itemPeople(day, cfg, a);
      if (day.end) {
        const e = normalizeEnd(day.end);
        if (e.extra.length || e.saturday.length || e.lunch.length) for (const t of TYPES) { const part = { end: only(e, t) }; addLists(a.byType[t], part, cfg); itemPeople(part, cfg, a.byType[t]); }
      }
      bump(a.incidents, breakdown(day, cfg, "incident", "kind"));
      bump(a.activities, breakdown(day, cfg, "activity", "kind")); a.activityPoints += day.activity ?? 0;
      // 점수 구성
      for (const k of ITEM_KEYS) if (k !== "am830" && k !== "incident" && k !== "extra") add(k, (m[k] ?? 0) * ((w as unknown as Base)[k] ?? 0));
      if (day.end) add("extra", extraPoints(normalizeEnd(day.end).extra, cfg));
      const am = day.end?.am830;
      add("am830", am === "O" ? w.am830O : am === "X" ? w.am830X : 0);
      for (const i of day.end ? normalizeEnd(day.end).incidents : []) add("incident", w.incident[i.kind] ?? 0);
      for (const it of cfg.items) add(`custom:${it.id}`, (m[`custom:${it.id}`] ?? 0) * it.weight);
    }
    a.byDate.set(d, dayRow);
  }
  return a;
}

export type Kpi = { key: string; label: string; unit: string; get: (a: Agg) => number; lower?: boolean; perDay?: boolean; hint?: string };
const ratio = (n = 0, d = 0) => (d ? (n / d) * 100 : 0);
export const KPIS: Kpi[] = [
  { key: "treated", label: "총 치료 환자", unit: "명", get: a => a.b.treated ?? 0, hint: "스케줄+추가처방+토요외래+점심" },
  { key: "perDay", label: "1인 1일 치료 환자", unit: "명", get: a => (a.pd ? (a.b.treated ?? 0) / a.pd : 0), perDay: true },
  { key: "sch", label: "스케줄 환자", unit: "명", get: a => a.b.sch ?? 0 },
  { key: "missRate", label: "미실시율", unit: "%", get: a => ratio(a.b.missed, a.b.sch), lower: true },
  { key: "extra", label: "추가처방", unit: "명", get: a => a.b.extra ?? 0 },
  { key: "fee", label: "환산 수가", unit: "원", get: a => a.fee },
  { key: "feePerDay", label: "1인 1일 수가", unit: "원", get: a => (a.pd ? a.fee / a.pd : 0), perDay: true },
  { key: "score", label: "1인 1일 평균 점수", unit: "점", get: a => (a.pd ? a.score / a.pd : 0), perDay: true },
  { key: "praise", label: "칭찬", unit: "건", get: a => a.m.praise ?? 0 },
  { key: "complaint", label: "불만", unit: "건", get: a => a.m.complaint ?? 0, lower: true },
  { key: "incident", label: "환자사건", unit: "건", get: a => a.m.incident ?? 0, lower: true },
  { key: "activityGood", label: "기타 활동 긍정", unit: "건", get: a => a.activities.get("긍정") ?? 0 },
  { key: "activityBad", label: "기타 활동 부정", unit: "건", get: a => a.activities.get("부정") ?? 0, lower: true },
  { key: "endRate", label: "마감 보고율", unit: "%", get: a => ratio(a.ended, a.pd), hint: "보고한 날 중 마감까지 낸 비율" },
];
export const KPI = Object.fromEntries(KPIS.map(k => [k.key, k])) as Record<string, Kpi>;

export const fmtU = (v: number, unit: string) => (unit === "원" ? won(v) : unit === "%" ? `${num(v)}%` : `${num(v)}${unit}`);

/** 지난 기간 대비. 비율 단위는 %p 차이, 나머지는 % 변화. */
export function delta(cur: number, prev: number, unit: string) {
  if (unit === "%") { const d = cur - prev; return { d, text: `${d > 0 ? "▲" : d < 0 ? "▼" : ""} ${num(Math.abs(d))}%p` }; }
  if (!prev) return { d: cur, text: cur ? "새로 생김" : "변화 없음" };
  const d = ((cur - prev) / Math.abs(prev)) * 100;
  return { d, text: `${d > 0 ? "▲" : d < 0 ? "▼" : ""} ${num(Math.abs(d))}%` };
}

/** 순위 목록에 인원과 금액을 붙인다. 금액이 없는 목록은 fees 를 주지 않는다. */
export const rankRows = (count: Map<string, number>, who: Map<string, Set<string>>, fees?: Map<string, number>) => [...count].map(([label, n]) => ({ label, count: n, people: who.get(label)?.size ?? 0, ...(fees ? { money: fees.get(label) ?? 0 } : {}) }));
export const sumOf = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
export const top = (m: Map<string, number>, n = 6) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
export const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export const HOURS = ["08시", "09시", "10시", "11시", "12시", "13시", "14시", "15시", "16시", "17시"];

/** 받침에 맞춘 조사: josa("미실시율", "이", "가") → "미실시율이" */
export const josa = (w: string, withB: string, without: string) => {
  const c = w.trim().replace(/[)\]」』\s]+$/, "").slice(-1).charCodeAt(0);
  const has = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 !== 0 : /[0-9LMNRlmnr]$/.test(String.fromCharCode(c));
  return w + (has ? withB : without);
};
