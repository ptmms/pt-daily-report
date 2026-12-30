// 엑셀(.xlsx) 내려받기·올리기. 올리기는 「상세내역」 시트를 읽어 보고서를 다시 만든다.
// 열은 머리글 이름으로 찾으므로, 예전 8칸 양식 파일도 그대로 올라간다.
import * as XLSX from "xlsx";
import { type Book, type Cell, tableSheet } from "./xl/book";
import { lunchOnDuty, offPoints,
  type Config, type EndReport, boardKey, cleanDays, INCIDENT_KINDS, ITEM_KEYS, ITEM_LABEL, MAIN_TX, type Member, OTHER, type StartReport, datesBetween, emptyEnd, emptyStart, fee, fixIncident, metrics,
  normalizeEnd, normalizeStart, score,
  duties,
} from "../domain";
import { dayIndex, reportingMembers, type RangeData } from "./adminData";

export const DETAIL_HEAD = ["날짜", "이름", "항목", "환자명", "구분", "세부", "내용", "값", "외래/입원", "선택항목", "환자경험"];
export type { Cell };
export { download } from "./xl/book";
const WIDTHS = [12, 8, 12, 10, 10, 16, 30, 8, 10, 24, 10];

const L = {
  schedule: "스케줄", startFlag: "근무구분", am830: "08:30 치료", missed: "미실시", extra: "추가처방", d3: "3D", tetrax: "TETRAX", feedback: "칭찬/불만",
  incident: "환자사건", saturday: "토요외래", lunch: "점심치료", consult: "환자상담", activity: "기타 활동", attendance: "근태확인",
};
const FLAGS = { halfAm: "오전반휴", halfPm: "오후반휴", lunchOn: "점심시간 활성화" } as const;
/** 반휴·휴가로 쉬는 시간에 일부러 넣은 환자(값 칸) */
const IN_OFF = "쉬는 시간에 넣음";
/** 시작 전 보고에서 미실시로 체크한 환자(값 칸) */
const ON_DUTY = "당일근무";
const MISSED = "미실시";
/** 쓸 장비(값 칸). 「장비: TTS1」 */
const EQUIP = /장비:\s*([^,]+)/;
/** 인수인계 메모(값 칸의 맨 끝). 「메모: …」 */
const MEMO = /(?:^|,\s*)메모:\s*([\s\S]*)$/;
const equipIn = (v: string, cfg: Config) => { const name = EQUIP.exec(v)?.[1].trim(), id = name && cfg.equipment.find(e => e.name === name)?.id; return id ? { equip: id } : {}; };

