// 실행에 필요한 파일(node_modules)을 확인하고, 없거나 package-lock.json 이 바뀌었으면 설치한다.
// 깃허브에서 새로 받은 폴더에는 node_modules 가 없다. 실행 파일(.bat)과 dev.mjs 가 먼저 부른다.
import { copyFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lock = join(root, "package-lock.json"), mark = join(root, "node_modules", ".installed-lock");
// 보안 프로그램이 실행 파일만 지우는 일이 있다. 그러면 서버가 켜지지 않으므로 이것도 확인한다.
const EXE = process.platform === "win32" && process.arch === "x64" ? [["@cloudflare/workerd-windows-64", "bin/workerd.exe"], ["@esbuild/win32-x64", "esbuild.exe"]].map(([p, f]) => ({ dir: join(root, "node_modules", p), file: join(root, "node_modules", p, f) })) : [];
const NEED = ["vite/bin/vite.js", "wrangler/bin/wrangler.js"].map(f => join(root, "node_modules", f));

/** 준비가 끝났으면 true. 설치에 실패하면 이유를 적고 false. */
export function ensureInstalled() {
  const lost = () => EXE.filter(x => !existsSync(x.file)), have = () => NEED.every(f => existsSync(f)) && !lost().length;
  if (have() && existsSync(mark) && readFileSync(mark).equals(readFileSync(lock))) return true;
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 12)) {
    console.error(`\nNode.js ${process.versions.node} 은(는) 오래된 버전이에요. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요.\n`);
    return false;
  }
  console.log("\n필요한 파일을 설치하고 있어요. 처음에는 몇 분 걸려요. 이 창을 닫지 마세요.\n");
  // 폴더는 있고 실행 파일만 없으면 npm 은 설치된 것으로 본다. 그 폴더를 지워 다시 받게 한다.
  for (const x of lost()) { rmSync(x.dir, { recursive: true, force: true }); rmSync(join(root, "node_modules", ".package-lock.json"), { force: true }); }
  const args = ["install", "--no-save", "--no-audit", "--no-fund"], opt = { cwd: root, stdio: "inherit" };
  // 윈도우의 npm 은 .cmd 라서 바로 부를 수 없다. node 와 함께 깔린 npm 을 node 로 부르고, 못 찾을 때만 셸을 거친다.
  const cli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  const r = existsSync(cli) ? spawnSync(process.execPath, [cli, ...args], opt) : spawnSync(`npm ${args.join(" ")}`, { ...opt, shell: true });
  if (r.status === 0 && have()) { copyFileSync(lock, mark); return true; }
  if (have()) { console.warn("\n새 파일을 설치하지 못해, 전에 설치한 것으로 실행해요.\n"); return true; }
  if (r.status === 0 && lost().length) { console.error(`\n설치한 실행 파일이 바로 지워졌어요. 병원 보안 프로그램(백신)이 막은 것 같아요. 전산팀에 아래 파일을 허용해 달라고 해 주세요.\n${lost().map(x => x.file).join("\n")}\n`); return false; }
  console.error(`\n설치하지 못했어요${r.error ? ` (${r.error.message})` : ""}. 바로 위의 오류를 확인해 주세요.\n인터넷이 연결돼 있는지, 병원 보안 프로그램이 registry.npmjs.org 를 막지 않는지 확인한 뒤 다시 실행해 주세요.\n`);
  return false;
}

// 직접 실행했을 때. 연결된 폴더에서는 전체 경로가 다를 수 있어 파일 이름만 본다.
if (basename(process.argv[1] ?? "") === "install.mjs" && !ensureInstalled()) process.exit(1);
