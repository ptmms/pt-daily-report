import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Sheet } from "../lib/xl/book";
import { Cap } from "../lib/xl/cap";

export type Screen = { name: string; node: ReactNode };
type Job = { body: HTMLElement; list: Screen[] };

/**
 * 엑셀에 담을 화면들을 숨은 틀에 그려 시트로 바꾼다. 돌려준 holder 를 화면 어딘가에 두면 로그인·메뉴 같은 앱의 상태를 그대로 물려받는다.
 */
export function useScreens() {
  const [job, setJob] = useState<Job | null>(null), alive = useRef(true), close = useRef<(() => void) | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; close.current?.(); }; }, []);
  const draw = useCallback(async (list: Screen[]): Promise<Sheet[]> => {
    const { openFrame, readSheets, settled } = await import("../lib/xl/frame"), { frame, body } = await openFrame();
    close.current = () => frame.remove();
    try {
      if (!alive.current) return [];
      setJob({ body, list });
      await settled(body);
      return await readSheets(body);
    } finally { if (alive.current) setJob(null); window.setTimeout(() => frame.remove(), 100); close.current = null; }
  }, []);
  const holder = job && createPortal(<Cap.Provider value={true}>{job.list.map(s => <div key={s.name} data-sheet={s.name}>{s.node}</div>)}</Cap.Provider>, job.body);
  return { draw, holder };
}
