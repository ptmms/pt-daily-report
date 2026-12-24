// 대한민국 공휴일. 우주항공청 월력요항과 「관공서의 공휴일에 관한 규정」의 대체공휴일 규칙을 따른다(2023년부터 2050년까지).
// 임시공휴일과 선거일은 미리 계산할 수 없어 EXTRA 에 해마다 더한다.

/** 해마다 설날, 부처님오신날, 추석의 양력 날짜(MMDD). 음력 계산 라이브러리 두 곳의 결과가 같은 것을 확인했다. */
const LUNAR: Record<string, string> = {
  2023: "0122 0527 0929", 2024: "0210 0515 0917", 2025: "0129 0505 1006", 2026: "0217 0524 0925",
  2027: "0207 0513 0915", 2028: "0127 0502 1003", 2029: "0213 0520 0922", 2030: "0203 0509 0912",
  2031: "0123 0528 1001", 2032: "0211 0516 0919", 2033: "0131 0506 0908", 2034: "0219 0525 0927",
  2035: "0208 0515 0916", 2036: "0128 0503 1004", 2037: "0215 0522 0924", 2038: "0204 0511 0913",
  2039: "0124 0430 1002", 2040: "0212 0518 0921", 2041: "0201 0507 0910", 2042: "0122 0526 0928",
  2043: "0210 0516 0917", 2044: "0130 0505 1005", 2045: "0217 0524 0925", 2046: "0206 0513 0915",
  2047: "0126 0502 1004", 2048: "0214 0520 0922", 2049: "0202 0509 0911", 2050: "0123 0528 0930",
};
const EXTRA: Record<string, string> = {
  "2023-10-02": "임시공휴일", "2024-04-10": "국회의원선거", "2024-10-01": "임시공휴일", "2025-01-27": "임시공휴일", "2025-06-03": "대통령선거", "2026-06-03": "지방선거",
};
/** [월일, 이름, 토·일요일과 겹치면 대체공휴일이 있는지, 공휴일이 된 해] */
const FIXED: [string, string, boolean, number][] = [
  ["01-01", "신정", false, 0], ["03-01", "삼일절", true, 0], ["05-01", "노동절", true, 2026], ["05-05", "어린이날", true, 0], ["06-06", "현충일", false, 0],
  ["07-17", "제헌절", true, 2026], ["08-15", "광복절", true, 0], ["10-03", "개천절", true, 0], ["10-09", "한글날", true, 0], ["12-25", "성탄절", true, 0],
];
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

function build(year: string): Map<string, string> {
  const out = new Map<string, string>(), lunar = LUNAR[year];
  if (!lunar) return out;
  const [seol, buddha, chuseok] = lunar.split(" ").map(x => `${year}-${x.slice(0, 2)}-${x.slice(2)}`);
  const days: { d: string; name: string; sub: "" | "sun" | "weekend"; of: string }[] = [
    ...FIXED.filter(f => Number(year) >= f[3]).map(([md, name, sub]) => ({ d: `${year}-${md}`, name, sub: sub ? "weekend" as const : "" as const, of: name })),
    { d: buddha, name: "부처님오신날", sub: "weekend", of: "부처님오신날" },
    // 설날·추석 연휴는 일요일과 겹칠 때만 대체공휴일이 있다.
    ...([[seol, "설날"], [chuseok, "추석"]] as const).flatMap(([d, n]) => [-1, 0, 1].map(i => ({ d: shift(d, i), name: i ? `${n} 연휴` : n, sub: "sun" as const, of: n }))),
  ];
  days.sort((a, b) => a.d.localeCompare(b.d));
  const substitutes: { from: string; of: string }[] = [], done = new Set<string>();
  for (const x of days) {
    const clash = out.has(x.d), w = dow(x.d);
    out.set(x.d, clash ? `${out.get(x.d)}·${x.name}` : x.name);
    if (x.sub && !done.has(x.of) && (clash || w === 0 || (x.sub === "weekend" && w === 6))) { done.add(x.of); substitutes.push({ from: x.d, of: x.of }); }
  }
  for (const s of substitutes) {
    let d = shift(s.from, 1);
    while (out.has(d) || dow(d) === 0 || dow(d) === 6) d = shift(d, 1);
    out.set(d, `대체공휴일(${s.of})`);
  }
  for (const [d, name] of Object.entries(EXTRA)) if (d.startsWith(year)) out.set(d, name);
  return out;
}
const cache = new Map<string, Map<string, string>>();
/** 그날의 공휴일 이름. 아니면 undefined. */
export function holidayOf(date: string): string | undefined {
  const y = date.slice(0, 4);
  if (!cache.has(y)) cache.set(y, build(y));
  return cache.get(y)!.get(date);
}
