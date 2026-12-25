import { type ReactNode, useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { num } from "../domain";
import { api, token } from "../lib/api";
import { useSession } from "../lib/session";

/** 수락을 기다리는 하루치 기타 활동. points 는 제안 점수, basis 는 보고 있던 내용. */
export type PendingActivity = { memberId: number; name: string; date: string; points: number; basis: string };
export const signed = (n: number) => `${n > 0 ? "+" : ""}${num(n)}점`;

/** 수락했거나 되돌렸다. 창을 닫을 때 물을지 정하는 useCloseGuard 가 다시 센다. */
const DECIDED = "pt:activity";
export const activityDecided = () => { window.dispatchEvent(new Event(DECIDED)); };
const loadPending = () => api<{ items: PendingActivity[] }>("/api/admin/activity/pending").then(r => r.items);

/** 제안 점수 그대로 한꺼번에 수락한다. 그 사이 내용이 바뀐 것은 서버가 빼고 몇 건인지 알려 준다. */
export const acceptActivities = (items: PendingActivity[]) =>
  api<{ saved: number; changed: number }>("/api/admin/activity/accept", { method: "POST", json: { items: items.map(({ memberId, date, basis }) => ({ memberId, date, basis })) } }).finally(activityDecided);

/** 수락 전인 기타 활동이 있을 때 묻는 창. 「적용」이 골라져 있어 Enter 만 치면 모두 수락하고 닫는다. */
export function AcceptDialog({ items, onDone, onCancel }: { items: PendingActivity[]; /** applied: 수락했는가 */ onDone: (applied: boolean) => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), go = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { ref.current?.showModal(); go.current?.focus(); }, []);
  const apply = async () => {
    setBusy(true); setError("");
    try { await acceptActivities(items); onDone(true); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); if (!busy) onCancel(); }} aria-labelledby="accept-title" onKeyDown={e => { if (e.key === "Enter" && e.repeat) e.preventDefault(); }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="border-t-4 border-[#0E6B78] p-6">
        <h2 id="accept-title" className="text-[18px] font-bold leading-relaxed [word-break:keep-all]">기타활동에 대한 수락이 있습니다. 일괄수락하겠습니다.</h2>
        <ul className="mt-3 grid max-h-52 gap-1 overflow-y-auto rounded-md bg-[#F5F8FA] px-3 py-2 text-[15px]">
          {items.map(x => <li key={`${x.date}|${x.memberId}`} className="flex gap-2 tabular-nums"><span className="text-[#5B7180]">{Number(x.date.slice(5, 7))}월 {Number(x.date.slice(8))}일</span><span>{x.name}</span><b className={`ml-auto ${x.points < 0 ? "text-[#B3261E]" : "text-[#1F7A45]"}`}>{signed(x.points)}</b></li>)}
        </ul>
        {error && <p role="alert" className="mt-2 text-[14px] text-[#A42A22]">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => onDone(false)} className="rounded-md border border-[#C9D6DE] px-5 py-2.5 text-[15px] hover:border-[#10263A]">미적용</button>
          <button ref={go} type="button" aria-disabled={busy} onClick={() => { if (!busy) apply(); }} className="rounded-md bg-[#0E6B78] px-7 py-2.5 text-[16px] font-semibold text-white outline-offset-2 hover:bg-[#0B5862] focus:outline-3 focus:outline-[#A9D3D9]">{busy ? "적용하는 중…" : "적용"}</button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * 기타 활동 상세 내용을 닫을 때(접기, 다른 칸 열기, 다른 메뉴로 가기) 수락 전인 것이 있으면 먼저 묻는다. 팀장에게만 묻는다.
 * close(then): 물을 것이 없으면 바로 then 을 부른다. open 은 지금 상세 내용이 펴져 있는가.
 */
export function useActivityGate(pending: PendingActivity[], open: boolean, onSaved: () => void): { close: (then: () => void) => void; dialog: ReactNode } {
  const { leader } = useSession(), need = leader && open && pending.length > 0;
  const [ask, setAsk] = useState<{ items: PendingActivity[]; then: () => void } | null>(null);
  const way = useBlocker(({ currentLocation, nextLocation }) => need && currentLocation.pathname !== nextLocation.pathname);
  const leaving = way.state === "blocked";
  // 막아 둔 사이에 물을 것이 없어졌으면 그대로 보낸다.
  useEffect(() => { if (way.state === "blocked" && !need) way.proceed(); }, [way, need]);
  const dialog = ask ? <AcceptDialog items={ask.items} onCancel={() => setAsk(null)} onDone={ok => { setAsk(null); ask.then(); if (ok) onSaved(); }} />
    : leaving && need ? <AcceptDialog items={pending} onCancel={() => way.reset()} onDone={() => way.proceed()} /> : null;
  return { close: then => (need ? setAsk({ items: pending, then }) : then()), dialog };
}

/**
 * 팀장이 로그인했을 때와 나갈 때(로그아웃, 창의 X) 수락 전인 기타 활동을 묻는다.
 * 브라우저는 X 를 누른 순간에 우리 창을 띄우지 못하게 하므로, 먼저 브라우저의 확인창으로 멈춘다. 「취소」를 누르면 적용·미적용 창이 뜬다.
 */
export function useLeaveGuard(logout: () => void): { leave: () => void; dialog: ReactNode } {
  const { leader } = useSession();
  const [ask, setAsk] = useState<{ items: PendingActivity[]; how: "login" | "logout" | "close" } | null>(null), [bye, setBye] = useState("");
  // count: 지금 수락 전인 건수, passed: 이미 답한 건수(그대로면 다시 묻지 않는다), reload: 새로고침은 막지 않는다
  const now = useRef({ count: 0, passed: 0, reload: 0 });
  useEffect(() => {
    if (!leader) return;
    let live = true;
    const s = now.current;
    const check = () => { if (document.visibilityState === "visible") loadPending().then(l => { if (!live) return; s.count = l.length; if (s.count < s.passed) s.passed = s.count; }).catch(() => {}); };
    const key = (e: KeyboardEvent) => { if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")) s.reload = Date.now(); };
    const before = (e: BeforeUnloadEvent) => {
      if (s.count <= s.passed || Date.now() - s.reload < 1500) return;
      e.preventDefault(); e.returnValue = "";
      // 확인창이 떠 있는 동안은 멈춰 있다가, 「취소」로 남았을 때만 이어진다.
      setTimeout(() => { loadPending().then(items => { if (!live) return; s.count = items.length; if (items.length) setAsk({ items, how: "close" }); }).catch(() => {}); }, 50);
    };
    check();
    // 로그인하고 처음 한 번은 바로 묻는다. 같은 창에서 새로고침하면 다시 묻지 않는다.
    const mark = "pt.asked", me = token.get();
    let asked = false;
    try { asked = sessionStorage.getItem(mark) === me; } catch { /* 막힌 저장소 */ }
    if (!asked) loadPending().then(items => {
      if (!live) return;
      try { sessionStorage.setItem(mark, me); } catch { /* 막힌 저장소 */ }
      if (items.length) setAsk(a => a ?? { items, how: "login" });
    }).catch(() => {});
    const timer = setInterval(check, 30_000);
    addEventListener(DECIDED, check); addEventListener("keydown", key, true); addEventListener("beforeunload", before); document.addEventListener("visibilitychange", check);
    return () => { live = false; clearInterval(timer); removeEventListener(DECIDED, check); removeEventListener("keydown", key, true); removeEventListener("beforeunload", before); document.removeEventListener("visibilitychange", check); };
  }, [leader]);
  const leave = async () => {
    // 물어보지 못해도 로그아웃은 된다.
    const items = leader ? await loadPending().catch(() => []) : [];
    if (items.length) setAsk({ items, how: "logout" }); else logout();
  };
  const done = (applied: boolean) => {
    const how = ask!.how, s = now.current;
    s.passed = s.count = applied ? 0 : ask!.items.length; setAsk(null);
    if (how === "logout") { logout(); return; }
    // 로그인할 때 미룬 것은 닫을 때 다시 묻는다.
    if (how === "login") { s.passed = 0; if (applied) window.dispatchEvent(new Event("pt:news")); return; }
    // 브라우저가 허락하면 창을 닫고, 아니면 이제 X 를 눌러도 된다고 알린다.
    window.close();
    setTimeout(() => setBye(applied ? "모두 수락했어요. 이제 창을 닫으셔도 돼요." : "수락하지 않고 두었어요. 이제 창을 닫으셔도 돼요."), 300);
  };
  useEffect(() => { if (!bye) return; const t = setTimeout(() => setBye(""), 8000); return () => clearTimeout(t); }, [bye]);
  const dialog = ask ? <AcceptDialog items={ask.items} onCancel={() => setAsk(null)} onDone={done} />
    : bye ? <p role="status" className="fixed left-1/2 top-20 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg bg-[#10263A] px-5 py-3 text-[16px] font-semibold text-white shadow-xl">{bye}</p> : null;
  return { leave, dialog };
}
