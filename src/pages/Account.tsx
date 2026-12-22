import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { inputCls } from "../components/fields";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

export default function Account() {
  const { me, refresh, laterPin, leader } = useSession();
  const nav = useNavigate();
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  if (!me) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (f.next !== f.again) { setMsg({ error: "새 비밀번호 두 칸이 서로 달라요" }); return; }
    setBusy(true); setMsg({});
    try {
      await api("/api/me/pin", { method: "POST", json: { current: f.current, next: f.next } });
      setF({ current: "", next: "", again: "" });
      setMsg({ ok: "비밀번호를 바꿨어요" });
      const first = !!me!.must_change;
      await refresh();
      if (first) nav(me!.role === "leader" ? "/admin" : "/report");
    } catch (err) { setMsg({ error: (err as Error).message }); }
    finally { setBusy(false); }
  }
  const field = (k: keyof typeof f, label: string) => (
    <label className="grid gap-1.5 text-[15px] font-medium">
      {label}
      <input type="password" inputMode="numeric" maxLength={8} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value.replace(/\D/g, "") })} className={inputCls} />
    </label>
  );

  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <h1 className="text-[24px] font-bold tracking-[-0.02em]">비밀번호 바꾸기</h1>
      {!!me.must_change && <p className="mt-3 rounded-md bg-[#FFF4DC] px-4 py-3 text-[15px] leading-7 text-[#7A5200] [word-break:keep-all]">처음 비밀번호(0000)를 쓰고 있어요. 다른 사람이 내 이름으로 보고하지 못하게 새 번호로 바꿔 주세요.</p>}
      <form onSubmit={submit} className="mt-6 grid gap-4">
        {field("current", "지금 비밀번호")}
        {field("next", "새 비밀번호 (숫자 4~8자리)")}
        {field("again", "새 비밀번호 한 번 더")}
        {msg.error && <p role="alert" className="text-[15px] text-[#A42A22]">{msg.error}</p>}
        {msg.ok && <p className="text-[15px] text-[#0B6B4F]">{msg.ok}</p>}
        <div className="flex gap-2">
          {!!me.must_change && (
            <button type="button" onClick={() => { laterPin(); nav(leader ? "/admin" : "/report"); }} className="rounded-md border border-[#C9D6DE] bg-white px-5 py-3 font-medium">다음에 바꾸기</button>
          )}
          <button disabled={busy || !f.current || f.next.length < 4} className="flex-1 rounded-md bg-[#0E6B78] px-5 py-3 font-semibold text-white disabled:opacity-40">비밀번호 바꾸기</button>
        </div>
      </form>
    </main>
  );
}