export function detailRows(date: string, name: string, startRaw: StartReport | undefined, endRaw: EndReport | undefined, att: number | undefined, cfg: Config): Cell[][] {
  const out: Cell[][] = [];
  const row = (item: string, o: { patient?: string; kind?: string; sub?: string; text?: string; value?: Cell; type?: string; pick?: string[]; exp?: boolean } = {}) =>
    [date, name, item, o.patient ?? "", o.kind ?? "", o.sub ?? "", o.text ?? "", o.value ?? "", o.type ?? "", (o.pick ?? []).join(","), o.exp ? "O" : ""];
  if (startRaw) {
    const s = normalizeStart(startRaw);
    for (const [k, label] of Object.entries(FLAGS)) if (s[k as keyof typeof FLAGS]) out.push(row(L.startFlag, { value: label, sub: `${s.interval}분 텀` }));
    for (const [t, list] of Object.entries(s.slots).sort())
      for (const p of list) if (p.name.trim()) out.push(row(L.schedule, { kind: t, sub: `${s.interval}분 텀`, text: p.name, type: p.type, pick: p.tx, value: [p.inOff && IN_OFF, p.missed && MISSED, p.equip && cfg.equipment.some(e => e.id === p.equip) && `장비: ${cfg.equipment.find(e => e.id === p.equip)!.name}`, p.memo && `메모: ${p.memo}`].filter(Boolean).join(", ") }));
  }
  if (endRaw) {
    const e = normalizeEnd(endRaw);
    if (e.am830) out.push(row(L.am830, { value: e.am830 }));
    for (const r of e.missed) out.push(row(L.missed, { patient: r.name, type: r.type, kind: r.bid ? "BID" : "", pick: r.reason ? [r.reason] : [], text: r.etc }));
    for (const r of e.extra) out.push(row(L.extra, { patient: r.name, type: r.type, kind: r.bid ? "BID" : "", sub: r.group, pick: r.items, text: r.etc, value: r.days || "" }));
    if (e.d3) out.push(row(L.d3, { value: Number(e.d3) }));
    if (e.tetrax) out.push(row(L.tetrax, { value: Number(e.tetrax) }));
    for (const r of e.feedback) out.push(row(L.feedback, { patient: r.name, type: r.type, kind: r.kind || NO_KIND, text: r.reason }));
    for (const r of e.incidents) out.push(row(L.incident, { kind: r.kind || NO_KIND, type: r.type, sub: r.reported ? "보고서 O" : "보고서 X", pick: r.items.map(x => (x === OTHER && r.etc.trim() ? `${OTHER}:${r.etc.trim().replace(/[,，]/g, " ")}` : x)), text: r.reason }));
    for (const r of e.saturday) out.push(row(L.saturday, { patient: r.name, type: r.type, kind: r.bid ? "BID" : "", sub: r.group, pick: r.items, text: r.etc }));
    for (const r of e.lunch) out.push(row(L.lunch, { patient: r.name, kind: r.staff ? "교직원" : "일반", type: r.type, sub: r.group, pick: r.items, text: r.etc }));
    if (e.lunchDuty && !e.lunch.some(r => r.name.trim())) out.push(row(L.lunch, { kind: ON_DUTY }));
    for (const r of e.consults) out.push(row(L.consult, { patient: r.name, type: r.type, pick: r.topics, text: r.etc, exp: r.always }));
    for (const r of e.activities) if (r.kind || r.reason.trim()) out.push(row(L.activity, { kind: r.kind, text: r.reason }));
    for (const it of cfg.items) {
      const v = e.custom[it.id];
      if (it.type === "list" && Array.isArray(v)) for (const t of v) out.push(row(it.label, { text: t }));
      else if (v !== undefined && v !== "" && v !== 0) out.push(row(it.label, { value: v as Cell }));
    }
  }
  if (att != null) out.push(row(L.attendance, { value: att }));
  return out;
}

const metricHead = (cfg: Config) => [...ITEM_KEYS.map(k => ITEM_LABEL[k]), ...cfg.items.map(i => i.label), ...cfg.boardItems.map(i => i.label)];
const metricVals = (m: Record<string, number>, cfg: Config) => [...ITEM_KEYS.map(k => m[k] ?? 0), ...cfg.items.map(i => m[`custom:${i.id}`] ?? 0), ...cfg.boardItems.map(i => m[boardKey(i.id)] ?? 0)];

export const newBook = (): Book => [];
export const addSheet = (wb: Book, name: string, rows: Cell[][], widths: number[]) => { wb.push(tableSheet(name, rows, widths)); };

/** 올릴 때 읽는 「상세내역」 시트의 줄. */
export function detailSheet(d: RangeData, from: string, to: string): Cell[][] {
  const idx = dayIndex(d), out: Cell[][] = [DETAIL_HEAD], members = reportingMembers(d.members, d.reports);
  for (const date of datesBetween(from, to)) for (const m of members) {
    const day = idx.get(date, m.id);
    if (day.start || day.end || day.attendance != null) out.push(...detailRows(date, m.name, day.start ?? undefined, day.end ?? undefined, day.attendance ?? undefined, d.config));
  }
  return out;
}
export const DETAIL_WIDTHS = WIDTHS;

