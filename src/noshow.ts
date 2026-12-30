// 부도율관리: 시작 전 보고의 명단과 미실시 환자를 대조한 기록, 주시환자, 문자. 화면과 서버가 같이 쓴다.
import { OTHER, type Config, type MissedRow, type StartReport, missedOf, nameKey, normalizeStart, periodRange, schedulePatients, tallyEnd } from "./domain";

/** 부도 한 건. id 가 있으면 엑셀로 넣은 기록이다. listed 는 그날 그 치료사의 스케줄에 이름이 있었는가. */
export type NoShow = { id?: number; date: string; name: string; type: string; times: number; part: string; staff: string; reason: string; listed: boolean };
/** 환자마다 저장하는 것. watch: 빈 값은 기준 횟수대로, on 은 늘 주시, off 는 늘 제외. */
export type Watch = "" | "on" | "off";
export type NoShowPatient = { name: string; phone: string; watch: Watch };
export const WATCH_LABEL: Record<Watch, string> = { "": "기준대로", on: "항상 주시", off: "제외" };
export const cleanWatch = (v: unknown): Watch => (v === "on" || v === "off" ? v : "");

type Report = { work_date: string; member_id: number; kind: string; data: unknown };
type Who = { id: number; name: string; part: string };
const reasonOf = (r: MissedRow) => (r.reason === OTHER ? r.etc.trim() || OTHER : r.reason);

/**
 * 보고에서 부도 기록과 예약(스케줄) 횟수를 뽑는다. 마감 보고가 있으면 그 미실시 환자를, 아직 없으면 시작 전 보고의 미실시 체크를 쓴다.
 * BID 는 두 번으로 세고, 외래환자는 하루에 여러 칸에 있어도 예약과 부도를 한 번씩만 센다(현황판의 미실시와 같다).
 */
export function collect(reports: Report[], members: Who[], cfg: Config) {
  const byId = new Map(members.map(m => [m.id, m])), days = new Map<string, { start?: StartReport; end?: MissedRow[]; date: string; m: Who }>();
  for (const r of reports) {
    const m = byId.get(r.member_id);
    if (!m) continue;
    const k = `${r.work_date}|${r.member_id}`, d = days.get(k) ?? { date: r.work_date, m };
    if (r.kind === "start") d.start = normalizeStart(r.data); else d.end = tallyEnd(r.data as never).missed;
    days.set(k, d);
  }
  const list: NoShow[] = [], booked: Booked = {};
  for (const d of days.values()) {
    const names = new Set<string>(), out = new Set<string>();
    if (d.start) for (const p of schedulePatients(d.start, cfg.lunch)) {
      const k = nameKey(p.name);
      if (p.type === "외래") { if (out.has(k)) continue; out.add(k); }
      const n = (booked[k] ??= [0, 0, 0]);
      names.add(k); n[0]++; if (p.type) n[p.type === "입원" ? 1 : 2]++;
    }
    for (const r of d.end ?? (d.start ? missedOf(d.start, cfg.lunch) : [])) if (r.name.trim())
      list.push({ date: d.date, name: r.name.trim(), type: r.type, times: r.bid ? 2 : 1, part: d.m.part, staff: d.m.name, reason: reasonOf(r), listed: names.has(nameKey(r.name)) });
  }
  return { list, booked };
}
/** 환자(이름) → 스케줄에 오른 횟수 [모두, 입원, 외래]. 구분을 안 고른 것은 모두에만 센다. */
export type Booked = Record<string, [number, number, number]>;
export type Kind = "" | "입원" | "외래";

