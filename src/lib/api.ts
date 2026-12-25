// 화면에서 /api 를 부르는 한 곳. 로그인 토큰을 이 브라우저에 두고 Authorization 으로 싣는다.

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

const KEY = "pt.token";
export const token = {
  get: () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } },
  set: (v: string) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* 저장소가 막힌 브라우저 */ } },
};

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  let r: Response;
  try {
    r = await fetch(path, {
      ...rest, redirect: "manual",
      body: json === undefined ? rest.body : JSON.stringify(json),
      headers: { "content-type": "application/json", authorization: `Bearer ${encodeURIComponent(token.get())}`, ...(rest.headers ?? {}) },
    });
  } catch {
    throw new ApiError("네트워크에 연결할 수 없어요. 잠시 뒤 다시 해 주세요", 0);
  }
  // 인터넷 서버의 이메일 인증(Cloudflare Access)이 끝나면 /api 도 로그인 화면으로 넘긴다. /api 는 스스로 다른 주소로 넘기는 일이 없다.
  if (r.type === "opaqueredirect") throw new ApiError("이메일 인증 시간이 끝났어요. 적던 일일 보고는 남아 있으니 F5 를 눌러 다시 인증해 주세요", 0);
  const isJson = (r.headers.get("content-type") ?? "").includes("json");
  if (!isJson) throw new ApiError("서버가 아직 준비 중이에요. 잠시 뒤 다시 해 주세요", r.status);
  const body = (await r.json()) as T & { error?: string };
  if (!r.ok) {
    if (r.status === 403 && body.error === "로그인이 필요해요") window.dispatchEvent(new Event("pt:logout"));
    throw new ApiError(body.error ?? `요청이 실패했어요 (${r.status})`, r.status);
  }
  return body;
}
