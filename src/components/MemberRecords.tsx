import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { DUTY_KEYS, DUTY_LABEL, autoDuties, dutyId, type EndReport, type Member, PARTS, PART_COLOR, addDays, dateKo, normalizeEnd, normalizeStart, schedulePatients, timeKo } from "../domain";
import { type ReportRow, dayIndex, useRange } from "../lib/adminData";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { ask } from "../lib/ask";
import { SURE } from "./fields";

const btn = "rounded-md border border-[#C9D6DE] bg-white px-3 py-1.5 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-40";
const danger = "rounded-md border border-[#E3C3C0] bg-white px-3 py-1.5 text-[14px] font-medium text-[#A42A22] hover:bg-[#FDECEA] disabled:opacity-40";
type Kind = "start" | "end";
const NAME: Record<Kind, string> = { start: "시작 전 보고", end: "마감 보고" };

/** 숫자 한 칸. 칸을 벗어나거나 Enter 를 치면 저장하고, 비우면 지운다. */
function Score({ label, value, hint = "점수", onSave }: { label: string; /** 비었을 때 옅게 보이는 글 */ hint?: string; value: number | undefined; onSave: (v: number | null) => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-[14px] font-medium">{label}
      <input key={value ?? ""} inputMode="decimal" defaultValue={value ?? ""} placeholder={hint} maxLength={8} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
        onBlur={e => { const raw = e.target.value.trim().replace(/^[−–]/, "-"); if (raw !== String(value ?? "")) onSave(raw === "" ? null : Number(raw)); }}
        className="h-8 w-20 rounded-md border border-[#C9D6DE] bg-white px-2 text-right tabular-nums outline-none focus:border-[#0E6B78]" />
    </label>
  );
}

/**
 * 현황판의 「수정·삭제」(팀장만): 한 사람의 하루를 통째로 고치거나 지운다. 지난 날짜도 고를 수 있다.
 * from~to 는 현황판이 보고 있는 기간이고, 그 안에서 기록이 있는 날을 단추로 늘어놓는다. editor 는 보고를 고치는 칸을 그린다(현황판의 DayItem).
 */
