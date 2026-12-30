// 이 PC 에 적어 두는 것(쓰임, 자동 실행, 백업 자리)과 기록이 있는 곳. start.mjs·dev.mjs·backup.mjs 가 같이 쓴다.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const HOME = process.env.PT_REPORT_HOME || join(process.env.LOCALAPPDATA || join(homedir(), ".local", "share"), "pt-daily-report");
const MEMO = join(HOME, "pc.json");

/** 이 PC 의 쓰임. { mode: "client", address } 또는 { mode: "server", folder } */
export const readPc = () => { try { const v = JSON.parse(readFileSync(MEMO, "utf8")); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
export const writePc = v => { try { mkdirSync(HOME, { recursive: true }); writeFileSync(MEMO, JSON.stringify(v, null, 2)); } catch (e) { console.warn(`이 PC의 설정을 적어 두지 못했어요 (${e.message}). 다음에 다시 물어볼 수 있어요.`); } };

/** 그 폴더에 적어 둔 기록이 있는가 */
export function hasData(dir) {
  try { return readdirSync(join(dir, ".wrangler", "state", "v3", "d1"), { recursive: true }).some(f => String(f).endsWith(".sqlite")); } catch { return false; }
}

// 자동 실행: 윈도우 사용자의 시작프로그램 폴더에 작은 파일을 둔다. 관리자 권한이 필요 없고, 그 사용자가 로그인한 뒤에 켜진다.
const startup = () => process.env.PT_REPORT_STARTUP || (process.env.APPDATA ? join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup") : "");
const entry = () => join(startup(), "pt-daily-report.cmd");
export const autoOn = () => startup() !== "" && existsSync(entry());
/** 이 폴더의 실행 파일이 켜지게 한다. 경로의 % 는 배치 파일에서 변수로 읽히므로 두 번 적는다. */
export function setAuto(on) {
  if (!startup()) throw new Error("윈도우의 시작프로그램 폴더를 찾지 못했어요");
  if (!on) { rmSync(entry(), { force: true }); return; }
  const bat = join(root, "업무보고 실행.bat").replaceAll("%", "%%");
  mkdirSync(startup(), { recursive: true });
  writeFileSync(entry(), ["@echo off", "chcp 65001 >nul", `start "" /min cmd /c ""${bat}" --auto"`, ""].join("\r\n"));
}

const LOCK = Number(process.env.PT_REPORT_LOCK_PORT) || 5174, NAME = "pt-daily-report";
/**
 * 이 PC 에서 한 번만 켜지게 하는 자물쇠. 잡으면 푸는 함수를, 이 프로그램이 이미 잡고 있으면 null 을 준다.
 * 파일이 아니라 포트로 잡으므로 PC 가 갑자기 꺼져도 자물쇠가 남지 않는다.
 * stop 을 주면 「stop 열쇠」를 받았을 때 onStop 을 부른다. 열쇠는 이 윈도우 사용자만 읽는 running.json 에 있어, 웹페이지나 다른 프로그램이 끌 수 없다.
 */
export async function takeLock(stop) {
  const open = new Set();
  const server = createServer({ allowHalfOpen: true }, s => {
    let t = "";
    open.add(s);
    s.on("error", () => {}).on("close", () => open.delete(s));
    s.setTimeout(2000, () => s.destroy());
    s.on("data", d => {
      t += d;
      if (t.length > 200) s.destroy();
      else if (stop && t === `stop ${stop.key}\n`) stop.onStop();
    });
    s.end(NAME);
  });
  try {
    await new Promise((ok, no) => { server.once("error", no); server.listen(LOCK, "127.0.0.1", ok); });
    return () => new Promise(ok => { server.close(() => ok()); for (const s of open) s.destroy(); });
  }
  catch {
    const said = await new Promise(ok => {
      let t = "";
      const s = connect(LOCK, "127.0.0.1");
      s.setTimeout(2000, () => s.destroy());
      s.on("data", d => { t += d; }).on("error", () => {}).on("close", () => ok(t));
    });
    // 다른 프로그램이 이 포트를 쓰고 있으면 자물쇠 없이 켠다.
    return said === NAME ? null : () => {};
  }
}

// 창 없이 뒤에서 켜져 있는 업무보고(scripts/server.mjs)를 찾고 끄는 데 쓴다.
const RUNNING = join(HOME, "running.json");
/** { key, folder }. 꺼진 뒤에도 남아 있을 수 있으므로, 켜져 있는지는 이것으로 판단하지 않는다. */
export const readRunning = () => { try { const v = JSON.parse(readFileSync(RUNNING, "utf8")); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
/** 뒤에서 켜기 시작한 지 몇 초 지났는가. 알 수 없으면 아주 오래된 것으로 본다. */
export const runningFor = () => { try { return (Date.now() - statSync(RUNNING).mtimeMs) / 1000; } catch { return Infinity; } };
export const writeRunning = v => { mkdirSync(HOME, { recursive: true }); writeFileSync(RUNNING, JSON.stringify(v), { mode: 0o600 }); };

const busy = port => new Promise(ok => {
  const s = connect(port, "127.0.0.1");
  s.setTimeout(2000, () => { s.destroy(); ok(true); });
  s.once("connect", () => { s.destroy(); ok(true); }).once("error", () => ok(false));
});
/** 자물쇠나 화면·서버 포트 가운데 하나라도 쓰이고 있는가 */
export const anyBusy = async (ports = [LOCK, 5173, 8787]) => (await Promise.all(ports.map(busy))).some(Boolean);

/** 뒤에서 켜져 있는 업무보고를 끄고, 완전히 꺼질 때까지 기다린다. 끄지 못했으면 false(창으로 켜진 예전 버전이거나 다른 윈도우 사용자가 켠 것). */
export async function stopRunning() {
  const { key } = readRunning();
  if (key) await new Promise(ok => {
    const s = connect(LOCK, "127.0.0.1", () => s.write(`stop ${key}\n`));
    s.setTimeout(3000, () => s.destroy());
    s.on("data", () => {}).on("error", () => {}).on("close", ok);
  });
  for (let i = 0; i < (key ? 40 : 1); i++) {
    if (!await anyBusy()) return true;
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}
