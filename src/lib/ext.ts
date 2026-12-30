// 통계의 「외부데이터」: 엑셀 표에서 이름(가로행)과 항목(세로열)을 찾아 숫자만 남기고, 두 방향으로 분석한다. 화면·총평·서버가 같이 쓴다(xlsx 는 여기서 부르지 않는다).
import { josa } from "./analysis";

/** 가로행이 이름, 세로열이 항목인 숫자 표. pct 는 그 열이 % 인가 */
export type Table = { head: string; cols: string[]; pct: boolean[]; rows: { label: string; v: (number | null)[] }[]; /** 같은 항목을 모은 표(모아 보기): 모든 칸의 잣대가 같다. avg 는 더하지 않고 평균을 낼 항목인가 */ one?: { avg: boolean } };
export type ExtItem = { id: number; name: string; table: Table; applied: 0 | 1 | null; created_by: string; created_at: string };
export const EXT_MAX = { items: 40, rows: 500, cols: 60, label: 60 };

/* ── 읽기 ── */
/** 엑셀의 한 칸. n 은 숫자로 읽히는 값, t 는 보이는 글 */
export type XCell = { t: string; n: number | null; pct?: boolean } | null;
export type Grid = { cells: XCell[][]; /** 옆으로 합친 칸이 있는 줄 */ wide: boolean[] };

const UNIT = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?\s*(%|명|건|회|점|원|일|시간|분|개|위|세|년차)?$/;
/** 「1,234명」「85%」「(3)」처럼 적힌 숫자 */
export function numOf(s: string): { n: number; pct: boolean } | null {
  const neg = /^\(.*\)$/.test(s) || s.startsWith("△") || s.startsWith("▲"), m = UNIT.exec(s.replace(/^\((.*)\)$/, "$1").replace(/^[△▲]\s*/, "").trim());
  if (!m || (!m[2] && !m[3])) return null;
  const n = Number(`${m[2]?.replace(/,/g, "") ?? "0"}${m[3] ?? ""}`) * (m[1] === "-" || neg ? -1 : 1);
  return Number.isFinite(n) ? { n, pct: m[4] === "%" } : null;
}
const flat = (s: string) => s.replace(/\s+/g, "");
const isYear = (n: number) => Number.isInteger(n) && ((n >= 1990 && n <= 2100) || (n >= 1 && n <= 31));
const NUMBERING = /^(no\.?|번호|순번|연번|순위|사번|직번|id|코드|전화번호|연락처|휴대폰|생년월일|주민번호|등록번호|차트번호)$/i;
const NAME_HEAD = /^(이름|성명|성함|직원명?|직원이름|치료사|담당자?|담당치료사|팀원|name)$/i;

