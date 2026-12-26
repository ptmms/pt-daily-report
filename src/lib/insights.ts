// 분석 화면의 「한눈에 보기」 문장과 비교 계산. 화면과 엑셀 내려받기가 같이 쓴다.
import { type Config, boardKey, ITEM_KEYS, type Member, activityBasis, activityProposal, itemLabel, normalizeEnd, num } from "../domain";
import type { RangeData } from "./adminData";
import { type Agg, DOW, KPI, fmtU, josa, top } from "./analysis";

export type Insight = { tone: "good" | "bad" | "info"; text: string };
export type Person = { m: Member; a: Agg };

/** 마감 보고에 적은 기타 활동을 최근 날짜부터. state 는 팀장이 수락했는지. */
export function activityEntries(data: RangeData | null, members: Member[]) {
  if (!data) return [];
  const who = new Map(members.map(m => [m.id, m])), marks = new Map((data.activities ?? []).map(k => [`${k.work_date}|${k.member_id}`, k]));
  return data.reports.flatMap(r => {
    const m = r.kind === "end" ? who.get(r.member_id) : undefined;
    if (!m) return [];
    const end = normalizeEnd(r.data as never), rows = end.activities.filter(x => x.kind);
    if (!rows.length) return [];
    const k = marks.get(`${r.work_date}|${r.member_id}`), basis = activityBasis(end), same = k?.basis === basis, plan = activityProposal(end.activities);
    const state = !k || !same ? "수락 전" : k.state === "ok" ? `수락함(${rows.length > 1 ? "그날 합계 " : ""}${k.points > 0 ? "+" : ""}${num(k.points)}점)` : "반영 안 함";
    return rows.map((x, i) => ({ key: `${r.work_date}|${m.id}|${i}`, date: r.work_date, memberId: m.id, first: i === 0, several: rows.length > 1, basis, /** 제안 점수(그날 합계) */ plan, waiting: !same, /** 그날 반영한 점수. 하루에 한 번만 센다 */ points: i === 0 && same && k.state === "ok" ? k.points : 0, name: m.name, part: m.part, kind: x.kind, reason: x.reason.trim(), state }));
  }).sort((x, y) => y.date.localeCompare(x.date));
}

/** 물리치료팀 분석 */
export function teamInsights(a: Agg, p: Agg | null, parts: { part: string; a: Agg }[], was = "지난 기간"): Insight[] {
  const ins: Insight[] = [];
  if (!a.pd) return ins;
  const t = KPI.treated.get(a), pt = p ? KPI.treated.get(p) : 0;
  if (p && pt) {
    const d = Math.round(((t - pt) / pt) * 100);
    ins.push({ tone: d >= 0 ? "good" : "bad", text: `총 치료 환자는 ${num(t)}명으로 ${was}(${num(pt)}명)보다 ${Math.abs(d)}% ${d >= 0 ? "늘었어요" : "줄었어요"}.` });
  } else ins.push({ tone: "info", text: `이 기간 총 치료 환자는 ${num(t)}명, 보고가 있는 날 한 사람당 ${num(KPI.perDay.get(a))}명이에요.` });
  const busy = parts.filter(g => g.a.pd).sort((x, y) => KPI.perDay.get(y.a) - KPI.perDay.get(x.a));
  if (busy.length > 1) ins.push({ tone: "info", text: `한 사람이 하루에 가장 많이 본 곳은 ${busy[0].part}(${num(KPI.perDay.get(busy[0].a))}명), 가장 적은 곳은 ${busy[busy.length - 1].part}(${num(KPI.perDay.get(busy[busy.length - 1].a))}명)이에요.` });
  const mr = KPI.missRate.get(a), pmr = p ? KPI.missRate.get(p) : null;
  if (a.b.sch) ins.push({ tone: pmr != null && mr > pmr ? "bad" : "info", text: `미실시율은 ${num(mr)}%${pmr != null && p?.b.sch ? `(${was} ${num(pmr)}%)` : ""}${top(a.reasons, 1)[0] ? `, 가장 많은 사유는 「${top(a.reasons, 1)[0][0]}」${josa(top(a.reasons, 1)[0][0], "이에요", "예요").slice(top(a.reasons, 1)[0][0].length)}` : "예요"}.` });
  const rx = top(a.rx, 1)[0];
  if (rx) ins.push({ tone: "info", text: `추가처방에서 가장 많이 고른 치료는 「${rx[0]}」(${rx[1]}건)이에요.` });
  const dows = a.dow.map((d, i) => ({ i, v: d.days ? d.sum / d.days : 0 })).filter(d => d.v);
  if (dows.length > 1) { const mx = dows.reduce((x, y) => (y.v > x.v ? y : x)); ins.push({ tone: "info", text: `요일로 보면 ${DOW[mx.i]}요일이 가장 바빠요(한 사람당 ${num(mx.v)}명).` }); }
  const hr = top(a.hours, 1)[0];
  if (hr) ins.push({ tone: "info", text: `스케줄 환자가 가장 몰리는 시간은 ${hr[0]}대예요(${hr[1]}명).` });
  const severe = (a.incidents.get("위해사건") ?? 0) + (a.incidents.get("적신호사건") ?? 0);
  if (severe) ins.push({ tone: "bad", text: `위해·적신호사건이 ${severe}건 있었어요. 현황판에서 내용을 확인해 주세요.` });
  if (a.m.complaint) ins.push({ tone: "bad", text: `불만이 ${a.m.complaint}건, 칭찬은 ${a.m.praise ?? 0}건이에요.` });
  else if (a.m.praise) ins.push({ tone: "good", text: `불만 없이 칭찬이 ${a.m.praise}건 있었어요.` });
  if (a.pd > a.ended) ins.push({ tone: "bad", text: `시작 전 보고만 내고 마감 보고를 안 낸 날이 ${a.pd - a.ended}번 있어요.` });
  return ins;
}

