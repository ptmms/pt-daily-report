// 분석 화면의 모든 내용을 엑셀 한 파일로. 앞쪽 시트는 계산 결과, 「상세내역」은 고쳐서 다시 올릴 수 있는 원본이다.
import { MAIN_TX, boardKey, type Member, PARTS, itemLabel, ITEM_KEYS } from "../domain";
import { voiceEntries } from "../components/VoicePopup";
import type { Sheet } from "./xl/book";
import type { Ctx } from "../pages/analysis/Layout";
import { stayNote } from "../pages/analysis/ui";
import { type Agg, DOW, HOURS, KPI, KPIS, aggregate, delta } from "./analysis";
import { type Cell, DETAIL_WIDTHS, addSheet, detailSheet, download, newBook } from "./excel";
import { HEAT_HOURS, PER100, deep, deepInsights, hm, pct, per100 } from "./deep";
import { type Insight, activityEntries, compareTo, partInsights, personInsights, pointRows, teamInsights, weekdaysOf } from "./insights";

const r1 = (n: number) => Math.round(n * 10) / 10;
const TONE = { good: "좋음", bad: "살펴보기", info: "참고" };
const says = (l: Insight[]): Cell[][] => l.map(i => [TONE[i.tone], i.text]);
const RANKS: [string, (a: Agg) => Map<string, number>, ((a: Agg) => Map<string, number>)?, ((a: Agg) => Map<string, Set<string>>)?][] = [["미실시 사유", a => a.reasons, undefined, a => a.who.reasons], ["추가처방 치료항목", a => a.rx, a => a.rxFee, a => a.who.rx], ["토요외래 치료항목", a => a.sat, a => a.satFee, a => a.who.sat], ["점심시간 치료항목", a => a.lunch, a => a.lunchFee, a => a.who.lunch], ...(["입원", "외래"] as const).flatMap((t): [string, (a: Agg) => Map<string, number>, (a: Agg) => Map<string, number>, (a: Agg) => Map<string, Set<string>>][] => [[`추가처방 치료항목(${t})`, a => a.byType[t].rx, a => a.byType[t].rxFee, a => a.byType[t].who.rx], [`토요외래 치료항목(${t})`, a => a.byType[t].sat, a => a.byType[t].satFee, a => a.byType[t].who.sat], [`점심시간 치료항목(${t})`, a => a.byType[t].lunch, a => a.byType[t].lunchFee, a => a.byType[t].who.lunch]]),
  ["환자사건", a => a.incidents], ["기타 활동", a => a.activities]];
const ranks = (who: Cell[], a: Agg): Cell[][] => RANKS.flatMap(([l, get, money, people]) => {
  const list = [...get(a)].sort((x, y) => y[1] - x[1]), sum = list.reduce((n, x) => n + x[1], 0);
  return list.map(([k, v], i) => [...who, l, i + 1, k, v, r1((v / sum) * 100), money ? Math.round(money(a).get(k) ?? 0) : "", people ? people(a).get(k)?.size ?? 0 : ""]);
});
const kpiHead = KPIS.map(k => `${k.label}(${k.unit})`);
const kpis = (a: Agg): Cell[] => KPIS.map(k => r1(k.get(a)));