/** 항목 이름이 적힌 줄을 찾는다. 위의 제목 글(한 칸짜리)은 지나친다. */
export function findHead(g: Grid): number {
  const last = Math.min(g.cells.length - 1, 30);
  for (let r = 0; r <= last; r++) {
    const has = g.cells[r].filter(x => x?.t), kinds = new Set(has.map(x => x!.t));
    if (kinds.size < 2 || !g.cells.slice(r + 1, r + 6).some(l => l.some(x => x?.n != null))) continue;
    const nums = has.filter(x => x!.n != null);
    // 숫자가 더 많은 줄은 이름 줄이 아니라 자료 줄이다. 연도·월만 적힌 줄은 이름 줄로 본다.
    if (nums.length * 2 > has.length && !nums.every(x => isYear(x!.n!))) return -1;
    return r;
  }
  return -1;
}
/** 이름 칸을 찾는다. people 은 팀원 이름(그 이름이 있는 칸을 먼저 고른다). */
export function findLabel(g: Grid, head: number, people: string[]): number {
  const w = Math.max(0, ...g.cells.map(l => l.length)), body = g.cells.slice(head + 1), known = people.map(flat);
  let best = 0, score = -1;
  for (let c = 0; c < Math.min(w, 12); c++) {
    const v = body.map(l => l[c]).filter(x => x?.t), text = v.filter(x => x!.n == null), h = flat(head >= 0 ? g.cells[head][c]?.t ?? "" : "");
    if (!v.length || NUMBERING.test(h)) continue;
    const named = text.filter(x => known.some(k => flat(x!.t).includes(k))).length, kinds = new Set(text.map(x => x!.t)).size;
    const s = (NAME_HEAD.test(h) ? 40 : 0) + (named / v.length) * 60 + (text.length / v.length) * 20 + (kinds / v.length) * 8 - c;
    if (text.length * 2 >= v.length && s > score) { score = s; best = c; }
  }
  if (score < 0) for (let c = 0; c < Math.min(w, 12); c++) if (!NUMBERING.test(flat(head >= 0 ? g.cells[head][c]?.t ?? "" : ""))) return c;
  return best;
}
/** 고른 이름 줄(-1 은 없음)과 이름 칸으로 숫자 표를 만든다. 숫자가 없으면 null */
export function toTable(g: Grid, head: number, label: number): Table | null {
  const w = Math.max(0, ...g.cells.map(l => l.length)), names: string[] = [];
  let start = head + 1;
  // 두세 줄짜리 이름(위 줄이 옆으로 합쳐짐): 숫자가 없는 다음 줄까지 이어 붙인다.
  while (head >= 0 && start < g.cells.length - 1 && start - head < 3 && g.wide[start - 1] && !g.cells[start].some(x => x?.n != null && !isYear(x.n)) && g.cells[start].filter(x => x?.t).length > 1) start++;
  for (let c = 0; c < w; c++) names.push(head < 0 ? "" : [...new Set(g.cells.slice(head, start).map(l => l[c]?.t ?? "").filter(Boolean))].join(" "));
  const body = g.cells.slice(start).filter(l => l[label]?.t && l.some((x, c) => c !== label && x?.n != null));
  const pick: number[] = [];
  for (let c = 0; c < w; c++) {
    if (c === label || NUMBERING.test(flat(names[c]))) continue;
    const v = body.map(l => l[c]).filter(x => x?.t && x.t !== "-");
    if (v.length && v.filter(x => x!.n != null).length * 2 >= v.length) pick.push(c);
  }
  const cols = pick.slice(0, EXT_MAX.cols), rows = body.slice(0, EXT_MAX.rows);
  if (!cols.length || !rows.length) return null;
  // 같은 이름이 여러 번이면 글로 된 다른 칸(월, 구분)을 붙여 가른다.
  const label2 = new Map<string, number>(), base = rows.map(l => l[label]!.t.slice(0, EXT_MAX.label));
  const twice = new Set(base).size < base.length;
  const side = twice ? names.findIndex((_, c) => c !== label && !cols.includes(c) && !NUMBERING.test(flat(names[c])) && new Set(rows.map((l, i) => `${base[i]}|${l[c]?.t ?? ""}`)).size === rows.length) : -1;
  const unique = (s: string, seen: Map<string, number>) => { const n = (seen.get(s) ?? 0) + 1; seen.set(s, n); return n > 1 ? `${s} (${n})` : s; };
  const seen = new Map<string, number>();
  return {
    head: (names[label] || "이름").slice(0, EXT_MAX.label),
    cols: cols.map((c, i) => unique((names[c] || `${i + 1}번째 열`).slice(0, EXT_MAX.label), seen)),
    pct: cols.map(c => rows.some(l => l[c]?.pct)),
    rows: rows.map((l, i) => ({ label: unique(side >= 0 ? `${base[i]} ${l[side]?.t ?? ""}`.trim().slice(0, EXT_MAX.label) : base[i], label2), v: cols.map(c => l[c]?.n ?? null) })),
  };
}
/** 받은 표가 정해진 모양인지 확인하고 넘치는 것을 자른다(서버). */
export function cleanTable(x: unknown): Table | null {
  const t = x as Partial<Table> | null, text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, EXT_MAX.label + 6) : "");
  if (!t || !Array.isArray(t.cols) || !Array.isArray(t.rows) || !t.cols.length || !t.rows.length || t.cols.length > EXT_MAX.cols || t.rows.length > EXT_MAX.rows) return null;
  const cols = t.cols.map(text), pct = cols.map((_, i) => Array.isArray(t.pct) && t.pct[i] === true);
  const rows = t.rows.map(r => ({ label: text(r?.label), v: cols.map((_, i) => { const n = Array.isArray(r?.v) ? r.v[i] : null; return typeof n === "number" && Number.isFinite(n) ? n : null; }) }));
  return cols.every(Boolean) && rows.every(r => r.label) && rows.some(r => r.v.some(n => n !== null)) ? { head: text(t.head) || "이름", cols, pct, rows } : null;
}

