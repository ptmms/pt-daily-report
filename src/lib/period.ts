import { type Period, addDays, datesBetween, shiftSpan, shiftYear, spanOf } from "../domain";

/** 비교할 기간. lastYear 면 작년 같은 기간(일별은 같은 날짜, 주별은 같은 요일끼리 맞도록 52주 전), 아니면 바로 앞의 같은 길이. */
export function prevRange(period: Period, from: string, to: string, lastYear = false): [string, string] {
  if (lastYear) return period === "week" ? [addDays(from, -364), addDays(to, -364)] : period === "month" || period === "quarter" || period === "year" ? spanOf(period, shiftYear(from, -1)) : [shiftYear(from, -1), shiftYear(to, -1)];
  if (period !== "custom") return spanOf(period, shiftSpan(period, from, -1));
  const len = datesBetween(from, to).length;
  return [addDays(from, -len), addDays(from, -1)];
}
