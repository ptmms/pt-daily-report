// 오늘할일의 반복 규칙. 화면과 서버가 같이 쓴다.
import { WEEKDAYS, addDays, periodRange } from "./domain";

export type TodoRepeat = "" | "day" | "span" | "week" | "month" | "monthw";
/** state: 보고 있는 날에 했으면 done */
export type Todo = { id: number; text: string; day: string; repeat: TodoRepeat; rule: number; state: "done" | null };
export const NTH = ["첫째", "둘째", "셋째", "넷째", "마지막"];

const dowOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** 그날에 맞는 규칙 값(「현재일」로 반복할 때) */
export const ruleOf = (repeat: TodoRepeat, d: string) => repeat === "week" ? dowOf(d) : repeat === "month" ? Number(d.slice(8)) : repeat === "monthw" ? Math.ceil(Number(d.slice(8)) / 7) * 10 + dowOf(d) : 0;
/** 기간(span)의 끝 날은 rule 에 20260131 처럼 적는다. */
export const spanRule = (end: string) => Number(end.replaceAll("-", ""));
export const spanEnd = (rule: number) => String(rule).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
export const SPAN_MAX = 366;
export function validRule(repeat: TodoRepeat, rule: number) {
  if (!Number.isInteger(rule)) return false;
  if (repeat === "day") return rule === 0;
  if (repeat === "span") return rule >= 20000101 && rule <= 20991231 && !Number.isNaN(Date.parse(`${spanEnd(rule)}T00:00:00Z`));
  if (repeat === "week") return rule >= 0 && rule <= 6;
  if (repeat === "month") return rule >= 1 && rule <= 31;
  return repeat === "monthw" ? rule >= 10 && rule <= 56 && rule % 10 <= 6 : true;
}
/** 이 일이 그날 할 일인가. 31일처럼 없는 날은 그달 마지막 날로 본다. */
export function todoOn(t: Pick<Todo, "day" | "repeat" | "rule">, d: string) {
  if (!t.repeat) return t.day === d;
  if (d < t.day) return false;
  if (t.repeat === "day") return true;
  if (t.repeat === "span") return spanRule(d) <= t.rule;
  if (t.repeat === "week") return dowOf(d) === t.rule;
  if (t.repeat === "month") return Number(d.slice(8)) === Math.min(t.rule, Number(periodRange("month", d, "", "")[1].slice(8)));
  const nth = Math.floor(t.rule / 10);
  return dowOf(d) === t.rule % 10 && (nth === 5 ? addDays(d, 7).slice(0, 7) !== d.slice(0, 7) : Math.ceil(Number(d.slice(8)) / 7) === nth);
}
const short = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
export const repeatText = (t: Pick<Todo, "repeat" | "rule"> & { day?: string }) => t.repeat === "span" ? `${t.day ? `${short(t.day)} ` : ""}~ ${short(spanEnd(t.rule))}` : t.repeat === "day" ? "매일" : t.repeat === "week" ? `매주 ${WEEKDAYS[t.rule]}요일` : t.repeat === "month" ? `매월 ${t.rule}일` : t.repeat === "monthw" ? `매월 ${NTH[Math.floor(t.rule / 10) - 1]} ${WEEKDAYS[t.rule % 10]}요일` : "";
