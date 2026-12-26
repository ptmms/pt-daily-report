// 엑셀(.xlsx) 파일을 직접 만든다. xlsx 패키지는 색·테두리·그림을 쓰지 못해서, 읽기와 압축에만 쓰고 쓰기는 여기서 한다.
import * as XLSX from "xlsx";

export type Cell = string | number;
/** 색은 RRGGBB */
export type Font = { size: number; color: string; bold?: boolean; strike?: boolean };
export type Edge = { color: string; w: "thin" | "medium" | "hair" };
export type Look = {
  font?: Font; fill?: string; top?: Edge; right?: Edge; bottom?: Edge; left?: Edge;
  h?: "left" | "center" | "right"; v?: "top" | "center"; wrap?: boolean; shrink?: boolean; indent?: number; format?: string;
};
export type Run = { text: string; font: Font };
export type Put = { r: number; c: number; look?: Look; value?: Cell; runs?: Run[]; /** 합칠 칸의 끝(이 칸을 포함) */ to?: [number, number]; link?: string };
/** 그림과 도형의 자리는 시트 왼쪽 위에서의 화면 픽셀이다. */
type At = { x: number; y: number; w: number; h: number };
export type Pic = At & { png: Uint8Array; alt: string };
export type Shape = At & { color: string; /** 0~100 */ alpha: number; round?: boolean };
export type Sheet = {
  name: string; /** 칸 너비와 줄 높이(픽셀) */ cols: number[]; rows: number[]; puts: Put[]; pics?: Pic[]; shapes?: Shape[];
  /** 고정할 줄 수, 화면 모양 시트인가(눈금선을 끈다), 머리글 거르기 범위 */
  freeze?: number; screen?: boolean; filter?: string; zoom?: number;
};
export type Book = Sheet[];

const FONT = "맑은 고딕", BASE: Font = { size: 10, color: "10263A" };
// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const colName = (i: number): string => (i < 26 ? "" : colName(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const ref = (r: number, c: number) => `${colName(c)}${r + 1}`;
const EMU = 9525, HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** 같은 모양은 한 번만 적고 번호로 부른다. */
class Pool {
  private at = new Map<string, number>();
  list: string[] = [];
  constructor(...first: string[]) { first.forEach(x => this.id(x)); }
  id(xml: string) { let i = this.at.get(xml); if (i === undefined) { i = this.list.length; this.at.set(xml, i); this.list.push(xml); } return i; }
}
const fontBody = (f: Font, tag: "name" | "rFont") => {
  const b = f.bold ? "<b/>" : "", s = f.strike ? "<strike/>" : "", name = `<${tag} val="${FONT}"/>`, rest = `<sz val="${f.size}"/><color rgb="FF${f.color}"/>`;
  return tag === "rFont" ? `${name}${b}${s}<color rgb="FF${f.color}"/><sz val="${f.size}"/>` : `${b}${s}${rest}${name}`;
};
const edge = (tag: string, e?: Edge) => (e ? `<${tag} style="${e.w}"><color rgb="FF${e.color}"/></${tag}>` : `<${tag}/>`);

