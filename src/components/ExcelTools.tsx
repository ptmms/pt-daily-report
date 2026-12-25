import { useState } from "react";
import { dateKo } from "../domain";
import { api } from "../lib/api";
import type { RangeData } from "../lib/adminData";
import type { ImportDiff, ImportResult } from "../lib/excel";

const excel = () => import("../lib/excel");
const btn = "rounded-md border border-[#C9D6DE] bg-white px-3 py-1.5 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-50";

/** 엑셀 내려받기·빈 양식·올리기 버튼 묶음. 현황판·통계·엑셀 화면이 같이 쓴다.
 * 분석 화면은 make 로 만든 파일(분석 시트 + 상세내역)을 내려받는다. 올리면 지금 기록과 달라진 것만 보여 주고 반영한다. */
export default function ExcelTools({ from, to, canUpload, onImported, large, make, disabled }: {
  from: string; to: string; canUpload: boolean; onImported?: () => void; large?: boolean; make?: () => Promise<void>; disabled?: boolean;
}) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, setPending] = useState<(ImportResult & { diff: ImportDiff }) | null>(null);
  const cls = large ? btn.replace("px-3 py-1.5 text-[14px]", "px-4 py-2.5 text-[15px]") : btn;

  async function exportFile() {
    setBusy("down"); setMsg({});
    try {
      if (make) await make();
      else {
        const [x, d] = await Promise.all([excel(), api<RangeData>(`/api/admin/range?from=${from}&to=${to}`)]);
        x.download(x.buildWorkbook(d, from, to), `물리치료팀_업무보고_${from}_${to}.xlsx`);
      }
      setMsg({ ok: "엑셀 파일을 내려받았어요" });
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(""); }
  }
  async function template() {
    setBusy("tpl"); setMsg({});
    try {
      const [x, d] = await Promise.all([excel(), api<RangeData>(`/api/admin/range?from=${to}&to=${to}`)]);
      x.download(x.templateWorkbook(d.config), "업무보고_빈양식.xlsx");
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(""); }
  }
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy("read"); setMsg({}); setPending(null);
    try {
      const [x, d] = await Promise.all([excel(), api<RangeData>(`/api/admin/range?from=${to}&to=${to}`)]);
      const r = await x.parseWorkbook(file, d.members, d.config);
      if (!r.reports.length && !r.attendance.length) setMsg({ error: "파일에서 올릴 내용을 찾지 못했어요" });
      const days = r.reports.map(y => y.date).concat(r.attendance.map(y => y.date)).sort();
      const now = days.length ? await api<RangeData>(`/api/admin/range?from=${days[0]}&to=${days[days.length - 1]}`) : d;
      setPending({ ...r, diff: x.diffImport(r, now) });
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(""); }
  }
  async function confirmImport() {
    if (!pending) return;
    setBusy("up");
    try {
      // 한 번에 너무 많이 보내지 않게 나눠 보낸다. 중간에 끊겨도 다시 올리면 남은 것만 반영된다.
      const { reports, attendance, changes } = pending.diff, SIZE = 500;
      for (let i = 0; i < Math.max(reports.length, attendance.length); i += SIZE)
        await api("/api/admin/import", { method: "POST", json: { reports: reports.slice(i, i + SIZE), attendance: attendance.slice(i, i + SIZE) } });
      setMsg({ ok: `${changes.length}건을 반영했어요` });
      setPending(null);
      onImported?.();
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(""); }
  }

  const dates = pending ? [...new Set(pending.reports.map(r => r.date).concat(pending.attendance.map(a => a.date)))].sort() : [];
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button onClick={exportFile} disabled={!!busy || disabled || from > to} className={`${cls} border-[#0E6B78] text-[#0B5862]`}>{busy === "down" ? "만드는 중…" : "엑셀 내려받기"}</button>
        {canUpload && (
          <label className={`${cls} cursor-pointer focus-within:outline-2 focus-within:outline-[#0E6B78]`}>
            {busy === "read" ? "읽는 중…" : "엑셀 올리기"}
            <input type="file" accept=".xlsx,.xls" className="sr-only" onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        )}
        <button onClick={template} disabled={!!busy} className={cls}>빈 양식</button>
        {busy === "down" && make && <span role="status" className="text-[14px] text-[#5B7180]">화면과 그래프를 엑셀로 옮기는 중이에요. 긴 기간은 20초쯤 걸려요</span>}
        {msg.ok && <span className="text-[14px] text-[#0B6B4F]">{msg.ok}</span>}
        {msg.error && <span role="alert" className="text-[14px] text-[#A42A22]">{msg.error}</span>}
      </div>
      {pending && (
        <div className="rounded-md border border-[#C9D6DE] bg-[#F5F8FA] p-3 text-[14px]">
          <p className="font-semibold">{pending.diff.changes.length ? `지금 기록과 다른 ${pending.diff.changes.length}건을 바꿔요 (새로 넣기 ${pending.diff.changes.filter(c => c.isNew).length}건, 고치기 ${pending.diff.changes.filter(c => !c.isNew).length}건)` : "지금 기록과 다른 내용이 없어요"}</p>
          {dates.length > 0 && <p className="mt-0.5 text-[#5B7180]">파일 기간 {dateKo(dates[0])} ~ {dateKo(dates[dates.length - 1])}. 똑같은 {pending.diff.same}건은 그대로 둬요. 파일에서 통째로 지운 날의 보고는 지워지지 않아요.</p>}
          {pending.diff.changes.length > 0 && (
            <ul className="mt-1.5 grid max-h-48 gap-x-4 overflow-y-auto rounded border border-[#DCE5EA] bg-white p-2 sm:grid-cols-2">
              {pending.diff.changes.slice(0, 300).map((c, i) => <li key={i}><span className={c.isNew ? "text-[#0B6B4F]" : "text-[#A86A00]"}>{c.isNew ? "새로" : "고침"}</span> {c.date} <b>{c.name}</b> {c.what}</li>)}
              {pending.diff.changes.length > 300 && <li className="text-[#5B7180]">외 {pending.diff.changes.length - 300}건</li>}
            </ul>
          )}
          {pending.problems.length > 0 && (
            <details className="mt-1 text-[#A86A00]">
              <summary className="cursor-pointer">건너뛸 행 {pending.problems.length}개</summary>
              <ul className="mt-1 list-disc pl-5">{pending.problems.slice(0, 30).map(p => <li key={p}>{p}</li>)}</ul>
            </details>
          )}
          <div className="mt-2 flex gap-2">
            <button onClick={() => setPending(null)} className={btn}>취소</button>
            <button onClick={confirmImport} disabled={busy === "up" || !pending.diff.changes.length} className="rounded-md bg-[#0E6B78] px-4 py-1.5 font-semibold text-white disabled:opacity-50">
              {busy === "up" ? "반영하는 중…" : "이대로 반영하기"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