export function buildWorkbook(d: RangeData, from: string, to: string) {
  const cfg = d.config, idx = dayIndex(d), members = reportingMembers(d.members, d.reports);
  const daily: Cell[][] = [["날짜", "파트", "이름", ...metricHead(cfg), "환산 수가(원)", "평가 점수", "비고"]];
  const detail: Cell[][] = [DETAIL_HEAD];
  const totals = new Map<number, { days: number; m: number[]; fee: number; score: number }>();
  for (const date of datesBetween(from, to)) for (const mem of members) {
    const day = idx.get(date, mem.id);
    const has = !!(day.start || day.end || day.attendance != null);
    if (!has && !day.board && !day.fill && !day.leave && !day.expected?.start && !day.expected?.end) continue;
    const m = metrics(day, cfg), f = fee(day, cfg), s = score(day, cfg), vals = metricVals(m, cfg), duty = duties(day, cfg);
    const memo = day.leave ? "휴가" : [
      // 팀장이 「보내지 않음」을 없음으로 고친 날은 적지 않는다.
      day.expected?.start && !!duty.noStart && (!day.start ? "시작 전 보고 안 보냄" : day.late?.start && "시작 전 보고 늦음"),
      day.expected?.end && !!duty.noEnd && (!day.end ? "마감 보고 안 보냄" : day.late?.end && "마감 보고 늦음"),
    ].filter(Boolean).join(", ");
    daily.push([date, mem.part, mem.name, ...vals, f, s, memo]);
    detail.push(...detailRows(date, mem.name, day.start ?? undefined, day.end ?? undefined, day.attendance ?? undefined, cfg));
    const t = totals.get(mem.id) ?? { days: 0, m: vals.map(() => 0), fee: 0, score: 0 };
    if (has) t.days++;
    t.m = t.m.map((x, i) => x + vals[i]); t.fee += f; t.score += s;
    totals.set(mem.id, t);
  }
  // 평가 점수 합계는 현황판과 같게 업무자동화·점심시간 치료의 휴가인 날을 채운다. 일평균은 보고한 날의 점수로만 낸다.
  const span = datesBetween(from, to), rest = (id: number) => offPoints(span.map(x => idx.get(x, id)), cfg);
  const summary: Cell[][] = [["파트", "이름", "보고 일수", ...metricHead(cfg), "환산 수가 합계(원)", "평가 점수 합계", "일평균 점수"]];
  for (const mem of members) {
    const t = totals.get(mem.id) ?? { days: 0, m: metricHead(cfg).map(() => 0), fee: 0, score: 0 };
    summary.push([mem.part, mem.name, t.days, ...t.m, t.fee, Math.round((t.score + rest(mem.id)) * 10) / 10, t.days ? Math.round((t.score / t.days) * 10) / 10 : 0]);
  }
  summary.push([], ["치료 구분", "치료항목", "풀네임", "코드", "금액(원)"], ...cfg.fees.map(f => [f.group, f.name, f.full, f.code, f.price]));

  const wb = newBook();
  addSheet(wb, "일일집계", daily, [12, 12, 10, ...daily[0].slice(3).map(() => 12)]);
  addSheet(wb, "상세내역", detail, WIDTHS);
  addSheet(wb, "수가및점수통계", summary, [12, 14, 24, ...summary[0].slice(3).map(() => 13)]);
  return wb;
}

