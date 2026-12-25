import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { readKeep, writeKeep } from "../lib/draft";
import { useSession } from "../lib/session";
import { AUTO_HOURS, KAKAO_DEFAULT, type Limit, type NoShowRow, SMS_DEFAULT, SMS_MAX, type SmsAuto, type SmsLog, fillKakao, fillText, limitText, phoneText, smsBytes } from "../noshow";
import { inputCls } from "./fields";

const line = "h-9 rounded-md border border-[#C9D6DE] bg-white px-3 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-50";
const fill = "h-9 rounded-md bg-[#0E6B78] px-4 text-[14px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-50";
const TEXT_KEY = "pt.sms.text";
/** 보낼 내용. 적는 대로 이 브라우저에 남아 다음에도 그대로 나온다. */
function useText() {
  const [text, set] = useState(() => { try { return localStorage.getItem(TEXT_KEY) || SMS_DEFAULT; } catch { return SMS_DEFAULT; } });
  return [text, (v: string) => { set(v); try { localStorage.setItem(TEXT_KEY, v); } catch { /* 저장소가 막힌 브라우저 */ } }] as const;
}

/** 문자 내용 칸. {이름}, {횟수} 를 넣는 단추와 길이, 미리보기가 붙는다. */
function TextBox({ value, onChange, name, count, label, plain }: { /** 카카오톡처럼 글자 수로 요금이 갈리지 않을 때 */ plain?: boolean; value: string; onChange: (v: string) => void; name: string; count: number; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null), shown = fillText(value, name, count), n = smsBytes(shown);
  const put = (w: string) => {
    const el = ref.current, a = el?.selectionStart ?? value.length, b = el?.selectionEnd ?? a;
    onChange((value.slice(0, a) + w + value.slice(b)).slice(0, SMS_MAX));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + w.length, a + w.length); });
  };
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">{label}
        {[["{이름}", "환자 이름 넣기"], ["{횟수}", "부도횟수 넣기"]].map(([w, l]) => <button key={w} type="button" onClick={() => put(w)} className="rounded border border-[#C9D6DE] bg-white px-2 py-0.5 text-[13px] text-[#0B5862] hover:border-[#0E6B78]">{l}</button>)}
        {!plain && <span className={`ml-auto text-[13px] font-normal tabular-nums ${n > 90 ? "text-[#A86A00]" : "text-[#5B7180]"}`}>{n}바이트 · {n > 90 ? "긴 문자(LMS)로 나가요" : "짧은 문자(SMS)"}</span>}
      </div>
      <textarea ref={ref} aria-label={label} rows={4} maxLength={SMS_MAX} value={value} onChange={e => onChange(e.target.value)} className={`${inputCls} w-full leading-relaxed`} />
      <p className="whitespace-pre-wrap rounded-md bg-[#F5F8FA] px-3 py-2 text-[14px] leading-relaxed text-[#3B5566]"><b className="text-[13px] text-[#5B7180]">미리보기</b> {shown || "내용을 적어 주세요"}</p>
    </div>
  );
}