/** screens 는 화면을 그대로 옮긴 시트들이다. 맨 앞에 두고, 셈하기 좋은 표는 그 뒤에 둔다. */
export function analysisWorkbook(ctx: Omit<Ctx, "act">, today: string, screens: Sheet[]) {
  const { cfg, members, cur, prev, data, was } = ctx;
  const agg = (list: Member[]) => aggregate(cur.idx, list, cur.dates, cfg);
  const old = (list: Member[]) => (prev ? aggregate(prev.idx, list, prev.dates, cfg) : null);
  const team = agg(members), teamOld = old(members);
  const each = [...PARTS, "관리"].flatMap(part => members.filter(m => m.part === part)).map(m => ({ m, a: agg([m]), p: old([m]) }));
  const parts = [...PARTS, "관리"].map(part => ({ part, people: each.filter(x => x.m.part === part) })).filter(g => g.people.length)
    .map(g => { const list = g.people.map(x => x.m); return { ...g, list, a: agg(list), p: old(list) }; });
  const active = each.filter(x => x.a.pd), cmp = compareTo(active, team), weekdays = weekdaysOf(cur.dates, today);
  const wb = newBook();
  wb.push(...screens);

  addSheet(wb, "안내", [
    ["물리치료팀 분석"], ["기간", `${cur.from} ~ ${cur.to}`], [was === "지난 기간" ? "비교 기간" : `비교 기간(${was})`, prev ? `${prev.from} ~ ${prev.to}` : ""], [],
    ["시트 보는 방법"], ["앞쪽", "녹색 이름표의 시트는 분석 화면을 그래프까지 그대로 옮긴 것이에요."], ["뒤쪽", "회색 이름표의 시트는 숫자를 셈하거나 거르기 좋게 정리한 표예요."], [],
    ["고쳐서 다시 올리는 방법"],
    ["1", "「상세내역」 시트의 내용을 고치거나 줄을 더해 저장해요."],
    ["2", "분석 화면의 「엑셀 올리기」로 이 파일을 고르면 바뀔 내용을 먼저 보여 줘요. 확인을 누르면 반영되고 분석이 다시 계산돼요."],
    ["주의", "나머지 시트는 상세내역으로 계산한 결과라, 고쳐서 올려도 반영되지 않아요."],
  ], [14, 90]);

  addSheet(wb, "팀 분석", [
    ["지표", "단위", "이번 기간", was, "변화", "설명"],
    ...KPIS.map(k => [k.label, k.unit, r1(k.get(team)), teamOld?.pd ? r1(k.get(teamOld)) : "", teamOld?.pd ? delta(k.get(team), k.get(teamOld), k.unit).text : "", k.hint ?? (k.perDay ? "보고가 있는 날 한 사람당" : "")] as Cell[]),
    [], ["추가처방 금액", stayNote(cfg)], [], ["한눈에 보기"], ...says(teamInsights(team, teamOld, parts, was)),
  ], [20, 10, 14, 14, 14, 50]);

  const dow = (d: string) => DOW[new Date(`${d}T00:00:00Z`).getUTCDay()];
  addSheet(wb, "날짜별", [
    ["날짜", "요일", "팀 치료 환자(명)", "팀 환산 수가(원)", "보고한 사람(명)", "팀 1인 평균(명)", ...parts.map(g => `${g.part} 1인 평균(명)`), ...each.map(x => `${x.m.name}(명)`)],
    ...cur.dates.map(d => {
      const t = team.byDate.get(d), avg = (a: Agg): Cell => { const x = a.byDate.get(d); return x?.pd ? r1(x.treated / x.pd) : ""; };
      return [d, dow(d), t?.treated ?? 0, t?.fee ?? 0, t?.pd ?? 0, avg(team), ...parts.map(g => avg(g.a)), ...each.map(x => avg(x.a))];
    }),
  ], [12, 6, 16, 16, 14, 14, ...parts.map(() => 20), ...each.map(() => 11)]);

  const cols: { name: string; a: Agg }[] = [{ name: "팀 전체", a: team }, ...parts.map(g => ({ name: g.part, a: g.a })), ...each.map(x => ({ name: x.m.name, a: x.a }))];
  const b = (label: string, key: string): Cell[] => [label, ...cols.map(c => c.a.b[key] ?? 0)];
  addSheet(wb, "요일·시간·구성", [
    ["구분", ...cols.map(c => c.name)],
    ["요일별 1인 1일 치료 환자(명)"], ...[1, 2, 3, 4, 5, 6, 0].map(i => [`${DOW[i]}요일`, ...cols.map(c => (c.a.dow[i].days ? r1(c.a.dow[i].sum / c.a.dow[i].days) : 0))]),
    [], ["시간대별 스케줄 환자(명)"], ...HOURS.map(h => [h, ...cols.map(c => c.a.hours.get(h) ?? 0)]),
    [], ["치료 환자 구성(명)"], b("스케줄", "sch"), b("추가처방", "extra"), b("토요외래", "sat"), b("점심시간", "lunch"),
    [], ["스케줄 치료별·외래/입원(명)"], ...MAIN_TX.map(t => b(t, `tx_${t}`)), b("외래", "schOut"), b("입원", "schIn"),
  ], [28, ...cols.map(() => 11)]);

  addSheet(wb, "치료실별", [
    ["치료실", "기간", "인원", "보고한 날", ...kpiHead],
    ...parts.flatMap(g => [[g.part, "이번 기간", g.list.length, g.a.pd, ...kpis(g.a)], ...(g.p?.pd ? [[g.part, was, g.list.length, g.p.pd, ...kpis(g.p)]] : [])] as Cell[][]),
    ["팀 전체", "이번 기간", members.length, team.pd, ...kpis(team)], ...(teamOld?.pd ? [["팀 전체", was, members.length, teamOld.pd, ...kpis(teamOld)] as Cell[]] : []),
    [], ["짚어 볼 점"], ...parts.flatMap(g => says(partInsights(g, team)).map(x => [g.part, ...x])),
  ], [14, 12, 10, 10, ...KPIS.map(() => 16)]);

  const RANKED = ["perDay", "feePerDay", "score", "missRate"];
  addSheet(wb, "개인별", [
    ["치료실", "이름", "기간", "보고한 날", "시작 전 보고(일)", "마감 보고(일)", ...kpiHead, ...RANKED.map(k => `${KPI[k].label} 순위`)],
    ...each.flatMap(x => [
      [x.m.part, x.m.name, "이번 기간", x.a.pd, x.a.started, x.a.ended, ...kpis(x.a), ...RANKED.map(k => (x.a.pd ? cmp.rank(k, x.m.id).n : ""))],
      ...(x.p?.pd ? [[x.m.part, x.m.name, was, x.p.pd, x.p.started, x.p.ended, ...kpis(x.p)]] : []),
    ] as Cell[][]),
    ["팀", "1인 평균", "이번 기간", "", "", "", ...KPIS.map(k => r1(cmp.perPerson(k.key)))],
    [], ["한눈에 보기"], ...active.flatMap(x => says(personInsights(x.m.id, x.a, x.p, cmp, weekdays, was)).map(l => [x.m.part, x.m.name, ...l])),
  ], [12, 10, 12, 10, 14, 14, ...KPIS.map(() => 16), ...RANKED.map(() => 20)]);

  addSheet(wb, "개인 항목·점수", [
    ["치료실", "이름", "구분", "항목", "합계", "하루 평균", "팀 1인 하루 평균"],
    ...active.flatMap(x => [
      ...[...ITEM_KEYS.filter(k => k !== "attendance").map(k => [k, itemLabel(cfg, k)]), ...cfg.items.map(i => [`custom:${i.id}`, i.label]), ...cfg.boardItems.map(i => [boardKey(i.id), i.label])]
        .map(([k, l]) => [x.m.part, x.m.name, "건수", l, x.a.m[k] ?? 0, r1((x.a.m[k] ?? 0) / x.a.pd), team.pd ? r1((team.m[k] ?? 0) / team.pd) : 0]),
      ...pointRows(x.a, cfg).map(([l, v]) => [x.m.part, x.m.name, "점수", l, r1(v), "", ""]),
      [x.m.part, x.m.name, "점수", "합계", r1(x.a.score), "", ""],
    ] as Cell[][]),
  ], [12, 10, 8, 26, 10, 12, 18]);

  addSheet(wb, "순위", [
    ["구분", "이름", "내용", "순위", "항목", "수", "비율(%)", "금액(원)", "인원(명)"],
    ...ranks(["팀", "팀 전체"], team), ...parts.flatMap(g => ranks(["치료실", g.part], g.a)), ...each.flatMap(x => ranks(["개인", x.m.name], x.a)),
  ], [10, 12, 20, 8, 20, 8, 10, 14, 10]);

  if (data) {
    const d = deep({ cur, prev, list: members, team: members, cfg, data, today }), avg = (n: number, of: number) => (of ? r1(n / of) : "");
    addSheet(wb, "분석 더보기 표", [
      ["더 찾아본 내용"], ...says(deepInsights(d)),
      [], ["요일·시간 붐빔표", "하루 평균 스케줄 환자(명)"], ["요일", ...HEAT_HOURS.map(h => `${h}시`)], ...[1, 2, 3, 4, 5, 6, 0].map(i => [DOW[i], ...HEAT_HOURS.map(h => avg(d.heat.get(`${i}|${h}`) ?? 0, d.dowDays[i]))] as Cell[]),
      [], ["미실시율(%)"], ["시간", ...HEAT_HOURS.map(h => `${h}시`)], ["비율", ...HEAT_HOURS.map(h => (d.missHour.get(h) ? r1(pct(d.missHour.get(h)!)) : ""))], ["요일", ...DOW], ["비율", ...d.missDow.map(r => (r.of ? r1(pct(r)) : ""))],
      [], ["팀원별"], ["이름", "가동률(%)", "하루 빈 칸", "시작 전 평균 시각", "시작 전 제때(%)", "마감 평균 시각", "마감 제때(%)", ...PER100.map(x => `환자 100명당 ${x[0]}`), ...MAIN_TX.map(t => `${t}(명)`)],
      ...d.people.filter(p => p.a.pd).map(p => [p.m.name, p.slots.open ? r1((p.slots.used / p.slots.open) * 100) : "", avg(p.slots.open - p.slots.used, p.slots.days), ...(["start", "end"] as const).flatMap(k => { const s = p.send[k]; return [s.n ? hm(s.sum / s.n) : "", s.of ? r1(((s.of - s.late) / s.of) * 100) : ""]; }), ...PER100.map(([, get]) => r1(per100(p.a, get))), ...MAIN_TX.map(t => p.tx[t] ?? 0)] as Cell[]),
      [], ["환자 실인원", d.crowd.total], ["한 명당 치료(일)", avg(d.crowd.visits, d.crowd.total)], ["새 환자", d.crowd.fresh ?? ""], ["여러 치료사가 본 환자", d.crowd.shared], ...d.crowd.spread.map(s => [`${s.label} 치료`, s.n] as Cell[]),
      [], ["견주기", "날 수", "1인 1일 치료 환자", "미실시율(%)", "환자 100명당 추가처방", "환자 100명당 사건"],
      ...([["바쁜 날", d.load?.busy], ["한가한 날", d.load?.calm], ["휴가·반차 있는 평일", d.off?.off], ["없는 평일", d.off?.full]] as const).flatMap(([l, x]) => (x ? [[l, x.days, r1(x.perDay), r1(x.miss), r1(x.extra), r1(x.inc)] as Cell[]] : [])),
      [], ["주별 흐름", "치료 환자", "1인 1일 치료 환자", "미실시율(%)"], ...d.weeks.map(w => [w.from, w.treated, r1(w.perDay), r1(w.miss)] as Cell[]),
      [], ["수가 구성", "금액(원)"], ...d.fees.map(([l, v]) => [l, Math.round(v)] as Cell[]), [], ["금액의 80%를 차지하는 항목", "금액(원)", "누적(%)"], ...d.core.map(c => [c.label, Math.round(c.money), r1(c.upto)] as Cell[]),
      [], ["장비 사용", "사용(번)", "환자(명)", "쓴 날", "겹침(번)"], ...d.equip.map(x => [x.e.name, x.count, x.names.size, x.days.size, x.clash] as Cell[]),
    ], [26, ...Array.from({ length: 20 }, () => 14)]);
  }

  const voices = data ? members.flatMap(m => voiceEntries(data.reports.filter(x => x.member_id === m.id), [m]).map(v => [v.date, m.part, m.name, v.kind === "사건" ? "환자사건" : v.kind, v.title, v.body ?? ""] as Cell[])) : [];
  addSheet(wb, "칭찬·불만·사건", [["날짜", "치료실", "이름", "구분", "제목", "내용"], ...voices.sort((x, y) => String(x[0]).localeCompare(String(y[0])))], [12, 12, 10, 10, 30, 60]);

  addSheet(wb, "기타 활동", [["날짜", "치료실", "이름", "구분", "사유", "근태확인 반영"], ...activityEntries(data, members).map(v => [v.date, v.part, v.name, v.kind, v.reason, v.state] as Cell[]), [],
    ["이름별", "긍정(건)", "부정(건)", "반영한 점수"], ...each.map(x => [x.m.name, x.a.activities.get("긍정") ?? 0, x.a.activities.get("부정") ?? 0, r1(x.a.activityPoints)] as Cell[])], [12, 12, 12, 12, 60, 22]);

  addSheet(wb, "상세내역", data ? detailSheet(data, cur.from, cur.to) : [], DETAIL_WIDTHS);
  return wb;
}

export const downloadAnalysis = (ctx: Omit<Ctx, "act">, today: string, screens: Sheet[]) => download(analysisWorkbook(ctx, today, screens), `물리치료팀_분석_${ctx.cur.from}_${ctx.cur.to}.xlsx`);