/** 빈양식의 예시 줄에 적는 이름. 올릴 때 읽지 않는다. */
const EXAMPLE = "예시";
/** 구분을 푼 칭찬/불만·환자사건 줄. 다시 올려도 풀린 채로 읽는다. */
const NO_KIND = "구분 안 함";
/** 빈양식: 머리글과 예시 몇 줄, 작성법 시트. */
export function templateWorkbook(cfg: Config) {
  const rx0 = cfg.rxGroups[0], rooms = cfg.rxGroups.map(g => g.name).join("·");
  const ex: Cell[][] = [
    ["2026-12-01", EXAMPLE, L.startFlag, "", "", "30분 텀", "", "오후반휴", "", "", ""],
    ["2026-12-01", EXAMPLE, L.schedule, "", "08:30", "30분 텀", "홍*동", "", "입원", "NDT,SO", ""],
    ["2026-12-01", EXAMPLE, L.am830, "", "", "", "", "O", "", "", ""],
    ["2026-12-01", EXAMPLE, L.missed, "김*수", "", "", "", "", "외래", cfg.missedReasons[0] ?? "", ""],
    ["2026-12-01", EXAMPLE, L.extra, "박*희", "", rx0?.name ?? "", "", 3, "외래", rx0?.items[0] ?? "", ""],
    ["2026-12-01", EXAMPLE, L.d3, "", "", "", "", 3, "", "", ""],
    ["2026-12-01", EXAMPLE, L.tetrax, "", "", "", "", 1, "", "", ""],
    ["2026-12-01", EXAMPLE, L.feedback, "최*영", "칭찬", "", "302호, 친절한 설명", "", "입원", "", ""],
    ["2026-12-01", EXAMPLE, L.incident, "", INCIDENT_KINDS[0], "보고서 O", "보행 중 미끄러질 뻔함", "", "입원", cfg.incidentItems[0] ?? "", ""],
    ["2026-12-01", EXAMPLE, L.saturday, "정*호", "", rx0?.name ?? "", "", "", "", rx0?.items[0] ?? "", ""],
    ["2026-12-01", EXAMPLE, L.lunch, "한*진", "교직원", rx0?.name ?? "", "", "", "외래", (rx0?.items.slice(0, 2) ?? []).join(","), ""],
    ["2026-12-01", EXAMPLE, L.consult, "윤*아", "", "", "", "", "입원", cfg.consultTopics[0] ?? "", "O"],
    ["2026-12-01", EXAMPLE, L.activity, "", "긍정", "", "신입 치료사 교육을 도움", "", "", "", ""],
    ["2026-12-01", EXAMPLE, L.attendance, "", "", "", "", 5, "", "", ""],
  ];
  const wb = newBook();
  addSheet(wb, "상세내역", [DETAIL_HEAD, ...ex], WIDTHS);
  addSheet(wb, "작성법", [
    ["항목", "쓰는 칸"],
    [L.startFlag, "값=오전반휴 / 오후반휴 / 점심시간 활성화"],
    [L.schedule, `구분=시간(08:30), 세부=30분 텀 또는 20분 텀, 내용=환자명, 외래/입원, 선택항목=${MAIN_TX.join(",")} 중 쉼표로`],
    [L.am830, "값=O 또는 X"], [L.missed, `환자명, 외래/입원, 선택항목=사유(${cfg.missedReasons.join("·")}·기타), 기타면 내용에 적기`],
    [L.extra, `환자명, 구분=BID(하루 두 번일 때만), 세부=치료실(${rooms}), 외래/입원, 선택항목=치료항목 쉼표로(기타면 내용에 적기), 값=외래 일수`], [L.d3, "값=건수"], [L.tetrax, "값=건수"], [L.feedback, "환자명, 구분=칭찬/불만, 외래/입원, 내용=환자이름·병실·간단사유"],
    [L.incident, `구분=${INCIDENT_KINDS.join("/")}, 외래/입원, 선택항목=사건 항목(${cfg.incidentItems.join("·")}) 쉼표로(기타는 「기타:내용」), 세부=보고서 O/X, 내용=사유`],
    [L.saturday, `환자명, 세부=치료실(${rooms}), 선택항목=치료항목 쉼표로(기타면 내용에 적기)`],
    [L.lunch, `환자명, 구분=교직원/일반, 세부=치료실(${rooms}), 외래/입원, 선택항목=치료항목 쉼표로(기타면 내용에 적기). 환자 없이 근무한 날은 구분=당일근무 한 줄`],
    [L.consult, "환자명, 외래/입원, 선택항목=상담내용 쉼표로(기타면 내용에 적기), 환자경험=O"],
    [L.activity, "구분=긍정/부정, 내용=사유. 점수는 팀장이 현황판에서 수락해야 반영돼요"], [L.attendance, "값=근태 점수(기타 활동 점수는 빼고)"], ["추가 항목", "항목=설정에서 만든 이름, 값 또는 내용"],
    ["예시 줄", `이름이 「${EXAMPLE}」인 줄은 읽지 않아요. 고쳐 적거나 지워 주세요`], [], ["주의", "올리면 파일에 있는 날짜·이름의 보고는 파일 내용으로 바뀌어요."],
  ], [16, 100]);
  return wb;
}

export type ImportResult = {
  reports: { date: string; memberId: number; kind: "start" | "end"; data: unknown }[];
  attendance: { date: string; memberId: number; score: number }[];
  problems: string[]; days: number;
};

