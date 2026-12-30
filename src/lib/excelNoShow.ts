// 부도율관리 엑셀(.xlsx). 「부도환자」는 환자마다 한 줄(전화번호·주시 설정을 읽는다), 「부도기록」은 부도 한 건마다 한 줄(보고에 없는 것을 더한다).
import * as XLSX from "xlsx";
import { addDays, nameKey, todayKst } from "../domain";
import { type Booked, type Limit, type NoShow, type WatchCount, type NoShowPatient, type NoShowRow, WATCH_LABEL, type Watch, kindsText, mobile, phoneText } from "../noshow";
import { addSheet, cellDate, download, newBook } from "./excel";
import { type Plan, type Source, readBook, str } from "./excelPlan";
import { api } from "./api";
import type { Sheet } from "./xl/book";

const PATIENTS = "부도환자", RECORDS = "부도기록";
export type NoShowData = { list: NoShow[]; booked: Booked; patients: NoShowPatient[]; limit: Limit; /** 주시환자 기준의 기간과 그동안의 셈(환자 이름 → 횟수·비율) */ watch: { from: string; to: string; by: Record<string, WatchCount> }; canLimit: boolean; smsReady: boolean; /** 등록해 둔 알림톡 템플릿. 없으면 null */ kakao: string | null };

const P_HEAD = ["환자 이름", "입원/외래", "부도횟수", "스케줄 횟수", "부도율(%)", "치료실", "담당치료사", "부도사유", "주시환자", "주시 설정", "전화번호", "마지막 부도"], P_WIDTH = [14, 16, 10, 12, 10, 16, 18, 34, 10, 12, 16, 13];
const R_HEAD = ["날짜", "환자 이름", "외래/입원", "횟수", "치료실", "담당치료사", "부도사유"], R_WIDTH = [13, 14, 10, 8, 14, 14, 24];
/** screen: 보고 있는 화면을 옮긴 시트. 맨 앞에 두고, 올릴 때는 읽지 않는다. */
export function noShowSheets(rows: NoShowRow[], screen?: Sheet): Sheet[] {
  const wb = screen ? [screen] : newBook();
  addSheet(wb, PATIENTS, [P_HEAD, ...rows.map(r => [r.name, kindsText(r), r.count, r.booked, Math.round(r.rate * 10) / 10, r.parts.join(", "), r.staff.join(", "), r.reasons.map(([k, n]) => `${k} ${n}`).join(", "), r.watch ? "O" : "", WATCH_LABEL[r.mode], r.phone && phoneText(r.phone), r.last])], P_WIDTH);
  addSheet(wb, RECORDS, [R_HEAD, ...rows.flatMap(r => r.items).sort((a, b) => a.date.localeCompare(b.date)).map(x => [x.date, x.name, x.type, x.times, x.part, x.staff, x.reason])], R_WIDTH);
  return wb;
}
export const downloadNoShow = (rows: NoShowRow[], from: string, to: string, screen?: Sheet) => download(noShowSheets(rows, screen), `부도율관리_${from}_${to}.xlsx`);
export const noShowBlank = (): Sheet[] => {
  const wb = newBook();
  addSheet(wb, PATIENTS, [P_HEAD], P_WIDTH); addSheet(wb, RECORDS, [R_HEAD], R_WIDTH);
  addSheet(wb, "작성법", [
    ["시트", "칸", "적는 법"], [RECORDS, "날짜, 환자 이름", "꼭 적어요. 날짜는 2026-12-24 처럼 오늘까지만 돼요"], [RECORDS, "외래/입원", "외래, 입원 또는 빈 칸"], [RECORDS, "횟수", "비우면 1회. BID 는 2"], [RECORDS, "치료실, 담당치료사, 부도사유", "비워도 돼요"],
    [PATIENTS, "환자 이름", "전화번호나 주시 설정을 적을 환자"], [PATIENTS, "전화번호", "010-1234-5678 처럼 휴대전화 번호"], [PATIENTS, "주시 설정", `${Object.values(WATCH_LABEL).join(", ")} 가운데 하나. 비우면 그대로 둬요`], [PATIENTS, "나머지 칸", "저절로 셈하는 칸이라 읽지 않아요"], [],
    ["주의", "이미 있는 부도기록은 넘기고 새 기록만 더해요. 지워지는 것은 없어요."],
  ], [14, 30, 70]);
  return wb;
};

export type NoShowRecord = Omit<NoShow, "id" | "listed">;
export type NoShowPlan = { patients: NoShowPatient[]; records: NoShowRecord[]; same: number; problems: string[] };

