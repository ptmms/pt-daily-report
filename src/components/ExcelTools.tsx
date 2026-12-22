import { useState } from "react";
import { dateKo } from "../domain";
import { api } from "../lib/api";
import type { RangeData } from "../lib/adminData";
import type { ImportResult } from "../lib/excel";

const excel = () => import("../lib/excel");
const btn = "rounded-md border border-[#C9D6DE] bg-white px-3 py-1.5 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-50";

/** 엑셀 내려받기·빈 양식·올리기 버튼 묶음. 현황판·통계·엑셀 화면이 같이 쓴다. */
export default function ExcelTools({ from, to, canUpload, onImported, large }: {
  from: string; to: string; canUpload: boolean; onImported?: () => void; large?: boolean;
}) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, setPending] = useState<ImportResult | null>(null);
  const cls = large ? btn.replace("px-3 py-1.5 text-[14px]", "px-4 py-2.5 text-[15px]") : btn;

  async function exportFile() {
    setBusy("down"); setMsg({});
    try {
      const [x, d] = await Promise.all([excel(), api<RangeData>(`/api/admin/range?from=${from}&to=${to}`)]);
      x.download(x.buildWorkbook(d, from, to), `물리치료팀_업무보고_${from}_${to}.xlsx`);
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
      setPending(r);
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(""); }
  }
  async function confirmImport() {
    if (!pending) return;
    setBusy("up");
    try {
      await api("/api/admin/import", { method: "POST", json: { reports: pending.reports, attendance: pending.attendance } });
      setMsg({ ok: `${pending.days}건(날짜·사람 기준)을 반영했어요` });
      setPending(null);
      onImported?.();
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(""); }
  }

  const dates = pending ? [...new Set(pending.reports.map(r => r.date).concat(pending.attendance.map(a => a.date)))].sort() : [];
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button onClick={exportFile} disabled={!!busy || from > to} className={`${cls} border-[#0E6B78] text-[#0B5862]`}>{busy === "down" ? "만드는 중…" : "엑셀 내려받기"}</button>
        {canUpload && (
          <label className={`${cls} cursor-pointer focus-within:outline-2 focus-within:outline-[#0E6B78]`}>
            {busy === "read" ? "읽는 중…" : "엑셀 올리기"}
            <input type="file" accept=".xlsx,.xls" className="sr-only" onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        )}
        <button onClick={template} disabled={!!busy} className={cls}>빈 양식</button>
        {msg.ok && <span className="text-[14px] text-[#0B6B4F]">{msg.ok}</span>}
        {msg.error && <span role="alert" className="text-[14px] text-[#A42A22]">{msg.error}</span>}
      </div>
      {pending && (
        <div className="rounded-md border border-[#C9D6DE] bg-[#F5F8FA] p-3 text-[14px]">
          <p className="font-semibold">날짜·사람 {pending.days}건을 찾았어요 (보고서 {pending.reports.length}개, 근태 {pending.attendance.length}개)</p>
          {dates.length > 0 && <p className="mt-0.5 text-[#5B7180]">{dateKo(dates[0])} ~ {dateKo(dates[dates.length - 1])}. 같은 날짜·이름의 보고는 파일 내용으로 바뀌어요.</p>}
          {pending.problems.length > 0 && (
            <details className="mt-1 text-[#A86A00]">
              <summary className="cursor-pointer">건너뛸 행 {pending.problems.length}개</summary>
              <ul className="mt-1 list-disc pl-5">{pending.problems.slice(0, 30).map(p => <li key={p}>{p}</li>)}</ul>
            </details>
          )}
          <div className="mt-2 flex gap-2">
            <button onClick={() => setPending(null)} className={btn}>취소</button>
            <button onClick={confirmImport} disabled={busy === "up" || !pending.days} className="rounded-md bg-[#0E6B78] px-4 py-1.5 font-semibold text-white disabled:opacity-50">
              {busy === "up" ? "반영하는 중…" : "이대로 반영하기"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
