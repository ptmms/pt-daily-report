// 화면을 읽어 엑셀 시트로 옮긴다. 글자·바탕색·테두리의 자리를 재어 칸을 나누므로 화면과 같은 모양이 된다. 그래프는 화면에 그려진 그림 그대로 넣는다.
import type { Edge, Font, Look, Pic, Put, Run, Shape, Sheet } from "./book";

type Box = { x0: number; y0: number; x1: number; y1: number };
type Words = { box: Box; runs: Run[]; h: "left" | "center" | "right"; /** 표의 칸이면 넓히지 않는다 */ cell: boolean; indent: number };
type Fill = { box: Box; color: string };
type Line = { box: Box; side: "top" | "right" | "bottom" | "left"; edge: Edge };
type Rgb = [number, number, number, number];

/** 색을 읽는다. 브라우저가 rgb()로 돌려주지 않는 색(oklab 등)은 점 하나를 칠해서 읽는다. */
const colors = new Map<string, Rgb>();
let dot: CanvasRenderingContext2D | null = null;
function rgb(s: string): Rgb {
  const had = colors.get(s);
  if (had) return had;
  const m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(s);
  let v: Rgb = [0, 0, 0, 0];
  if (m) v = [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  else if (s && s !== "transparent") {
    dot ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    if (dot) { dot.clearRect(0, 0, 1, 1); dot.fillStyle = "rgba(0,0,0,0)"; dot.fillStyle = s; dot.fillRect(0, 0, 1, 1); const d = dot.getImageData(0, 0, 1, 1).data; v = [d[0], d[1], d[2], d[3] / 255]; }
  }
  colors.set(s, v);
  return v;
}
const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0").toUpperCase();
/** 비치는 색은 뒤의 색과 섞는다. */
const over = (c: Rgb, back: Rgb): Rgb => [0, 1, 2].map(i => c[i] * c[3] + back[i] * (1 - c[3])).concat(1) as Rgb;
const code = (c: Rgb) => hex(c[0]) + hex(c[1]) + hex(c[2]);
const WHITE: Rgb = [255, 255, 255, 1];
/** 화면 픽셀을 글자 크기(포인트)로. 맑은 고딕이 화면 글꼴보다 조금 넓어 살짝 줄인다. */
const points = (px: number) => Math.max(6, Math.round(px * 0.71 * 2) / 2);
/** 「1,234명」「12.5%」처럼 숫자 하나인 글은 숫자로 넣어 엑셀에서 셈할 수 있게 한다. */
function number(s: string): { value: number; format: string } | null {
  const m = /^([-+−]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?(명|건|원|점|회|개|일|번|%)?$/.exec(s);
  if (!m || (/^0\d/.test(m[2]) && !m[3]) || m[2].length > 13) return null;
  const n = Number(`${m[2].replace(/,/g, "")}${m[3] ?? ""}`) * (m[1] && m[1] !== "+" ? -1 : 1), dec = m[3] ? `.${"0".repeat(m[3].length - 1)}` : "", unit = m[4] ?? "";
  const body = `#,##0${dec}`;
  if (unit === "%") return { value: n / 100, format: `0${dec}%` };
  const f = `${body}${unit && `"${unit}"`}`;
  return { value: n, format: m[1] === "+" ? `+${f};-${f};${f}` : f };
}

const SKIP = new Set(["SCRIPT", "STYLE", "SVG", "DIALOG", "NOSCRIPT", "TEMPLATE", "OPTION", "OPTGROUP", "COL", "COLGROUP"]);

type Raw = Omit<Pic, "png"> & { el: HTMLCanvasElement | HTMLImageElement };
/** 그림은 아직 화면의 요소(el)로 들어 있다. frame.ts 가 PNG 로 바꾼다. */
export function shoot(root: HTMLElement, name: string): Omit<Sheet, "pics"> & { pics: Raw[] } {
  const win = root.ownerDocument.defaultView!, zero = root.getBoundingClientRect(), PAD = 12;
  const fills: Fill[] = [], borders: Line[] = [], words: Words[] = [], pics: Raw[] = [], shapes: Shape[] = [];
  const box = (r: DOMRect | Box & { left?: undefined }): Box => ("left" in r && r.left !== undefined ? { x0: r.left - zero.left + PAD, y0: r.top - zero.top + PAD, x1: r.right - zero.left + PAD, y1: r.bottom - zero.top + PAD } : r as Box);
  const styles = new Map<Element, CSSStyleDeclaration>();
  const css = (e: Element) => { let s = styles.get(e); if (!s) { s = win.getComputedStyle(e); styles.set(e, s); } return s; };
  const gone = (e: Element) => { const s = css(e); if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return true; if (s.display === "contents") return false; const r = e.getBoundingClientRect(); return s.position === "absolute" && r.width <= 1 && r.height <= 1; };
  /** 정렬 표시처럼 화면에서만 뜻이 있는 글자 */
  const mark = (e: Element) => e.getAttribute("aria-hidden") === "true" && /^[▲▼▾↕]$/.test(e.textContent?.trim() ?? "");
  /** 비워 둔 칸과 끈 체크는 엑셀에서 빈 네모로만 보여서 뺀다. */
  const empty = (e: Element) => (e.tagName === "INPUT" && !(e as HTMLInputElement).value && !/^\d+$/.test((e as HTMLInputElement).placeholder)) || (e.tagName === "LABEL" && !!e.querySelector("input[type=checkbox]") && !e.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked);
  const skipped = (e: Element) => SKIP.has(e.tagName.toUpperCase()) || e.getAttribute("data-xl") === "skip" || mark(e) || empty(e) || (e.tagName === "BUTTON" && (e.getAttribute("aria-pressed") === "false" && e.getAttribute("data-xl") !== "keep" || e.getAttribute("aria-checked") === "false"));
  const fontOf = (s: CSSStyleDeclaration, back: Rgb): Font => ({ size: points(parseFloat(s.fontSize)), color: code(over(rgb(s.color), back)), ...(Number(s.fontWeight) >= 600 ? { bold: true } : {}), ...(s.textDecorationLine.includes("line-through") ? { strike: true } : {}) });
  const flowing = (d: string) => d.startsWith("inline") || d === "contents";

  /** 이 요소를 한 덩어리의 글로 볼 수 있는가: 안에 줄 안의 요소만 있다. */
  function single(e: Element): boolean {
    for (const c of e.children) {
      if (skipped(c)) continue;
      if (/^(CANVAS|INPUT|SELECT|TEXTAREA|TABLE|UL|OL|IMG)$/.test(c.tagName) || (!flowing(css(c).display) && c.tagName !== "BR") || !single(c)) return false;
    }
    return true;
  }
  /** 표의 칸은 줄이 나뉜 글도 한 덩어리로 본다. */
  const holds = (e: Element) => !e.querySelector("canvas, input, select, textarea, table, ul, ol, img, div, p");

  function read(e: Element, back: Rgb): Run[] {
    const out: Run[] = [];
    const push = (text: string, font: Font) => {
      const last = out.at(-1);
      let t = text.replace(/[\t\n\r ]+/g, " ");
      if (!last || /[\n ]$/.test(last.text)) t = t.replace(/^ /, "");
      if (!t) return;
      if (last && JSON.stringify(last.font) === JSON.stringify(font)) last.text += t; else out.push({ text: t, font });
    };
    const breakLine = () => { const last = out.at(-1); if (last && !last.text.endsWith("\n")) last.text = `${last.text.replace(/ $/, "")}\n`; };
    const go = (n: Node, b: Rgb) => {
      if (n.nodeType === 3) { push(n.nodeValue ?? "", fontOf(css(n.parentElement!), b)); return; }
      if (n.nodeType !== 1) return;
      const x = n as Element;
      if (x.tagName === "BR") { breakLine(); return; }
      if (skipped(x) || gone(x)) return;
      const s = css(x), bg = rgb(s.backgroundColor), under = bg[3] ? over(bg, b) : b;
      if (!x.childNodes.length) { const r = x.getBoundingClientRect(); if (bg[3] && r.width <= 14 && r.height <= 14 && r.width > 3) push("● ", { size: 8, color: code(under) }); return; }
      const alone = !flowing(s.display) || (x.parentElement && /grid|flex-col/.test(css(x.parentElement).display + (css(x.parentElement).flexDirection === "column" ? "flex-col" : "")));
      if (alone && out.length) breakLine();
      if (!alone && out.length && parseFloat(s.marginLeft) >= 2) push("  ", fontOf(s, under));
      // 줄 안의 색 있는 표시(반차, 수락 전)는 바탕을 칸에 칠할 수 없어 글자색만 남긴다. 흰 글자는 바탕색으로 바꾼다.
      const from = out.length;
      x.childNodes.forEach(c => go(c, under));
      if (x !== e && bg[3] && code(under) !== code(back)) for (const r of out.slice(from)) if (r.font.color === "FFFFFF") r.font = { ...r.font, color: code(under) };
      if (parseFloat(s.marginRight) >= 2 || (s.display.includes("flex") && parseFloat(s.columnGap) > 0)) push(" ", fontOf(s, under));
      if (alone && x !== e && out.length) breakLine();
    };
    if (e.nodeType === 3) go(e, back); else e.childNodes.forEach(c => { go(c, back); const p = css(e); if (p.display.includes("flex") && parseFloat(p.columnGap) > 0) push(" ", fontOf(p, back)); });
    const last = out.at(-1);
    if (last) last.text = last.text.replace(/[\n ]+$/, "");
    // 정렬 표시처럼 화면에서만 뜻이 있는 글자는 뺀다.
    for (const r of out) r.text = r.text.replace(/[↕▾]/g, "");
    return out.filter(r => r.text);
  }

  const side = (s: CSSStyleDeclaration): "left" | "center" | "right" => (/right|end/.test(s.textAlign) ? "right" : s.textAlign === "center" ? "center" : "left");
  const say = (b: Box, runs: Run[], h: Words["h"], cell = false, indent = 0) => { if (runs.length && b.x1 - b.x0 > 1 && b.y1 - b.y0 > 1) words.push({ box: b, runs, h, cell, indent }); };

  function visit(e: Element, back: Rgb) {
    if (skipped(e) || gone(e)) return;
    const s = css(e), r = e.getBoundingClientRect(), b = box(r), tag = e.tagName;
    if (tag === "CANVAS" || tag === "IMG") {
      if ((tag === "CANVAS" || (e as HTMLImageElement).src.startsWith("data:image/png")) && r.width > 4) pics.push({ x: b.x0, y: b.y0, w: r.width, h: r.height, alt: e.getAttribute("aria-label") ?? e.getAttribute("alt") ?? "그래프", el: e as HTMLCanvasElement | HTMLImageElement });
      return;
    }
    let under = back;
    const image = /(?:repeating-)?linear-gradient\([^#r]*((?:rgba?|oklab|oklch|color)\([^)]*\))/.exec(s.backgroundImage)?.[1], bg = rgb(image ?? s.backgroundColor);
    if (bg[3] > 0 && s.display !== "contents" && !(flowing(s.display) && s.display === "inline")) {
      under = over(bg, back);
      const w = r.width, h = r.height, bare = !e.childNodes.length && !/^(TD|TH|TR|INPUT|SELECT|TEXTAREA)$/.test(tag);
      // 글 없이 색만 있는 것은 막대나 점이다(스케줄의 확장한 빈 칸 data-wide 는 칸에 칠한다). 글자 뒤에 깔린 막대는 비치게 글자 위에 얹는다.
      if (bare && w < 600 && !e.hasAttribute("data-cell") && !e.hasAttribute("data-wide")) { if (w >= 2 && h >= 2) shapes.push({ x: b.x0, y: b.y0, w, h, round: w === h && w <= 16, ...(s.position === "absolute" ? { color: code(over([bg[0], bg[1], bg[2], 1], WHITE)) === "CFE6EA" ? "0E6B78" : code(bg), alpha: 18 } : { color: code(under), alpha: 100 }) }); }
      else if (code(under) !== code(back) && w > 2 && h > 2) fills.push({ box: b, color: code(under) });
    }
    // 여러 단추를 묶은 테두리는 고른 단추만 남으므로 그리지 않는다.
    if (s.display !== "contents" && s.display !== "inline" && !/group/.test(e.getAttribute("role") ?? "")) {
      for (const k of ["top", "right", "bottom", "left"] as const) {
        const w = parseFloat(s.getPropertyValue(`border-${k}-width`)), c = rgb(s.getPropertyValue(`border-${k}-color`));
        if (w > 0 && c[3] > 0.05 && !/none|hidden/.test(s.getPropertyValue(`border-${k}-style`)) && r.width > 3 && r.height > 3) borders.push({ box: b, side: k, edge: { color: code(over(c, WHITE)), w: w >= 2 ? "medium" : "thin" } });
      }
      // 그림자로 그린 테두리(카드)와 위아래의 색 줄
      const shadow = (re: RegExp) => (s.boxShadow === "none" ? undefined : [...s.boxShadow.matchAll(re)].find(m => m[2] !== "0" && rgb(m[1])[3] > 0));
      const ring = shadow(/((?:rgba?|oklab|oklch|color)\([^)]*\)) 0px 0px 0px (\d+)px(?! inset)/g), line = shadow(/((?:rgba?|oklab|oklch|color)\([^)]*\)) 0px (-?\d+)px 0px 0px inset/g);
      if (ring) for (const k of ["top", "right", "bottom", "left"] as const) borders.push({ box: b, side: k, edge: { color: code(over(rgb(ring[1]), WHITE)), w: Number(ring[2]) > 1 ? "medium" : "thin" } });
      if (line) borders.push({ box: b, side: Number(line[2]) > 0 ? "top" : "bottom", edge: { color: code(over(rgb(line[1]), WHITE)), w: "medium" } });
    }
    if (tag === "INPUT" || tag === "TEXTAREA") {
      const i = e as HTMLInputElement;
      if (/checkbox|radio|file|hidden/.test(i.type)) return;
      const v = i.value || (/^\d+$/.test(i.placeholder) ? i.placeholder : "");
      if (v) say(b, [{ text: v, font: fontOf(s, under) }], side(s), true);
      return;
    }
    if (tag === "SELECT") { const o = (e as HTMLSelectElement).selectedOptions[0]; if (o) say(b, [{ text: o.text, font: fontOf(s, under) }], "left", true); return; }
    const cell = tag === "TD" || tag === "TH";
    if (cell ? holds(e) : single(e)) {
      if (!e.textContent?.trim()) { for (const c of e.children) visit(c, under); return; }
      // 칸 안의 단추에 칠한 색(펼친 칸)과 이름표의 바탕색은 칸에 칠한다.
      if (cell) for (const c of e.children) { const x = rgb(css(c).backgroundColor); if (x[3] && css(c).display === "block" && c.getBoundingClientRect().width > r.width * 0.8) { under = over(x, under); fills.push({ box: b, color: code(under) }); } }
      const flex = s.display.includes("flex"), h = flex && s.justifyContent === "center" || s.display === "grid" && s.justifyItems === "center" ? "center" : flex && /end/.test(s.justifyContent) ? "right" : side(s), first = cell && e.children.length === 1 && e.children[0].textContent === e.textContent ? side(css(e.children[0])) : h, l = Math.max(parseFloat(s.paddingLeft), cell && e.children.length === 1 ? parseFloat(css(e.children[0]).paddingLeft) || 0 : 0), p = parseFloat(s.paddingRight);
      const inner = cell || (bg[3] > 0 && r.height < 60) ? b : { x0: b.x0 + l, x1: b.x1 - p, y0: b.y0 + parseFloat(s.paddingTop), y1: b.y1 - parseFloat(s.paddingBottom) };
      say(inner, read(e, under), cell ? first : h, cell, l);
      return;
    }
    for (const n of e.childNodes) {
      if (n.nodeType === 1) visit(n as Element, under);
      else if (n.nodeType === 3 && n.nodeValue?.trim()) {
        const range = root.ownerDocument.createRange(); range.selectNodeContents(n);
        const q = range.getBoundingClientRect(); if (q.width > 1) say(box(q), [{ text: n.nodeValue.replace(/\s+/g, " ").trim(), font: fontOf(s, under) }], "left");
      }
    }
  }
  visit(root, WHITE);

  // --- 칸 나누기: 자리의 가로·세로 값을 모아 가까운 것끼리 묶는다 ---
  const cut = (l: number[], near: number) => {
    const out: number[] = [0];
    let sum = 0, n = 0, from = 0;
    for (const v of [...l].sort((a, b) => a - b)) {
      if (v <= near) continue;
      if (n && v - from <= near) { sum += v; n++; continue; }
      if (n) out.push(sum / n);
      from = v; sum = v; n = 1;
    }
    if (n) out.push(sum / n);
    return out.map(Math.round);
  };
  const boxes = [...fills.map(f => f.box), ...borders.map(l => l.box), ...words.map(w => w.box)];
  const right = Math.max(...boxes.map(b => b.x1), ...pics.map(p => p.x + p.w), 100), bottom = Math.max(...boxes.map(b => b.y1), ...pics.map(p => p.y + p.h), 40);
  const xs = cut([...boxes.flatMap(b => [b.x0, b.x1]), right + PAD], 7), ys = cut([...boxes.flatMap(b => [b.y0, b.y1]), bottom + PAD], 5);
  const nearest = (l: number[], v: number) => { let a = 0, b = l.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (l[m] <= v) a = m; else b = m; } return v - l[a] <= l[b] - v ? a : b; };
  const span = (b: Box) => { const c0 = Math.min(nearest(xs, b.x0), xs.length - 2), r0 = Math.min(nearest(ys, b.y0), ys.length - 2); return { c0, r0, c1: Math.max(c0 + 1, nearest(xs, b.x1)), r1: Math.max(r0 + 1, nearest(ys, b.y1)) }; };

  const looks = new Map<number, Look>(), W = xs.length, key = (r: number, c: number) => r * W + c;
  const look = (r: number, c: number) => { const k = key(r, c); let l = looks.get(k); if (!l) { l = {}; looks.set(k, l); } return l; };
  for (const f of fills) { const a = span(f.box); for (let r = a.r0; r < a.r1; r++) for (let c = a.c0; c < a.c1; c++) look(r, c).fill = f.color; }
  for (const l of borders) {
    const a = span(l.box);
    if (l.side === "top" || l.side === "bottom") { const r = l.side === "top" ? a.r0 : a.r1 - 1; for (let c = a.c0; c < a.c1; c++) look(r, c)[l.side] = l.edge; }
    else { const c = l.side === "left" ? a.c0 : a.c1 - 1; for (let r = a.r0; r < a.r1; r++) look(r, c)[l.side] = l.edge; }
  }

  // --- 글 놓기 ---
  const owner = new Map<number, number>(), spots: (ReturnType<typeof span> | null)[] = words.map((w, i) => {
    const a = span(w.box);
    const free = (c: number) => { for (let r = a.r0; r < a.r1; r++) if (owner.has(key(r, c))) return false; return true; };
    while (a.c0 < a.c1 && !free(a.c0)) a.c0++;
    let end = a.c0; while (end < a.c1 && free(end)) end++;
    if (end === a.c0) return null;
    a.c1 = end;
    for (let r = a.r0; r < a.r1; r++) for (let c = a.c0; c < a.c1; c++) owner.set(key(r, c), i);
    return a;
  });
  const puts: Put[] = [];
  words.forEach((w, i) => {
    let a = spots[i];
    if (!a) {
      // 놓을 칸이 없으면(너무 촘촘한 곳) 그 자리의 글 뒤에 이어 적는다.
      const at = span(w.box), host = owner.get(key(at.r0, at.c0));
      if (host !== undefined && host < i) { const p = puts.find(x => x.r === spots[host]!.r0 && x.c === spots[host]!.c0); if (p) { p.runs = [...(p.runs ?? [{ text: String(p.value ?? ""), font: p.look!.font! }]), { ...w.runs[0], text: ` ${w.runs[0].text}` }, ...w.runs.slice(1)]; p.value = undefined; } }
      return;
    }
    a = { ...a };
    const text = w.runs.map(r => r.text).join(""), size = Math.max(...w.runs.map(r => r.font.size)), tall = ys[a.r1] - ys[a.r0], wrap = text.includes("\n") || tall > size * 2.6 && [...text].length * size * 0.9 > xs[a.c1] - xs[a.c0];
    // 엑셀의 글꼴이 조금 넓으므로, 비어 있고 바탕이 같은 옆 칸까지 넓혀 글이 줄어들지 않게 한다.
    if (!w.cell) {
      const same = (c: number) => { for (let r = a!.r0; r < a!.r1; r++) { if (owner.has(key(r, c)) || (looks.get(key(r, c))?.fill ?? "") !== (looks.get(key(r, a!.c0))?.fill ?? "")) return false; } return true; };
      const need = (xs[a.c1] - xs[a.c0]) * 0.16 + 6, take = (c: number) => { for (let r = a!.r0; r < a!.r1; r++) owner.set(key(r, c), i); };
      if (w.h !== "right") while (a.c1 < W - 1 && xs[a.c1] - w.box.x1 < need && same(a.c1) && !looks.get(key(a.r0, a.c1 - 1))?.right && !looks.get(key(a.r0, a.c1))?.left) take(a.c1++);
      if (w.h !== "left") while (a.c0 > 0 && w.box.x0 - xs[a.c0] < need && same(a.c0 - 1) && !looks.get(key(a.r0, a.c0))?.left && !looks.get(key(a.r0, a.c0 - 1))?.right) take(--a.c0);
    }
    const n = w.runs.length === 1 || /^[\d,.+\-−]+$/.test(w.runs[0].text) ? number(text.trim()) : null, flat = w.runs.every(r => JSON.stringify(r.font) === JSON.stringify(w.runs[0].font));
    // 합친 칸은 모든 칸의 테두리를 저마다 두고, 글의 모양은 첫 칸에 둔다.
    const l: Look = { ...look(a.r0, a.c0), font: w.runs[0].font, h: w.h, v: "center", ...(wrap ? { wrap: true } : { shrink: true }), ...(w.cell && w.indent >= 6 && w.h !== "center" && xs[a.c1] - xs[a.c0] > 60 ? { indent: 1 } : {}), ...(n ? { format: n.format } : {}) };
    looks.set(key(a.r0, a.c0), l);
    puts.push({ r: a.r0, c: a.c0, to: [a.r1 - 1, a.c1 - 1], look: l, ...(n ? { value: n.value } : flat ? { value: text } : { runs: w.runs }) });
  });
  const written = new Set(puts.map(p => key(p.r, p.c)));
  for (const [k, l] of looks) if (!written.has(k) && (l.fill || l.top || l.right || l.bottom || l.left)) puts.push({ r: Math.floor(k / W), c: k % W, look: l });

  const sizes = (l: number[]) => l.slice(1).map((v, i) => v - l[i]);
  return { name, cols: sizes(xs), rows: sizes(ys), puts, pics, shapes, screen: true, zoom: 90 };
}