export const cellDate = (v: unknown) => {
  if (typeof v === "number") { const d = XLSX.SSF.parse_date_code(v); return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`; }
  const s = String(v ?? "").trim().replace(/[./]/g, "-");
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : "";
};

export async function parseWorkbook(src: File | XLSX.WorkBook, members: Member[], cfg: Config): Promise<ImportResult> {
  const wb = src instanceof Blob ? XLSX.read(await src.arrayBuffer()) : src;
  const ws = wb.Sheets["상세내역"];
  if (!ws) throw new Error("「상세내역」 시트가 없어요. 빈양식을 내려받아 그 모양대로 채워 주세요");
  const all = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false });
  const head = (all[0] ?? []).map(h => String(h ?? "").trim());
  const col = (name: string) => { const i = head.indexOf(name); return i >= 0 ? i : DETAIL_HEAD.indexOf(name) < 8 ? DETAIL_HEAD.indexOf(name) : -1; };
  const at = DETAIL_HEAD.map(col);
  const byName = new Map(members.map(m => [m.name.trim(), m.id]));
  const custom = new Map(cfg.items.map(i => [i.label.trim(), i]));
  const days = new Map<string, { memberId: number; date: string; start?: StartReport; end?: EndReport; att?: number }>();
  const problems: string[] = [];
  const s = (x: unknown) => String(x ?? "").trim();
  const list = (x: unknown) => s(x).split(/[,，]/).map(t => t.trim()).filter(Boolean);
  const pt = (x: unknown) => (s(x) === "입원" ? "입원" : s(x) === "외래" ? "외래" : "") as "" | "입원" | "외래";
  all.slice(1).forEach((r, i) => {
    const [d, name, item, patient, kind, sub, text, value, type, pick, exp] = at.map(j => (j >= 0 ? r[j] : ""));
    if (s(name) === EXAMPLE) return;
    const date = cellDate(d);
    const id = byName.get(s(name));
    if (!date || !id) { problems.push(`${i + 2}행: ${!date ? "날짜" : `이름 「${s(name)}」`}을 알 수 없어요`); return; }
    const k = `${date}|${id}`;
    const day = days.get(k) ?? { memberId: id, date };
    days.set(k, day);
    const end = () => (day.end ??= emptyEnd());
    const start = () => (day.start ??= { ...emptyStart(), interval: s(sub).startsWith("20") ? 20 : 30 });
    // 예전 양식: 종류 칸에 입원/외래, 세부 칸에 치료항목 하나.
    const room = () => {
      const picks = list(pick), g = picks.length || cfg.rxGroups.some(x => x.name === s(sub));
      return { group: g ? s(sub) : "", items: g ? picks : s(sub) ? [s(sub)] : [], etc: s(text) };
    };
    const rx = () => {
      const bid = /bid/i.test(s(kind)) && pt(type) !== "외래", t = bid ? "입원" as const : (!s(type) && pt(kind)) || pt(type);
      return { name: s(patient), type: t, days: t === "외래" ? cleanDays(value) : 0, bid, ...room() };
    };
    switch (s(item)) {
      case L.startFlag: {
        const st = start();
        if (s(value) === FLAGS.halfAm) st.halfAm = true;
        if (s(value) === FLAGS.halfPm) st.halfPm = true;
        if (s(value) === FLAGS.lunchOn) st.lunchOn = true;
        break;
      }
      case L.schedule: {
        const st = start(), all = s(value), memo = MEMO.exec(all)?.[1].trim(), marks = all.replace(MEMO, "");
        (st.slots[s(kind)] ??= []).push({ name: s(text), type: pt(type), tx: list(pick), ...(marks.includes(IN_OFF) ? { inOff: true as const } : {}), ...(marks.includes(MISSED) ? { missed: true as const } : {}), ...(memo ? { memo } : {}), ...equipIn(marks, cfg) });
        break;
      }
      case L.am830: end().am830 = s(value).toUpperCase() === "O" ? "O" : s(value).toUpperCase() === "X" ? "X" : ""; break;
      case L.missed: {
        const reason = list(pick)[0] ?? "";
        // 예전 양식은 내용 칸에 사유를 글로 적었다.
        const known = reason || (cfg.missedReasons.includes(s(text)) ? s(text) : s(text) ? OTHER : "");
        const bid = /bid/i.test(s(kind)) && pt(type) !== "외래"; // BID 는 입원만
        end().missed.push({ name: s(patient), type: bid ? "입원" : pt(type), bid, reason: known, etc: known === OTHER ? s(text) : "" });
        break;
      }
      case L.extra: end().extra.push(rx()); break;
      case L.d3: end().d3 = Number(value) || 0; break;
      case L.tetrax: end().tetrax = Number(value) || 0; break;
      case L.feedback: end().feedback.push({ name: s(patient), type: pt(type), kind: s(kind) === NO_KIND ? "" : s(kind) === "불만" ? "불만" : "칭찬", reason: s(text) }); break;
      case L.incident: {
        const picks = list(pick), etc = picks.find(x => /^기타\s*[:：]/.test(x));
        end().incidents.push({
          kind: s(kind) === NO_KIND ? "" : fixIncident(s(kind)) || INCIDENT_KINDS[0], type: pt(type), reported: /O/i.test(s(sub)), reason: s(text),
          items: picks.map(x => (x === etc ? OTHER : x)), etc: etc?.replace(/^기타\s*[:：]\s*/, "") ?? "",
        });
        break;
      }
      case L.saturday: end().saturday.push(rx()); break;
      case L.lunch: if (s(kind) === ON_DUTY) { end().lunchDuty = true; break; } end().lunch.push({ name: s(patient), staff: s(kind) === "교직원", type: pt(type), ...room() }); break;
      case L.consult: {
        const topics = list(pick);
        end().consults.push({ name: s(patient), type: pt(type), topics: topics.length || !s(text) ? topics : [OTHER], etc: s(text), always: /^(o|y|1|예|✓|v)/i.test(s(exp)) });
        break;
      }
      case L.activity: end().activities.push({ kind: s(kind) === "긍정" || s(kind) === "부정" ? s(kind) as "긍정" | "부정" : "", reason: s(text) }); break;
      case L.attendance: day.att = Number(value) || 0; break;
      default: {
        const it = custom.get(s(item));
        if (!it) { problems.push(`${i + 2}행: 항목 「${s(item)}」을 알 수 없어요`); break; }
        const e = end();
        if (it.type === "list") e.custom[it.id] = [...((e.custom[it.id] as string[]) ?? []), s(text)];
        else e.custom[it.id] = it.type === "number" ? Number(value) || 0 : s(value).toUpperCase();
      }
    }
  });
  const reports: ImportResult["reports"] = [], attendance: ImportResult["attendance"] = [];
  for (const d of days.values()) {
    if (d.start) reports.push({ date: d.date, memberId: d.memberId, kind: "start", data: d.start });
    if (d.end) reports.push({ date: d.date, memberId: d.memberId, kind: "end", data: d.end });
    if (d.att != null) attendance.push({ date: d.date, memberId: d.memberId, score: d.att });
  }
  return { reports, attendance, problems, days: days.size };
}

// --- 올리기 전 비교 ---------------------------------------------------------------------------
/** 글자 하나까지 같은 뜻이면 같은 값이 되게 맞춘다(빈 줄, 칸 순서, 예전 모양). */
function canon(kind: "start" | "end", data: unknown) {
  if (kind === "start") {
    const s = normalizeStart(data);
    const slots = Object.entries(s.slots).map(([t, l]) => [t, l.filter(p => p.name.trim()).map(p => [p.name.trim(), p.type, p.tx, !!p.inOff, !!p.missed, p.equip ?? "", p.memo?.trim() ?? ""])] as const).filter(([, l]) => l.length).sort(([a], [b]) => a.localeCompare(b));
    return JSON.stringify([slots.length || s.halfAm || s.halfPm || s.lunchOn ? s.interval : 0, s.halfAm, s.halfPm, s.lunchOn, slots]);
  }
  const e = normalizeEnd(data as Partial<EndReport>);
  const sort = (o: object) => Object.entries(o).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]);
  const rows = (l: object[]) => l.map(({ auto: _, ...x }: { auto?: true }) => sort(x));
  const custom = sort(e.custom).filter(([, v]) => v !== "" && v !== 0 && !(Array.isArray(v) && !v.length));
  return JSON.stringify([e.am830, Number(e.d3) || 0, Number(e.tetrax) || 0, rows(e.missed), rows(e.extra), rows(e.feedback), rows(e.incidents), rows(e.saturday), rows(e.lunch), lunchOnDuty(e), rows(e.consults), rows(e.activities.filter(x => x.kind || x.reason.trim())), custom]);
}

export type ImportDiff = Pick<ImportResult, "reports" | "attendance"> & { changes: { date: string; name: string; what: string; isNew: boolean }[]; same: number };

/** 파일 내용 가운데 지금 기록과 달라진 것만 고른다. now 는 파일에 있는 기간의 지금 기록. */
export function diffImport(r: ImportResult, now: RangeData): ImportDiff {
  const old = new Map(now.reports.map(x => [`${x.work_date}|${x.member_id}|${x.kind}`, x.data])), att = new Map(now.attendance.map(a => [`${a.work_date}|${a.member_id}`, a.score]));
  const names = new Map(now.members.map(m => [m.id, m.name])), changes: ImportDiff["changes"] = [];
  let same = 0;
  const note = (x: { date: string; memberId: number }, what: string, isNew: boolean) => { changes.push({ date: x.date, name: names.get(x.memberId) ?? "", what, isNew }); return true; };
  const reports = r.reports.filter(x => {
    const was = old.get(`${x.date}|${x.memberId}|${x.kind}`);
    if (was !== undefined && canon(x.kind, was) === canon(x.kind, x.data)) { same++; return false; }
    return note(x, x.kind === "start" ? "시작 전 보고" : "마감 보고", was === undefined);
  });
  const attendance = r.attendance.filter(x => {
    const was = att.get(`${x.date}|${x.memberId}`);
    if (was === x.score) { same++; return false; }
    return note(x, `근태 ${was ?? "없음"} → ${x.score}`, was === undefined);
  });
  changes.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  return { reports, attendance, changes, same };
}
