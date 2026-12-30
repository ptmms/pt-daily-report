import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type { ExtItem } from "./ext";

/** 올려 둔 외부데이터. applied 면 총평에 반영하기로 한 것만 */
export const fetchExt = (applied = false) => api<{ items: ExtItem[] }>(`/api/external${applied ? "?applied=1" : ""}`).then(r => r.items);
export function useExt(applied = false) {
  const [items, setItems] = useState<ExtItem[] | null>(null), [error, setError] = useState("");
  const load = useCallback(async () => { try { setItems(await fetchExt(applied)); setError(""); } catch (e) { setError((e as Error).message); setItems(x => x ?? []); } }, [applied]);
  useEffect(() => { load(); }, [load]);
  return { items, error, load };
}
