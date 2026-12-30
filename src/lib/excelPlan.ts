// 엑셀 올리기의 공통 모양: 파일을 읽어 「달라지는 것」을 먼저 보여 주고(Plan), 확인하면 저장한다.
import * as XLSX from "xlsx";
import { WEEKDAYS } from "../domain";

export type Line = { kind: "추가" | "수정" | "삭제"; text: string };
export type Plan = {
  /** 처음에는 체크를 빼 둔다. 같은 내용을 담은 다른 시트와 어긋날 때 쓴다 */ off?: boolean;
  /** 어느 메뉴에 반영되는가 */ title: string; lines: Line[]; note?: string;
  /** 읽지 못했거나 넣을 수 없는 줄 */ problems: string[]; /** 권한이 없어 건너뛰는 것 */ skipped: string[]; /** 지금과 같은 줄 수 */ same: number;
  /** 저장하고 알림 글을 돌려준다 */ save: () => Promise<string>;
};
/** 파일 하나를 여러 메뉴가 나눠 읽을 때는 한 번 읽은 책을 넘긴다. */
export type Source = File | XLSX.WorkBook;

/** 화면 시트의 그림까지 든 파일도 받는다. */
export async function readBook(src: Source, /** 칸의 표시 형식(%·날짜)까지 읽는다 */ formats = false): Promise<XLSX.WorkBook> {
  if (!(src instanceof Blob)) return src;
  if (src.size > 60_000_000) throw new Error("파일이 너무 커요. 60MB 까지만 올릴 수 있어요");
  try { return XLSX.read(await src.arrayBuffer(), { cellHTML: false, cellFormula: false, cellNF: formats }); } catch { throw new Error("엑셀 파일을 읽을 수 없어요. .xlsx 파일인지 확인해 주세요"); }
}
export const str = (v: unknown) => String(v ?? "").trim();
export type Row = { /** 엑셀의 줄 번호 */ no: number; raw: (head: string) => unknown; has: (head: string) => boolean; get: (head: string) => string };
const tight = (s: unknown) => str(s).replace(/\s/g, "");

/** 시트의 줄들. 칸은 첫 줄의 이름으로 찾으므로 순서가 바뀌거나 칸이 더 있어도 된다. 시트가 없으면 null */
export function readRows(wb: XLSX.WorkBook, sheet: string, must: string[]): Row[] | null {
  const ws = wb.Sheets[sheet];
  if (!ws) return null;
  const all = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true }), at = new Map((all[0] ?? []).map((h, i) => [tight(h), i] as const));
  const lost = must.filter(h => !at.has(tight(h)));
  if (lost.length) throw new Error(`「${sheet}」 시트의 첫 줄에 「${lost.join(", ")}」 칸이 없어요. 칸 이름을 그대로 두어 주세요`);
  return all.slice(1).flatMap((r, i) => {
    if (!r?.some(x => str(x))) return [];
    const raw = (h: string) => { const j = at.get(tight(h)); return j === undefined ? undefined : r[j]; };
    return [{ no: i + 2, raw, has: (h: string) => at.has(tight(h)), get: (h: string) => str(raw(h)) }];
  });
}
/** 엑셀이 시각을 숫자(하루의 몇 분의 몇)로 바꿔 둔 칸도 읽는다. */
export function cellTime(v: unknown) {
  if (typeof v === "number") { const m = Math.round((v % 1) * 1440); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }
  const m = str(v).match(/^(\d{1,2})[:：](\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
}
/** 표시 칸(O, 예, ✓)에 적었는가 */
export const marked = (v: string) => /^(o|y|v|1|예|✓|○)/i.test(v);
export const dayName = (d: string) => WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
export const realDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
/** from 의 달부터 to 의 달까지(YYYY-MM) */
export function monthsOf(from: string, to: string) {
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)); ; m === 12 ? (y++, m = 1) : m++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k > to.slice(0, 7) || out.length > 60) return out;
    out.push(k);
  }
}
/** 하나씩 저장한다. 중간에 막히면 어디까지 저장했는지 알린다. */
export async function each<T>(list: T[], fn: (x: T) => Promise<unknown>, say: (x: T) => string) {
  let done = 0;
  for (const x of list) {
    try { await fn(x); done++; }
    catch (e) { throw new Error(`${say(x)}: ${(e as Error).message}${done ? ` (앞의 ${done}건은 저장했어요. 파일을 다시 올리면 남은 것만 반영돼요)` : ""}`); }
  }
}
