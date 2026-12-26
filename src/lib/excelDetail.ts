// 현황판·통계·분석의 올리기: 「상세내역」 시트로 시작 전 보고, 마감 보고, 근태를 넣거나 고친다.
import type { WorkBook } from "xlsx";
import { api } from "./api";
import { type RangeData, fetchRange } from "./adminData";
import { diffImport, parseWorkbook } from "./excel";
import { type Plan, type Source, readBook } from "./excelPlan";

export async function detailPlan(src: Source, day: string): Promise<Plan | null> {
  const wb: WorkBook = await readBook(src);
  if (!wb.Sheets["상세내역"]) return null;
  const d = await fetchRange(day, day), r = await parseWorkbook(wb, d.members, d.config), days = [...r.reports, ...r.attendance].map(x => x.date).sort();
  const now: RangeData = days.length ? await fetchRange(days[0], days[days.length - 1]) : d, diff = diffImport(r, now), changed = new Set(diff.changes.map(c => c.date));
  return {
    title: "현황판·통계·분석(상세내역)", problems: r.problems, skipped: [], same: diff.same, lines: diff.changes.map(c => ({ kind: c.isNew ? "추가" as const : "수정" as const, text: `${c.date} ${c.name} ${c.what}` })),
    note: "파일에 있는 날짜·이름의 보고가 파일 내용으로 바뀌어요. 파일에서 통째로 지운 날의 보고는 지워지지 않아요.",
    save: async () => {
      // 한 번에 너무 많이 보내지 않게 나눠 보낸다. 중간에 끊겨도 다시 올리면 남은 것만 반영된다.
      const { reports, attendance } = diff, SIZE = 500;
      for (let i = 0; i < Math.max(reports.length, attendance.length); i += SIZE) await api("/api/admin/import", { method: "POST", json: { reports: reports.slice(i, i + SIZE), attendance: attendance.slice(i, i + SIZE) } });
      return `보고 ${diff.changes.length}건(${changed.size}일)을 반영했어요`;
    },
  };
}