/** 주시환자 기준을 셈하는 기간. all 은 그 환자의 모든 기록이다. */
export type WatchSpan = "week" | "month" | "quarter" | "year" | "all" | "custom";
export const WATCH_SPANS: [WatchSpan, string][] = [["week", "주간"], ["month", "월간"], ["quarter", "분기별"], ["year", "년간"], ["all", "전체"], ["custom", "기간별"]];
/** 주시환자 기준. span 기간의 횟수와 비율 가운데 하나만 넘어도 주시환자다. 비운 기준은 보지 않는다. from·to 는 기간별(custom)일 때만 쓴다. */
export type Limit = { count: number | null; rate: number | null; span: WatchSpan; from?: string; to?: string };
export const LIMIT_DEFAULT: Limit = { count: 3, rate: 30, span: "month" };
/** 기준 기간의 첫날과 끝날. 보고 있는 기간의 마지막 날(앞날이면 오늘)이 든 주·달·분기·해이고, 전체와 기간별은 보고 있는 기간과 상관없다. */
export function watchRange(l: Limit, viewTo: string, today: string): [string, string] {
  if (l.span === "all") return ["2000-01-01", today];
  if (l.span === "custom") return [l.from!, l.to!];
  return periodRange(l.span, viewTo > today ? today : viewTo, "", "");
}
/** 기준 기간 동안의 부도횟수·예약 횟수·부도율 */
export type WatchCount = { count: number; booked: number; rate: number };
/** 환자(이름) → 기준 기간의 셈. 기간이 길면 나누어 읽어 더한다. */
export function addCounts(sum: Map<string, WatchCount>, { list, booked }: { list: NoShow[]; booked: Booked }) {
  const at = (k: string) => { let v = sum.get(k); if (!v) { v = { count: 0, booked: 0, rate: 0 }; sum.set(k, v); } return v; };
  for (const [k, n] of Object.entries(booked)) at(k).booked += n[0];
  // 스케줄에 없던 부도도 예약은 있었던 것으로 본다(byPatient 와 같다).
  for (const x of list) { const v = at(nameKey(x.name)); v.count += x.times; if (!x.listed) v.booked += x.times; }
}
export const rateOf = (count: number, booked: number) => (booked ? Math.min(100, (count / booked) * 100) : count ? 100 : 0);
export function cleanLimit(v: unknown): Limit | null {
  // 예전에는 횟수(숫자)만 저장했다.
  const r = (typeof v === "number" ? { count: v } : v ?? {}) as Record<string, unknown>;
  const n = (x: unknown, max: number) => { const k = Math.floor(Number(x)); return x !== null && x !== "" && k >= 1 && k <= max ? k : null; };
  const day = (x: unknown) => (typeof x === "string" && /^20\d\d-\d\d-\d\d$/.test(x) ? x : ""), days = [day(r.from), day(r.to)].sort();
  const want = WATCH_SPANS.find(([k]) => k === r.span)?.[0] ?? "month", span = want === "custom" && !days[0] ? "month" : want;
  const limit: Limit = { count: n(r.count, 999), rate: n(r.rate, 100), span, ...(span === "custom" ? { from: days[0], to: days[1] } : {}) };
  return limit.count === null && limit.rate === null ? null : limit;
}
export const limitText = (l: Limit) => [l.count !== null && `${l.count}회 이상`, l.rate !== null && `${l.rate}% 이상`].filter(Boolean).join(" 또는 부도율 ").replace(/^(?=\d+%)/, "부도율 ");
const over = (l: Limit, count: number, rate: number) => (l.count !== null && count >= l.count) || (l.rate !== null && rate >= l.rate);

