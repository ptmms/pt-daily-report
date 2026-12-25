import { useEffect, useState } from "react";
import { accessName } from "../domain";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

type Access = { added: string[]; removed: string[]; current: string[] };

/** 팀장이 내 권한을 바꾸면 어느 화면에서나 알린다. 20초마다 묻고, 「확인」을 눌러야 사라진다(다른 PC 에서도 다시 뜨지 않는다). */
export default function AccessNews() {
  const { refresh } = useSession();
  const [a, setA] = useState<Access | null>(null);
  useEffect(() => {
    let live = true, asking = false, last = "";
    const check = async () => {
      if (asking || document.hidden) return;
      asking = true;
      try {
        const r = await api<Access>("/api/me/access"), key = JSON.stringify(r);
        if (!live || key === last) return;
        // 메뉴와 권한 표시를 바로 바꾼다.
        if (last || r.added.length || r.removed.length) refresh();
        last = key; setA(r);
      } catch { /* 다음 번에 다시 */ }
      finally { asking = false; }
    };
    check();
    const t = window.setInterval(check, 20_000);
    document.addEventListener("visibilitychange", check);
    return () => { live = false; window.clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, [refresh]);
  if (!a || (!a.added.length && !a.removed.length)) return null;
  const ok = () => { api("/api/me/access", { method: "POST", json: { current: a.current } }).catch(() => { /* 다음에 다시 뜬다 */ }); setA(null); };
  const list = (title: string, l: string[], cls: string) => l.length > 0 && <div className="mt-2.5"><p className={`text-[14px] font-semibold ${cls}`}>{title}</p><ul className="mt-0.5 grid gap-0.5 text-[15px]">{l.map(k => <li key={k}>· {accessName(k)}</li>)}</ul></div>;
  return (
    <section role="alert" aria-label="권한 변경 알림" className="fixed inset-x-4 top-24 z-50 mx-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl border-t-4 border-[#B7791F] bg-white p-5 shadow-[0_12px_40px_rgb(16_38_58/0.32)] print:hidden">
      <h2 className="text-[17px] font-bold">권한이 바뀌었어요</h2>
      {list("새로 받은 권한", a.added, "text-[#0B6B4F]")}
      {list("없어진 권한", a.removed, "text-[#A42A22]")}
      <div className="mt-4 text-right"><button type="button" onClick={ok} className="rounded-md bg-[#0E6B78] px-6 py-2 text-[15px] font-semibold text-white hover:bg-[#0B5862]">확인</button></div>
    </section>
  );
}