/* ── 셈 ── */
/** 가로행과 세로열을 바꾼 표 */
export const flip = (t: Table): Table => ({ ...(t.one && { one: t.one }), head: "항목", cols: t.rows.map(r => r.label), pct: t.rows.map(() => t.pct.every(Boolean)), rows: t.cols.map((c, i) => ({ label: c, v: t.rows.map(r => r.v[i]) })) });
/** 「이름」 뒤의 조사: 「친절」이, 「만족도」가 (앞의 「 는 부르는 쪽에서 적는다) */
export const josa2 = (w: string, a: string, b: string) => `${w}」${josa(w, a, b).slice(w.length)}`;
const TOTAL = /^(합계|총계|총합|소계|전체|계|평균|전체평균|total|sum|average|avg)$/i;
export const isTotal = (s: string) => TOTAL.test(flat(s).replace(/[()[\]:]/g, ""));
/** 표에 이미 있는 합계·평균 줄과 칸은 두 번 세지 않게 뺀다. */
export function bare(t: Table): Table {
  const on = t.cols.map((c, i) => (isTotal(c) ? -1 : i)).filter(i => i >= 0), rows = t.rows.filter(r => !isTotal(r.label));
  if (!on.length || !rows.length || (on.length === t.cols.length && rows.length === t.rows.length)) return t;
  return { ...t, cols: on.map(i => t.cols[i]), pct: on.map(i => t.pct[i]), rows: rows.map(r => ({ label: r.label, v: on.map(i => r.v[i]) })) };
}
const TIME = /(\d+\s*(월|분기|주차?|일|년도?|차)$)|^\d{4}$|^\d{4}[-./]\s?\d{1,2}([-./]\s?\d{1,2})?\.?$|^'?\d{2}[-./]\d{1,2}$|^(상|하)반기$|반기$|^[1-4]\s?Q$|^Q[1-4]$|^[월화수목금토일]요일$/i;
/** 이름이 월·분기·연도처럼 차례가 있는가 */
export const inOrder = (names: string[]) => names.length > 1 && names.filter(n => TIME.test(n.trim())).length >= names.length * 0.8;
export const mean = (v: (number | null)[]) => { let s = 0, n = 0; for (const x of v) if (x !== null) { s += x; n++; } return n ? s / n : null; };
export const total = (v: (number | null)[]) => v.reduce<number>((a, x) => a + (x ?? 0), 0);
/** 더해도 뜻이 없는 항목(비율·점수·나이) */
const AVERAGED = /율|률|평균|점수|평점|만족|비중|나이|연차|%|지수|등급/;
export type Side = {
  /** 견줄 이름 */ names: string[]; /** 하나하나의 값 */ v: (number | null)[][];
  /** 줄 안의 값을 서로 더하거나 견줄 수 있는가 */ same: boolean; /** 합계 대신 평균을 쓰는가 */ avg: boolean; pct: boolean;
};
/** 열끼리 같은 잣대인가: 차례가 있거나, 사람 이름이거나, 단위와 크기가 비슷할 때 */
export function sameScale(t: Table, people: string[] = []): boolean {
  if (t.one || t.cols.length < 2 || inOrder(t.cols)) return true;
  const known = people.map(flat);
  if (t.cols.filter(c => known.some(k => flat(c).includes(k))).length * 2 >= t.cols.length) return true;
  if (t.pct.some(p => p !== t.pct[0])) return false;
  if (!t.pct[0] && t.cols.some(c => AVERAGED.test(c)) && t.cols.some(c => !AVERAGED.test(c))) return false;
  const m = t.cols.map((_, i) => Math.abs(mean(t.rows.map(r => r.v[i])) ?? 0)).filter(Boolean);
  return !m.length || Math.max(...m) / Math.min(...m) <= 10;
}
export const averaged = (name: string, pct: boolean, one?: Table["one"]) => one?.avg ?? (pct || AVERAGED.test(name));

