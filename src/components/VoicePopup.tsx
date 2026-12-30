import { useEffect, useMemo, useRef, useState } from "react";
import { type EndReport, type Member, SEVERE_INCIDENTS, choiceText, dateKo, normalizeEnd } from "../domain";
import type { ReportRow } from "../lib/adminData";

/** 마감 보고에 적힌 칭찬·불만·환자사건. 처음 보는 것이 있으면 팝업으로 띄운다. */
type Entry = { key: string; date: string; who: string; part: string; kind: "칭찬" | "불만" | "사건"; title: string; body: string; severe: boolean };

const SEEN = "pt.seenVoices";
const readSeen = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(SEEN) ?? "[]")); } catch { return new Set<string>(); } };
const writeSeen = (l: string[]) => { try { localStorage.setItem(SEEN, JSON.stringify([...new Set(l)].slice(-600))); } catch { /* 막힌 저장소 */ } };

export function voiceEntries(reports: ReportRow[], members: Member[]): Entry[] {
  const byId = new Map(members.map(m => [m.id, m]));
  const out: Entry[] = [];
  for (const r of reports) {
    if (r.kind !== "end") continue;
    const m = byId.get(r.member_id);
    if (!m) continue;
    const e = normalizeEnd(r.data as EndReport);
    const base = { date: r.work_date, who: m.name, part: m.part };
    for (const f of e.feedback) {
      if (!f.kind || (!f.name.trim() && !f.reason.trim())) continue;
      out.push({ ...base, key: `${r.work_date}|${m.id}|${f.kind}|${f.name}|${f.reason}`, kind: f.kind, title: `${f.name.trim() || "환자명 없음"}${f.type ? ` (${f.type})` : ""}`, body: f.reason.trim(), severe: false });
    }
    for (const i of e.incidents) {
      if (!i.kind) continue;
      const meta = [choiceText(i.items, i.etc), i.type, i.reported ? "보고서 작성" : "보고서 안 씀"].filter(Boolean).join(" · ");
      out.push({ ...base, key: `${r.work_date}|${m.id}|사건|${i.kind}|${i.reason}`, kind: "사건", title: `${i.kind}${meta ? ` (${meta})` : ""}`, body: i.reason.trim(), severe: SEVERE_INCIDENTS.includes(i.kind) });
    }
  }
  const order = { 사건: 0, 불만: 1, 칭찬: 2 };
  return out.sort((a, b) => b.date.localeCompare(a.date) || Number(b.severe) - Number(a.severe) || order[a.kind] - order[b.kind]);
}

const badge: Record<Entry["kind"], string> = {
  칭찬: "bg-[#E4F5EA] text-[#1F6B3A] border-[#BFE3CB]",
  불만: "bg-[#FDECEA] text-[#9B2C22] border-[#F3C5BF]",
  사건: "bg-[#FFF4DC] text-[#7A5200] border-[#EFD9A6]",
};

export default function VoicePopup({ reports, members }: { reports: ReportRow[]; members: Member[] }) {
  const all = useMemo(() => voiceEntries(reports, members), [reports, members]);
  const [seen, setSeen] = useState(readSeen);
  const fresh = all.filter(e => !seen.has(e.key));
  const [open, setOpen] = useState<"new" | "all" | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const freshKey = fresh.map(e => e.key).join("\n");

  useEffect(() => { if (freshKey) setOpen(o => o ?? "new"); }, [freshKey]);
  useEffect(() => {
    if (!open) return;
    closeBtn.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  });

  function close() {
    const next = [...seen, ...all.map(e => e.key)];
    writeSeen(next); setSeen(new Set(next)); setOpen(null);
  }

  const list = open === "new" ? fresh : all;
  const count = (k: Entry["kind"]) => all.filter(e => e.kind === k).length;
  if (!all.length) return null;

  return (
    <>
      <button type="button" onClick={() => setOpen("all")}
        className="inline-flex items-center gap-1.5 rounded-md border border-[#E3D3A8] bg-[#FFFBEF] px-2.5 py-0.5 text-[14px] font-medium text-[#5E4500] hover:bg-[#FFF4D0]">
        칭찬 {count("칭찬")} · 불만 {count("불만")} · 사건 {count("사건")}
        {fresh.length > 0 && <span className="rounded-full bg-[#D93025] px-1.5 text-[12px] font-semibold text-white">새 {fresh.length}</span>}
      </button>
      {open && list.length > 0 && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#10263A]/45 p-4" onClick={close}>
          <div role="dialog" aria-modal="true" aria-labelledby="voice-title" onClick={e => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-[640px] flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-center gap-3 border-b border-[#E6ECF0] px-5 py-3.5">
              <h2 id="voice-title" className="text-[18px] font-bold tracking-[-0.02em]">{open === "new" ? "새로 올라온 칭찬·불만·환자사건" : "칭찬·불만·환자사건"}</h2>
              <span className="text-[14px] text-[#5B7180]">{list.length}건</span>
            </div>
            <ul className="grid gap-2.5 overflow-y-auto px-5 py-4">
              {list.map(e => (
                <li key={e.key} className={`rounded-lg border px-3.5 py-2.5 ${e.severe ? "border-[#C0352B] bg-[#FFF5F4]" : "border-[#E6ECF0]"}`}>
                  <div className="flex flex-wrap items-center gap-2 text-[14px]">
                    <span className={`rounded border px-2 py-px text-[13px] font-semibold ${e.severe ? "border-[#C0352B] bg-[#C0352B] text-white" : badge[e.kind]}`}>{e.kind === "사건" ? "환자사건" : e.kind}</span>
                    <b className="text-[15px]">{e.title}</b>
                    <span className="ml-auto text-[13px] text-[#6B8392]">{dateKo(e.date)} · {e.who} ({e.part})</span>
                  </div>
                  {e.body ? <p className="mt-1.5 whitespace-pre-wrap text-[15px] leading-relaxed [word-break:keep-all]">{e.body}</p>
                    : <p className="mt-1.5 text-[14px] text-[#9AACB8]">적힌 내용이 없어요.</p>}
                </li>
              ))}
            </ul>
            <div className="flex justify-end border-t border-[#E6ECF0] px-5 py-3">
              <button ref={closeBtn} type="button" onClick={close} className="rounded-md bg-[#10263A] px-5 py-2 text-[15px] font-semibold text-white hover:bg-[#1D3B52]">확인했어요</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
