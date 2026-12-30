// 외부데이터 엑셀을 읽는다(화면에서만). 파일은 이 컴퓨터에서 읽고, 서버에는 이름 칸과 숫자 칸만 보낸다.
import * as XLSX from "xlsx";
import { type Grid, type Table, type XCell, EXT_MAX, findHead, findLabel, numOf, toTable } from "./ext";
import { api } from "./api";
import { readBook } from "./excelPlan";

export type Draft = { name: string; grid: Grid; head: number; label: number; table: Table };
const MAX_CELLS = 400_000;

function gridOf(ws: XLSX.WorkSheet): Grid {
  const ref = ws["!ref"];
  if (!ref) return { cells: [], wide: [] };
  const a = XLSX.utils.decode_range(ref), rows = Math.min(a.e.r - a.s.r + 1, EXT_MAX.rows + 40), cols = Math.min(a.e.c - a.s.c + 1, EXT_MAX.cols + 40);
  if (rows * cols > MAX_CELLS) return { cells: [], wide: [] };
  const cells: XCell[][] = [], wide = new Set<number>();
  for (let r = 0; r < rows; r++) {
    const line: XCell[] = [];
    for (let c = 0; c < cols; c++) {
      const x = ws[XLSX.utils.encode_cell({ r: r + a.s.r, c: c + a.s.c })] as XLSX.CellObject | undefined;
      if (!x || x.v === undefined || x.v === null || x.t === "e") { line.push(null); continue; }
      const fmt = String(x.z ?? ""), shown = String(x.w ?? x.v).trim();
      if (x.t === "n" && typeof x.v === "number") {
        if (fmt && XLSX.SSF.is_date(fmt)) { line.push({ t: shown, n: null }); continue; }
        const pct = fmt.includes("%");
        line.push({ t: shown || String(x.v), n: pct ? Math.round(x.v * 1e6) / 1e4 : x.v, pct });
      } else if (x.t === "s") {
        const t = String(x.v).replace(/\s+/g, " ").trim(), n = numOf(t);
        line.push(t ? { t, n: n?.n ?? null, pct: n?.pct } : null);
      } else line.push({ t: shown, n: null });
    }
    cells.push(line);
  }
  // 합친 칸은 모든 칸에 같은 이름을 채운다. 시트 너비만큼 합친 제목은 그대로 둔다(이름이 하나뿐이라 지나친다).
  for (const m of ws["!merges"] ?? []) {
    const r0 = m.s.r - a.s.r, c0 = m.s.c - a.s.c, v = cells[r0]?.[c0];
    if (!v || v.n !== null) continue;
    if (m.e.c > m.s.c) wide.add(r0);
    for (let r = r0; r <= Math.min(m.e.r - a.s.r, rows - 1); r++) for (let c = c0; c <= Math.min(m.e.c - a.s.c, cols - 1); c++) cells[r][c] = v;
  }
  const keep = cells.map((l, i) => ({ l, i })).filter(x => x.l.some(Boolean));
  return { cells: keep.map(x => x.l), wide: keep.map(x => wide.has(x.i)) };
}

/** 고른 파일 모두의, 숫자가 있는 시트마다 하나씩. 읽지 못한 것은 problems 로 알린다. */
export async function readExternal(files: File[], people: string[]): Promise<{ drafts: Draft[]; problems: string[] }> {
  const drafts: Draft[] = [], problems: string[] = [];
  for (const f of files) {
    if (!/\.xlsx$/i.test(f.name)) { problems.push(`${f.name}: 엑셀(.xlsx) 파일만 올릴 수 있어요`); continue; }
    try {
      if (f.size > 20_000_000) throw new Error("파일이 너무 커요. 20MB 까지만 올릴 수 있어요");
      const wb = await readBook(f, true), base = f.name.replace(/\.xlsx$/i, "").trim() || "자료", found: Omit<Draft, "name">[] = [], sheets: string[] = [];
      wb.SheetNames.forEach((s, i) => {
        if (wb.Workbook?.Sheets?.[i]?.Hidden) return;
        const grid = gridOf(wb.Sheets[s]);
        if (!grid.cells.length) return;
        const head = findHead(grid), label = findLabel(grid, head, people), table = toTable(grid, head, label);
        if (table) { found.push({ grid, head, label, table }); sheets.push(s); }
      });
      if (!found.length) throw new Error("숫자가 있는 표를 찾지 못했어요. 첫 줄에 항목 이름, 왼쪽 칸에 이름이 있는지 확인해 주세요");
      found.forEach((x, i) => drafts.push({ ...x, name: (found.length > 1 ? `${base} · ${sheets[i]}` : base).slice(0, 120) }));
    } catch (e) { problems.push(`${f.name}: ${(e as Error).message}`); }
  }
  return { drafts, problems };
}

/** 고른 파일들을 읽어 서버에 넣는다. 통계의 「외부데이터」와 엑셀 메뉴가 같이 쓴다. */
export async function uploadExternal(files: File[], people: string[]) {
  const r = await readExternal(files.slice(0, 20), people), problems = [...r.problems, ...(files.length > 20 ? ["한 번에 20개까지만 올릴 수 있어요. 나머지는 다시 올려 주세요"] : [])];
  if (r.drafts.length) await api("/api/external", { method: "POST", json: { items: r.drafts.map(d => ({ name: d.name, table: d.table })) } });
  return { drafts: r.drafts, problems };
}
