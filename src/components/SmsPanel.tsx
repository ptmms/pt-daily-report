import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { AUTO_HOURS, type NoShowRow, SMS_DEFAULT, SMS_MAX, type SmsAuto, type SmsLog, fillText, phoneText, smsBytes } from "../noshow";
import { inputCls } from "./fields";

const line = "h-9 rounded-md border border-[#C9D6DE] bg-white px-3 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-50";
const fill = "h-9 rounded-md bg-[#0E6B78] px-4 text-[14px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-50";
const TEXT_KEY = "pt.sms.text";

/** 문자 내용 칸. {이름}, {횟수} 를 넣는 단추와 길이, 미리보기가 붙는다. */
function TextBox({ value, onChange, name, count, label }: { value: string; onChange: (v: string) => void; name: string; count: number; label: string }) {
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
        <span className={`ml-auto text-[13px] font-normal tabular-nums ${n > 90 ? "text-[#A86A00]" : "text-[#5B7180]"}`}>{n}바이트 · {n > 90 ? "긴 문자(LMS)로 나가요" : "짧은 문자(SMS)"}</span>
      </div>
      <textarea ref={ref} aria-label={label} rows={4} maxLength={SMS_MAX} value={value} onChange={e => onChange(e.target.value)} className={`${inputCls} w-full leading-relaxed`} />
      <p className="whitespace-pre-wrap rounded-md bg-[#F5F8FA] px-3 py-2 text-[14px] leading-relaxed text-[#3B5566]"><b className="text-[13px] text-[#5B7180]">미리보기</b> {shown || "내용을 적어 주세요"}</p>
    </div>
  );
}