/** 고른 환자에게 문자 보내기. 번호가 없는 환자는 빼고 보낸다. 보내기 전에 받는 사람과 내용을 한 번 더 확인한다. */
export function SendSms({ rows, onClose, onSent }: { rows: NoShowRow[]; onClose: () => void; onSent: (msg: { ok?: string; error?: string }) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useText();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const to = rows.filter(r => r.phone), none = rows.filter(r => !r.phone);
  useEffect(() => { ref.current?.showModal(); }, []);
  async function send() {
    setBusy(true); setError("");
    try {
      const r = await api<{ sent: number; failed: { name: string; error: string }[] }>("/api/noshow/sms", { method: "POST", json: { to: to.map(x => ({ name: x.name, count: x.count })), text } });
      onSent(r.failed.length ? { error: `${r.sent}명에게 보냈고 ${r.failed.length}명은 보내지 못했어요. ${r.failed.slice(0, 5).map(f => `${f.name}: ${f.error}`).join(" / ")}` } : { ok: `${r.sent}명에게 문자를 보냈어요` });
    } catch (e) { setError((e as Error).message); setSure(false); }
    finally { setBusy(false); }
  }
  return (
    <dialog ref={ref} onClose={onClose} onCancel={e => { if (busy) e.preventDefault(); }} aria-labelledby="sms-title" className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="grid gap-3 border-t-4 border-[#0E6B78] p-5">
        <h2 id="sms-title" className="text-[18px] font-bold">문자 보내기 <span className="text-[15px] font-medium text-[#5B7180]">받는 사람 {to.length}명</span></h2>
        <p className="max-h-24 overflow-y-auto text-[14px] leading-relaxed text-[#3B5566]">{to.map(r => `${r.name}(${phoneText(r.phone)})`).join(", ") || "전화번호가 있는 환자가 없어요."}</p>
        {none.length > 0 && <p className="text-[14px] text-[#A86A00]">전화번호가 없어서 빠지는 환자: {none.map(r => r.name).join(", ")}</p>}
        <TextBox label="보낼 내용" value={text} onChange={v => { setText(v); setSure(false); }} name={to[0]?.name ?? "홍길동"} count={to[0]?.count ?? 3} />
        {error && <p role="alert" className="text-[14px] text-[#A42A22]">{error}</p>}
        {sure && <p className="rounded-md bg-[#FFF4DC] px-3 py-2 text-[14px] text-[#7A5200]">{to.length}명에게 바로 나가고 되돌릴 수 없어요. 보낼까요?</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className={line}>취소</button>
          <button type="button" disabled={busy || !to.length || !text.trim()} onClick={() => (sure ? send() : setSure(true))} className={fill}>{busy ? "보내는 중…" : sure ? "네, 보낼게요" : "문자 보내기"}</button>
        </div>
      </div>
    </dialog>
  );
}

/** 글을 복사한다. 병원 안 다른 PC 에서 http 주소로 열면 clipboard 를 쓸 수 없어 예전 방법으로 한다. */
async function copy(text: string, near: HTMLElement) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 아래로 */ }
  const t = document.createElement("textarea");
  t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
  near.append(t); t.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { t.remove(); }
}

/**
 * 카카오톡으로 보내기. 두 가지다: 등록해 둔 알림톡으로 바로 보내기(template 이 있을 때), 내용을 복사해 카카오톡 대화창에 붙여넣기(준비 없이 늘 됨).
 */