/** 치료실별 분석: 팀 평균과 비교 */
export function partInsights(chosen: { part: string; list: Member[]; a: Agg; people: Person[] }, team: Agg): Insight[] {
  const out: Insight[] = [];
  if (!chosen.a.pd) return out;
  const a = chosen.a, t = team;
  const cmp = (k: string) => { const v = KPI[k].get(a), tv = KPI[k].get(t); if (!tv) return; const pp = KPI[k].unit === "%"; const d = pp ? v - tv : Math.round(((v - tv) / tv) * 100); if (Math.abs(d) < (pp ? 1 : 5)) return; const better = (d > 0) !== !!KPI[k].lower; out.push({ tone: better ? "good" : "bad", text: `${josa(KPI[k].label, "이", "가")} 팀 평균(${fmtU(tv, KPI[k].unit)})보다 ${pp ? `${num(Math.abs(d))}%p` : `${Math.abs(d)}%`} ${d > 0 ? "높아요" : "낮아요"} (${fmtU(v, KPI[k].unit)}).` }); };
  cmp("perDay"); cmp("feePerDay"); cmp("missRate"); cmp("score");
  const share = t.b.treated ? Math.round(((a.b.treated ?? 0) / t.b.treated) * 100) : 0;
  out.push({ tone: "info", text: `팀 전체 치료 환자의 ${share}%를 ${chosen.part}에서 봤어요(${chosen.list.length}명).` });
  const ppl = chosen.people.filter(x => x.a.pd).sort((x, y) => KPI.perDay.get(y.a) - KPI.perDay.get(x.a));
  if (ppl.length > 1) out.push({ tone: "info", text: `${chosen.part} 안에서 한 사람당 하루 환자는 ${ppl[0].m.name} ${num(KPI.perDay.get(ppl[0].a))}명 ~ ${ppl[ppl.length - 1].m.name} ${num(KPI.perDay.get(ppl[ppl.length - 1].a))}명이에요.` });
  const rs = top(a.reasons, 1)[0];
  if (rs) out.push({ tone: "info", text: `미실시 사유는 「${rs[0]}」${josa(rs[0], "이", "가").slice(rs[0].length)} 가장 많아요(${rs[1]}명).` });
  if (a.pd > a.ended) out.push({ tone: "bad", text: `마감 보고가 빠진 날이 ${a.pd - a.ended}번 있어요.` });
  return out;
}