class Styles {
  // 0번 글꼴은 칸 너비의 단위(숫자 한 자 7픽셀)를 정한다. 글자에는 늘 다른 글꼴을 준다.
  fonts = new Pool('<font><sz val="10"/><name val="Arial"/></font>');
  fills = new Pool('<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>');
  borders = new Pool("<border><left/><right/><top/><bottom/><diagonal/></border>");
  xfs = new Pool('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');
  formats = new Pool();
  private seen = new Map<string, number>();
  id(l: Look | undefined) {
    if (!l) return 0;
    const key = JSON.stringify(l), had = this.seen.get(key);
    if (had !== undefined) return had;
    const font = this.fonts.id(`<font>${fontBody(l.font ?? BASE, "name")}</font>`);
    const fill = l.fill ? this.fills.id(`<fill><patternFill patternType="solid"><fgColor rgb="FF${l.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const border = this.borders.id(`<border>${edge("left", l.left)}${edge("right", l.right)}${edge("top", l.top)}${edge("bottom", l.bottom)}<diagonal/></border>`);
    const fmt = l.format ? 164 + this.formats.id(l.format) : 0;
    const id = this.xfs.id(`<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment${l.h ? ` horizontal="${l.h}"` : ""} vertical="${l.v ?? "center"}"${l.indent ? ` indent="${l.indent}"` : ""}${l.wrap ? ' wrapText="1"' : ""}${l.shrink && !l.wrap ? ' shrinkToFit="1"' : ""}/></xf>`);
    this.seen.set(key, id);
    return id;
  }
  xml() {
    const set = (tag: string, p: Pool) => `<${tag} count="${p.list.length}">${p.list.join("")}</${tag}>`;
    const f = this.formats.list;
    return `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${f.length ? `<numFmts count="${f.length}">${f.map((x, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(x)}"/>`).join("")}</numFmts>` : ""}${set("fonts", this.fonts)}${set("fills", this.fills)}${set("borders", this.borders)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${set("cellXfs", this.xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

const text = (s: string) => `<t xml:space="preserve">${esc(s.slice(0, 32000))}</t>`;
function sheetXml(s: Sheet, st: Styles, first: boolean, hasDrawing: boolean) {
  const rows = new Map<number, { c: number; xml: string }[]>(), merges: string[] = [], links: string[] = [];
  for (const p of s.puts) {
    const id = st.id(p.look), at = ref(p.r, p.c), a = `<c r="${at}"${id ? ` s="${id}"` : ""}`;
    const xml = p.runs?.length ? `${a} t="inlineStr"><is>${p.runs.map(r => `<r><rPr>${fontBody(r.font, "rFont")}</rPr>${text(r.text)}</r>`).join("")}</is></c>`
      : typeof p.value === "number" && Number.isFinite(p.value) ? `${a}><v>${p.value}</v></c>`
      : p.value !== undefined && p.value !== "" ? `${a} t="inlineStr"><is>${text(String(p.value))}</is></c>` : id ? `${a}/>` : "";
    if (xml) { const l = rows.get(p.r) ?? []; l.push({ c: p.c, xml }); rows.set(p.r, l); }
    if (p.to && (p.to[0] !== p.r || p.to[1] !== p.c)) merges.push(`<mergeCell ref="${at}:${ref(...p.to)}"/>`);
    if (p.link) links.push(`<hyperlink ref="${at}" location="${esc(p.link)}"/>`);
  }
  const all = Math.max(s.rows.length, ...[...rows.keys()].map(r => r + 1), 1);
  const body = Array.from({ length: all }, (_, r) => {
    const h = s.rows[r], cells = (rows.get(r) ?? []).sort((a, b) => a.c - b.c).map(x => x.xml).join("");
    return h || cells ? `<row r="${r + 1}"${h ? ` ht="${Math.min(409, Math.round(h * 75) / 100)}" customHeight="1"` : ""}>${cells}</row>` : "";
  }).join("");
  // 칸 너비의 단위는 숫자 한 자의 폭(0번 글꼴에서 7픽셀)이다.
  const cols = s.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${(w / 7).toFixed(4)}" customWidth="1"/>`).join("");
  return `${HEAD}<worksheet ${NS}><sheetPr><tabColor rgb="FF${s.screen ? "0E6B78" : "9AACB8"}"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView${s.screen ? ' showGridLines="0"' : ""}${first ? ' tabSelected="1"' : ""} zoomScale="${s.zoom ?? 100}" workbookViewId="0">${s.freeze ? `<pane ySplit="${s.freeze}" topLeftCell="A${s.freeze + 1}" activePane="bottomLeft" state="frozen"/>` : ""}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${body}</sheetData>${s.filter ? `<autoFilter ref="${s.filter}"/>` : ""}${merges.length ? `<mergeCells count="${merges.length}">${merges.join("")}</mergeCells>` : ""}${links.length ? `<hyperlinks>${links.join("")}</hyperlinks>` : ""}<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${hasDrawing ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
}

/** 픽셀 자리를 「몇 번째 칸의 어디」로 바꾼다. */
function spot(sizes: number[], px: number): [number, number] {
  let i = 0, left = Math.max(0, px);
  while (i < sizes.length - 1 && left >= sizes[i]) { left -= sizes[i]; i++; }
  return [i, Math.round(Math.min(left, sizes[i] ?? left) * EMU)];
}
function drawingXml(s: Sheet, firstPic: number) {
  let id = 1;
  const wrap = (o: At, inner: string) => {
    const [c0, dx0] = spot(s.cols, o.x), [r0, dy0] = spot(s.rows, o.y), [c1, dx1] = spot(s.cols, o.x + o.w), [r1, dy1] = spot(s.rows, o.y + o.h);
    return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${c0}</xdr:col><xdr:colOff>${dx0}</xdr:colOff><xdr:row>${r0}</xdr:row><xdr:rowOff>${dy0}</xdr:rowOff></xdr:from><xdr:to><xdr:col>${c1}</xdr:col><xdr:colOff>${dx1}</xdr:colOff><xdr:row>${r1}</xdr:row><xdr:rowOff>${dy1}</xdr:rowOff></xdr:to>${inner}<xdr:clientData/></xdr:twoCellAnchor>`;
  };
  const geo = (o: At, shape: string) => `<a:xfrm><a:off x="${Math.round(o.x * EMU)}" y="${Math.round(o.y * EMU)}"/><a:ext cx="${Math.round(o.w * EMU)}" cy="${Math.round(o.h * EMU)}"/></a:xfrm><a:prstGeom prst="${shape}"><a:avLst/></a:prstGeom>`;
  const shapes = (s.shapes ?? []).map(o => { const n = ++id; return wrap(o, `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${n}" name="막대 ${n}"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr>${geo(o, o.round ? "ellipse" : "rect")}<a:solidFill><a:srgbClr val="${o.color}">${o.alpha < 100 ? `<a:alpha val="${o.alpha * 1000}"/>` : ""}</a:srgbClr></a:solidFill><a:ln><a:noFill/></a:ln></xdr:spPr></xdr:sp>`); });
  const pics = (s.pics ?? []).map((o, i) => { const n = ++id; return wrap(o, `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n}" name="그래프 ${firstPic + i + 1}" descr="${esc(o.alt)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr>${geo(o, "rect")}</xdr:spPr></xdr:pic>`); });
  return `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${shapes.join("")}${pics.join("")}</xdr:wsDr>`;
}