export default function MemberRecords({ member, first, dates, editor, onSaved, onClose }: {
  member: Member; /** 처음 열 날 */ first: string; /** 보고 있는 기간에서 기록이 있는 날들 */ dates: string[];
  editor: (kind: Kind, date: string, day: ReturnType<ReturnType<typeof dayIndex>["get"]>, onSaved: () => void) => ReactNode;
  onSaved: () => void; onClose: () => void;
}) {
  const { today } = useSession(), ref = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(first), [open, setOpen] = useState<Kind | "">("");
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const { data, error, reload, stale } = useRange(date, date);
  const day = useMemo(() => (data && !stale ? dayIndex(data).get(date, member.id) : null), [data, stale, date, member.id]);
  useEffect(() => { ref.current?.showModal(); }, []);
  const go = (d: string) => { if (d) { setDate(d); setOpen(""); setMsg({}); } };
  const saved = () => { reload(); onSaved(); };
  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg({});
    try { await fn(); setMsg({ ok }); saved(); } catch (e) { setMsg({ error: (e as Error).message }); } finally { setBusy(false); }
  }
  const remove = async (kind: Kind) => {
    if (!await ask(`${SURE}\n${member.name}님의 ${dateKo(date)} ${NAME[kind]} 전체가 지워져요. 현황판·통계·전체스케줄에서도 빠지고, 이 화면에서는 되돌릴 수 없어요.`)) return;
    run(() => api(`/api/admin/reports/${member.id}/${date}/${kind}`, { method: "DELETE" }), `${NAME[kind]}를 지웠어요`); setOpen("");
  };
  const number = (path: string, body: (v: number | null) => object, name: string) => (v: number | null) => {
    if (v !== null && !Number.isFinite(v)) { setMsg({ error: `${name}에는 숫자만 적어 주세요` }); return; }
    run(() => api(path, { method: "PUT", json: body(v) }), v === null ? `${name}을(를) 지웠어요` : `${name}을(를) 저장했어요`);
  };
  const about = (kind: Kind, row?: ReportRow) => {
    if (!row || !data) return "";
    if (kind === "start") return `환자 ${schedulePatients(normalizeStart(row.data), data.config.lunch).length}명`;
    const e = normalizeEnd(row.data as EndReport), n = ([["미실시", e.missed], ["추가처방", e.extra], ["토요외래", e.saturday], ["점심", e.lunch], ["상담", e.consults], ["칭찬·불만", e.feedback.filter(f => f.kind)], ["환자사건", e.incidents.filter(i => i.kind)], ["기타 활동", e.activities]] as [string, unknown[]][]).filter(([, l]) => l.length);
    return n.map(([k, l]) => `${k} ${l.length}`).join(" · ") || "적은 목록 없음";
  };
  return (
    <dialog ref={ref} onClose={e => { if (e.target === e.currentTarget) onClose(); }} aria-labelledby="records-title" className="m-auto max-h-[92dvh] w-[min(1240px,calc(100vw-2rem))] overflow-y-auto rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-t-4 border-b-[#DCE5EA] bg-white px-5 py-3" style={{ borderTopColor: PART_COLOR[(PARTS as readonly string[]).includes(member.part) ? member.part : "관리"] }}>
        <h2 id="records-title" className="mr-2 text-[18px] font-bold">{member.name} 보고 수정·삭제</h2>
        <button type="button" aria-label="전날" onClick={() => go(addDays(date, -1))} className={btn}>‹</button>
        <input type="date" aria-label="고칠 날짜" value={date} max={addDays(today, 366)} onChange={e => go(e.target.value)} className="h-9 rounded-md border border-[#C9D6DE] bg-white px-2.5 text-[15px]" />
        <button type="button" aria-label="다음 날" onClick={() => go(addDays(date, 1))} className={btn}>›</button>
        <b className="text-[15px]">{dateKo(date)}</b>
        <span aria-live="polite" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? ""}</span>
        <button type="button" onClick={() => ref.current?.close()} className={`${btn} ml-auto`}>닫기</button>
      </div>
      <div className="grid gap-3 p-5">
        {dates.length > 1 && <div role="group" aria-label="기록이 있는 날" className="flex max-h-24 flex-wrap items-center gap-1 overflow-y-auto">
          <span className="mr-1 text-[13px] text-[#5B7180]">보고 있는 기간에서 기록이 있는 날</span>
          {dates.map(d => <button key={d} type="button" aria-pressed={d === date} onClick={() => go(d)} className={`rounded border px-2 py-0.5 text-[13px] tabular-nums ${d === date ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white hover:border-[#0E6B78]"}`}>{Number(d.slice(5, 7))}.{Number(d.slice(8))}</button>)}
        </div>}
        {!day || !data ? <p className="py-6 text-[15px] text-[#5B7180]">{error ?? "불러오는 중…"}</p> : <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-[#FBF8EF] px-4 py-2.5">
            <Score key={`a${date}`} label="근태 점수" value={day.attendance ?? undefined} onSave={number(`/api/admin/attendance/${member.id}/${date}`, score => ({ score }), "근태 점수")} />
            {data.config.boardItems.map(it => <Score key={`${it.id}${date}`} label={it.label} value={day.board?.[it.id]} onSave={number(`/api/admin/board-score/${member.id}/${date}/${encodeURIComponent(it.id)}`, value => ({ value }), it.label)} />)}
            {DUTY_KEYS.filter(k => data.config.weights[k]).map(k => <Score key={`${k}${date}`} label={DUTY_LABEL[k]} hint={String(Number(autoDuties(day, data.config)[k]))} value={day.board?.[dutyId(k)]} onSave={number(`/api/admin/board-score/${member.id}/${date}/${encodeURIComponent(dutyId(k))}`, value => ({ value }), DUTY_LABEL[k])} />)}
            <span className="text-[13px] text-[#7A6B3E]">칸을 비우면 지워져요. 보내지 않음·미실시 없음은 1이 있음, 0이 없음이고, 비우면 저절로 센 값이에요</span>
          </div>
          {(["start", "end"] as Kind[]).map(kind => {
            const row = kind === "start" ? day.startRow : day.endRow, ahead = kind === "end" && date > today;
            return (
              <section key={kind} aria-label={NAME[kind]} className="rounded-lg border border-[#DCE5EA] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[16px] font-semibold">{NAME[kind]}</h3>
                  <span className="text-[14px] text-[#5B7180]">{row ? `${about(kind, row)} · ${timeKo(row.updated_at)} 저장${row.edited_by ? ` · ${row.edited_by} 수정` : ""}` : "아직 보고 없음"}</span>
                  <span className="ml-auto flex gap-1.5">
                    <button type="button" disabled={ahead} aria-expanded={open === kind} onClick={() => setOpen(open === kind ? "" : kind)} className={btn}>{open === kind ? "접기" : row ? "수정" : "새로 적기"}</button>
                    <button type="button" disabled={busy || !row} onClick={() => remove(kind)} className={danger}>보고 삭제</button>
                  </span>
                </div>
                {open === kind && <div className="mt-2.5">{editor(kind, date, day, saved)}</div>}
              </section>
            );
          })}
        </>}
      </div>
    </dialog>
  );
}
