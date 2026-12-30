// 「분석 더보기」의 계산. 화면(pages/analysis/More)과 엑셀 내려받기가 같이 쓴다.
import { type Config, type Member, MAIN_TX, addDays, coverOf, halfOf, halfOff, headRows, makeSlots, nameKey, normalizeEnd, num, onLeave, schedulePatients, slotPatients, tallyEnd } from "../domain";
import { holidayOf } from "../holidays";
import type { RangeData, dayIndex } from "./adminData";
import { type Agg, DOW, aggregate, sumOf } from "./analysis";
import type { Insight } from "./insights";

type Span = { idx: ReturnType<typeof dayIndex>; dates: string[] };
type Rate = { n: number; of: number };
export type DeepInput = { cur: Span; prev: Span | null; /** 볼 사람 */ list: Member[]; /** 팀 모두(새 환자, 장비 겹침을 볼 때) */ team: Member[]; cfg: Config; data: RangeData; today: string };
/** 월~토. 일요일은 보고가 있을 때만 넣는다. */
export const HEAT_HOURS = ["08", "09", "10", "11", "12", "13", "14", "15", "16", "17"];
export const pct = (r: Rate) => (r.of ? (r.n / r.of) * 100 : 0);
const rate = (): Rate => ({ n: 0, of: 0 });
const dowOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const bump = <K,>(m: Map<K, number>, k: K, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const kstMin = (iso: string) => { const t = Date.parse(iso) + 9 * 3600e3; return Number.isFinite(t) ? { date: new Date(t).toISOString().slice(0, 10), min: Math.floor(t / 60000) % 1440 } : null; };
export const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(Math.round(min) % 60).padStart(2, "0")}`;

export type PersonDeep = {
  m: Member; a: Agg; /** 치료할 수 있는 칸과 환자가 있는 칸 */ slots: { open: number; used: number; days: number };
  tx: Record<string, number>; send: Record<"start" | "end", { sum: number; n: number; late: number; of: number }>;
};
const per = (a: number, b: number) => (b ? a / b : 0);

export function deep({ cur, prev, list, team, cfg, data, today }: DeepInput) {
  const heat = new Map<string, number>(), dowDays = Array.from({ length: 7 }, () => 0), missHour = new Map<string, Rate>(), missDow = Array.from({ length: 7 }, rate);
  const patients = new Map<string, { days: Set<string>; staff: Set<number>; types: Set<string> }>();
  const see = (name: string, date: string, id: number, type: string) => { const k = nameKey(name); if (!k) return; let p = patients.get(k); if (!p) patients.set(k, (p = { days: new Set(), staff: new Set(), types: new Set() })); p.days.add(date); p.staff.add(id); if (type) p.types.add(type); };
  const people: PersonDeep[] = list.map(m => ({ m, a: aggregate(cur.idx, [m], cur.dates, cfg), slots: { open: 0, used: 0, days: 0 }, tx: {}, send: { start: { sum: 0, n: 0, late: 0, of: 0 }, end: { sum: 0, n: 0, late: 0, of: 0 } } }));
  const days: { date: string; treated: number; pd: number; sch: number; missed: number; extra: number; inc: number; off: boolean }[] = [];
  const equip = new Map(cfg.equipment.map(e => [e.id, { e, count: 0, names: new Set<string>(), staff: new Map<number, number>(), hours: new Map<string, number>(), days: new Set<string>(), clash: 0 }]));
  const inList = new Set(list.map(m => m.id));

  for (const date of cur.dates) {
    const dw = dowOf(date), day = { date, treated: 0, pd: 0, sch: 0, missed: 0, extra: 0, inc: 0, off: list.some(m => onLeave(data.leaves, m.id, date) || !!halfOf(data.halves, m.id, date)) };
    for (const p of people) {
      const { m } = p, x = cur.idx.get(date, m.id);
      if (!x.start && !x.end && x.attendance == null) continue;
      // 마감 보고의 미실시에서 시작 전에 체크한 것을 뺀 나머지는 이름이 같은 칸부터 하나씩 맞춘다(BID 는 두 칸).
      const gone = new Map<string, number>();
      if (x.end) {
        const e = normalizeEnd(x.end);
        for (const r of e.missed) if (r.name.trim()) bump(gone, nameKey(r.name), r.bid ? 2 : 1);
        for (const r of [...e.extra, ...e.saturday, ...e.lunch]) see(r.name, date, m.id, r.type);
      }
      if (x.start) {
        const s = x.start;
        p.slots.days++;
        for (const q of schedulePatients(s, cfg.lunch)) if (q.missed) bump(gone, nameKey(q.name), -1);
        // 전체스케줄에서 확장한 환자가 이어서 차지하는 칸도 쓴 칸이다.
        const held = new Set(schedulePatients(s, cfg.lunch).flatMap(q => coverOf(s, cfg.lunch, q.time, q).times));
        for (const slot of makeSlots(s.interval, cfg.lunch)) {
          const l = slotPatients(s, slot), h = slot.time.slice(0, 2);
          if (held.has(slot.time) || (!x.leave && !halfOff(s, slot.part) && (slot.part !== "lunch" || s.lunchOn))) { p.slots.open++; if (held.has(slot.time)) p.slots.used++; }
          for (const q of l) {
            const k = nameKey(q.name), late = !q.missed && (gone.get(k) ?? 0) > 0, miss = q.missed || late, r = missHour.get(h) ?? rate();
            if (late) bump(gone, k, -1);
            bump(heat, `${dw}|${h}`);
            r.of++; missDow[dw].of++; missHour.set(h, r);
            if (miss) { r.n++; missDow[dw].n++; } else see(q.name, date, m.id, q.type);
            for (const t of q.tx) if (MAIN_TX.includes(t)) p.tx[t] = (p.tx[t] ?? 0) + 1;
          }
        }
      }
      for (const kind of ["start", "end"] as const) {
        const row = kind === "start" ? x.startRow : x.endRow, t = row && !row.edited_by.endsWith("(엑셀)") ? kstMin(row.submitted_at) : null, s = p.send[kind];
        if (!t) continue;
        s.of++;
        if (x.late?.[kind]) s.late++;
        // 며칠 뒤에 낸 보고와 미리 낸 보고는 평균 시각에 넣지 않는다.
        if (t.date === date) { s.sum += t.min; s.n++; }
      }
      const at = p.a.byDate.get(date);
      day.pd++; day.treated += at?.treated ?? 0;
      if (x.start) day.sch += makeSlots(x.start.interval, cfg.lunch).reduce((n, s) => n + slotPatients(x.start!, s).length, 0);
      if (x.end) { const e = tallyEnd(x.end); day.missed += e.missed.reduce((n, r) => n + (r.name.trim() ? (r.bid ? 2 : 1) : 0), 0); day.extra += headRows(e.extra).length; day.inc += e.incidents.filter(i => i.kind).length; }
    }
    if (day.pd) { days.push(day); dowDays[dw]++; }

    // 장비: 겹침은 팀 모두를 놓고 본다.
    const uses: { id: string; from: number; to: number; mine: boolean }[] = [];
    for (const m of team) {
      const s = cur.idx.get(date, m.id).start;
      if (!s) continue;
      for (const slot of makeSlots(s.interval, cfg.lunch)) for (const q of slotPatients(s, slot)) {
        const x = q.equip && !q.missed ? equip.get(q.equip) : undefined;
        if (!x) continue;
        const from = Number(slot.time.slice(0, 2)) * 60 + Number(slot.time.slice(3)), mine = inList.has(m.id);
        uses.push({ id: q.equip!, from, to: coverOf(s, cfg.lunch, slot.time, q).to, mine });
        if (!mine) continue;
        x.count++; x.names.add(nameKey(q.name)); x.days.add(date); bump(x.staff, m.id); bump(x.hours, slot.time.slice(0, 2));
      }
    }
    for (let i = 0; i < uses.length; i++) for (let j = i + 1; j < uses.length; j++) { const a = uses[i], b = uses[j]; if (a.id === b.id && (a.mine || b.mine) && a.from < b.to && b.from < a.to) equip.get(a.id)!.clash++; }
  }

  // 새 환자: 비교 기간의 어느 보고에도 없던 이름
  const known = new Set<string>();
  let hadOld = false;
  if (prev) for (const d of prev.dates) for (const m of team) {
    const x = prev.idx.get(d, m.id);
    if (x.start) { hadOld = true; for (const s of makeSlots(x.start.interval, cfg.lunch)) for (const q of slotPatients(x.start, s)) known.add(nameKey(q.name)); }
    if (x.end) { hadOld = true; const e = normalizeEnd(x.end); for (const r of [...e.extra, ...e.saturday, ...e.lunch]) known.add(nameKey(r.name)); }
  }
  const visits = [...patients.values()].map(p => p.days.size), total = visits.length;
  const crowd = {
    total, visits: visits.reduce((a, b) => a + b, 0), fresh: hadOld ? [...patients.keys()].filter(k => !known.has(k)).length : null,
    shared: [...patients.values()].filter(p => p.staff.size > 1).length,
    inn: [...patients.values()].filter(p => p.types.has("입원")).length, out: [...patients.values()].filter(p => p.types.has("외래")).length,
    spread: ([["1일", 1, 1], ["2~4일", 2, 4], ["5~9일", 5, 9], ["10일 이상", 10, 1e9]] as const).map(([l, a, b]) => ({ label: l, n: visits.filter(v => v >= a && v <= b).length })),
  };

  // 바쁜 날과 한가한 날, 쉬는 사람이 있는 날과 없는 날
  const group = (l: typeof days) => { const s = l.reduce((a, d) => ({ treated: a.treated + d.treated, pd: a.pd + d.pd, sch: a.sch + d.sch, missed: a.missed + d.missed, extra: a.extra + d.extra, inc: a.inc + d.inc }), { treated: 0, pd: 0, sch: 0, missed: 0, extra: 0, inc: 0 }); return { days: l.length, perDay: per(s.treated, s.pd), miss: per(s.missed, s.sch) * 100, extra: per(s.extra, s.treated) * 100, inc: per(s.inc, s.treated) * 100 }; };
  const byLoad = [...days].sort((a, b) => b.treated / b.pd - a.treated / a.pd), third = Math.floor(days.length / 3);
  const load = days.length >= 6 ? { busy: group(byLoad.slice(0, third)), calm: group(byLoad.slice(-third)) } : null;
  const work = days.filter(d => dowOf(d.date) % 6 && !holidayOf(d.date)), offDays = work.filter(d => d.off), fullDays = work.filter(d => !d.off);
  const off = offDays.length && fullDays.length ? { off: group(offDays), full: group(fullDays) } : null;

  const weekMap = new Map<string, typeof days>();
  for (const d of days) { const k = addDays(d.date, -((dowOf(d.date) + 6) % 7)); const l = weekMap.get(k); if (l) l.push(d); else weekMap.set(k, [d]); }
  const weeks = [...weekMap].map(([from, l]) => ({ from, ...group(l), treated: l.reduce((n, d) => n + d.treated, 0) }));

  const a = aggregate(cur.idx, list, cur.dates, cfg), weekday = (d: string) => dowOf(d) % 6 !== 0 && !holidayOf(d);
  const left = cur.dates.filter(d => d > today && weekday(d)).length, done = work.filter(d => d.date <= today), sofar = days.filter(d => d.date <= today).reduce((n, d) => n + d.treated, 0);
  const daily = per(done.reduce((n, d) => n + d.treated, 0), done.length);
  const forecast = left && done.length >= 3 ? { sofar, daily, left, end: Math.round(sofar + daily * left) } : null;

  const rxIn = sumOf(a.byType.입원.rxFee), rxOut = sumOf(a.byType.외래.rxFee), rxAll = sumOf(a.rxFee);
  const fees = ([["추가처방 입원", rxIn], ["추가처방 외래", rxOut], ["추가처방 구분 없음", Math.max(0, rxAll - rxIn - rxOut)], ["토요외래", sumOf(a.satFee)], ["점심시간", sumOf(a.lunchFee)]] as [string, number][]).filter(x => Math.round(x[1]) > 0), feeSum = fees.reduce((n, x) => n + x[1], 0);
  const merged = new Map<string, number>();
  for (const m of [a.rxFee, a.satFee, a.lunchFee]) for (const [k, v] of m) bump(merged, k, v);
  const ranked = [...merged].sort((x, y) => y[1] - x[1]), core: { label: string; money: number; upto: number }[] = [];
  let run = 0;
  for (const [label, money] of ranked) { if (run >= feeSum * 0.8) break; run += money; core.push({ label, money, upto: (run / feeSum) * 100 }); }

  const loads = people.filter(p => p.a.pd).map(p => ({ m: p.m, v: per(p.a.b.treated ?? 0, p.a.pd) })).sort((x, y) => y.v - x.v), mean = per(loads.reduce((n, x) => n + x.v, 0), loads.length);
  const balance = loads.length > 1 ? { max: loads[0], min: loads[loads.length - 1], mean, sd: Math.sqrt(per(loads.reduce((n, x) => n + (x.v - mean) ** 2, 0), loads.length)) } : null;

  return { a, people, heat, dowDays, missHour, missDow, crowd, load, off, weeks, forecast, fees, feeSum, core, items: ranked.length, balance, equip: [...equip.values()] };
}
export type Deep = ReturnType<typeof deep>;

/** 환자 100명당 건수로 견주는 항목 */
export const PER100: [string, (a: Agg) => number][] = [["추가처방", a => a.b.extra ?? 0], ["상담", a => a.m.consult ?? 0], ["환자경험 설명", a => a.m.experience ?? 0], ["칭찬", a => a.m.praise ?? 0], ["불만", a => a.m.complaint ?? 0], ["환자사건", a => a.m.incident ?? 0]];
export const per100 = (a: Agg, get: (a: Agg) => number) => per(get(a), a.b.treated ?? 0) * 100;

export function deepInsights(d: Deep): Insight[] {
  const out: Insight[] = [], cells = [...d.heat].map(([k, n]) => { const [w, h] = k.split("|"); return { w: Number(w), h, v: per(n, d.dowDays[Number(w)]) }; }).sort((x, y) => y.v - x.v);
  if (cells.length > 1) out.push({ tone: "info", text: `가장 붐비는 때는 ${DOW[cells[0].w]}요일 ${cells[0].h}시대(하루 평균 ${num(cells[0].v)}명)예요.` });
  const s = d.people.reduce((n, p) => ({ open: n.open + p.slots.open, used: n.used + p.slots.used, days: n.days + p.slots.days }), { open: 0, used: 0, days: 0 });
  if (s.open) out.push({ tone: "info", text: `스케줄 가동률은 ${num(per(s.used, s.open) * 100)}%이고, 한 사람이 하루에 빈 칸이 ${num(per(s.open - s.used, s.days))}개 있어요.` });
  const hours = [...d.missHour].filter(([, r]) => r.of >= 5 && r.n).sort((x, y) => pct(y[1]) - pct(x[1]))[0];
  if (hours) out.push({ tone: "bad", text: `미실시율이 가장 높은 시간은 ${hours[0]}시대(${num(pct(hours[1]))}%)예요.` });
  if (d.crowd.total) out.push({ tone: "info", text: `실제 환자는 ${num(d.crowd.total)}명이고 한 명이 평균 ${num(per(d.crowd.visits, d.crowd.total))}일 치료받았어요.${d.crowd.fresh === null ? "" : ` 새 환자는 ${num(d.crowd.fresh)}명이에요.`}` });
  if (d.load && Math.abs(d.load.busy.miss - d.load.calm.miss) >= 1) { const up = d.load.busy.miss > d.load.calm.miss; out.push({ tone: up ? "bad" : "good", text: `바쁜 날의 미실시율(${num(d.load.busy.miss)}%)이 한가한 날(${num(d.load.calm.miss)}%)보다 ${up ? "높아요" : "낮아요"}.` }); }
  if (d.balance && d.balance.min.v && d.balance.max.v / d.balance.min.v >= 1.3) out.push({ tone: "bad", text: `하루 환자 수가 ${d.balance.max.m.name}(${num(d.balance.max.v)}명)과 ${d.balance.min.m.name}(${num(d.balance.min.v)}명) 사이에 ${num(d.balance.max.v / d.balance.min.v)}배 차이가 나요.` });
  if (d.off) { const df = d.off.off.perDay - d.off.full.perDay; if (Math.abs(df) >= 0.5) out.push({ tone: "info", text: `쉬는 사람이 있는 날에는 한 사람이 환자를 ${num(Math.abs(df))}명 ${df > 0 ? "더" : "덜"} 봐요.` }); }
  if (d.core.length && d.items > d.core.length) out.push({ tone: "info", text: `치료항목 ${d.items}개 중 ${d.core.length}개가 환산 금액의 ${num(d.core[d.core.length - 1].upto)}%를 차지해요.` });
  if (d.forecast) out.push({ tone: "info", text: `지금 속도면 기간 끝까지 치료 환자가 약 ${num(d.forecast.end)}명이 될 거예요.` });
  const clash = d.equip.reduce((n, x) => n + x.clash, 0);
  if (clash) out.push({ tone: "bad", text: `같은 시간에 한 장비를 두 명이 쓴 것이 ${clash}번 있었어요.` });
  return out;
}
