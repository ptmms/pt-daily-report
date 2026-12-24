import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { Goal, JournalEntry, JournalItem } from "../domain";
import { api } from "../lib/api";
import { connect, connected, disconnect, loadGis, syncEvents, toEvents } from "../lib/gcal";

type Data = { clientId: string; calendarId: string; entries: JournalEntry[]; goals: Goal[] };
const btn = "rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 text-[13px] hover:border-[#0E6B78]";

/** 구글 캘린더 자동 연동. 한 번 연결하면 이 화면에서 일지가 바뀔 때마다(stamp) 저절로 맞춘다. */
export default function GoogleSync({ stamp, items }: { stamp: string; items: JournalItem[] }) {
  const [clientId, setClientId] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const running = useRef(false), again = useRef(false), itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    let live = true;
    api<{ clientId: string }>("/api/journal/google/setting").then(r => {
      if (!live) return;
      setClientId(r.clientId); setOn(connected(r.clientId));
      if (r.clientId) loadGis().catch(e => live && setMsg({ error: (e as Error).message }));
    }).catch(e => live && setMsg({ error: (e as Error).message }));
    return () => { live = false; };
  }, []);

  const sync = useCallback(async () => {
    // 맞추는 중에 또 바뀌면, 끝난 뒤 한 번 더 맞춘다.
    if (running.current) { again.current = true; return; }
    running.current = true; setBusy(true); setMsg({});
    try {
      let n;
      do {
        again.current = false;
        const d = await api<Data>("/api/journal/google");
        n = await syncEvents(toEvents(d.entries, d.goals, itemsRef.current), d.calendarId, calendarId => api("/api/journal/google/calendar", { method: "PUT", json: { calendarId } }));
      } while (again.current);
      const t = new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
      setMsg({ ok: `${t} 맞춤${n.saved ? ` · ${n.saved}건 저장` : ""}${n.removed ? ` · ${n.removed}건 지움` : ""}` });
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { running.current = false; setBusy(false); if (clientId) setOn(connected(clientId)); }
  }, [clientId]);

  useEffect(() => {
    if (!on || !stamp) return;
    const t = window.setTimeout(sync, 1000);
    return () => window.clearTimeout(t);
  }, [on, stamp, items, sync]);

  if (clientId === null) return msg.error ? <p role="alert" className="text-[14px] text-[#A42A22]">{msg.error}</p> : null;
  if (!clientId) return <p className="text-[14px] text-[#4C6373]">자동 연동을 쓰려면 <Link to="/admin/settings#google" className="font-semibold text-[#0E6B78] underline">설정</Link>에서 구글 클라이언트 ID를 한 번 넣어 주세요.</p>;

  const start = () => {
    setMsg({});
    connect(clientId).then(() => setOn(true)).catch(e => setMsg({ error: (e as Error).message }));
  };
  return (
    <div>
      <p className="text-[14px] font-semibold">자동 연동</p>
      <p className="text-[14px] text-[#4C6373]">{on ? "연결돼 있어요. 이 화면에서 일지와 중점사항을 바꾸면 구글 캘린더의 「물리치료팀 팀장일지」 달력에 저절로 저장돼요." : "연결하면 일지와 중점사항이 구글 캘린더의 「물리치료팀 팀장일지」 달력에 저절로 저장돼요. 연결은 약 1시간 이어지고, 새로고침하면 다시 눌러야 해요."}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {on ? <>
          <button type="button" disabled={busy} onClick={sync} className={`${btn} disabled:opacity-50`}>{busy ? "맞추는 중…" : "지금 맞추기"}</button>
          <button type="button" disabled={busy} onClick={() => { disconnect(); setOn(false); setMsg({}); }} className={`${btn} disabled:opacity-50`}>연결 끊기</button>
        </> : <button type="button" onClick={start} className="rounded-md bg-[#0E6B78] px-4 py-1.5 text-[14px] font-semibold text-white">구글 캘린더 연결</button>}
        <span role="status" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok}</span>
      </div>
      <p className="mt-1 text-[13px] text-[#7C93A2]">일지에서 구글로만 저장해요. 고칠 때는 이 화면에서 고쳐 주세요.</p>
    </div>
  );
}
