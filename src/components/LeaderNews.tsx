import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";

type Item = { kind: "start" | "end" | "reply" | "leave" | "half" | "event"; id?: number; date: string; at: string; edited: number; member_id: number; name: string };
const LABEL: Record<Item["kind"], string> = { start: "시작 전 보고", end: "마감 보고", reply: "지시사항 회신", leave: "휴가", half: "반차", event: "행사" };
const keyOf = (i: Item) => (i.id ? `${i.kind}-${i.id}` : `${i.kind}-${i.member_id}-${i.date}`);
const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const SHOW = 5;

/**
 * 팀장에게 새로 전달된 내용(보고·회신·휴가)을 어느 화면에서나 알린다. 20초마다 묻고,
 * 새 소식이 있으면 pt:news 를 보내 열려 있는 화면이 자료를 다시 읽게 한다.
 * 마지막으로 확인한 시각을 이 브라우저에 두어, 자리를 비운 동안 온 것도 돌아왔을 때 알린다.
 */
export default function LeaderNews({ memberId }: { memberId: number }) {
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    const store = `pt.news.${memberId}`;
    let live = true, asking = false;
    let after = "";
    try { after = localStorage.getItem(store) ?? ""; } catch { /* 막힌 저장소 */ }
    const check = async () => {
      if (asking || document.hidden) return;
      asking = true;
      try {
        const r = await api<{ at: string; items: Item[] }>(`/api/admin/news?after=${encodeURIComponent(after)}`);
        if (!live) return;
        after = r.at;
        try { localStorage.setItem(store, r.at); } catch { /* 막힌 저장소 */ }
        if (r.items.length) {
          // 같은 보고를 여러 번 고쳐 내도 한 줄로 보인다.
          setItems(old => [...new Map([...r.items, ...old].reverse().map(i => [keyOf(i), i])).values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50));
          window.dispatchEvent(new Event("pt:news"));
        }
      } catch { /* 연결이 끊기면 다음 번에 같은 시각부터 다시 묻는다 */ }
      finally { asking = false; }
    };
    check();
    const t = window.setInterval(check, 20_000);
    document.addEventListener("visibilitychange", check);
    return () => { live = false; window.clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, [memberId]);

  if (!items.length) return null;
  const close = () => setItems([]);
  return (
    <section role="status" aria-label="새로 전달된 내용" className="fixed bottom-4 right-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-lg border-l-4 border-[#0E6B78] bg-white p-4 text-[14px] shadow-[0_8px_28px_rgb(16_38_58/0.24)] print:hidden">
      <p className="text-[15px] font-bold">새로 전달된 내용 {items.length}건</p>
      <ul className="mt-1.5 grid gap-0.5">
        {items.slice(0, SHOW).map(i => (
          <li key={keyOf(i)}><b>{i.name}</b> · {md(i.date)} {LABEL[i.kind]}{i.edited ? " (고침)" : ""}</li>
        ))}
        {items.length > SHOW && <li className="text-[#5B7180]">외 {items.length - SHOW}건</li>}
      </ul>
      <p className="mt-1.5 text-[13px] text-[#5B7180]">자료를 새로 불러와 화면에 적용했어요.</p>
      <div className="mt-2.5 flex gap-2">
        <Link to={items.every(i => i.kind === "leave" || i.kind === "half" || i.kind === "event") ? "/leave" : "/admin"} onClick={close} className="rounded-md bg-[#0E6B78] px-3 py-1 font-semibold text-white">보러 가기</Link>
        <button type="button" onClick={close} className="rounded-md border border-[#C9D6DE] px-3 py-1 hover:border-[#0E6B78]">확인</button>
      </div>
    </section>
  );
}