export type Line = { name: string; n: number; sum: number; avg: number; max: number; maxAt: string; min: number; minAt: string; /** 첫 값에서 마지막 값까지 */ first: number; last: number };
/** 가로행 하나하나의 셈(세로열은 flip 한 표로) */
export const linesOf = (t: Table): Line[] => t.rows.map(r => {
  const on = r.v.flatMap((x, i) => (x === null ? [] : [{ x, i }]));
  if (!on.length) return { name: r.label, n: 0, sum: 0, avg: 0, max: 0, maxAt: "", min: 0, minAt: "", first: 0, last: 0 };
  const hi = on.reduce((a, b) => (b.x > a.x ? b : a)), lo = on.reduce((a, b) => (b.x < a.x ? b : a)), sum = on.reduce((a, b) => a + b.x, 0);
  return { name: r.label, n: on.length, sum, avg: sum / on.length, max: hi.x, maxAt: t.cols[hi.i], min: lo.x, minAt: t.cols[lo.i], first: on[0].x, last: on[on.length - 1].x };
});
export const fmtX = (n: number | null, pct = false) => (n === null ? "-" : `${n.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}${pct ? "%" : ""}`);

/** 숫자 뒤의 「로/으로」 */
export const ro = (s: string) => `${s}${/[036]$/.test(s) ? "으로" : "로"}`;

/** 두 항목이 함께 움직이는 정도(-1~1) */
export function corr(a: (number | null)[], b: (number | null)[]): number | null {
  const p = a.flatMap((x, i) => (x === null || b[i] === null ? [] : [[x, b[i] as number]]));
  if (p.length < 5) return null;
  const mx = p.reduce((s, q) => s + q[0], 0) / p.length, my = p.reduce((s, q) => s + q[1], 0) / p.length;
  let xy = 0, xx = 0, yy = 0;
  for (const [x, y] of p) { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; yy += (y - my) ** 2; }
  return xx && yy ? xy / Math.sqrt(xx * yy) : null;
}
/** 사람이 적은 숫자가 나쁜 쪽인 항목 */
export const lowGood = (s: string) => /불만|민원|미실시|부도|결근|지각|조퇴|사고|사건|오류|실수|누락|취소|낙상|감점|불편|클레임|미제출|미이수|미납|지연/.test(s) && !/율.*감소|개선/.test(s);
export const highGood = (s: string) => !lowGood(s) && /만족|점수|평점|친절|칭찬|참여|이수|교육|실적|건수|환자|치료|매출|수가|달성|출석|합격|평가|제안|개선|발표|논문|역량|태도|협력|소통/.test(s);