export function SendKakao({ rows, template, leader, onClose, onSent }: { rows: NoShowRow[]; template: string | null; leader: boolean; onClose: () => void; onSent: (msg: { ok?: string; error?: string }) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [way, setWay] = useState<"talk" | "copy">(template ? "talk" : "copy");
  const [text, setText] = useText();
  const [done, setDone] = useState<string[]>([]);
  const [fallback, setFallback] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const to = rows.filter(r => r.phone), none = rows.filter(r => !r.phone);
  useEffect(() => { ref.current?.showModal(); }, []);
  async function send() {
    setBusy(true); setError("");
    try {
      const r = await api<{ sent: number; failed: { name: string; error: string }[] }>("/api/noshow/sms", { method: "POST", json: { via: "kakao", fallback, to: to.map(x => ({ name: x.name, count: x.count })) } });
      onSent(r.failed.length ? { error: `${r.sent}명에게 카카오톡을 보냈고 ${r.failed.length}명은 보내지 못했어요. ${r.failed.slice(0, 5).map(f => `${f.name}: ${f.error}`).join(" / ")}` } : { ok: `${r.sent}명의 카카오톡(알림톡) 발송을 접수했어요` });
    } catch (e) { setError((e as Error).message); setSure(false); }
    finally { setBusy(false); }
  }
  const copyRow = async (r: NoShowRow) => {
    if (!ref.current) return;
    if (await copy(fillText(text, r.name, r.count), ref.current)) { setDone(d => [...d.filter(k => k !== r.key), r.key]); setError(""); } else setError("복사하지 못했어요. 글을 끌어서 직접 복사해 주세요");
  };
  const tab = (k: "talk" | "copy", l: string) => <button type="button" role="radio" aria-checked={way === k} disabled={busy} onClick={() => { setWay(k); setSure(false); setError(""); }} className={`flex-1 px-3 py-2 text-[14px] font-semibold ${way === k ? "bg-[#FEE500] text-[#191600]" : "bg-white text-[#5B7180] hover:bg-[#FFFBE0]"}`}>{l}</button>;
  return (
    <dialog ref={ref} onClose={onClose} onCancel={e => { if (busy) e.preventDefault(); }} aria-labelledby="kakao-title" className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 border-t-4 border-[#F2D600] p-5">
        <h2 id="kakao-title" className="text-[18px] font-bold">카카오톡으로 보내기 <span className="text-[15px] font-medium text-[#5B7180]">고른 환자 {rows.length}명</span></h2>
        <div role="radiogroup" aria-label="보내는 방법" className="flex overflow-hidden rounded-md border border-[#E0CC00]">{tab("copy", "내용 복사해서 보내기")}{tab("talk", "알림톡으로 바로 보내기")}</div>
        {way === "copy" ? <>
          <TextBox label="보낼 내용" value={text} onChange={v => { setText(v); setDone([]); }} name={rows[0]?.name ?? "홍길동"} count={rows[0]?.count ?? 3} plain />
          <p className="text-[14px] text-[#5B7180] [word-break:keep-all]">「복사」를 누르고 카카오톡에서 그 환자의 대화창에 붙여넣기(Ctrl+V) 하세요. 카카오톡 친구로 등록된 환자에게 보낼 수 있어요.</p>
          <ul className="grid max-h-56 gap-1 overflow-y-auto">{rows.map(r => (
            <li key={r.key} className="flex items-center gap-2 rounded-md border border-[#E3EAEE] px-3 py-1.5 text-[15px]"><b>{r.name}</b><span className="text-[13px] tabular-nums text-[#5B7180]">{r.phone && phoneText(r.phone)}</span>
              {done.includes(r.key) && <span className="text-[13px] text-[#0B6B4F]">복사했어요</span>}
              <button type="button" aria-label={`${r.name} 내용 복사`} onClick={() => copyRow(r)} className="ml-auto rounded-md bg-[#FEE500] px-3.5 py-1 text-[14px] font-semibold text-[#191600] hover:brightness-95">복사</button></li>
          ))}</ul>
        </> : template ? <>
          <p className="max-h-24 overflow-y-auto text-[14px] leading-relaxed text-[#3B5566]">{to.map(r => `${r.name}(${phoneText(r.phone)})`).join(", ") || "전화번호가 있는 환자가 없어요."}</p>
          {none.length > 0 && <p className="text-[14px] text-[#A86A00]">전화번호가 없어서 빠지는 환자: {none.map(r => r.name).join(", ")}</p>}
          <p className="whitespace-pre-wrap rounded-md bg-[#FFFBE0] px-3 py-2 text-[14px] leading-relaxed"><b className="text-[13px] text-[#6B5B2E]">미리보기</b>{"\n"}{fillKakao(template, to[0]?.name ?? "홍길동", to[0]?.count ?? 3)}</p>
          <label className="inline-flex cursor-pointer items-center gap-2 text-[14px]"><input type="checkbox" checked={fallback} onChange={e => { setFallback(e.target.checked); setSure(false); }} className="h-4 w-4 accent-[#0E6B78]" />카카오톡으로 못 받는 환자에게는 문자로 보내기 (문자 요금)</label>
          {sure && <p className="rounded-md bg-[#FFF4DC] px-3 py-2 text-[14px] text-[#7A5200]">{to.length}명에게 바로 나가고 되돌릴 수 없어요. 보낼까요?</p>}
        </> : <p className="rounded-md bg-[#F5F8FA] px-3 py-3 text-[14px] leading-relaxed text-[#3B5566] [word-break:keep-all]">환자의 전화번호로 카카오톡을 바로 보내려면 카카오톡 채널과 심사받은 알림톡 템플릿이 있어야 해요. {leader ? "「자동 문자 설정」의 「카카오톡 알림톡 연결」에 적어 주세요." : "팀장이 연결하면 쓸 수 있어요."} 그 전에는 「내용 복사해서 보내기」를 써 주세요.</p>}
        {error && <p role="alert" className="text-[14px] text-[#A42A22]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className={line}>{way === "copy" ? "닫기" : "취소"}</button>
          {way === "talk" && template && <button type="button" disabled={busy || !to.length} onClick={() => (sure ? send() : setSure(true))} className="h-9 rounded-md bg-[#FEE500] px-4 text-[14px] font-semibold text-[#191600] hover:brightness-95 disabled:opacity-50">{busy ? "보내는 중…" : sure ? "네, 보낼게요" : "카카오톡 보내기"}</button>}
        </div>
      </div>
    </dialog>
  );
}

type Link = { apiKey: string; hasSecret: boolean; sender: string; pfId: string; templateId: string; text: string };
type Setting = { ready: boolean; kakaoReady: boolean; auto: SmsAuto; from: string; by: string; /** 팀장에게만 온다 */ link: Link | null; targets: { key: string; name: string; count: number; phone: string; skip: string }[] };
/** 주시환자 자동 문자(모두), 문자·알림톡 연결(팀장만) */
export function SmsSetting({ limit, onChanged }: { limit: Limit; onChanged: () => void }) {
  const [s, setS] = useState<Setting | null>(null);
  const [key, setKey] = useState({ apiKey: "", apiSecret: "", sender: "", pfId: "", templateId: "", text: "" });
  const [auto, showAuto] = useState<SmsAuto | null>(null);
  // 저장하지 않은 내용은 브라우저에 적어 두고 다음에 되살린다. API Secret 은 적어 두지 않는다.
  const { me: my, online } = useSession(), me = my?.id ?? 0;
  const editKey = (k: typeof key) => { setKey(k); writeKeep(me, "sms-link", { ...k, apiSecret: "" }); };
  const setAuto = (a: SmsAuto) => { showAuto(a); writeKeep(me, "sms-auto", a); };
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const showLink = (l: Link | null) => { if (l) setKey({ apiKey: l.apiKey, apiSecret: "", sender: l.sender && phoneText(l.sender), pfId: l.pfId, templateId: l.templateId, text: l.text }); };
  const rule = `${limit.count}|${limit.rate}`;
  useEffect(() => {
    let live = true;
    api<Setting>("/api/noshow/sms/setting").then(r => { if (live) { setS(r); showLink(r.link); showAuto(readKeep<SmsAuto>(me, "sms-auto") ?? r.auto); const k = r.link && readKeep<typeof key>(me, "sms-link"); if (k) setKey(k); } }).catch(e => live && setMsg({ error: e.message }));
    return () => { live = false; };
  }, [rule, me]);
  // 한쪽을 저장해도 다른 쪽에 적던 내용은 그대로 둔다.
  const save = async (path: "link" | "setting", json: unknown, ok: (r: Setting) => string) => {
    setBusy(true); setMsg({});
    try { const r = await api<Setting>(`/api/noshow/sms/${path}`, { method: "PUT", json }); setS(r); if (path === "link") { showLink(r.link); writeKeep(me, "sms-link", null); } else { showAuto(r.auto); writeKeep(me, "sms-auto", null); } setMsg({ ok: ok(r) }); onChanged(); }
    catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  };
  if (!s || !auto) return <p className="p-4 text-[#5B7180]">{msg.error ?? "불러오는 중이에요…"}</p>;
  const today = s.targets.filter(t => !t.skip), num = (v: string) => Number(v.replace(/\D/g, "").slice(0, 3)) || 0;
  return (
    <div className={`grid gap-4 ${s.link ? "lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : ""}`}>
      {s.link && <section className="grid content-start gap-2.5 rounded-lg border border-[#DCE5EA] p-4">
        <h3 className="font-semibold">문자 연결 <span className={`ml-1 rounded-full px-2 py-0.5 text-[13px] ${s.ready ? "bg-[#E4F5EA] text-[#1F6B43]" : "bg-[#F1EEE4] text-[#6B5B2E]"}`}>{s.ready ? "연결 정보 있음" : "아직 연결 안 함"}</span></h3>
        <p className="text-[14px] leading-relaxed text-[#5B7180] [word-break:keep-all]">문자 회사 <a href="https://solapi.com" target="_blank" rel="noreferrer" className="font-medium text-[#0B5862] underline">SOLAPI</a>에 가입해서 발신번호를 등록하고 충전한 뒤, API Key 와 Secret 을 여기에 적어 주세요. 문자 요금은 SOLAPI 에서 나가요. 이 칸은 팀장에게만 보여요.</p>
        <label className="grid gap-1 text-sm font-medium">API Key<input value={key.apiKey} autoComplete="off" spellCheck={false} onChange={e => editKey({ ...key, apiKey: e.target.value.trim() })} className={inputCls} /></label>
        <label className="grid gap-1 text-sm font-medium">API Secret<input type="password" autoComplete="new-password" value={key.apiSecret} placeholder={s.link.hasSecret ? "저장돼 있어요 (바꿀 때만 적기)" : ""} onChange={e => editKey({ ...key, apiSecret: e.target.value.trim() })} className={inputCls} /></label>
        <label className="grid gap-1 text-sm font-medium">발신번호<input inputMode="tel" value={key.sender} placeholder="033-000-0000" onChange={e => editKey({ ...key, sender: e.target.value })} className={inputCls} /></label>
        <h3 className="mt-2 border-t border-[#E3EAEE] pt-3 font-semibold">카카오톡 알림톡 연결 <span className={`ml-1 rounded-full px-2 py-0.5 text-[13px] ${s.kakaoReady ? "bg-[#E4F5EA] text-[#1F6B43]" : "bg-[#F1EEE4] text-[#6B5B2E]"}`}>{s.kakaoReady ? "연결 정보 있음" : "아직 연결 안 함"}</span></h3>
        <p className="text-[14px] leading-relaxed text-[#5B7180] [word-break:keep-all]">SOLAPI 에 카카오톡 비즈니스 채널을 연결하고 알림톡 템플릿을 등록해 심사를 받은 뒤, 두 ID 와 템플릿 내용을 똑같이 적어 주세요.</p>
        <label className="grid gap-1 text-sm font-medium">채널 ID (pfId)<input value={key.pfId} autoComplete="off" spellCheck={false} onChange={e => editKey({ ...key, pfId: e.target.value.trim() })} className={inputCls} /></label>
        <label className="grid gap-1 text-sm font-medium">템플릿 ID<input value={key.templateId} autoComplete="off" spellCheck={false} onChange={e => editKey({ ...key, templateId: e.target.value.trim() })} className={inputCls} /></label>
        <label className="grid gap-1 text-sm font-medium">템플릿 내용<textarea rows={5} maxLength={SMS_MAX} value={key.text} placeholder={KAKAO_DEFAULT} onChange={e => editKey({ ...key, text: e.target.value })} className={`${inputCls} leading-relaxed`} /></label>
        <p className="text-[13px] leading-relaxed text-[#5B7180] [word-break:keep-all]">바뀌는 말은 {"#{이름}"} 과 {"#{횟수}"} 만 쓸 수 있어요. <button type="button" onClick={() => editKey({ ...key, text: KAKAO_DEFAULT })} className="font-medium text-[#0B5862] underline">예시 넣기</button></p>
        <button type="button" disabled={busy} onClick={() => save("link", key, r => (r.ready ? (r.kakaoReady ? "문자와 알림톡 연결을 저장했어요" : "문자 연결을 저장했어요. 알림톡은 세 칸을 모두 채워야 보낼 수 있어요") : "저장했어요. API Key, Secret, 발신번호를 모두 채워야 보낼 수 있어요"))} className={`${fill} justify-self-start`}>연결 저장</button>
      </section>}
      <section className="grid content-start gap-3 rounded-lg border border-[#DCE5EA] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="font-semibold">주시환자 자동 문자</h3>
          <button type="button" role="switch" aria-checked={auto.on} aria-label="자동 문자" onClick={() => setAuto({ ...auto, on: !auto.on })} className={`rounded-full border px-3 py-1 text-[14px] font-semibold ${auto.on ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white text-[#5B7180]"}`}>{auto.on ? "켜짐" : "꺼짐"}</button>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px]">
          <label className="inline-flex items-center gap-1.5">매일 <input type="time" min={AUTO_HOURS.from} max={AUTO_HOURS.to} value={auto.time} onChange={e => e.target.value && setAuto({ ...auto, time: e.target.value })} aria-label="자동 발송 시각" className={`${inputCls} py-1`} />에 보내기</label>
          <label className="inline-flex items-center gap-1.5">최근 <input inputMode="numeric" value={auto.days || ""} onChange={e => setAuto({ ...auto, days: num(e.target.value) })} aria-label="부도를 세는 날수" className={`${inputCls} w-14 py-1 text-center`} />일 동안 {limitText(limit)}</label>
          <label className="inline-flex items-center gap-1.5">같은 환자에게는 <input inputMode="numeric" value={auto.gap || ""} onChange={e => setAuto({ ...auto, gap: num(e.target.value) })} aria-label="다시 보내기까지 날수" className={`${inputCls} w-14 py-1 text-center`} />일에 한 번</label>
        </div>
        <TextBox label="자동으로 보낼 내용" value={auto.text} onChange={text => setAuto({ ...auto, text })} name={today[0]?.name ?? "홍길동"} count={today[0]?.count ?? limit.count ?? 3} />
        <p className="text-[13px] leading-relaxed text-[#5B7180] [word-break:keep-all]">{online ? "PC 가 꺼져 있어도 나가요." : "「업무보고 실행」이 켜져 있는 동안에만 나가요."} 새 부도가 있는 주시환자에게만 보내고, {AUTO_HOURS.from}~{AUTO_HOURS.to} 사이에만 보낼 수 있어요. 「항상 주시」 환자도 최근 {auto.days || 30}일 안에 부도가 있어야 보내요.</p>
        {!s.ready && <p className="rounded-md bg-[#FFF4DC] px-3 py-2 text-[14px] text-[#7A5200]">문자 연결이 아직 없어요. 팀장이 연결을 저장하면 켤 수 있어요. 시각과 내용은 미리 저장해 둘 수 있어요.</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy} onClick={() => save("setting", { auto }, r => (r.auto.on ? `자동 문자를 켰어요. ${r.from}부터 매일 ${r.auto.time}에 보내요` : "저장했어요. 자동 문자는 꺼져 있어요"))} className={fill}>자동 문자 저장</button>
          <span role="status" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok}</span>
          {s.by && !msg.ok && !msg.error && <span className="text-[13px] text-[#7C93A2]">마지막으로 바꾼 사람: {s.by}</span>}
        </div>
        <div className="text-[14px]">
          <p className="font-semibold">지금 보내면 받을 환자 {today.length}명 <span className="font-normal text-[#5B7180]">(저장한 설정 기준)</span></p>
          <p className="mt-1 max-h-24 overflow-y-auto leading-relaxed text-[#3B5566]">{today.map(t => `${t.name}(${t.count}회)`).join(", ") || "없어요"}</p>
          {s.targets.some(t => t.skip) && <p className="mt-1 max-h-24 overflow-y-auto leading-relaxed text-[#8A9BA6]">빠지는 주시환자: {s.targets.filter(t => t.skip).map(t => `${t.name}(${t.skip})`).join(", ")}</p>}
        </div>
      </section>
    </div>
  );
}

const STATUS = { ok: "보냄", fail: "실패", sending: "확인 필요" };
export function SmsHistory({ tick }: { /** 보낼 때마다 바뀌는 값. 새로 읽는다. */ tick: number }) {
  const [log, setLog] = useState<SmsLog[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<{ log: SmsLog[] }>("/api/noshow/sms/log").then(r => live && setLog(r.log)).catch(e => live && setError(e.message));
    return () => { live = false; };
  }, [tick]);
  if (error) return <p className="text-[#A42A22]">{error}</p>;
  if (!log?.length) return <p className="text-[15px] text-[#5B7180]">{log ? "아직 보낸 문자나 알림톡이 없어요." : "불러오는 중이에요…"}</p>;
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full min-w-[640px] text-[14px]">
        <thead className="sticky top-0 bg-[#F5F8FA] text-left text-[13px] text-[#5B7180]"><tr>{["보낸 시각", "환자", "번호", "보낸 사람", "결과", "내용"].map(h => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
        <tbody>{log.map(x => (
          <tr key={x.id} className="border-t border-[#E6ECF0] align-top">
            <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{new Date(x.sent_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
            <td className="whitespace-nowrap px-2 py-1.5 font-medium">{x.name}</td><td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{phoneText(x.phone)}</td>
            <td className="whitespace-nowrap px-2 py-1.5">{x.kind === "auto" ? "자동" : x.sent_by}{x.kind === "kakao" && <span className="ml-1 rounded bg-[#FEE500] px-1 text-[12px]">카톡</span>}</td>
            <td className={`px-2 py-1.5 ${x.status === "ok" ? "text-[#0B6B4F]" : "text-[#A42A22]"}`}>{STATUS[x.status]}{x.error && <span className="block text-[12px]">{x.error}</span>}</td>
            <td className="px-2 py-1.5 text-[#5B7180]">{x.text}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
