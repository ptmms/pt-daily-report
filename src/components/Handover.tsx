import { useEffect, useMemo, useRef, useState } from "react";
import { type Config, MAIN_TX, MEMO_MAX, PATIENT_TYPES, type StartReport } from "../domain";
import { copy } from "../lib/copy";
import { clock, handCells, handRows, handText, maskRows } from "../lib/handover";

const line = "rounded-md border border-[#C9D6DE] bg-white px-4 py-2 text-[15px] font-medium hover:border-[#0E6B78] disabled:opacity-50";
const COLS = [...PATIENT_TYPES, ...MAIN_TX, "장비", "미실시"];
const tone = (c: string) => (c === "외래" || c === "입원" ? "bg-[#FFFBE6]" : c === "Dys" || c === "CCR" ? "bg-[#F2F4F6]" : c === "장비" ? "bg-[#EFFAF1]" : c === "미실시" ? "bg-[#FDEDF3]" : "");

/** 이 글꼴에서 한글은 영문 두 칸이라 칸이 맞는다. */
const MONO = "D2Coding, '굴림체', GulimChe, '돋움체', DotumChe, 'Noto Sans Mono CJK KR', monospace";

/** 글만 인쇄한다. 화면의 다른 것이 섞이지 않게 숨은 창에 줄 없는 표로 넣어 인쇄하고 지운다. */
function printRows(title: string, cells: string[][]) {
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.append(f);
  const w = f.contentWindow!, d = w.document, h = d.createElement("h1"), t = d.createElement("table");
  d.title = h.textContent = `인수인계 · ${title}`;
  d.body.style.cssText = "font:11.5pt/1.5 'Malgun Gothic','맑은 고딕',sans-serif;margin:0";
  h.style.cssText = "font-size:14pt;margin:0 0 10pt";
  t.style.cssText = "border-collapse:collapse";
  for (const l of cells) {
    const r = t.insertRow();
    l.forEach((c, i) => {
      const td = r.insertCell(), end = i === l.length - 1;
      td.textContent = c;
      // 마지막 칸(메모)만 길면 줄을 바꾼다.
      td.style.cssText = `padding:3pt ${end ? 0 : 20}pt 3pt 0;text-align:left;vertical-align:top;border-bottom:.5pt solid #ccc;${end ? "word-break:keep-all" : "white-space:nowrap"}`;
    });
  }
  d.body.append(h, t);
  w.addEventListener("afterprint", () => setTimeout(() => f.remove(), 0));
  w.focus(); w.print();
}

