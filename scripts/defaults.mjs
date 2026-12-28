// 쓰던 설정(기본값)을 이 PC 에 파일로 적어 두고, 기록이 없는 새 폴더에서 새로 시작할 때 그 값을 넣는다.
// 저장소 폴더 밖(HOME)에 두어 새 버전을 새 폴더에 받아도 남고, zip 이나 깃허브에 섞이지 않는다.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOME } from "./pc.mjs";

const FILE = join(HOME, "defaults.json");
const read = () => { try { const v = JSON.parse(readFileSync(FILE, "utf8")); return v?.v === 1 && typeof v.at === "string" ? v : null; } catch { return null; } };

/** 서버가 뜨면 한 번 맞춘다. 아직 뜨지 않았으면 false 를 주어 다시 부르게 한다. */
export async function syncDefaults(api, key) {
  const headers = { "x-backup-key": key, "content-type": "application/json" }, call = o => fetch(`${api}/api/defaults`, { headers, signal: AbortSignal.timeout(20_000), ...o });
  let r;
  try { r = await call(); } catch { return false; }
  if (!r.ok) return false;
  try {
    const { defaults } = await r.json(), kept = read();
    if (!defaults) {
      if (!kept) return true;
      const put = await call({ method: "PUT", body: JSON.stringify(kept) });
      if (!put.ok) throw new Error(`서버 응답 ${put.status}`);
      if ((await put.json()).applied) console.log("이 PC에 적어 둔 기본값(메뉴 순서와 설정)으로 시작했어요.");
    } else if (!kept || kept.at < defaults.at) {
      mkdirSync(HOME, { recursive: true });
      writeFileSync(`${FILE}.part`, JSON.stringify(defaults, null, 1), { flush: true });
      renameSync(`${FILE}.part`, FILE);
      console.log("지금 쓰는 설정을 이 PC의 기본값으로 적어 뒀어요.");
    }
  } catch (e) { console.error(`설정 기본값을 맞추지 못했어요 (${e.message}). 다음에 켤 때 다시 할게요.`); }
  return true;
}
