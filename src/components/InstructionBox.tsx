import { useEffect, useState } from "react";
import { timeKo } from "../domain";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";

export type Instruction = { id: number; work_date: string; text: string; sent_by: string; sent_at: string; reply: string; reply_at: string | null };

/** 일일 보고 맨 위, 날짜 칸 옆(같은 높이): 그날 받은 팀장 지시사항과 회신 칸. */
export default function InstructionBox({ date, canReply }: { date: string; canReply: boolean }) {
  const [list, setList] = useState<Instruction[] | null>(null);
  const [drafts, setDrafts] = useDraft<Record<number, string>>("replies", {});
  const [msg, setMsg] = useState<Record<number, { ok?: string; error?: string }>>({});
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    setList(null);
    const load = () => api<{ instructions: Instruction[] }>(`/api/instructions?date=${date}`)
      .then(r => { if (!live) return; setList(prev => (JSON.stringify(prev) === JSON.stringify(r.instructions) ? prev : r.instructions)); })
      .catch(() => live && setList(l => l ?? []));
    load();
    // 팀장이 새로 보낸 지시사항이 있으면 화면이 열려 있는 동안 1분마다 확인해 보여 준다.
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60_000);
    window.addEventListener("pt:instructions", load);
    return () => { live = false; clearInterval(t); window.removeEventListener("pt:instructions", load); };
  }, [date]);

  async function save(it: Instruction) {
    const reply = (drafts[it.id] ?? it.reply).trim();
    setBusy(it.id); setMsg(m => ({ ...m, [it.id]: {} }));
    try {
      const r = await api<{ reply_at: string | null }>(`/api/instructions/${it.id}/reply`, { method: "PUT", json: { reply } });
      setList(l => l?.map(x => (x.id === it.id ? { ...x, reply, reply_at: r.reply_at } : x)) ?? l);
      setDrafts(d => { const n = { ...d }; delete n[it.id]; return n; });
      setMsg(m => ({ ...m, [it.id]: { ok: reply ? "회신을 보냈어요" : "회신을 비웠어요" } }));
    } catch (e) { setMsg(m => ({ ...m, [it.id]: { error: (e as Error).message } })); }
    finally { setBusy(null); }
  }

  const has = !!list && list.length > 0;
  const waiting = list?.filter(i => !i.reply).length ?? 0;

  return (
    <section aria-label="팀장 지시사항" aria-live="polite"
      className={`overflow-hidden rounded-lg ${has ? "border-2 border-[#D93025] bg-[#FFF3F1] shadow-[0_2px_10px_rgba(217,48,37,0.15)]" : "border border-dashed border-[#C9D6DE] bg-white/60"}`}>
      <h4 className={`flex min-h-[38px] flex-wrap items-center gap-x-2 px-3 py-1 text-[15px] font-bold ${has ? "bg-[#D93025] text-white" : "text-[#7C93A2]"}`}>
        {has && <span aria-hidden className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-70 motion-reduce:hidden" /><span className="relative inline-flex h-2 w-2 rounded-full bg-white" /></span>}
        팀장 지시사항
        {has && <span className="rounded-full bg-white px-2 text-[13px] font-bold text-[#D93025]">{list!.length}건</span>}
        {has && waiting > 0 && canReply && <span className="ml-auto text-[13px] font-semibold">회신 기다리는 중 {waiting}건</span>}
        {list === null && <span className="text-[13px] font-normal">불러오는 중…</span>}
        {list?.length === 0 && <span className="text-[13px] font-normal">받은 지시사항이 없어요</span>}
      </h4>
      {has && (
        <div className="grid max-h-[7.5rem] gap-1.5 overflow-y-auto p-1.5">
          {list!.map(it => {
            const draft = drafts[it.id] ?? it.reply;
            const changed = draft.trim() !== it.reply;
            return (
              <div key={it.id} className="grid items-start gap-x-3 gap-y-1 rounded-md bg-white px-2.5 py-1.5 shadow-[0_0_0_1px_#F5C2BD] sm:grid-cols-[minmax(0,1fr)_minmax(14rem,1fr)]">
                <div className="min-w-0">
                  <p className="whitespace-pre-wrap text-[16px] font-bold leading-snug text-[#C5221F] [word-break:keep-all]">{it.text}</p>
                  <p className="text-[12px] text-[#9A6B66]">
                    {it.sent_by} · {timeKo(it.sent_at)}
                    <span aria-live="polite" className={`ml-2 ${msg[it.id]?.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>
                      {msg[it.id]?.error ?? msg[it.id]?.ok ?? (it.reply_at ? `${timeKo(it.reply_at)} 회신함` : "")}
                    </span>
                  </p>
                </div>
                <div className="flex items-start gap-1.5">
                  <textarea rows={1} data-reply={it.id} value={draft} disabled={!canReply} aria-label="회신" placeholder="회신 내용을 적어 주세요"
                    onChange={e => setDrafts(d => ({ ...d, [it.id]: e.target.value }))}
                    className="min-w-0 flex-1 resize-y rounded-md border border-[#C9D6DE] bg-[#F7FBFC] px-2 py-1 text-[14px] text-[#10263A] outline-none focus:border-[#0E6B78] focus:bg-white" />
                  {canReply && (
                    <button type="button" onClick={() => save(it)} disabled={busy === it.id || !changed}
                      className="shrink-0 rounded-md bg-[#0E6B78] px-3 py-1 text-[14px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-40">
                      {busy === it.id ? "보내는 중…" : "회신 보내기"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
