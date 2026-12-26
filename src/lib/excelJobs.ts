// 직무관리 엑셀(.xlsx). 올릴 때는 「직무관리」 시트에서 본인 줄만 읽는다. 오늘할일은 본인만 보는 것이라 어디에도 넣지 않는다.
import type { Member } from "../domain";
import { api } from "./api";
import { type Cell, addSheet, download, newBook } from "./excel";
import { type Line, type Plan, type Source, readBook, readRows } from "./excelPlan";
import type { Sheet } from "./xl/book";

export type JobKind = "main" | "sub";
export type Job = { id: number; member_id: number; kind: JobKind; text: string };
export const JOB_SHEET = "직무관리";
const HEAD = ["번호", "이름", "치료실", "구분", "내용"], WIDTHS = [9, 12, 14, 12, 80], LABEL: Record<JobKind, string> = { main: "주업무", sub: "보조업무" };
const GUIDE: Cell[][] = [
  ["칸", "적는 법"], ["번호", "내려받은 업무의 번호예요. 번호를 두고 고치면 그 업무가 바뀌고, 새로 넣을 때는 비워요"], ["이름", "내 이름. 비워도 내 것으로 들어가요"], ["구분", "주업무 또는 보조업무"], ["내용", "1,000자까지. 칸 안의 줄바꿈도 그대로 들어가요"], [],
  ["주의", "올리면 내 업무만 바뀌어요. 다른 사람의 줄은 팀장이 올려도 건너뛰어요."], ["", "파일에서 지운 줄은 지워지지 않아요. 지우는 것은 직무관리에서 해 주세요."],
];
/** screen: 화면을 옮긴 시트. people 의 순서대로 적는다. */
export function jobSheets(jobs: Job[], people: Pick<Member, "id" | "name" | "part">[], screen?: Sheet): Sheet[] {
  const wb = screen ? [screen] : newBook();
  addSheet(wb, JOB_SHEET, [HEAD, ...people.flatMap(m => (["main", "sub"] as const).flatMap(k => jobs.filter(j => j.member_id === m.id && j.kind === k).map(j => [j.id, m.name, m.part, LABEL[k], j.text] as Cell[])))], WIDTHS);
  addSheet(wb, "작성법", GUIDE, [14, 90]);
  return wb;
}
export const downloadJobs = (...a: Parameters<typeof jobSheets>) => download(jobSheets(...a), "직무관리.xlsx");
export const jobBlank = (me: Pick<Member, "name" | "part">): Sheet[] => {
  const wb = newBook();
  addSheet(wb, JOB_SHEET, [HEAD, ["", me.name, me.part, LABEL.main, ""], ["", me.name, me.part, LABEL.sub, ""]], WIDTHS); addSheet(wb, "작성법", GUIDE, [14, 90]);
  return wb;
};

export async function planJobs(src: Source, me: Pick<Member, "id" | "name">): Promise<Plan | null> {
  const rows = readRows(await readBook(src), JOB_SHEET, ["구분", "내용"]);
  if (!rows) return null;
  const mine = (await api<{ jobs: Job[] }>("/api/jobs")).jobs.filter(j => j.member_id === me.id), byId = new Map(mine.map(j => [j.id, j])), have = new Set(mine.map(j => `${j.kind}|${j.text.trim()}`));
  const problems: string[] = [], lines: Line[] = [], others = new Map<string, number>(), puts: { id?: number; kind: JobKind; text: string }[] = [], seen = new Set<number>();
  let same = 0;
  for (const r of rows) {
    const no = `${JOB_SHEET} ${r.no}행`, name = r.get("이름"), id = Number(r.get("번호")) || 0, word = r.get("구분").replace(/\s/g, ""), kind = word === LABEL.main ? "main" as const : word === LABEL.sub ? "sub" as const : null, text = r.get("내용").replace(/\r\n/g, "\n").slice(0, 1000), old = byId.get(id);
    if (name && name !== me.name) { others.set(name, (others.get(name) ?? 0) + 1); continue; }
    if (!text) { if (id) problems.push(`${no}: 내용이 비어 있어요. 지우는 것은 직무관리에서 해 주세요`); continue; }
    if (!kind) { problems.push(`${no}: 구분은 주업무나 보조업무로 적어 주세요`); continue; }
    if (id && !old) { problems.push(`${no}: 번호 ${id} 은(는) 내 업무가 아니거나 지워졌어요. 새로 넣으려면 번호를 비워 주세요`); continue; }
    if (id && seen.has(id)) { problems.push(`${no}: 번호 ${id} 이(가) 두 줄이에요. 새로 넣는 줄은 번호를 비워 주세요`); continue; }
    if (id) seen.add(id);
    const key = `${kind}|${text}`;
    if (old ? `${old.kind}|${old.text.trim()}` === key : have.has(key)) { same++; continue; }
    have.add(key); puts.push({ ...(id ? { id } : {}), kind, text });
    lines.push({ kind: id ? "수정" : "추가", text: `${LABEL[kind]} ${text.slice(0, 60)}${old ? ` (전: ${LABEL[old.kind]} ${old.text.slice(0, 40)})` : ""}` });
  }
  return {
    title: "직무관리", lines, problems, same, skipped: [...others].map(([n, k]) => `${n} ${k}줄`), note: "내 업무만 바뀌어요. 파일에 없는 업무는 그대로 둬요.",
    save: async () => { await api("/api/jobs/import", { method: "POST", json: { jobs: puts } }); return `직무관리 ${puts.length}건을 반영했어요`; },
  };
}