/** 시트 이름으로 쓸 수 없는 글자를 빼고 31자로 자른다. 같은 이름이 있으면 번호를 붙인다. */
function sheetNames(b: Book) {
  const used = new Set<string>();
  return b.map(s => {
    const base = s.name.replace(/[[\]*?:/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "시트";
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 27)} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

export function bookBytes(b: Book): Uint8Array {
  const zip = XLSX.CFB.utils.cfb_new(), enc = new TextEncoder(), add = (path: string, data: string | Uint8Array) => { XLSX.CFB.utils.cfb_add(zip, `/${path}`, typeof data === "string" ? enc.encode(data) : data); };
  const st = new Styles(), names = sheetNames(b), rel = (l: [string, string][]) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${l.map(([type, to], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${to}"/>`).join("")}</Relationships>`;
  let pics = 0, drawings = 0;
  const parts: string[] = [];
  b.forEach((s, i) => {
    const drawn = !!(s.pics?.length || s.shapes?.length);
    add(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s, st, i === 0, drawn));
    parts.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    if (!drawn) return;
    drawings++;
    add(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, rel([["drawing", `../drawings/drawing${drawings}.xml`]]));
    add(`xl/drawings/drawing${drawings}.xml`, drawingXml(s, pics));
    parts.push(`<Override PartName="/xl/drawings/drawing${drawings}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    if (s.pics?.length) add(`xl/drawings/_rels/drawing${drawings}.xml.rels`, rel(s.pics.map((p): [string, string] => { add(`xl/media/image${++pics}.png`, p.png); return ["image", `../media/image${pics}.png`]; })));
  });
  add("xl/styles.xml", st.xml());
  const filters = b.flatMap((s, i) => (s.filter ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i].replace(/'/g, "''"))}'!${s.filter.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")}</definedName>`] : []));
  add("xl/workbook.xml", `${HEAD}<workbook ${NS}><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="15000" tabRatio="850"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${filters.length ? `<definedNames>${filters.join("")}</definedNames>` : ""}</workbook>`);
  add("xl/_rels/workbook.xml.rels", rel([...b.map((_, i): [string, string] => ["worksheet", `worksheets/sheet${i + 1}.xml`]), ["styles", "styles.xml"]]));
  add("_rels/.rels", rel([["officeDocument", "xl/workbook.xml"]]));
  add("[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${parts.join("")}</Types>`);
  return new Uint8Array(XLSX.CFB.write(zip, { fileType: "zip", type: "array", compression: true }));
}

export function download(b: Book, name: string) {
  const url = URL.createObjectURL(new Blob([bookBytes(b) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })), a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// --- 표 시트 ------------------------------------------------------------------------------------
const LINE: Edge = { color: "DCE5EA", w: "thin" }, BOX = { top: LINE, right: LINE, bottom: LINE, left: LINE };
const isHead = (row: Cell[]) => row.length > 1 && row.every(v => typeof v === "string") && row.filter(v => v !== "").length > 1;
export const lines = (v: Cell, wch: number) => String(v).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil([...l].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x1100 ? 1.9 : 1.05), 0) / Math.max(1, wch - 1))), 0);
/**
 * 줄 목록을 보기 좋은 표로. 첫 줄은 머리글이고, 빈 줄 뒤에는 새 표가 시작된다(글자뿐인 줄은 머리글, 한 칸뿐인 줄은 제목).
 * 올릴 때 읽는 시트도 이 함수로 만든다. 첫 줄과 칸의 자리는 바꾸지 않는다.
 */
export function tableSheet(name: string, rows: Cell[][], widths: number[]): Sheet {
  const puts: Put[] = [], heights: number[] = [], wide = Math.max(...rows.map(r => r.length), 1), blocks = rows.some((r, i) => i > 0 && !r.length);
  const plain = rows.length > 0 && isHead(rows[0]);
  let first = true, n = 0;
  rows.forEach((row, r) => {
    if (!row.length) { heights[r] = 14; first = true; return; }
    const filled = row.filter(v => v !== "").length, title = filled === 1 && row[0] !== "" && first, head = !title && first && isHead(row) && (!r || filled > 2 || typeof rows[r + 1]?.[1] === "number");
    if (title) { heights[r] = r ? 24 : 30; puts.push({ r, c: 0, value: row[0], look: { font: { size: r ? 12 : 15, color: "10263A", bold: true }, h: "left" } }); return; }
    n = head ? 0 : n + 1; first = false;
    let tall = 1;
    row.forEach((v, c) => {
      const num = typeof v === "number", w = widths[c] ?? 12;
      tall = Math.max(tall, Math.min(12, lines(v, w)));
      puts.push({ r, c, value: v, look: head
        ? { ...BOX, fill: "10263A", font: { size: 10, color: "FFFFFF", bold: true }, h: "center", wrap: true }
        : { ...BOX, fill: n % 2 ? "FFFFFF" : "F7FAFB", font: { size: 10, color: num && v === 0 ? "A9B8C2" : "10263A" }, h: num ? "right" : w >= 20 ? "left" : "center", wrap: true, ...(num ? { format: Number.isInteger(v) ? "#,##0" : "#,##0.0##" } : {}) } });
    });
    heights[r] = Math.max(head ? 30 : 21, tall * 18 + 4);
  });
  return { name, cols: Array.from({ length: Math.max(wide, widths.length) }, (_, i) => Math.round((widths[i] ?? 12) * 7 + 9)), rows: heights, puts, freeze: plain ? 1 : 0, filter: plain && !blocks && rows.length > 1 ? `A1:${ref(rows.length - 1, rows[0].length - 1)}` : undefined };
}
