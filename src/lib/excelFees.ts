// 치료항목 수가 엑셀(.xlsx). 올릴 때는 「치료항목 수가」 시트(없으면 첫 시트)를 읽는다. 치료 구분이 없는 예전 파일(치료항목·단가)도 읽는다.
import * as XLSX from "xlsx";
import { type Config, type Fee, feeKey, mergeConfig, todayKst, won } from "../domain";
import { feeRows } from "../components/FeeTable";
import { api } from "./api";
import { addSheet, download, newBook } from "./excel";
import { type Plan, type Source, readBook, readRows, str } from "./excelPlan";
import type { Sheet } from "./xl/book";

const SHEET = "치료항목 수가";
type Src = Pick<Config, "fees" | "rxGroups">;

const HEAD = ["치료 구분", "치료항목", "풀네임", "코드", "금액(원)"], WIDTHS = [14, 18, 36, 16, 14];
export function feeSheets(cfg: Src): Sheet[] {
  const wb = newBook(), { fees, rest } = feeRows(cfg);
  addSheet(wb, SHEET, [HEAD, ...[...fees, ...rest].map(f => [f.group, f.name, f.full, f.code, f.price])], WIDTHS);
  return wb;
}
export const downloadFees = (cfg: Src) => download(feeSheets(cfg), `치료항목수가_${todayKst()}.xlsx`);
export const feeBlank = (cfg: Src): Sheet[] => {
  const wb = newBook();
  addSheet(wb, SHEET, [HEAD], WIDTHS);
  addSheet(wb, "작성법", [["칸", "적는 법"], ["치료 구분", `${cfg.rxGroups.map(g => g.name).join(", ")} 가운데 하나. 비우면 이름이 같은 항목이 있는 구분 모두에 들어가요`], ["치료항목", "치료항목 이름"], ["풀네임, 코드", "비워도 돼요"], ["금액(원)", "숫자만. 비우면 0원이 돼요"], [], ["주의", "같은 항목은 금액·풀네임·코드가 파일 내용으로 바뀌고, 파일에 없는 항목은 그대로 둬요. 팀장만 올릴 수 있어요."]], [16, 90]);
  return wb;
};

export type FeePlan = { /** 파일대로 고치고 더한 목록. 파일에 없는 항목은 그대로 있다. */ fees: Fee[]; added: Fee[]; changed: { from: Fee; to: Fee }[]; missing: Fee[]; same: number; problems: string[] };

/** 파일을 읽어 지금 목록과 달라지는 것을 고른다. 저장은 하지 않는다. */
export async function planFees(src: Source, cfg: Src): Promise<FeePlan> {
  const wb = await readBook(src), ws = wb.Sheets[SHEET] ?? wb.Sheets[wb.SheetNames[0]];
  const rows = ws ? XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true }) : [];
  const head = (rows[0] ?? []).map(x => str(x).replace(/\s/g, "")), find = (...l: string[]) => head.findIndex(h => l.some(x => h.startsWith(x)));
  const g = find("치료구분"), n = find("치료항목", "항목"), full = find("풀네임"), code = find("코드"), p = find("금액", "단가");
  if (n < 0 || p < 0) throw new Error("첫 줄에 「치료항목」과 「금액(원)」 칸이 있어야 해요. 내보내기로 받은 파일의 모양대로 적어 주세요");

  const { fees, rest } = feeRows(cfg), now = [...fees, ...rest], keys = new Set(now.map(f => feeKey(f.group, f.name)));
  const got = new Map<string, Fee>(), problems: string[] = [];
  rows.slice(1).forEach((r, i) => {
    const name = str(r?.[n]).slice(0, 60), raw = r?.[p], no = i + 2, group = g < 0 ? "" : str(r?.[g]).slice(0, 40);
    if (!name && !str(raw)) return;
    const price = typeof raw === "number" ? raw : str(raw) ? Number(str(raw).replace(/[,\s원₩]/g, "")) : 0;
    if (!name) { problems.push(`${no}행: 치료항목 이름이 비어 있어요`); return; }
    if (!Number.isFinite(price) || price < 0 || price > 100_000_000) { problems.push(`${no}행: 「${name}」의 금액 「${str(raw)}」를 읽을 수 없어요`); return; }
    // 구분 칸이 비었으면 이름이 같은 항목이 있는 구분 모두에 넣는다.
    const at = group ? [group] : cfg.rxGroups.filter(x => x.items.includes(name)).map(x => x.name);
    for (const to of at.length ? at : [""]) {
      const k = feeKey(to, name);
      if (got.has(k)) { problems.push(`${no}행: 「${to} ${name}」이 두 번 나와요. 앞의 줄을 써요`); continue; }
      const was = now.find(f => feeKey(f.group, f.name) === k);
      got.set(k, { group: to, name, full: full < 0 ? was?.full ?? "" : str(r?.[full]).slice(0, 100), code: code < 0 ? was?.code ?? "" : str(r?.[code]).slice(0, 40), price: Math.round(price) });
    }
  });
  if (got.size > 1000) throw new Error("한 번에 1,000개까지만 불러올 수 있어요");
  if (!got.size) throw new Error(problems[0] ?? "파일에서 치료항목을 찾지 못했어요");

  const plan: FeePlan = { fees: [], added: [], changed: [], missing: [], same: 0, problems }, blank = (f: Fee) => !f.price && !f.full && !f.code;
  for (const f of now) {
    const to = got.get(feeKey(f.group, f.name));
    if (!to) { if (!blank(f)) { plan.missing.push(f); plan.fees.push(f); } continue; }
    if (to.price === f.price && to.full === f.full && to.code === f.code) plan.same++; else plan.changed.push({ from: f, to });
    if (!blank(to)) plan.fees.push(to);
  }
  plan.added = [...got].filter(([k]) => !keys.has(k)).map(([, f]) => f);
  plan.fees.push(...plan.added);
  return plan;
}

/** 엑셀 메뉴의 올리기. 설정 화면과 달리 확인하면 바로 저장한다. 파일에 없는 항목은 지우지 않는다. */
export async function feePlan(src: Source, onSaved: (c: Config) => void): Promise<Plan | null> {
  const wb = await readBook(src), rows = readRows(wb, SHEET, []);
  if (!rows) return null;
  const cfg = mergeConfig((await api<{ config: Config }>("/api/config")).config), say = (f: Fee) => `${f.group ? `${f.group} ` : ""}${f.name} ${won(f.price)}${f.full ? ` · ${f.full}` : ""}${f.code ? ` · ${f.code}` : ""}`;
  const p = rows.length ? await planFees(wb, cfg) : { fees: cfg.fees, added: [], changed: [], same: 0, problems: [] };
  return {
    title: SHEET, problems: p.problems, skipped: [], same: p.same, note: "설정의 치료항목 수가에 바로 저장돼요. 파일에 없는 항목은 그대로 둬요.",
    lines: [...p.changed.map(c => ({ kind: "수정" as const, text: `${say(c.to)} (전: ${won(c.from.price)})` })), ...p.added.map(f => ({ kind: "추가" as const, text: say(f) }))],
    save: async () => { onSaved(mergeConfig((await api<{ config: Config }>("/api/admin/config", { method: "PUT", json: { config: { fees: p.fees } } })).config)); return `치료항목 수가 ${p.changed.length + p.added.length}건을 저장했어요`; },
  };
}
