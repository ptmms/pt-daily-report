import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { Member } from "../domain";
import { api } from "../lib/api";
import { useExt } from "../lib/extData";
import { excelBtn } from "./ExcelBar";

/** 엑셀 메뉴의 통계 줄에 놓는 「외부데이터 올리기」. 통계의 「외부데이터」에서 올리는 것과 같은 곳에 들어간다. */
export default function ExtUpload() {
  const { items, load } = useExt(), file = useRef<HTMLInputElement>(null), live = useRef(true);
  const [busy, setBusy] = useState(""), [msg, setMsg] = useState<{ ok?: string; bad?: string[] }>({});
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const waiting = (items ?? []).filter(x => x.applied === null);
  const run = async (what: string, fn: () => Promise<{ ok?: string; bad?: string[] }>) => {
    if (busy) return;
    setBusy(what); setMsg({});
    let r: { ok?: string; bad?: string[] };
    try { r = await fn(); } catch (e) { r = { bad: [(e as Error).message] }; }
    if (live.current) { setMsg(r); setBusy(""); }
  };
  const upload = (files: File[]) => files.length > 0 && run("올리는 중…", async () => {
    const [{ uploadExternal }, { members }] = await Promise.all([import("../lib/extRead"), api<{ members: Member[] }>("/api/members")]);
    const r = await uploadExternal(files, members.map(m => m.name));
    await load();
    return { ok: r.drafts.length ? `자료 ${r.drafts.length}개를 올렸어요: ${r.drafts.map(d => d.name).join(", ")}` : "", bad: r.problems };
  });
  const apply = (on: boolean) => run("저장하는 중…", async () => { await api("/api/external/applied", { method: "PUT", json: { ids: waiting.map(x => x.id), on } }); await load(); return { ok: on ? "총평에 반영했어요. 분석의 개인별 분석 맨 아래 「총평」에서 보여요" : "총평에 넣지 않아요" }; });
  return (
    <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-[#F3F9FA] px-3 py-2 sm:ml-[30px]">
      <p className="min-w-0 flex-1 basis-64 text-[13px] leading-snug text-[#5B7180] [word-break:keep-all]"><b className="block text-[15px] font-semibold text-[#10263A]">외부데이터</b>만족도 조사처럼 다른 곳에서 받은 엑셀이에요. 여러 개를 골라도 돼요. 분석과 그래프는 <Link to="/admin/stats#ext" className="font-semibold text-[#0B5862] underline underline-offset-2">통계의 「외부데이터」</Link>에서 봐요.</p>
      <input ref={file} type="file" multiple accept=".xlsx" className="sr-only" tabIndex={-1} aria-label="외부데이터 엑셀 파일" onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ""; upload(f); }} />
      <button type="button" disabled={!!busy} onClick={() => file.current?.click()} className={`${excelBtn} border-[#0E6B78] text-[#0B5862]`}>{busy || "외부데이터 올리기"}</button>
      <div aria-live="polite" className="basis-full empty:hidden">
        {msg.ok && <p className="text-[14px] text-[#0B6B4F] [overflow-wrap:anywhere]">{msg.ok}</p>}
        {msg.bad?.map(x => <p key={x} className="text-[14px] text-[#A42A22] [overflow-wrap:anywhere]">{x}</p>)}
      </div>
      {waiting.length > 0 && !busy && (
        <div role="group" aria-label="총평에 반영" className="flex basis-full flex-wrap items-center gap-2 rounded-md bg-[#10263A] px-3 py-2 text-white">
          <p className="min-w-0 flex-1 basis-56 text-[15px] font-semibold">총평에 반영하겠습니까? <span className="text-[13px] font-normal text-white/75 [overflow-wrap:anywhere]">{waiting.map(x => x.name).join(", ")}</span></p>
          <button type="button" onClick={() => apply(true)} className="rounded-md bg-white px-5 py-1.5 text-[15px] font-bold text-[#10263A] hover:bg-[#E3F0F2]">예</button>
          <button type="button" onClick={() => apply(false)} className="rounded-md border border-white/50 px-4 py-1.5 text-[15px] font-semibold hover:bg-white/10">아니오</button>
        </div>
      )}
    </div>
  );
}
