// 다른 PC 에서 이 PC(기록을 두는 PC)로 들어올 주소와, 그 주소가 적힌 「업무보고 접속.bat」을 만든다.
// 주소를 코드에 적어 두지 않고 켤 때마다 이 PC 에서 읽으므로, 기록을 다른 PC 로 옮겨도 고칠 것이 없다.
import { createSocket } from "node:dgram";
import { readFileSync, writeFileSync } from "node:fs";
import { hostname, networkInterfaces } from "node:os";
import { join } from "node:path";
import { PORT } from "./link.mjs";
import { root } from "./pc.mjs";

export const ACCESS = "업무보고 접속.bat";
const VIRTUAL = /vethernet|virtual|vmware|wsl|docker|loopback|bluetooth/i;

/** 바깥으로 나갈 때 쓰는 주소. UDP 는 connect 만 해서는 아무것도 보내지 않는다. */
const outgoing = () => new Promise(ok => {
  const s = createSocket("udp4");
  const end = v => { try { s.close(); } catch { /* 이미 닫힘 */ } ok(v); };
  s.once("error", () => end(""));
  s.connect(53, "8.8.8.8", () => end(s.address().address));
});

/** 이 PC 의 내부망 주소. 실제로 쓰는 랜선·와이파이가 맨 앞이고, 가상 랜과 자동으로 붙은 169.254 는 뺀다. */
export async function addresses() {
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? [])
    .filter(x => x.family === "IPv4" && !x.internal && !x.address.startsWith("169.254.")).map(x => ({ ip: x.address, virtual: VIRTUAL.test(name) })));
  const main = all.length > 1 ? await outgoing() : "";
  const real = all.filter(x => !x.virtual || x.ip === main);
  return [...new Set((real.length ? real : all).map(x => x.ip))].sort((a, b) => (b === main) - (a === main));
}

/**
 * 다른 PC 에 복사해 두 번 누르는 파일. 아무것도 설치하지 않고 관리자 권한도 필요 없다.
 * 주소가 바뀌어도 열리도록 주소 다음에 PC 이름으로도 찾는다. 쓰던 크롬이 열려 있으면 그 창에 탭으로 붙는다.
 * 크롬이 http 를 https 로 바꿔 열리지 않는 PC 가 있으므로, 화면이 열렸는지 서버에 물어보고 안 열렸으면 예전처럼 따로 둔 창으로 연다.
 */
export function accessBat(ips, name = hostname()) {
  const hosts = [...ips, ...(/^[a-z0-9][a-z0-9-]*$/i.test(name) ? [name] : [])];
  return ["@echo off", "setlocal", "chcp 65001 >nul", "title PT Daily Report", "echo 업무보고를 여는 중이에요...",
    `set "PC="`,
    `for %%A in (${hosts.join(" ")}) do if not defined PC curl.exe -fs -o nul -m 4 --noproxy %%A http://%%A:${PORT}/api/health && set "PC=%%A"`,
    "if not defined PC (",
    "  echo.",
    `  echo 공용 PC에 연결하지 못했어요. [${hosts.join(", ")}]`,
    "  echo  - 공용 PC가 켜져 있는지, 그 PC에서 업무보고 실행 파일을 눌렀는지 봐 주세요.",
    "  echo  - 켜져 있다면 공용 PC 폴더의 이 파일을 다시 복사해 주세요. 주소가 바뀌었을 수 있어요.",
    "  echo  - 그래도 안 되면 전산팀에 공용 PC의 5173 포트 허용을 요청해 주세요.",
    "  echo.",
    "  pause",
    "  exit /b 1",
    ")",
    `set "APP="`,
    ...["%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe", "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe", "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe",
      "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe", "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"].map(p => `if not defined APP if exist "${p}" set "APP=${p}"`),
    `if not defined APP start "" http://%PC%:${PORT}/`,
    "if not defined APP exit /b 0",
    `set "KEY=%RANDOM%%RANDOM%"`, `set "SEEN="`,
    `start "" "%APP%" "http://%PC%:${PORT}/api/open?k=%KEY%"`,
    `for /l %%I in (1,1,12) do if not defined SEEN (ping -n 2 127.0.0.1 >nul & curl.exe -fs -o nul -m 3 --noproxy %PC% "http://%PC%:${PORT}/api/opened?k=%KEY%" && set "SEEN=1")`,
    "if defined SEEN exit /b 0",
    "echo 쓰던 크롬에서 열리지 않아 따로 둔 창으로 열게요.",
    `start "" "%APP%" --user-data-dir="%LOCALAPPDATA%\\pt-report" --no-first-run --disable-features=HttpsUpgrades http://%PC%:${PORT}/`, ""].join("\r\n");
}

/** 주소가 달라졌을 때만 파일을 고친다. 주소를 아직 못 받았으면(막 켜진 PC) 전에 만든 것을 그대로 둔다. */
export async function writeAccess() {
  const ips = await addresses(), path = join(root, ACCESS);
  if (!ips.length) return ips;
  const text = accessBat(ips);
  let old = "";
  try { old = readFileSync(path, "utf8"); } catch { /* 처음 */ }
  if (old !== text) try { writeFileSync(path, text); } catch (e) { console.warn(`「${ACCESS}」을 만들지 못했어요 (${e.message}).`); }
  return ips;
}
