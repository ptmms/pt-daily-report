// 내 이력 엑셀(.xlsx). 내려받기만 있다.
import { type Config, type EndReport, HALF_LABEL, ITEM_KEYS, type StartReport, boardKey, itemLabel, timeKo } from "../domain";
import { type Cell, DETAIL_HEAD, DETAIL_WIDTHS, addSheet, detailRows, download, newBook } from "./excel";
import { dayName } from "./excelPlan";
import type { HistoryDay } from "./history";
import type { Sheet } from "./xl/book";

/** screen: 화면을 옮긴 시트. 뒤에 모든 항목의 표와 보고 내용을 한 줄씩 잇는다. */
export function historySheets(days: HistoryDay[], name: string, today: string, cfg: Config, screen?: Sheet[]): Sheet[] {
  const wb = screen ? [...screen] : newBook(), keys: [string, string][] = [...ITEM_KEYS.map((k): [string, string] => [k, itemLabel(cfg, k)]), ...cfg.items.map((i): [string, string] => [`custom:${i.id}`, i.label]), ...cfg.boardItems.map((i): [string, string] => [boardKey(i.id), i.label])];
  const cell = (d: HistoryDay, k: "start" | "end") => {
    const r = k === "start" ? d.s : d.e, part = k === "start" ? "am" : "pm", rest = d.day.leave ? "휴가" : d.half === part || (k === "start" ? d.day.start?.halfAm : d.day.start?.halfPm) ? HALF_LABEL[part] : "";
    return [rest, r ? `${timeKo(r.updated_at)}${!d.day.leave && d.day.expected?.[k] && d.day.late?.[k] ? " 늦음" : ""}` : !rest && d.date <= today && d.day.expected?.[k] ? "안 냄" : ""].filter(Boolean).join(" ");
  };
  const old = [...days].reverse();
  addSheet(wb, "내 이력", [["날짜", "요일", "시작 전 보고", "마감 보고", ...keys.map(k => k[1]), "환산 수가(원)", "점수", "고친 사람"],
    ...old.map(d => [d.date, dayName(d.date), cell(d, "start"), cell(d, "end"), ...keys.map(([k]) => d.m[k] ?? 0), d.fee, Math.round(d.score * 10) / 10, d.e?.edited_by ?? ""] as Cell[]),
    ...(old.length ? [["합계", "", "", "", ...keys.map(([k]) => old.reduce((n, d) => n + (d.m[k] ?? 0), 0)), old.reduce((n, d) => n + d.fee, 0), Math.round(old.reduce((n, d) => n + d.score, 0) * 10) / 10, ""] as Cell[]] : [])],
  [13, 7, 18, 18, ...keys.map(() => 11), 15, 10, 14]);
  // 이름이 「상세내역」이면 올릴 때 읽히므로 다르게 부른다.
  addSheet(wb, "내 이력 상세", [DETAIL_HEAD, ...old.flatMap(d => detailRows(d.date, name, d.day.start as StartReport | undefined, d.day.end as EndReport | undefined, d.day.attendance ?? undefined, cfg))], DETAIL_WIDTHS);
  return wb;
}
export const downloadHistory = (days: HistoryDay[], name: string, today: string, cfg: Config, from: string, to: string, screen?: Sheet[]) => download(historySheets(days, name, today, cfg, screen), `내이력_${name}_${from}_${to}.xlsx`);