/** 팀 1인 평균과 순위. people 은 이 기간에 보고가 있는 사람만. */
export function compareTo(people: Person[], team: Agg) {
  const order = new Map<string, number[]>();
  return {
    perPerson: (k: string) => (KPI[k].perDay || KPI[k].unit === "%" ? KPI[k].get(team) : people.length ? KPI[k].get(team) / people.length : 0),
    rank: (k: string, id: number) => {
      if (!order.has(k)) order.set(k, [...people].sort((x, y) => (KPI[k].lower ? KPI[k].get(x.a) - KPI[k].get(y.a) : KPI[k].get(y.a) - KPI[k].get(x.a))).map(x => x.m.id));
      return { n: order.get(k)!.indexOf(id) + 1, of: people.length };
    },
  };
}

/** 평일(월~금) 수. 오늘 뒤는 빼고 센다. */
export const weekdaysOf = (dates: string[], today: string) => dates.filter(d => d <= today && ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())).length;

/** 평가 점수 구성(0점은 뺌) */
export const pointRows = (a: Agg, cfg: Config): [string, number][] => ([
  ...ITEM_KEYS.map(k => [itemLabel(cfg, k), a.points[k] ?? 0]), ...cfg.items.map(it => [it.label, a.points[`custom:${it.id}`] ?? 0]), ...cfg.boardItems.map(it => [it.label, a.points[boardKey(it.id)] ?? 0]),
  ["시작 전 보고 안 보냄·늦음", a.points.noStart ?? 0], ["마감 보고 안 보냄·늦음", a.points.noEnd ?? 0], ["미실시 없음", a.points.noMissed ?? 0],
] as [string, number][]).filter(([, v]) => v);

/** 개인별 분석 */
export function personInsights(id: number, a: Agg, p: Agg | null, { perPerson, rank }: ReturnType<typeof compareTo>, weekdays: number, was = "지난 기간"): Insight[] {
  const ins: Insight[] = [];
  if (a.pd) {
    for (const k of ["perDay", "feePerDay", "missRate", "score"]) {
      const v = KPI[k].get(a), tv = perPerson(k);
      if (!tv) continue;
      const pp = KPI[k].unit === "%";
      const d = pp ? v - tv : Math.round(((v - tv) / tv) * 100);
      if (Math.abs(d) < (pp ? 1 : 5)) { ins.push({ tone: "info", text: `${josa(KPI[k].label, "은", "는")} 팀 평균과 비슷해요(${fmtU(v, KPI[k].unit)}).` }); continue; }
      ins.push({ tone: (d > 0) !== !!KPI[k].lower ? "good" : "bad", text: `${josa(KPI[k].label, "이", "가")} 팀 평균(${fmtU(tv, KPI[k].unit)})보다 ${pp ? `${num(Math.abs(d))}%p` : `${Math.abs(d)}%`} ${d > 0 ? "높아요" : "낮아요"} (${fmtU(v, KPI[k].unit)}).` });
    }
    const rk = rank("perDay", id);
    if (rk.of > 1) ins.push({ tone: "info", text: `한 사람당 하루 치료 환자로 팀 ${rk.of}명 중 ${rk.n}위예요.` });
    if (p?.pd) { const t = KPI.treated.get(a), pt = KPI.treated.get(p); if (pt) { const d = Math.round(((t - pt) / pt) * 100); ins.push({ tone: d >= 0 ? "good" : "bad", text: `${was}보다 치료 환자가 ${Math.abs(d)}% ${d >= 0 ? "늘었어요" : "줄었어요"}(${num(pt)}명 → ${num(t)}명).` }); } }
    const hr = top(a.hours, 1)[0];
    if (hr) ins.push({ tone: "info", text: `스케줄 환자가 가장 많은 시간은 ${hr[0]}대예요.` });
    if (a.pd > a.ended) ins.push({ tone: "bad", text: `마감 보고를 안 낸 날이 ${a.pd - a.ended}번 있어요.` });
    if (weekdays && a.started < weekdays) ins.push({ tone: "info", text: `평일 ${weekdays}일 중 시작 전 보고는 ${a.started}일 냈어요(휴가·휴일 포함).` });
  }
  return ins;
}