/** 인수인계. 가로는 스케줄 항목과 메모, 세로는 환자이다. onChange 가 없으면(지난 날짜) 메모를 고치지 못하고 보기와 출력만 한다. */
export default function Handover({ start, config, title, file, onChange, onSave, onClose }: { start: StartReport; config: Config; title: string; /** 텍스트 파일 이름 */ file: string; onChange?: (s: StartReport) => void; /** 적은 메모를 지금 저장한다. 저장했으면 빈 글, 못 했으면 까닭 */ onSave?: () => Promise<string>; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [msg, setMsg] = useState("");
  // 비식별을 켜면 표와 글, 복사·저장·인쇄에 모두 가린 이름이 나온다. 가린 글이 저장되지 않게 메모는 그동안 고치지 못한다.
  const [masked, setMasked] = useState(false), canMemo = !!onChange && !masked;
  const rows = useMemo(() => { const l = handRows(start, config); return masked ? maskRows(l) : l; }, [start, config, masked]), text = useMemo(() => handText(title, rows), [title, rows]);
  useEffect(() => { ref.current?.showModal(); }, []);
  const setMemo = (t: string, i: number, memo: string) => { setMsg(""); setBad(false); onChange?.({ ...start, slots: { ...start.slots, [t]: start.slots[t].map((p, j) => (j === i ? { ...p, memo: memo || undefined } : p)) } }); };
  const [saving, setSaving] = useState(false), [bad, setBad] = useState(false);
  const saveMemo = async () => {
    setSaving(true); setMsg("");
    const why = await onSave!();
    setSaving(false); setBad(!!why); setMsg(why || "메모까지 저장했어요. 인수인계를 다시 열면 그대로 있어요");
  };
  const save = () => {
    // 메모장에서 한글이 깨지지 않게 BOM 을 붙이고 윈도우 줄바꿈으로 쓴다.
    const url = URL.createObjectURL(new Blob(["\ufeff", text.replace(/\n/g, "\r\n")], { type: "text/plain;charset=utf-8" })), a = document.createElement("a");
    a.href = url; a.download = `${file}.txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMsg("텍스트 파일로 저장했어요");
  };
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="hand-title" className="m-auto max-h-[calc(100dvh-2rem)] w-[min(80rem,calc(100vw-2rem))] overflow-hidden rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-3 border-t-4 border-[#10263A] p-5">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="hand-title" className="text-[20px] font-bold">인수인계</h2>
          <span className="text-[15px] text-[#5B7180]">{title} · 환자 {rows.length}명</span>
          <button type="button" aria-label="닫기" onClick={() => ref.current?.close()} className="ml-auto px-2 text-[22px] leading-none text-[#5B7180] hover:text-[#10263A]">×</button>
        </div>
        {!rows.length ? <p className="rounded-md bg-[#F5F8FA] px-4 py-8 text-center text-[15px] text-[#5B7180]">시작 전 보고에 적은 환자가 없어요. 스케줄에 환자 이름을 먼저 적어 주세요.</p> : <>
          <div className="min-h-32 flex-1 overflow-auto rounded-lg border border-[#DCE5EA]">
            <table className="w-full min-w-[72rem] border-collapse text-[14px]">
              <thead className="sticky top-0 z-10 bg-[#EAF0F3] text-[13px] text-[#3B5566]"><tr>
                <th scope="col" className="w-20 py-1.5 pl-3 text-left font-semibold">시간</th><th scope="col" className="w-32 px-2 text-left font-semibold">환자이름</th>
                {COLS.map(c => <th key={c} scope="col" className={`${c === "장비" ? "w-24" : "w-[4.5rem]"} pl-3 text-left font-semibold`}>{c}</th>)}
                <th scope="col" className="px-3 text-left font-semibold">메모</th>
              </tr></thead>
              <tbody>
                {rows.map(({ t, i, p, equip }) => (
                  <tr key={`${t}|${i}`} className="border-t border-[#E6ECF0]">
                    <td className="pl-3 font-semibold tabular-nums text-[#3B5566]">{clock(t)}</td>
                    <th scope="row" className="px-2 text-left font-semibold">{p.name.trim()}</th>
                    {COLS.map(c => {
                      const on = c === p.type || p.tx.includes(c) || (c === "장비" && !!equip) || (c === "미실시" && !!p.missed);
                      return <td key={c} className={`pl-3 text-left font-bold text-[#0B5862] ${tone(c)}`}>{on && c === "장비" ? <span className="whitespace-nowrap font-semibold">{equip}</span> : on && <><span aria-hidden>✓</span><span className="sr-only">{c}</span></>}</td>;
                    })}
                    <td className="px-2 py-1"><input value={p.memo ?? ""} maxLength={MEMO_MAX} readOnly={!canMemo} aria-label={`${clock(t)} ${p.name.trim()} 메모`} placeholder={canMemo ? "전달할 내용" : ""} onChange={e => setMemo(t, i, e.target.value)}
                      onKeyDown={e => {
                        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                        e.preventDefault();
                        const all = [...(ref.current?.querySelectorAll<HTMLInputElement>("td input") ?? [])];
                        all[all.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1)]?.focus();
                      }} className="h-8 w-full rounded border border-[#DCE5EA] bg-white px-2 outline-none focus:border-[#0E6B78] read-only:border-transparent" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="grid gap-1 text-[14px] font-semibold">출력할 텍스트
            <textarea readOnly wrap="off" style={{ fontFamily: MONO }} value={text} rows={Math.min(8, rows.length + 2)} className="w-full resize-y rounded-md border border-[#C9D6DE] bg-[#F9FBFC] px-3 py-2 text-[14px] font-normal leading-relaxed" />
          </label>
        </>}
        <div className="flex flex-wrap items-center gap-2">
          <span aria-live="polite" className={`text-[14px] ${bad && msg ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg || (masked ? "이름 가운데를 가렸어요. 복사, 저장, 인쇄에도 그대로 나와요. 메모를 고치려면 비식별을 꺼 주세요" : onChange && rows.length ? "메모를 적은 뒤 「저장」을 누르세요" : "")}</span>
          <span className="ml-auto flex flex-wrap gap-2">
            {onSave && <button type="button" disabled={!canMemo || !rows.length || saving} onClick={saveMemo} title="적은 메모를 저장해요. 전체스케줄에는 이름 옆에 M 으로 보여요" className="rounded-md bg-[#C2447A] px-6 py-2 text-[15px] font-semibold text-white hover:bg-[#A73565] disabled:opacity-50">{saving ? "저장 중…" : "저장"}</button>}
            <button type="button" disabled={!rows.length} aria-pressed={masked} onClick={() => { setMsg(""); setBad(false); setMasked(m => !m); }} title={masked ? "이름을 다시 모두 보여요" : "환자 이름의 가운데를 *로 가려요 (김*동)"}
              className={masked ? "rounded-md border border-[#10263A] bg-[#10263A] px-4 py-2 text-[15px] font-semibold text-white" : line}>{masked ? "✓ 비식별" : "비식별"}</button>
            <button type="button" disabled={!rows.length} onClick={async e => { const near = e.currentTarget.parentElement!; setMsg((await copy(text, near)) ? "텍스트를 복사했어요. 붙여넣기 하면 돼요" : "복사하지 못했어요. 위의 글을 직접 골라 복사해 주세요"); }} className={line}>복사</button>
            <button type="button" disabled={!rows.length} onClick={save} className={line}>텍스트 파일로 저장</button>
            <button type="button" disabled={!rows.length} onClick={() => printRows(title, handCells(rows))} className="rounded-md bg-[#0E6B78] px-6 py-2 text-[15px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-50">인쇄</button>
          </span>
        </div>
      </div>
    </dialog>
  );
}
