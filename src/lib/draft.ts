import { type Dispatch, type SetStateAction, useCallback, useState } from "react";
import { useSession } from "./session";

/**
 * 아직 저장하지 않은 입력을 이 브라우저에 적어 둔다. 창이 닫히거나 PC 가 꺼져도 다시 열면 마지막에 적던 값이 나온다.
 * 사람마다 따로 두고, 저장하거나 비우면 지운다. 비밀번호와 API Secret 은 여기에 넣지 않는다.
 */
const PRE = "pt.keep.", OLD = 60 * 86400e3;
const keyOf = (me: number, name: string) => `${PRE}${me}.${name}`;

export function readKeep<T>(me: number, name: string): T | null {
  try { const v = localStorage.getItem(keyOf(me, name)); return v ? (JSON.parse(v) as { v: T }).v : null; } catch { return null; }
}
export function writeKeep(me: number, name: string, v: unknown) {
  try { if (v === null) localStorage.removeItem(keyOf(me, name)); else localStorage.setItem(keyOf(me, name), JSON.stringify({ at: Date.now(), v })); } catch { /* 막혔거나 가득 찬 저장소 */ }
}
/** 두 달 넘게 찾지 않은 것은 지운다. 프로그램을 열 때 한 번 부른다. */
export function sweepKeep() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PRE)) {
      let at = 0;
      try { at = Number(JSON.parse(localStorage.getItem(k)!).at) || 0; } catch { /* 깨진 것은 지운다 */ }
      if (Date.now() - at > OLD) localStorage.removeItem(k);
    }
  } catch { /* 막힌 저장소 */ }
}

/** useState 와 같지만 바뀔 때마다 적어 둔다. 처음 값(blank)과 같아지면 지운다. name 이 바뀌면 그 이름에 적어 둔 것을 읽는다. */
export function useDraft<T>(name: string, blank: T): [T, Dispatch<SetStateAction<T>>] {
  const me = useSession().me?.id ?? 0, key = keyOf(me, name);
  const read = () => readKeep<T>(me, name) ?? blank;
  const [st, setSt] = useState(() => ({ key, blank, v: read() }));
  let now = st;
  if (st.key !== key) { now = { key, blank, v: read() }; setSt(now); }
  const set = useCallback<Dispatch<SetStateAction<T>>>(next => setSt(old => {
    const v = typeof next === "function" ? (next as (o: T) => T)(old.v) : next;
    writeKeep(me, name, JSON.stringify(v) === JSON.stringify(old.blank) ? null : v);
    return { ...old, v };
  }), [me, name]);
  return [now.v, set];
}
