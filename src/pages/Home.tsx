import { useEffect, useRef, useState, type FormEvent } from "react";
import { content } from "../content";
import { type Member, PARTS, PART_COLOR, dateKo, todayKst } from "../domain";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

const CACHE = "pt.members";
const cached = (): Member[] => { try { return JSON.parse(localStorage.getItem(CACHE) ?? "[]"); } catch { return []; } };

export default function Home() {
  const { login } = useSession();
  const [members, setMembers] = useState<Member[]>(cached);
  const [error, setError] = useState("");
  const [pick, setPick] = useState<Member | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const pinRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let tries = 0, live = true;
    const load = () => api<{ members: Member[] }>("/api/members")
      .then(r => { if (!live) return; setMembers(r.members); setError(""); try { localStorage.setItem(CACHE, JSON.stringify(r.members)); } catch { /* */ } })
      .catch(e => { if (!live) return; if (++tries < 4) setTimeout(load, 1500 * tries); else if (!cached().length) setError(e.message); });
    load();
    return () => { live = false; };
  }, []);
  useEffect(() => { if (pick) pinRef.current?.focus(); }, [pick]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pick) return;
    setBusy(true); setError("");
    try {
      const r = await api<{ token: string }>("/api/login", { method: "POST", json: { memberId: pick.id, pin } });
      await login(r.token);
    } catch (err) { setError((err as Error).message); setPin(""); }
    finally { setBusy(false); }
  }

  const groups = [...PARTS, "관리"].map(p => ({ part: p, list: members.filter(m => m.part === p) })).filter(g => g.list.length);

  return (
    <main className="flex min-h-screen flex-col bg-[#F2F6F8] text-[#10263A]">
      <div className="h-1 bg-[linear-gradient(90deg,#C8102E,#E5487A_45%,#10263A)]" />
      <header className="border-b border-[#DCE5EA] bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-6 py-3">
          <img src="/hallym-logo.png" alt={content.hospital} width={277} height={34} className="h-[30px] w-auto" />
          <span className="ml-auto text-[15px] text-[#5B7180]">{dateKo(todayKst())}</span>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-6xl flex-1 content-center gap-5 px-6 py-6 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)]">
        <section className="relative flex flex-col justify-between overflow-hidden rounded-xl bg-[#10263A] px-8 py-8 text-white">
          <svg aria-hidden viewBox="0 0 200 120" className="pointer-events-none absolute -right-10 -top-6 w-64 opacity-25">
            <path d="M10 100 C60 20, 130 10, 195 30 C140 30, 80 50, 10 100Z" fill="#E5487A" />
            <path d="M30 115 C80 55, 140 45, 198 55 C140 60, 90 75, 30 115Z" fill="#C8102E" />
          </svg>
          <div className="relative">
            <p className="text-[15px] font-medium text-[#F3A9C0]">{content.hospital}</p>
            <h1 className="mt-2 text-[34px] font-bold leading-[1.2] tracking-[-0.03em] lg:text-[40px]">물리치료팀<br />일일 업무보고</h1>
            <p className="mt-4 max-w-xs text-[15px] leading-[1.75] text-[#C9D8E0] [word-break:keep-all]">
              시작 전 스케줄과 마감 실적을 올리면 팀장 현황판에 바로 모여요.
            </p>
          </div>
          <p className="relative mt-6 text-sm text-[#8FB7C4] [word-break:keep-all]">처음 비밀번호는 0000이에요. 로그인한 뒤 새 번호로 바꿔 주세요.</p>
        </section>

        <section className="rounded-xl bg-white p-6 shadow-[0_0_0_1px_#DCE5EA]">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em]">{pick ? `${pick.name}님, 비밀번호를 넣어 주세요` : "이름을 골라 주세요"}</h2>
          {error && <p role="alert" className="mt-3 rounded-md bg-[#FDECEA] px-4 py-2.5 text-[15px] text-[#A42A22]">{error}</p>}

          {pick ? (
            <form onSubmit={submit} className="mt-6 grid max-w-sm gap-4">
              <label className="grid gap-2 text-[15px] font-medium">
                비밀번호 (숫자)
                <input
                  ref={pinRef} type="password" inputMode="numeric" autoComplete="current-password" maxLength={8}
                  value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ""))}
                  className="rounded-md border border-[#C9D6DE] bg-white px-4 py-3 text-[22px] tracking-[0.4em] outline-none focus:border-[#0E6B78] focus:ring-2 focus:ring-[#0E6B78]/25"
                />
              </label>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setPick(null); setPin(""); setError(""); }} className="rounded-md border border-[#C9D6DE] bg-white px-5 py-3 font-medium">다른 이름</button>
                <button disabled={busy || pin.length < 4} className="flex-1 rounded-md bg-[#0E6B78] px-5 py-3 font-semibold text-white disabled:opacity-40">
                  {busy ? "확인 중…" : "로그인"}
                </button>
              </div>
            </form>
          ) : (
            <div className="mt-5 grid gap-x-5 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
              {groups.map(g => (
                <div key={g.part} className={g.part === "관리" ? "sm:col-span-2 lg:col-span-3" : ""}>
                  <p className="mb-2 flex items-center gap-2 border-b pb-1.5 text-[15px] font-semibold" style={{ color: PART_COLOR[g.part], borderColor: `${PART_COLOR[g.part]}40` }}>
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: PART_COLOR[g.part] }} />
                    {g.part}
                  </p>
                  <div className={g.part === "관리" ? "grid gap-x-5 gap-y-2 sm:grid-cols-2 lg:grid-cols-3" : "grid gap-2"}>
                    {g.list.map(m => (
                      <button key={m.id} onClick={() => setPick(m)} data-nav
                        className="rounded-md border border-[#D5E0E6] bg-white px-4 py-2.5 text-left text-[16px] font-medium hover:border-[#0E6B78] hover:bg-[#F2F8F9] focus-visible:outline-2 focus-visible:outline-[#0E6B78]">
                        {m.name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {!members.length && !error && <p className="text-[#5B7180]">명단을 불러오는 중…</p>}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
