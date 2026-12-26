// 달력 모양 시트. 휴가와 팀장일지가 같이 쓴다. 화면의 달력처럼 날짜마다 이름표를 쌓는다.
import { WEEKDAYS, monthWeeks } from "../../domain";
import { holidayOf } from "../../holidays";
import { type Edge, type Look, type Put, type Sheet, lines } from "./book";

/** 색 두 개(#RRGGBB)를 섞는다. pct 는 앞 색의 비율 */
export function mix(a: string, b: string, pct: number) {
  const at = (s: string, i: number) => parseInt(s.replace("#", "").slice(i, i + 2), 16) || 0;
  return [0, 2, 4].map(i => Math.round((at(a, i) * pct + at(b, i) * (100 - pct)) / 100).toString(16).padStart(2, "0")).join("").toUpperCase();
}
export type Chip = { /** 이름표 안의 글 */ text: string; /** 앞에 굵게 두는 말 */ head?: string; color: string; strike?: boolean; own?: boolean };
type Page = { title: string; note: string; months: string[]; chips: (day: string) => Chip[]; /** 달마다 달력 위에 적을 글 */ above?: (month: string) => string[] };

const WCH = 24, W = WCH * 7 + 9, GRID: Edge = { color: "DCE5EA", w: "thin" }, INK = "10263A";
/** 하루의 아래로 비워 두는 줄까지 합친 가장 적은 줄 수 */
const LEAST = 3;

export function calendarSheet(name: string, p: Page): Sheet {
  const puts: Put[] = [], rows: number[] = [];
  let r = 0;
  const wide = (text: string, look: Look, h: number) => { puts.push({ r, c: 0, to: [r, 6], value: text, look }); rows[r++] = h; };
  wide(p.title, { font: { size: 16, color: INK, bold: true }, h: "left" }, 34);
  if (p.note) wide(p.note, { font: { size: 10, color: "5B7180" }, h: "left", wrap: true }, 20 * lines(p.note, WCH * 7));
  for (const m of p.months) {
    rows[r++] = 10;
    wide(`${Number(m.slice(0, 4))}년 ${Number(m.slice(5))}월`, { font: { size: 13, color: INK, bold: true }, h: "left" }, 26);
    for (const t of p.above?.(m) ?? []) wide(t, { font: { size: 10, color: "3B5566" }, fill: "F7FAFB", h: "left", indent: 1, wrap: true }, 18 * lines(t, WCH * 7) + 4);
    WEEKDAYS.forEach((d, c) => puts.push({ r, c, value: d, look: { font: { size: 10, color: c === 0 ? "C0352B" : c === 6 ? "1D5FA8" : "3B5566", bold: true }, fill: "EFF5FA", h: "center", top: GRID, right: GRID, bottom: GRID, left: GRID } }));
    rows[r++] = 24;
    for (const week of monthWeeks(m)) {
      const list = week.map(d => (d ? p.chips(d) : [])), n = Math.max(LEAST, ...list.map(l => l.length));
      week.forEach((d, c) => {
        const h = d && holidayOf(d), side = { left: GRID, right: GRID };
        puts.push({ r, c, value: d ? `${Number(d.slice(8))}${h ? `  ${h}` : ""}` : "", look: { font: { size: 10, color: h || c === 0 ? "C0352B" : c === 6 ? "1D5FA8" : INK }, h: "left", indent: 1, top: GRID, ...side } });
        for (let i = 0; i < n; i++) {
          const x = list[c][i], last = i === n - 1 ? { bottom: GRID } : {};
          if (!x) { puts.push({ r: r + 1 + i, c, look: { ...side, ...last } }); continue; }
          const ink = mix(x.color, "#56646F", 66), line: Edge = { color: x.own ? "EDB27C" : mix(x.color, "#FFFFFF", 26), w: "thin" }, font = { size: 10, color: ink, ...(x.strike ? { strike: true } : {}) };
          puts.push({ r: r + 1 + i, c, runs: [...(x.head ? [{ text: x.text ? `${x.head} ` : x.head, font: { ...font, bold: true } }] : []), ...(x.text ? [{ text: x.text, font }] : [])], look: { fill: mix(x.color, "#FFFFFF", 7), h: "left", indent: 1, wrap: true, top: line, right: line, bottom: line, left: line } });
        }
      });
      rows[r++] = 20;
      for (let i = 0; i < n; i++) rows[r++] = Math.max(19, 17 * Math.min(12, Math.max(1, ...list.map(l => (l[i] ? lines(`${l[i].head ?? ""} ${l[i].text}`, WCH - 2) : 1)))) + 3);
    }
  }
  return { name, cols: Array.from({ length: 7 }, () => W), rows, puts, screen: true };
}
