// 다른 PC(팀장 PC)의 프로그램에 연결한다. 이 PC 의 127.0.0.1:5173 으로 온 것을 그대로 팀장 PC 로 넘기므로
// 기록과 설정이 모두 팀장 PC 한 곳에만 저장되고, 어느 PC 에서 로그인해도 같은 내용이 나온다.
import { createServer, request } from "node:http";
import { connect } from "node:net";

export const PORT = 5173;

/** 「10.0.0.5」「10.0.0.5:5173」「http://10.0.0.5:5173/」 모두 읽는다. 잘못 적었거나 이 PC 자신이면 null. */
export function parseAddress(text) {
  const m = /^(?:http:\/\/)?([a-z0-9](?:[a-z0-9.-]{0,120}[a-z0-9])?)(?::(\d{1,5}))?(?:\/.*)?$/i.exec(String(text ?? "").trim());
  if (!m) return null;
  const host = m[1].toLowerCase(), port = Number(m[2] ?? PORT);
  if (port < 1 || port > 65535 || host === "localhost" || host.startsWith("127.") || host === "0.0.0.0") return null;
  // 숫자와 점만 있으면 네 자리 주소여야 한다.
  if (/^[\d.]+$/.test(host) && !(host.split(".").length === 4 && host.split(".").every(n => n !== "" && Number(n) <= 255))) return null;
  return { host, port };
}

/** 그 주소에서 이 프로그램이 켜져 있는가 */
export async function alive(host, port, ms = 4000) {
  try {
    const r = await fetch(`http://${host}:${port}/api/health`, { signal: AbortSignal.timeout(ms) });
    return r.ok && (await r.json()).ok === true;
  } catch { return false; }
}

const LOST = "팀장 PC에 연결할 수 없어요. 팀장 PC의 프로그램이 켜져 있는지 확인해 주세요";
const page = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>연결을 기다리는 중</title><body style="font-family:'Malgun Gothic',sans-serif;text-align:center;padding:20vh 1rem;color:#10263A;background:#F2F6F8"><h1 style="font-size:20px">${LOST}</h1><p>5초마다 다시 연결해 볼게요.</p></body></html>`;

/** 이 PC 에서만 열리는 연결 통로를 켠다. 다른 PC 에서는 이 통로로 들어올 수 없다(127.0.0.1). */
export function startLink({ host, port }, listen = PORT) {
  const headers = h => ({ ...h, host: `${host}:${port}` });
  const server = createServer((req, res) => {
    const up = request({ host, port, method: req.method, path: req.url, headers: headers(req.headers) }, r => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); r.on("error", () => res.destroy()); });
    up.setTimeout(120_000, () => up.destroy(new Error("timeout")));
    up.on("error", () => {
      if (res.headersSent) { res.destroy(); return; }
      const api = req.url?.startsWith("/api/");
      res.writeHead(502, { "content-type": api ? "application/json; charset=utf-8" : "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(api ? JSON.stringify({ error: LOST }) : page);
    });
    // 창을 닫아 끊긴 요청은 팀장 PC 쪽도 끊어 쌓이지 않게 한다.
    res.on("close", () => { if (!res.writableFinished) up.destroy(); });
    req.pipe(up);
  });
  server.on("upgrade", (req, socket, head) => {
    const up = connect(port, host, () => {
      const h = headers(req.headers);
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(h).flatMap(([k, v]) => [v].flat().map(x => `${k}: ${x}`)).join("\r\n")}\r\n\r\n`);
      if (head.length) up.write(head);
      up.pipe(socket); socket.pipe(up);
    });
    const end = () => { up.destroy(); socket.destroy(); };
    up.on("error", end); socket.on("error", end); up.on("close", end); socket.on("close", end);
  });
  return new Promise((ok, no) => { server.once("error", no); server.listen(listen, "127.0.0.1", () => ok(server)); });
}