/** 표에서 눈에 띄는 점 */
export function tableInsights(raw: Table, people: string[]): { tone: "good" | "bad" | "info"; text: string }[] {
  const t = bare(raw), f = flip(t), out: { tone: "good" | "bad" | "info"; text: string }[] = [], colSame = sameScale(t, people), rowSame = sameScale(f, people);
  const seqC = inOrder(t.cols), seqR = inOrder(t.rows.map(r => r.label));
  out.push({ tone: "info", text: `가로행 ${t.rows.length}줄(${t.head}), 세로열 ${t.cols.length}칸을 읽었어요.${t.cols.length > 1 ? ` 세로열은 ${t.cols.slice(0, 5).join(", ")}${t.cols.length > 5 ? " 등이에요" : josa(t.cols[Math.min(4, t.cols.length - 1)], "이에요", "예요").slice(t.cols[Math.min(4, t.cols.length - 1)].length)}.` : ""}` });
  const best = (x: Table, what: string) => {
    const avg = averaged(x.cols.join(""), x.pct.every(Boolean), x.one), only = x.cols.length === 1, l = linesOf(x).filter(y => y.n), val = (y: Line) => (avg ? y.avg : y.sum);
    if (l.length < 2) return;
    const s = [...l].sort((a, b) => val(b) - val(a)), a = s[0], b = s[s.length - 1];
    if (val(a) === val(b)) { out.push({ tone: "info", text: `${what}끼리 ${only ? "값이" : avg ? "평균이" : "합계가"} 모두 ${ro(fmtX(val(a), x.pct[0]))} 같아요.` }); return; }
    out.push({ tone: "info", text: `${what} 중 ${only ? "값이" : avg ? "평균이" : "합계가"} 가장 높은 것은 「${a.name}」(${fmtX(val(a), x.pct[0])}), 가장 낮은 것은 「${b.name}」(${fmtX(val(b), x.pct[0])})이에요.` });
  };
  if (colSame) best(t, "가로행"); else for (const [i, c] of t.cols.slice(0, 6).entries()) best({ ...t, cols: [c], pct: [t.pct[i]], rows: t.rows.map(r => ({ label: r.label, v: [r.v[i]] })) }, `${c}: 가로행`);
  if (t.cols.length > 1 && colSame && rowSame) best(f, "세로열");
  const trend = (x: Table, names: string[]) => {
    for (const r of x.rows.slice(0, 400)) {
      const on = r.v.flatMap((n, i) => (n === null ? [] : [{ n, i }]));
      if (on.length < 3 || !on[0].n) continue;
      const a = on[0], b = on[on.length - 1], d = ((b.n - a.n) / Math.abs(a.n)) * 100;
      if (Math.abs(d) >= 20) moves.push({ name: r.label, d, text: `「${josa2(r.label, "은", "는")} ${d > 0 ? "늘었어요" : "줄었어요"}: ${names[a.i]} ${fmtX(a.n)}에서 ${names[b.i]} ${fmtX(b.n)}(${d > 0 ? "+" : ""}${Math.round(d)}%).` });
    }
  };
  const moves: { name: string; d: number; text: string }[] = [];
  if (seqC) trend(t, t.cols); else if (seqR) trend(f, f.cols);
  for (const m of moves.sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 4)) out.push({ tone: lowGood(m.name) ? (m.d > 0 ? "bad" : "good") : highGood(m.name) ? (m.d > 0 ? "good" : "bad") : "info", text: m.text });
  // 평균에서 많이 벗어난 값
  const odd: { z: number; text: string }[] = [];
  if (t.rows.length >= 6) t.cols.forEach((c, i) => {
    const v = t.rows.map(r => r.v[i]), m = mean(v), n = v.filter(x => x !== null).length;
    if (m === null || n < 6) return;
    const sd = Math.sqrt(v.reduce<number>((s, x) => s + (x === null ? 0 : (x - m) ** 2), 0) / n);
    if (sd) t.rows.forEach(r => { const x = r.v[i]; if (x !== null && Math.abs(x - m) / sd >= 2.2) odd.push({ z: Math.abs(x - m) / sd, text: `「${r.label}」의 ${c} 값(${fmtX(x, t.pct[i])})은 평균 ${fmtX(m, t.pct[i])}에서 많이 벗어나요.` }); });
  });
  for (const o of odd.sort((a, b) => b.z - a.z).slice(0, 3)) out.push({ tone: "info", text: o.text });
  if (!seqC && t.cols.length > 1) {
    const pairs: { r: number; text: string }[] = [];
    for (let i = 0; i < Math.min(t.cols.length, 15); i++) for (let j = i + 1; j < Math.min(t.cols.length, 15); j++) {
      const r = corr(t.rows.map(x => x.v[i]), t.rows.map(x => x.v[j]));
      if (r !== null && Math.abs(r) >= 0.75) pairs.push({ r: Math.abs(r), text: `${josa(t.cols[i], "이", "가")} 높은 쪽은 ${t.cols[j]}도 ${r > 0 ? "높은" : "낮은"} 편이에요(상관계수 ${fmtX(r)}).` });
    }
    for (const p of pairs.sort((a, b) => b.r - a.r).slice(0, 2)) out.push({ tone: "info", text: p.text });
  }
  return out;
}