export type NoShowRow = {
  key: string; name: string; count: number; /** 스케줄에 오른 횟수. 엑셀로만 넣은 환자는 부도횟수와 같다 */ booked: number; rate: number;
  /** 부도횟수의 입원·외래 나눔 */ kinds: [string, number][]; parts: string[]; staff: string[]; reasons: [string, number][]; watch: boolean; mode: Watch; phone: string; last: string; items: NoShow[];
};
const uniq = (l: string[]) => [...new Set(l.filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
const tally = (items: NoShow[], of: (x: NoShow) => string) => { const m = new Map<string, number>(); for (const x of items) m.set(of(x), (m.get(of(x)) ?? 0) + x.times); return [...m].sort((a, b) => b[1] - a[1]); };
export const kindsText = (r: NoShowRow) => r.kinds.map(([k, n]) => (r.kinds.length > 1 ? `${k} ${n}` : k)).join(", ");

/** 환자마다 한 줄로 모은다. 이름이 같으면 같은 환자로 본다. only 를 주면 입원이나 외래만 센다(주시 여부는 늘 모두로 정한다). watch 는 기준 기간의 셈이고, 없으면 list 의 기간으로 정한다. */
export function byPatient(list: NoShow[], booked: Booked, saved: NoShowPatient[], limit: Limit, only: Kind = "", watch?: Record<string, WatchCount>): NoShowRow[] {
  const info = new Map(saved.map(p => [nameKey(p.name), p])), groups = new Map<string, NoShow[]>(), at = only === "입원" ? 1 : only === "외래" ? 2 : 0;
  for (const x of list) { const k = nameKey(x.name), g = groups.get(k); if (g) g.push(x); else groups.set(k, [x]); }
  const sum = (items: NoShow[], base: number) => {
    // 스케줄에 없던 부도(엑셀 기록 등)도 예약은 있었던 것으로 본다. BID 로 한 칸에 두 번이어도 100%를 넘지 않는다.
    const count = items.reduce((n, x) => n + x.times, 0), all = base + items.reduce((n, x) => n + (x.listed ? 0 : x.times), 0);
    return { count, booked: all, rate: rateOf(count, all) };
  };
  return [...groups].flatMap(([key, every]) => {
    const items = only ? every.filter(x => x.type === only) : every;
    if (!items.length) return [];
    const p = info.get(key), mode = p?.watch ?? "", whole = sum(every, booked[key]?.[0] ?? 0), base = watch ? watch[key] ?? { count: 0, booked: 0, rate: 0 } : whole;
    items.sort((a, b) => b.date.localeCompare(a.date));
    return [{
      key, name: items[0].name, ...(only ? sum(items, booked[key]?.[at] ?? 0) : whole), kinds: tally(items, x => x.type || "구분 없음"), parts: uniq(items.map(x => x.part)), staff: uniq(items.map(x => x.staff)),
      reasons: tally(items, x => x.reason || "사유 없음"), watch: mode === "on" || (mode === "" && over(limit, base.count, base.rate)), mode, phone: p?.phone ?? "", last: items[0].date, items,
    }];
  });
}

// --- 전화번호·문자 ---------------------------------------------------------------------------
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
/** 휴대전화 번호면 숫자만, 아니면 "". 엑셀에서 앞의 0 이 빠진 번호도 읽는다. */
export const mobile = (v: unknown) => { const d = digits(v).replace(/^82(?=1)/, "0").replace(/^(?=1[016789]\d{7,8}$)/, "0"); return /^01[016789]\d{7,8}$/.test(d) ? d : ""; };
/** 발신번호: 휴대전화, 지역번호가 있는 전화, 대표번호(1588 등) */
export const senderNumber = (v: unknown) => { const d = digits(v); return /^(0\d{8,10}|1\d{7})$/.test(d) ? d : ""; };
export const phoneText = (d: string) => (d.length === 8 ? d.replace(/(\d{4})(\d{4})/, "$1-$2") : d.startsWith("02") ? d.replace(/(02)(\d{3,4})(\d{4})/, "$1-$2-$3") : d.replace(/(\d{3})(\d{3,4})(\d{4})/, "$1-$2-$3"));
export const SMS_MAX = 1000;
/** 문자 길이(바이트). 한글은 2바이트이고, 90바이트를 넘으면 장문(LMS)으로 나간다. */
export const smsBytes = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) > 127 ? 2 : 1), 0);
export const fillText = (t: string, name: string, count: number) => t.replaceAll("{이름}", name).replaceAll("{횟수}", String(count));
export const SMS_DEFAULT = "{이름}님, 물리치료팀입니다. 예약하신 치료에 오지 못하신 날이 있어 안내드립니다. 일정을 바꾸셔야 하면 치료 전에 미리 연락 부탁드립니다.";

/** 자동 문자 설정. days: 최근 며칠의 부도횟수로 고르는가. gap: 같은 환자에게 다시 보내기까지의 날수. */
export type SmsAuto = { on: boolean; time: string; days: number; gap: number; text: string };
export const cleanAuto = (v: unknown): SmsAuto => {
  const r = (v ?? {}) as Record<string, unknown>, int = (x: unknown, d: number) => Math.min(365, Math.max(1, Math.floor(Number(x)) || d));
  const time = String(r.time ?? "");
  return { on: r.on === true, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : "10:00", days: int(r.days, 30), gap: int(r.gap, 7), text: (typeof r.text === "string" ? r.text.trim().slice(0, SMS_MAX) : "") || SMS_DEFAULT };
};
/** 밤에는 자동으로 보내지 않는다. */
export const AUTO_HOURS = { from: "08:00", to: "20:00" } as const;
export type SmsLog = { id: number; name: string; phone: string; text: string; kind: "manual" | "auto" | "kakao"; status: "sending" | "ok" | "fail"; error: string; sent_by: string; sent_at: string };

/**
 * 알림톡(카카오톡). 카카오가 심사한 템플릿으로만 나가므로, 솔라피에 등록한 템플릿 내용을 그대로 적어 두고 #{이름}, #{횟수} 만 바꿔 보낸다.
 */
export type Kakao = { pfId: string; templateId: string; text: string };
export const KAKAO_DEFAULT = "[물리치료 예약 안내]\n#{이름}님, 예약하신 물리치료에 오지 못하신 날이 있어 안내드립니다.\n일정을 바꾸셔야 하면 치료 전에 물리치료팀으로 연락 부탁드립니다.";
const KAKAO_VARS = ["#{이름}", "#{횟수}"];
export const kakaoUnknown = (t: string) => [...new Set(t.match(/#\{[^}]*\}/g) ?? [])].filter(v => !KAKAO_VARS.includes(v));
export const kakaoVars = (t: string, name: string, count: number): Record<string, string> => Object.fromEntries(([["#{이름}", name], ["#{횟수}", String(count)]] as const).filter(([k]) => t.includes(k)));
export const fillKakao = (t: string, name: string, count: number) => t.replaceAll("#{이름}", name).replaceAll("#{횟수}", String(count));
