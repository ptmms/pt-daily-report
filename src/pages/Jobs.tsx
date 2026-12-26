import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ExcelBar from "../components/ExcelBar";
import { inputCls } from "../components/fields";
import TodoPanel from "../components/TodoPanel";
import { type Member, PART_COLOR } from "../domain";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";
import type { Job, JobKind } from "../lib/excelJobs";
import { useSession } from "../lib/session";
import { useCap } from "../lib/xl/cap";

const excel = () => import("../lib/excelJobs");

type Person = Pick<Member, "id" | "name" | "part">;
const KINDS: [JobKind, string, string][] = [["main", "주업무", "#0E6B78"], ["sub", "보조업무", "#8A5A12"]];
/** Enter 는 넣기, Ctrl+Enter(또는 Shift+Enter)는 줄바꿈. 한글을 조합하는 중에는 아무것도 하지 않는다. */
const onEnter = (put: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
  if (e.key !== "Enter" || e.nativeEvent.isComposing || e.shiftKey) return;
  if (!e.ctrlKey) { e.preventDefault(); put(); return; }
  e.preventDefault();
  const t = e.currentTarget; t.setRangeText("\n", t.selectionStart, t.selectionEnd, "end"); t.dispatchEvent(new Event("input", { bubbles: true }));
};
const linesOf = (s: string) => Math.min(8, Math.max(2, s.split("\n").length));

