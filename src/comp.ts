// 대체휴가의 시간 셈. 저장은 분으로 한다.
export type CompKind = "earn" | "use";
export const COMP_LABEL: Record<CompKind, string> = { earn: "발생", use: "소요" };
export type CompRow = { id: number; member_id: number; name: string; part: string; day: string; kind: CompKind; minutes: number; reason: string };
export type CompSum = { earn: number; use: number };
export type CompData = { entries: CompRow[]; /** 처음부터 지금까지 넣은 모든 기록의 합계. 볼 수 있는 사람 것만 온다 */ sums: Record<string, CompSum>; canEdit: boolean };
/** 한 번에 넣을 수 있는 가장 긴 시간(분) */
export const COMP_MAX = 999 * 60;
/** 「3시간 30분」「−1시간」 */
export function hoursText(min: number) {
  const n = Math.abs(min), h = Math.floor(n / 60), m = n % 60;
  return `${min < 0 ? "−" : ""}${h || !m ? `${h}시간` : ""}${h && m ? " " : ""}${m ? `${m}분` : ""}`;
}
export const leftOf = (s: CompSum | undefined) => (s ? s.earn - s.use : 0);
