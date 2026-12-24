// 치료항목 수가 엑셀(.xlsx). 올릴 때는 「치료항목 수가」 시트(없으면 첫 시트)의 치료항목·단가 칸을 읽는다.
import * as XLSX from "xlsx";
import { type Fee, todayKst } from "../domain";
import { addSheet, download, newBook } from "./excel";

const SHEET = "치료항목 수가";
const NAME = "치료항목", PRICE = "단가(원)";

export function downloadFees(fees: Fee[]) {
  const wb = newBook();
  addSheet(wb, SHEET, [[NAME, PRICE], ...fees.filter(f => f.name.trim()).map(f => [f.name.trim(), f.price])], [28, 14]);
  download(wb, `치료항목수가_${todayKst()}.xlsx`);
}

export type FeePlan = { /** 파일대로 고치고 더한 목록. 파일에 없는 항목은 그대로 있다. */ fees: Fee[]; added: Fee[]; changed: { name: string; from: number; to: number }[]; missing: string[]; same: number; problems: string[] };

/** 파일을 읽어 지금 목록과 달라지는 것을 고른다. 저장은 하지 않는다. */
export async function planFees(file: File, fees: Fee[]): Promise<FeePlan> {
  if (file.size > 2_000_000) throw new Error("파일이 너무 커요. 2MB 까지만 불러올 수 있어요");
  let wb: XLSX.WorkBook;
  try { wb = XLSX.read(await file.arrayBuffer()); } catch { throw new Error("엑셀 파일을 읽을 수 없어요. .xlsx 파일인지 확인해 주세요"); }
  const ws = wb.Sheets[SHEET] ?? wb.Sheets[wb.SheetNames[0]];
  const rows = ws ? XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true }) : [];
  const str = (v: unknown) => String(v ?? "").trim(), head = (rows[0] ?? []).map(x => str(x).replace(/\s/g, ""));
  const n = head.findIndex(h => h.startsWith(NAME)), p = head.findIndex(h => h.startsWith("단가"));
  if (n < 0 || p < 0) throw new Error(`첫 줄에 「${NAME}」과 「${PRICE}」 칸이 있어야 해요. 내보내기로 받은 파일의 모양대로 적어 주세요`);

  const got = new Map<string, number>(), problems: string[] = [];
  rows.slice(1).forEach((r, i) => {
    const name = str(r?.[n]).slice(0, 60), raw = r?.[p], no = i + 2;
    if (!name && !str(raw)) return;
    const price = typeof raw === "number" ? raw : str(raw) ? Number(str(raw).replace(/[,\s원₩]/g, "")) : NaN;
    if (!name) problems.push(`${no}행: 치료항목 이름이 비어 있어요`);
    else if (!Number.isFinite(price) || price < 0 || price > 100_000_000) problems.push(`${no}행: 「${name}」의 단가 「${str(raw)}」를 읽을 수 없어요`);
    else if (got.has(name)) problems.push(`${no}행: 「${name}」이 두 번 나와요. 앞의 단가를 써요`);
    else got.set(name, Math.round(price));
  });
  if (got.size > 1000) throw new Error("한 번에 1,000개까지만 불러올 수 있어요");
  if (!got.size) throw new Error(problems[0] ?? "파일에서 치료항목을 찾지 못했어요");

  const plan: FeePlan = { fees: [], added: [], changed: [], missing: [], same: 0, problems }, seen = new Set<string>();
  for (const f of fees) {
    const name = f.name.trim(), to = got.get(name);
    if (!name) continue;
    seen.add(name);
    if (to === undefined) plan.missing.push(name); else if (to === f.price) plan.same++; else plan.changed.push({ name, from: f.price, to });
    plan.fees.push(to === undefined ? f : { ...f, name, price: to });
  }
  plan.added = [...got].filter(([name]) => !seen.has(name)).map(([name, price]) => ({ name, price }));
  plan.fees.push(...plan.added);
  return plan;
}
