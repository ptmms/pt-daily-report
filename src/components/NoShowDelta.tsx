import { num } from "../domain";

export type NoShowStat = { label: string; unit: string; now: number; was: number };
/** 부도는 줄어드는 것이 좋다. */
export function NoShowDelta({ s, strong }: { s: NoShowStat; strong?: boolean }) {
  const d = s.now - s.was, pct = s.unit === "%" ? `${num(Math.abs(d))}%p` : s.was ? `${num(Math.abs(d / s.was) * 100)}%` : "";
  return <span className={`${d ? (d < 0 ? "text-[#1F7A45]" : "text-[#B3261E]") : "text-[#8A9BA6]"} ${strong ? "font-semibold" : ""}`}>{!d ? "변화 없음" : s.was || s.unit === "%" ? `${d > 0 ? "▲" : "▼"} ${pct}` : "새로 생김"}</span>;
}