/** 고른 환자에게 문자 보내기. 번호가 없는 환자는 빼고 보낸다. 보내기 전에 받는 사람과 내용을 한 번 더 확인한다. */
export function SendSms({ rows, onClose, onSent }: { rows: NoShowRow[]; onClose: () => void; onSent: (msg: { ok?: string; error?: string }) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(() => { try { return localStorage.getItem(TEXT_KEY) || SMS_DEFAULT; } catch { return SMS_DEFAULT; } });
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const to = rows.filter(r => r.phone), none = rows.filter(r => !r.phone);
  useEffect(() => { ref.current?.showModal(); }, []);
  async function send() {
    setBusy(true); setError("");
    try {
      const r = await api<{ sent: number; failed: { name: string; error: string }[] }>("/api/noshow/sms", { method: "POST", json: { to: to.map(x => ({ name: x.name, count: x.count })), text } });
      try { localStorage.setItem(TEXT_KEY, text); } catch { /* 저장소가 막힌 브라우저 */ }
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

type Setting = { apiKey: string; hasSecret: boolean; sender: string; ready: boolean; auto: SmsAuto; from: string; targets: { key: string; name: string; count: number; phone: string; skip: string }[] };
/** 팀장만: 문자 연결(SOLAPI)과 주시환자 자동 문자 */
export function SmsSetting({ limit, onChanged }: { limit: number; onChanged: () => void }) {
  const [s, setS] = useState<Setting | null>(null);
  const [key, setKey] = useState({ apiKey: "", apiSecret: "", sender: "" });
  const [auto, setAuto] = useState<SmsAuto | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const show = (r: Setting) => { setS(r); setKey({ apiKey: r.apiKey, apiSecret: "", sender: r.sender && phoneText(r.sender) }); setAuto(r.auto); };
  useEffect(() => {
    let live = true;
    api<Setting>("/api/noshow/sms/setting").then(r => live && show(r)).catch(e => live && setMsg({ error: e.message }));
    return () => { live = false; };
  }, [limit]);
  const save = async (json: unknown, ok: (r: Setting) => string) => {
    setBusy(true); setMsg({});
    try { const r = await api<Setting>("/api/noshow/sms/setting", { method: "PUT", json }); show(r); setMsg({ ok: ok(r) }); onChanged(); }
    catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  };
  if (!s || !auto) return <p className="p-4 text-[#5B7180]">{msg.error ?? "불러오는 중이에요…"}</p>;
  const today = s.targets.filter(t => !t.skip), num = (v: string) => Number(v.replace(/\D/g, "").slice(0, 3)) || 0;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section className="grid content-start gap-2.5 rounded-lg border border-[#DCE5EA] p-4">
        <h3 className="font-semibold">문자 연결 <span className={`ml-1 rounded-full px-2 py-0.5 text-[13px] ${s.ready ? "bg-[#E4F5EA] text-[#1F6B43]" : "bg-[#F1EEE4] text-[#6B5B2E]"}`}>{s.ready ? "연결 정보 있음" : "아직 연결 안 함"}</span></h3>
        <p className="text-[14px] leading-relaxed text-[#5B7180] [word-break:keep-all]">문자 회사 <a href="https://solapi.com" target="_blank" rel="noreferrer" className="font-medium text-[#0B5862] underline">SOLAPI</a>에 가입해서 발신번호를 등록하고 충전한 뒤, API Key 와 Secret 을 여기에 적어 주세요. 문자 요금은 SOLAPI 에서 나가요.</p>
        <label className="grid gap-1 text-sm font-medium">API Key<input value={key.apiKey} autoComplete="off" spellCheck={false} onChange={e => setKey({ ...key, apiKey: e.target.value.trim() })} className={inputCls} /></label>
        <label className="grid gap-1 text-sm font-medium">API Secret<input type="password" autoComplete="new-password" value={key.apiSecret} placeholder={s.hasSecret ? "저장돼 있어요 (바꿀 때만 적기)" : ""} onChange={e => setKey({ ...key, apiSecret: e.target.value.trim() })} className={inputCls} /></label>
        <label className="grid gap-1 text-sm font-medium">발신번호<input inputMode="tel" value={key.sender} placeholder="033-000-0000" onChange={e => setKey({ ...key, sender: e.target.value })} className={inputCls} /></label>
        <button type="button" disabled={busy} onClick={() => save({ ...key }, r => (r.ready ? "문자 연결을 저장했어요" : "저장했어요. 세 칸을 모두 채워야 보낼 수 있어요"))} className={`${fill} justify-self-start`}>연결 저장</button>
      </section>
      <section className="grid content-start gap-3 rounded-lg border border-[#DCE5EA] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="font-semibold">주시환자 자동 문자</h3>
          <button type="button" role="switch" aria-checked={auto.on} aria-label="자동 문자" onClick={() => setAuto({ ...auto, on: !auto.on })} className={`rounded-full border px-3 py-1 text-[14px] font-semibold ${auto.on ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white text-[#5B7180]"}`}>{auto.on ? "켜짐" : "꺼짐"}</button>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px]">
          <label className="inline-flex items-center gap-1.5">매일 <input type="time" min={AUTO_HOURS.from} max={AUTO_HOURS.to} value={auto.time} onChange={e => e.target.value && setAuto({ ...auto, time: e.target.value })} aria-label="자동 발송 시각" className={`${inputCls} py-1`} />에 보내기</label>
          <label className="inline-flex items-center gap-1.5">최근 <input inputMode="numeric" value={auto.days || ""} onChange={e => setAuto({ ...auto, days: num(e.target.value) })} aria-label="부도를 세는 날수" className={`${inputCls} w-14 py-1 text-center`} />일 동안 부도 {limit}회 이상</label>
          <label className="inline-flex items-center gap-1.5">같은 환자에게는 <input inputMode="numeric" value={auto.gap || ""} onChange={e => setAuto({ ...auto, gap: num(e.target.value) })} aria-label="다시 보내기까지 날수" className={`${inputCls} w-14 py-1 text-center`} />일에 한 번</label>
        </div>
        <TextBox label="자동으로 보낼 내용" value={auto.text} onChange={text => setAuto({ ...auto, text })} name={today[0]?.name ?? "홍길동"} count={today[0]?.count ?? limit} />
        <p className="text-[13px] leading-relaxed text-[#5B7180] [word-break:keep-all]">「업무보고 실행」이 켜져 있는 동안에만 나가요. 새 부도가 있는 주시환자에게만 보내고, {AUTO_HOURS.from}~{AUTO_HOURS.to} 사이에만 보낼 수 있어요. 「항상 주시」 환자도 최근 {auto.days || 30}일 안에 부도가 있어야 보내요.</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy} onClick={() => save({ auto }, r => (r.auto.on ? `자동 문자를 켰어요. ${r.from}부터 매일 ${r.auto.time}에 보내요` : "저장했어요. 자동 문자는 꺼져 있어요"))} className={fill}>자동 문자 저장</button>
          <span role="status" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok}</span>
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
  if (!log?.length) return <p className="text-[15px] text-[#5B7180]">{log ? "아직 보낸 문자가 없어요." : "불러오는 중이에요…"}</p>;
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full min-w-[640px] text-[14px]">
        <thead className="sticky top-0 bg-[#F5F8FA] text-left text-[13px] text-[#5B7180]"><tr>{["보낸 시각", "환자", "번호", "보낸 사람", "결과", "내용"].map(h => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
        <tbody>{log.map(x => (
          <tr key={x.id} className="border-t border-[#E6ECF0] align-top">
            <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{new Date(x.sent_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
            <td className="whitespace-nowrap px-2 py-1.5 font-medium">{x.name}</td><td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{phoneText(x.phone)}</td>
            <td className="whitespace-nowrap px-2 py-1.5">{x.kind === "auto" ? "자동" : x.sent_by}</td>
            <td className={`px-2 py-1.5 ${x.status === "ok" ? "text-[#0B6B4F]" : "text-[#A42A22]"}`}>{STATUS[x.status]}{x.error && <span className="block text-[12px]">{x.error}</span>}</td>
            <td className="px-2 py-1.5 text-[#5B7180]">{x.text}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
