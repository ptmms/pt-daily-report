// 문자 발송(솔라피 SOLAPI). 열쇠는 서버에만 두고 화면에는 보내지 않는다.
import { clean } from "./lib";

export type SmsKeys = { apiKey: string; apiSecret: string; sender: string };
const HOST = "https://api.solapi.com";
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");

/** 요청마다 새 salt 로 서명한다(시각은 앞뒤 15분 안이어야 한다). */
async function authorization({ apiKey, apiSecret }: SmsKeys) {
  const date = new Date().toISOString(), salt = hex(crypto.getRandomValues(new Uint8Array(16))), enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(apiSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${hex(await crypto.subtle.sign("HMAC", key, enc.encode(date + salt)))}`;
}

const KNOWN: Record<string, string> = {
  InvalidApiKey: "API Key 를 확인해 주세요", SignatureDoesNotMatch: "API Secret 을 확인해 주세요", RequestTimeTooSkewed: "PC 의 시각이 맞지 않아요. 윈도우 시간을 맞춰 주세요",
  NotEnoughBalance: "솔라피 충전금이 모자라요", Forbidden: "솔라피에서 이 열쇠로는 보낼 수 없어요",
};
/** 답을 못 받아 나갔는지 알 수 없는 경우. 자동으로 다시 보내지 않는다. */
export class SmsUnsure extends Error {}
/** kakao 가 있으면 알림톡으로 보낸다. 대신 문자(disableSms)는 등록된 발신번호로 솔라피가 보낸다. */
export type SmsMessage = { to: string; text: string; kakao?: { pfId: string; templateId: string; variables: Record<string, string>; disableSms: boolean } };

/**
 * 한꺼번에 보낸다. 돌려주는 값은 받는 번호마다의 실패 이유이고, 없으면 접수된 것이다.
 * 답을 못 받으면 이미 나갔을 수도 있으므로 다시 보내지 않고 던진다. host 는 시험할 때만 바꾼다(SMS_API_URL).
 */
export async function sendSms(keys: SmsKeys, messages: SmsMessage[], host = HOST): Promise<Map<string, string>> {
  let r: Response;
  try {
    r = await fetch(`${host}/messages/v4/send-many/detail`, {
      method: "POST", headers: { "content-type": "application/json", authorization: await authorization(keys) }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ messages: messages.map(({ kakao, ...m }) => (kakao ? { to: m.to, from: keys.sender, kakaoOptions: kakao } : { ...m, from: keys.sender })), allowDuplicates: true }),
    });
  } catch { throw new SmsUnsure("문자 서비스에 연결하지 못했어요. 인터넷을 확인하고, 솔라피의 발송 기록을 본 뒤 다시 보내 주세요"); }
  const b = (await r.json().catch(() => ({}))) as { errorCode?: string; errorMessage?: string; failedMessageList?: { to?: string; statusMessage?: string; statusCode?: string }[] };
  if (r.status >= 500) throw new SmsUnsure(`문자 서비스에 문제가 있어요 (${r.status}). 솔라피의 발송 기록을 확인해 주세요`);
  if (!r.ok) throw new Error(KNOWN[b.errorCode ?? ""] ?? (clean(b.errorMessage, 200) || `문자 서비스가 거절했어요 (${r.status})`));
  return new Map((b.failedMessageList ?? []).map(f => [String(f.to ?? ""), clean(f.statusMessage, 200) || `보내지 못했어요 (${f.statusCode ?? "알 수 없음"})`]));
}
