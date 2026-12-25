import { useState } from "react";
import { dateKo } from "../domain";
import { api } from "../lib/api";
import type { Plan } from "../lib/excelSchedule";
import { type DayData, canEditSchedule } from "../lib/schedule";
import { useSession } from "../lib/session";

const excel = () => import("../lib/excelSchedule");
const btn = "h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-50";
const TONE = { 추가: "text-[#0B6B4F]", 수정: "text-[#A86A00]", 삭제: "text-[#A42A22]" } as const;

/** 전체스케줄 엑셀 내려받기·올리기. 올리면 달라지는 것을 먼저 보여 주고, 확인해야 저장한다. */
export default function ScheduleExcel({ date, screen, canUpload, onSaved }: { date: string; /** 엑셀 첫 시트에 옮길 화면 */ screen: () => HTMLElement | null; canUpload: boolean; onSaved: () => void }) {
  const { me, today, config, can } = useSession();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [plan, setPlan] = useState<Plan | null>(null);
  const read = (d: string) => api<DayData>(`/api/schedule?date=${d}`);
  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what); setMsg({});
    try { await fn(); } catch (e) { setMsg({ error: (e as Error).message }); } finally { setBusy(""); }
  };
  const down = () => run("down", async () => { const el = screen(), [x, d, { copyScreen }] = await Promise.all([excel(), read(date), import("../lib/xl/frame")]); x.downloadSchedule(d, date, config, el ? await copyScreen(el, "전체스케줄 화면") : undefined); setMsg({ ok: "엑셀 파일을 내려받았어요" }); });
  const pick = (file?: File) => { if (file) run("read", async () => {
    setPlan(null);
    const x = await excel(), who = { all: (await read(date)).all, canReport: can("report"), me: me!.id, today };
    setPlan(await x.planSchedule(file, config, today, read, (id, d) => canEditSchedule(who, id, d)));
  }); };
  const save = () => run("up", async () => {
    let done = 0;
    try {
      // 날마다 한 번에 저장한다. 그 사이 누가 고친 날이면 서버가 받지 않는다.
      for (const day of plan!.days) { await api("/api/schedule", { method: "PUT", json: day }); done++; }
      setMsg({ ok: `${plan!.changes.length}건을 반영했어요` });
    } catch (e) { throw new Error(`${(e as Error).message}${done ? ` (앞의 ${done}일은 저장했어요. 파일을 다시 올리면 남은 것만 반영돼요)` : ". 파일을 다시 올려 주세요"}`); }
    finally { setPlan(null); onSaved(); }
  });
  return (<>
    <div data-xl="skip" className="ml-auto flex flex-wrap items-center gap-1.5">
      {(msg.ok || msg.error) && <span role="status" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok}</span>}
      <button type="button" onClick={down} disabled={!!busy} className={`${btn} border-[#0E6B78] text-[#0B5862]`}>{busy === "down" ? "만드는 중…" : "엑셀 다운로드"}</button>
      {canUpload && <label className={`${btn} inline-flex cursor-pointer items-center focus-within:outline-2 focus-within:outline-[#0E6B78]`}>
        {busy === "read" ? "읽는 중…" : "엑셀 업로드"}
        <input type="file" accept=".xlsx" disabled={!!busy} className="sr-only" onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>}
    </div>
    {plan && (
      <section data-xl="skip" aria-label="올릴 내용 확인" className="w-full rounded-md border border-[#C9D6DE] bg-white p-3 text-[14px]">
        <p className="font-semibold">{plan.changes.length ? `지금 스케줄과 다른 ${plan.changes.length}건을 바꿔요 (${(["추가", "수정", "삭제"] as const).map(k => `${k} ${plan.changes.filter(c => c.kind === k).length}건`).join(", ")})` : "바꿀 내용이 없어요"}</p>
        <p className="mt-0.5 text-[#5B7180]">파일에 이름이 있는 치료사의 하루가 파일 내용으로 바뀌어요. 아래를 확인한 뒤 눌러 주세요.</p>
        {plan.changes.length > 0 && (
          <ul className="mt-1.5 grid max-h-52 gap-x-4 overflow-y-auto rounded border border-[#DCE5EA] p-2 sm:grid-cols-2">
            {plan.changes.slice(0, 300).map((c, i) => <li key={i}><b className={TONE[c.kind]}>{c.kind}</b> {plan.days.length > 1 && `${dateKo(c.date)} `}<b>{c.name}</b> {c.what}</li>)}
            {plan.changes.length > 300 && <li className="text-[#5B7180]">외 {plan.changes.length - 300}건</li>}
          </ul>
        )}
        {plan.denied.length > 0 && <p className="mt-1.5 text-[#A86A00]">고칠 권한이 없어 건너뛰어요: {plan.denied.slice(0, 20).join(", ")}{plan.denied.length > 20 && ` 외 ${plan.denied.length - 20}건`}</p>}
        {plan.problems.length > 0 && <div className="mt-1.5 text-[#A42A22]"><p className="font-semibold">읽지 못한 내용이 있어요</p><ul className="list-disc pl-5">{plan.problems.slice(0, 30).map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => setPlan(null)} className={btn}>취소</button>
          <button type="button" onClick={save} disabled={!!busy || !plan.changes.length} className="rounded-md bg-[#0E6B78] px-4 font-semibold text-white disabled:opacity-50">{busy === "up" ? "반영하는 중…" : "이대로 반영하기"}</button>
        </div>
      </section>
    )}
  </>);
}
