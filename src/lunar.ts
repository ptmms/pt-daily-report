// 음력과 양력 바꾸기. 생일에 쓴다. 2019년부터 2050년까지 한국 음력 표이고, 계산 자료 두 곳의 결과가 날마다 같은 것을 확인했다.
import { addDays, datesBetween } from "./domain";

/** 해마다: 음력 1월 1일의 양력(MMDD), 달마다 30일이면 1·29일이면 0(윤달 포함), 윤달이 있으면 몇 월의 윤달인가 */
const YEARS: Record<number, string> = {
  2019: "0205 101010010101", 2020: "0125 1011010010101 4", 2021: "0212 011010101010", 2022: "0201 101011010101",
  2023: "0122 0101010110101 2", 2024: "0210 010010110110", 2025: "0129 1010010101110 6", 2026: "0217 101001010111",
  2027: "0207 010100100111", 2028: "0127 0110100100110 5", 2029: "0213 110110010011", 2030: "0203 010110101010",
  2031: "0123 1010101101010 3", 2032: "0211 100101101101", 2033: "0131 0100101011101 11", 2034: "0219 010010101110",
  2035: "0208 101001001101", 2036: "0128 1101001001101 6", 2037: "0215 110100100101", 2038: "0204 110101010010",
  2039: "0124 1101101010100 5", 2040: "0212 101101101010", 2041: "0201 100101101101", 2042: "0122 0100101011011 2",
  2043: "0210 010010011011", 2044: "0130 1010010010111 7", 2045: "0217 101001001011", 2046: "0206 101100100101",
  2047: "0126 1011010100101 5", 2048: "0214 011011010100", 2049: "0202 101011011010", 2050: "0123 1001010110110 3",
};
export const LUNAR_YEARS = Object.keys(YEARS).map(Number);
type MonthOf = { month: number; leap: boolean; start: string; days: number };
const cache = new Map<number, MonthOf[]>();
function monthsOf(year: number): MonthOf[] {
  const had = cache.get(year), raw = YEARS[year];
  if (had || !raw) return had ?? [];
  const [first, bits, leap] = raw.split(" "), out: MonthOf[] = [];
  let start = `${year}-${first.slice(0, 2)}-${first.slice(2)}`, month = 0;
  for (const b of bits) {
    const again = !!leap && month === Number(leap) && !out[out.length - 1].leap;
    if (!again) month++;
    const days = b === "1" ? 30 : 29;
    out.push({ month, leap: again, start, days });
    start = addDays(start, days);
  }
  cache.set(year, out);
  return out;
}
/** 음력 year 년 month 월 day 일의 양력. 윤달이 아닌 달로 셈하고, 그달에 30일이 없으면 29일로 한다. 표 밖이면 "". */
export function lunarToSolar(year: number, month: number, day: number): string {
  const m = monthsOf(year).find(x => x.month === month && !x.leap);
  return m ? addDays(m.start, Math.min(day, m.days) - 1) : "";
}
/** 양력 날짜의 음력. 표 밖이면 null. */
export function solarToLunar(date: string): { year: number; month: number; day: number; leap: boolean } | null {
  const y = Number(date.slice(0, 4));
  for (const year of [y, y - 1]) for (const m of monthsOf(year)) if (date >= m.start && date < addDays(m.start, m.days)) return { year, month: m.month, day: datesBetween(m.start, date).length, leap: m.leap };
  return null;
}

// --- 생일 ---
export type BirthDate = { cal: "solar" | "lunar"; month: number; day: number; yearly: boolean; /** 매년적용을 끈 생일은 이 해에만 보인다(음력이면 음력 해) */ year: number; /** 나만보기 */ hidden: boolean };
export type Birthday = Omit<BirthDate, "yearly" | "hidden"> & { id: number; member_id: number; name: string; /** 넣은 사람 */ by: string; yearly: number; hidden: number };
export const monthDays = (cal: BirthDate["cal"], month: number) => (cal === "lunar" ? 30 : [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0);
/** year 년의 생일이 양력으로 며칠인가. 2월 29일은 윤년이 아니면 28일로 본다. */
export function birthdayIn(b: Pick<BirthDate, "cal" | "month" | "day">, year: number): string {
  if (b.cal === "lunar") return lunarToSolar(year, b.month, b.day);
  const two = (n: number) => String(n).padStart(2, "0"), leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return `${year}-${two(b.month)}-${two(b.month === 2 && b.day === 29 && !leap ? 28 : b.day)}`;
}
/** from ~ to 사이에 드는 생일들(양력) */
export function birthdaysIn(b: Birthday, from: string, to: string): string[] {
  const a = Number(from.slice(0, 4)) - 1, z = Number(to.slice(0, 4)), years = b.yearly ? Array.from({ length: z - a + 1 }, (_, i) => a + i) : [b.year];
  return years.map(y => birthdayIn(b, y)).filter(d => d && d >= from && d <= to);
}
export const birthText = (b: Pick<BirthDate, "cal" | "month" | "day">) => `${b.cal === "lunar" ? "음력" : "양력"} ${b.month}월 ${b.day}일`;