/* ── 여러 자료 모아 보기 ── */
export type Joined = { name: string; about: string; table: Table };
/** 같은 항목이 있는 자료는 그 항목을 자료마다 나란히, 아니면 이름이 같은 줄끼리 옆으로 붙인다. */
export function joinTables(items: { name: string; table: Table }[]): Joined[] {
  const list = items.map(x => ({ name: x.name, t: bare(x.table), at: new Map(bare(x.table).rows.map(r => [flat(r.label), r] as const)) }));
  if (list.length < 2) return [];
  const labels = new Map<string, { label: string; n: number }>();
  for (const x of list) for (const [k, r] of x.at) { const e = labels.get(k); if (e) e.n++; else labels.set(k, { label: r.label, n: 1 }); }
  const both = [...labels].filter(([, e]) => e.n > 1), out: Joined[] = [];
  if (!both.length) return [];
  const count = new Map<string, { label: string; n: number }>();
  for (const x of list) for (const c of x.t.cols) { const e = count.get(flat(c)); if (e) e.n++; else count.set(flat(c), { label: c, n: 1 }); }
  const rowsAll = [...labels].slice(0, EXT_MAX.rows);
  for (const [k, e] of [...count].filter(([, e]) => e.n > 1).slice(0, 30)) {
    const on = list.map(x => ({ x, i: x.t.cols.findIndex(c => flat(c) === k) })).filter(q => q.i >= 0);
    const rows = rowsAll.map(([lk, r]) => ({ label: r.label, v: on.map(({ x, i }) => x.at.get(lk)?.v[i] ?? null) })).filter(r => r.v.some(n => n !== null));
    out.push({ name: e.label, about: `「${josa2(e.label, "을", "를")} 자료 ${on.length}개에서 나란히`, table: { one: { avg: averaged(e.label, on.every(q => q.x.t.pct[q.i])) }, head: list[0].t.head, cols: on.map(q => q.x.name), pct: on.map(q => q.x.t.pct[q.i]), rows } });
  }
  const cols = list.flatMap(x => x.t.cols.map((c, i) => ({ x, i, name: (count.get(flat(c))?.n ?? 0) > 1 ? `${c} (${x.name})` : c }))).slice(0, EXT_MAX.cols);
  out.push({ name: "모든 항목 붙여 보기", about: `이름이 같은 ${both.length}줄을 옆으로 붙였어요`, table: { head: list[0].t.head, cols: cols.map(c => c.name), pct: cols.map(c => c.x.t.pct[c.i]), rows: both.slice(0, EXT_MAX.rows).map(([k, e]) => ({ label: e.label, v: cols.map(c => c.x.at.get(k)?.v[c.i] ?? null) })) } });
  return out;
}

/* ── 사람 찾기 ── */
/** 적힌 이름이 누구인지. 「김철수 선생님」「운동치료실 김철수」도 찾고, 여럿이 맞으면 가장 긴 이름을 고른다. */
export function ownerOf<M extends { name: string }>(label: string, members: M[]): M | undefined {
  const s = flat(label);
  return members.filter(m => { const n = flat(m.name), i = n.length > 1 ? s.indexOf(n) : -1; if (i < 0) return false;
    const before = s[i - 1] ?? "", after = s.slice(i + n.length);
    return (!before || !/[가-힣]/.test(before) || /(치료실|물리실|팀|실)$/.test(s.slice(0, i))) && (!after || !/^[가-힣]/.test(after) || /^(선생|님|치료사|팀장|실장|주임|대리|과장|계장|부장|사원)/.test(after)); })
    .sort((a, b) => flat(b.name).length - flat(a.name).length)[0];
}
/** 사람 이름이 가로행에 있으면 그대로, 세로열에 있으면 바꾼 표. 어디에도 없으면 null */
export function peopleTable<M extends { name: string }>(raw: Table, members: M[]): { t: Table; who: (M | undefined)[] } | null {
  const t = bare(raw), a = t.rows.map(r => ownerOf(r.label, members)), b = t.cols.map(c => ownerOf(c, members)), n = (l: unknown[]) => l.filter(Boolean).length;
  if (!n(a) && !n(b)) return null;
  return n(a) >= n(b) ? { t, who: a } : { t: flip(t), who: b };
}