/** 파일에서 지금과 달라지는 것만 고른다. 저장은 하지 않는다. load 는 그 기간에 이미 있는 부도를 읽는다. */
export async function planNoShow(src: Source, load: (from: string, to: string) => Promise<NoShowData>): Promise<NoShowPlan | null> {
  const wb = await readBook(src), problems: string[] = [];
  const read = (name: string) => {
    const ws = wb.Sheets[name];
    if (!ws) return null;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true }), head = (rows[0] ?? []).map(x => str(x).replace(/\s/g, ""));
    const col = (...l: string[]) => { const i = head.findIndex(h => l.some(x => h.startsWith(x))); return (r: unknown[]) => (i < 0 ? undefined : r?.[i]); };
    return { rows: rows.slice(1), col, has: (x: string) => head.some(h => h.startsWith(x)) };
  };
  const p = read(PATIENTS), r = read(RECORDS);
  if (!p && !r) return null;

  const records: NoShowRecord[] = [];
  if (r) {
    if (!r.has("날짜") || !(r.has("환자이름") || r.has("이름"))) throw new Error(`「${RECORDS}」 시트의 첫 줄에 「날짜」와 「환자 이름」 칸이 있어야 해요`);
    const at = { date: r.col("날짜"), name: r.col("환자이름", "이름"), type: r.col("외래"), times: r.col("횟수"), part: r.col("치료실"), staff: r.col("담당"), reason: r.col("부도사유", "사유") };
    r.rows.forEach((x, i) => {
      const name = str(at.name(x)).slice(0, 60), raw = at.date(x), no = `${RECORDS} ${i + 2}행`;
      if (!name && !str(raw)) return;
      const date = cellDate(raw), type = str(at.type(x)), times = Math.floor(Number(at.times(x) ?? 1)) || 1;
      if (!name) { problems.push(`${no}: 환자 이름이 비어 있어요`); return; }
      if (!date || date < "2000-01-01" || date > todayKst()) { problems.push(`${no}: 날짜 「${str(raw)}」를 쓸 수 없어요`); return; }
      records.push({ date, name, type: type === "외래" || type === "입원" ? type : "", times: Math.min(9, Math.max(1, times)), part: str(at.part(x)).slice(0, 20), staff: str(at.staff(x)).slice(0, 20), reason: str(at.reason(x)).slice(0, 100) });
    });
  }
  const dates = records.map(x => x.date).sort(), from = dates[0] ?? todayKst(), to = dates.at(-1) ?? from;
  if (to > addDays(from, 800)) throw new Error("부도기록은 한 번에 2년치까지만 올릴 수 있어요");
  const now = await load(from, to), keyOf = (x: NoShowRecord) => `${x.date}|${nameKey(x.name)}|${nameKey(x.staff)}`;
  // 이미 있는 부도(보고에서 온 것과 전에 올린 것)와 같은 줄은 넘긴다. 같은 날 같은 환자가 두 줄이면 줄 수만큼 견준다.
  const left = new Map<string, number>();
  for (const x of now.list) left.set(keyOf(x), (left.get(keyOf(x)) ?? 0) + 1);
  let same = 0;
  const fresh = records.filter(x => { const k = keyOf(x), n = left.get(k) ?? 0; if (!n) return true; left.set(k, n - 1); same++; return false; });

  const saved = new Map(now.patients.map(x => [nameKey(x.name), x])), patients = new Map<string, NoShowPatient>();
  if (p) {
    const at = { name: p.col("환자이름", "이름"), phone: p.col("전화번호"), watch: p.col("주시설정") };
    p.rows.forEach((x, i) => {
      const name = str(at.name(x)).slice(0, 60), raw = str(at.phone(x)), word = str(at.watch(x)), no = `${PATIENTS} ${i + 2}행`;
      if (!name) return;
      const was = saved.get(nameKey(name)), phone = raw ? mobile(raw) : "";
      if (raw && !phone) problems.push(`${no}: 「${name}」의 전화번호 「${raw}」를 읽을 수 없어요`);
      const watch = word ? (Object.keys(WATCH_LABEL) as Watch[]).find(k => WATCH_LABEL[k] === word) : undefined;
      if (word && watch === undefined) problems.push(`${no}: 「${name}」의 주시 설정은 ${Object.values(WATCH_LABEL).join(", ")} 가운데 하나로 적어 주세요`);
      // 빈 칸은 지금 값을 그대로 둔다.
      const to = { name, phone: phone || was?.phone || "", watch: watch ?? was?.watch ?? "" };
      if (to.phone !== (was?.phone ?? "") || to.watch !== (was?.watch ?? "")) patients.set(nameKey(name), to);
    });
  }
  return { patients: [...patients.values()], records: fresh, same, problems };
}

/** 부도율관리와 엑셀 메뉴가 같이 쓰는 올리기 */
export async function noShowPlan(src: Source): Promise<Plan | null> {
  const p = await planNoShow(src, (a, b) => api<NoShowData>(`/api/noshow?from=${a}&to=${b}`));
  return p && {
    title: "부도율관리", problems: p.problems, skipped: [], same: p.same, note: "이미 있는 부도기록은 넘기고 새 기록만 더해요. 환자 정보의 빈 칸은 그대로 둬요.",
    lines: [...p.records.map(x => ({ kind: "추가" as const, text: `부도기록 ${x.date} ${x.name}${x.reason && ` (${x.reason})`}` })), ...p.patients.map(x => ({ kind: "수정" as const, text: `환자 ${x.name} ${[x.phone && phoneText(x.phone), x.watch && WATCH_LABEL[x.watch]].filter(Boolean).join(", ")}` }))],
    save: async () => { await api("/api/noshow/import", { method: "POST", json: { patients: p.patients, records: p.records } }); return `환자 ${p.patients.length}명, 부도기록 ${p.records.length}건을 저장했어요`; },
  };
}
