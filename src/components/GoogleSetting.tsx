import { type FormEvent, useEffect, useState } from "react";
import { api } from "../lib/api";
import { inputCls } from "./fields";

const ext = "font-semibold text-[#0E6B78] underline";

/** 구글 캘린더 자동 연동에 쓰는 클라이언트 ID 입력과 만드는 순서. ID 는 비밀값이 아니다. */
export default function GoogleSetting() {
  const [id, setId] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  useEffect(() => { api<{ clientId: string }>("/api/journal/google/setting").then(r => setId(r.clientId)).catch(e => setMsg({ error: (e as Error).message })); }, []);
  const save = (e: FormEvent) => {
    e.preventDefault(); setMsg({});
    api<{ clientId: string }>("/api/journal/google/setting", { method: "PUT", json: { clientId: id } })
      .then(r => { setId(r.clientId); setMsg({ ok: r.clientId ? "저장했어요. 팀장일지 아래에서 「구글 캘린더 연결」을 눌러 주세요" : "지웠어요" }); })
      .catch(err => setMsg({ error: (err as Error).message }));
  };
  // 구글에 등록할 주소. 실행 파일은 127.0.0.1 로 연다.
  const origins = [...new Set([location.origin, "http://127.0.0.1:5173", "http://localhost:5173"])];
  return (
    <>
      <form onSubmit={save} className="mt-4 flex flex-wrap items-center gap-2">
        <input aria-label="구글 클라이언트 ID" placeholder="000000-xxxx.apps.googleusercontent.com" value={id} onChange={e => setId(e.target.value)} autoComplete="off" spellCheck={false} className={`${inputCls} min-w-0 flex-1`} />
        <button className="rounded-md bg-[#0E6B78] px-4 py-2 text-[15px] font-semibold text-white">저장</button>
      </form>
      <p role="status" className={`mt-1 min-h-5 text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok}</p>
      <details className="mt-1 text-[14px] text-[#3B5566]">
        <summary className="cursor-pointer font-semibold">클라이언트 ID 만드는 순서 (처음 한 번)</summary>
        <ol className="mt-2 grid list-decimal gap-1.5 pl-5">
          <li><a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener noreferrer" className={ext}>구글 클라우드</a>에 구글 계정으로 들어가 새 프로젝트를 만들어요.</li>
          <li><a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noopener noreferrer" className={ext}>Google Calendar API</a>에서 그 프로젝트를 고르고 「사용」을 눌러요.</li>
          <li><a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noopener noreferrer" className={ext}>구글 인증 플랫폼</a>에서 앱 이름과 이메일을 적고, 대상은 「외부」로 정해요. 「대상」 메뉴의 테스트 사용자에 달력을 쓸 구글 계정을 넣어요.</li>
          <li><a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener noreferrer" className={ext}>클라이언트</a>에서 새 클라이언트를 「웹 애플리케이션」으로 만들고, 「승인된 자바스크립트 원본」에 아래 주소를 모두 넣어요.
            <ul className="mt-1 grid gap-0.5">{origins.map(o => <li key={o}><code className="rounded bg-[#EEF3F6] px-1.5">{o}</code></li>)}</ul>
          </li>
          <li>만들어진 클라이언트 ID를 위 칸에 붙여 넣고 저장해요. 클라이언트 보안 비밀번호는 쓰지 않으니 넣지 마세요.</li>
        </ol>
      </details>
    </>
  );
}