/** 직무관리. 이름이 오른쪽으로 늘어서고, 위는 주업무, 아래는 보조업무다. 본인 것만 고치고 팀장은 모두의 것을 본다. */
export default function Jobs() {
  const { me, leader } = useSession(), cap = useCap(), table = useRef<HTMLElement>(null);
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [only, setOnly] = useState(0);
  const [error, setError] = useState("");
  const [draft, setDraft] = useDraft("jobs", { main: "", sub: "" });
  const [edit, setEdit] = useDraft<{ id: number; text: string } | null>("job-edit", null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { setJobs((await api<{ jobs: Job[] }>("/api/jobs")).jobs); }, []);
  useEffect(() => { load().catch(e => setError((e as Error).message)); }, [load]);
  useEffect(() => { if (leader) api<{ members: Member[] }>("/api/members").then(r => setMembers(r.members)).catch(e => setError((e as Error).message)); }, [leader]);
  // 사람과 구분마다 한 번만 나눠 둔다.
  const by = useMemo(() => { const m = new Map<string, Job[]>(); for (const j of jobs ?? []) { const k = `${j.member_id}|${j.kind}`, l = m.get(k); if (l) l.push(j); else m.set(k, [j]); } return m; }, [jobs]);
  if (!me) return null;

  const mine: Person = { id: me.id, name: me.name, part: me.part };
  const all: Person[] = leader ? [mine, ...members.filter(m => m.id !== me.id)] : [mine], shown = all.filter(m => !only || m.id === only);
  async function run(fn: () => Promise<unknown>, done?: () => void) {
    if (busy) return;
    setBusy(true); setError("");
    try { await fn(); done?.(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const down = async () => {
    const [x, { copyScreen }] = await Promise.all([excel(), import("../lib/xl/frame")]);
    x.downloadJobs(jobs ?? [], shown, table.current ? await copyScreen(table.current, "직무관리 화면") : undefined);
  };
  const up = async (file: File) => { const p = await (await excel()).planJobs(file, mine); if (!p) throw new Error("「직무관리」 시트가 없어요. 엑셀을 내려받거나 빈양식을 받아 그 모양대로 적어 주세요"); return p; };
  const blank = async () => { const [x, { download }] = await Promise.all([excel(), import("../lib/excel")]); download(x.jobBlank(mine), "직무관리_빈양식.xlsx"); };
  const add = (kind: JobKind) => { const text = draft[kind].trim(); if (text) run(() => api("/api/jobs", { method: "POST", json: { kind, text } }), () => setDraft(d => ({ ...d, [kind]: "" }))); };
  const save = () => { if (edit?.text.trim()) run(() => api(`/api/jobs/${edit.id}`, { method: "PUT", json: { text: edit.text } }), () => setEdit(null)); };
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-[14px] font-semibold ${on ? "border-[#10263A] bg-[#10263A] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`;
  const small = "rounded px-1.5 py-0.5 text-[13px]";

  return (
    <main className="mx-auto grid max-w-[1500px] grid-cols-[minmax(0,1fr)] gap-3 px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-[22px] font-bold tracking-[-0.02em]">직무관리</h1>
        <p className="text-[14px] text-[#5B7180] [word-break:keep-all]">{leader ? "모든 팀원의 업무를 볼 수 있어요. 넣고 고치는 것은 각자 자기 것만 해요." : "내 업무는 나와 팀장만 볼 수 있고, 나만 고칠 수 있어요."}</p>
        {error && <p role="alert" className="text-[15px] text-[#A42A22]">{error}</p>}
        {!cap && <ExcelBar className="ml-auto" down={down} up={up} blank={blank} disabled={!jobs} onSaved={() => { load().catch(e => setError((e as Error).message)); }} />}
      </div>
      <div className={cap ? "grid" : "grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_23rem]"}>
        <section ref={table} aria-label="업무" className="rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]">
          {leader && <div data-xl="skip" role="group" aria-label="볼 사람" className="flex flex-wrap gap-1.5 border-b border-[#E6ECF0] px-4 py-3">
            <button type="button" aria-pressed={!only} onClick={() => setOnly(0)} className={chip(!only)}>전체</button>
            {all.map(m => <button key={m.id} type="button" aria-pressed={only === m.id} onClick={() => setOnly(only === m.id ? 0 : m.id)} className={chip(only === m.id)}><span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: PART_COLOR[m.part] }} />{m.name}</button>)}
          </div>}
          {!jobs ? <p className={`p-6 text-[15px] text-[#5B7180] ${error ? "" : "animate-pulse"}`}>{error ? "불러오지 못했어요." : "불러오는 중…"}</p> : (
            <div className="overflow-x-auto rounded-lg">
              <table className="w-full border-separate border-spacing-0 text-[15px]">
                <thead><tr>
                  <th className="sticky left-0 z-10 w-[5.5rem] min-w-[5.5rem] bg-[#10263A] px-2 py-2 text-[14px] font-medium text-white">구분</th>
                  {shown.map(m => <th key={m.id} scope="col" className="min-w-[14rem] border-l border-[#DCE5EA] bg-[#F5F8FA] px-3 py-2 text-left text-[16px] font-bold" style={{ boxShadow: `inset 0 3px 0 ${PART_COLOR[m.part]}` }}>{m.name}{m.id === me.id && <span className="ml-1.5 text-[13px] font-medium text-[#5B7180]">나</span>}</th>)}
                </tr></thead>
                <tbody>{KINDS.map(([kind, label, color]) => (
                  <tr key={kind}>
                    <th scope="row" className="sticky left-0 z-10 border-t border-[#C9D6DE] px-2 py-3 align-top text-[15px] font-bold text-white" style={{ background: color }}>{label}</th>
                    {shown.map(m => {
                      const list = by.get(`${m.id}|${kind}`) ?? [], own = m.id === me.id;
                      return (
                        <td key={m.id} className="h-40 border-l border-t border-[#DCE5EA] p-2.5 align-top">
                          <ol className="grid gap-1">
                            {list.map((j, i) => own && edit?.id === j.id ? (
                              <li key={j.id} className="grid gap-1.5 rounded-md bg-[#EEF6F7] p-2">
                                <textarea aria-label={`${label} 고치기`} autoFocus rows={linesOf(edit.text)} maxLength={1000} value={edit.text} onChange={e => setEdit({ id: j.id, text: e.target.value })} onKeyDown={e => { if (e.key === "Escape") setEdit(null); else onEnter(save)(e); }} className={`${inputCls} w-full`} />
                                <span className="flex justify-end gap-1.5"><button type="button" onClick={() => setEdit(null)} className="rounded-md border border-[#C9D6DE] bg-white px-3 py-1 text-[14px]">취소</button><button type="button" disabled={busy || !edit.text.trim()} onClick={save} className="rounded-md bg-[#0E6B78] px-3 py-1 text-[14px] font-semibold text-white disabled:opacity-50">저장</button></span>
                              </li>
                            ) : (
                              <li key={j.id} className="group flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-[#F5F8FA]">
                                <span className="mt-px w-4 shrink-0 text-right text-[13px] leading-[22px] tabular-nums text-[#7C93A2]">{i + 1}</span>
                                <span className="min-w-0 flex-1 whitespace-pre-wrap leading-[22px] [overflow-wrap:anywhere]">{j.text}</span>
                                {own && !cap && <span data-xl="skip" className="flex shrink-0">
                                  <button type="button" onClick={() => setEdit({ id: j.id, text: j.text })} className={`${small} text-[#0B5862] hover:bg-[#E3F0F2]`}>수정</button>
                                  <button type="button" disabled={busy} onClick={() => confirm(`「${j.text.slice(0, 40)}」을 지울까요?`) && run(() => api(`/api/jobs/${j.id}`, { method: "DELETE" }), () => setEdit(e => (e?.id === j.id ? null : e)))} className={`${small} text-[#A42A22] hover:bg-[#FDECEA]`}>삭제</button>
                                </span>}
                              </li>
                            ))}
                          </ol>
                          {!list.length && !own && <p className="px-1.5 text-[14px] text-[#A9B8C2]">적은 내용이 없어요</p>}
                          {own && !cap && <div data-xl="skip" className="mt-2 flex items-end gap-1.5">
                            <textarea aria-label={`${label} 넣기`} rows={linesOf(draft[kind])} maxLength={1000} value={draft[kind]} placeholder={`${label}를 적고 Enter`} title="Enter 로 넣고, 줄을 바꾸려면 Ctrl+Enter" onChange={e => setDraft(d => ({ ...d, [kind]: e.target.value }))} onKeyDown={onEnter(() => add(kind))} className={`${inputCls} w-full flex-1 resize-y`} />
                            <button type="button" disabled={busy || !draft[kind].trim()} onClick={() => add(kind)} className="shrink-0 rounded-md px-3 py-1.5 text-[14px] font-semibold text-white disabled:opacity-40" style={{ background: color }}>입력</button>
                          </div>}
                        </td>
                      );
                    })}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
        {/* 오늘할일은 본인만 보는 것이라 엑셀에 넣지 않는다. */}
        {!cap && <TodoPanel />}
      </div>
    </main>
  );
}
