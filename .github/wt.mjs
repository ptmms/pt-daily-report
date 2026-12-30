import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
const [,, OLD, NEW, DIR] = process.argv, HOME = join(process.env.LOCALAPPDATA, "pt-daily-report"), t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now()-t0)/1000).toFixed(0)}s]`, ...a), wait = ms => new Promise(r => setTimeout(r, ms));
const bat = (dir, name, input = "", limit = 330) => new Promise(ok => { const s = Date.now(); let out = "";
  const p = spawn("cmd", ["/d", "/s", "/c", `""${join(dir, name)}""`], { cwd: dir, windowsVerbatimArguments: true, env: { ...process.env, PT_REPORT_NO_BROWSER: "1" } });
  p.stdout.on("data", d => { out += d; }); p.stderr.on("data", d => { out += d; }); p.stdin.on("error", () => {}); p.stdin.end(input + "\r\n\r\n");
  const k = setTimeout(() => { log("LIMIT"); spawnSync("taskkill", ["/T", "/F", "/PID", String(p.pid)]); }, limit * 1000);
  p.on("exit", c => { clearTimeout(k); log(`== ${name} exit ${c} in ${((Date.now()-s)/1000).toFixed(0)}s\n${out.trim()}`); ok(out); }); });
const health = async () => { try { const r = await fetch("http://127.0.0.1:5173/api/health", { signal: AbortSignal.timeout(5000) }); return r.status + " " + (await r.text()).slice(0, 80); } catch (e) { return e.message; } };
const procs = () => { const r = spawnSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | ? { $_.Name -match 'node|workerd|esbuild' } | % { \"$($_.ProcessId) p$($_.ParentProcessId) $($_.Name) $($_.CommandLine)\" }"], { encoding: "utf8" }); return r.stdout.split(/\r?\n/).filter(l => l.includes("scripts\\") || /workerd|wrangler|vite|server\.mjs|dev\.mjs/.test(l)).map(l => l.slice(0, 170)).join("\n"); };
const kill = re => { for (const l of procs().split("\n")) if (re.test(l)) { const id = l.split(" ")[0]; spawnSync("taskkill", ["/F", "/PID", id]); log("killed", l.slice(0, 120)); } };
const runlog = () => { try { return readFileSync(join(HOME, "run.log"), "utf8").slice(-2500); } catch { return "(no log)"; } };
const over = () => cpSync(NEW, DIR, { recursive: true, force: true });
const only = process.env.ONLY?.split(",");
const KILLAPI = /wrangler\.js/, RUN = "업무보고 실행.bat", OFF = "업무보고 끄기.bat";
const swap = (f, fn) => { const p = join(DIR, f), o = readFileSync(p); writeFileSync(p, fn(o.toString())); return () => writeFileSync(p, o); };
const count = () => { const d = join(DIR, ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"), f = readdirSync(d).find(x => x.endsWith(".sqlite") && x !== "metadata.sqlite"); const db = new DatabaseSync(join(d, f), { readOnly: true }); const n = [f, db.prepare("SELECT COUNT(*) n FROM members").get().n, db.prepare("SELECT value v FROM app_config WHERE key='wt'").get()?.v]; db.close(); return JSON.stringify(n); };
const mark = () => { const d = join(DIR, ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"), f = readdirSync(d).find(x => x.endsWith(".sqlite") && x !== "metadata.sqlite"); const db = new DatabaseSync(join(d, f)); db.prepare("INSERT OR REPLACE INTO app_config (key,value,updated_at) VALUES ('wt','keep','x')").run(); db.close(); };
const S = {
  async stuck() { cpSync(OLD, DIR, { recursive: true }); await bat(DIR, RUN); mark(); log(count()); kill(KILLAPI); await wait(2000); log("old api dead:", await health()); over(); await wait(4000); log("after copy:", await health()); await bat(DIR, RUN); log(await health(), count(), "\n" + procs()); },
  async selfheal() { kill(KILLAPI); await wait(1000); log(await health()); await wait(14000); log(await health(), runlog().slice(-600)); await bat(DIR, OFF, "1"); log("after stop:\n" + procs()); },
  async broken() { const back = swap("src/domain.ts", t => t.replace(/export (function|const) meanFills/, "$1 meanFills")); await bat(DIR, RUN); log("after:\n" + procs()); back(); await bat(DIR, RUN); log(await health(), count()); await bat(DIR, OFF, "1"); },
  async noexe() { rmSync(join(DIR, "node_modules/@cloudflare/workerd-windows-64/bin/workerd.exe"), { force: true }); await bat(DIR, RUN); log(await health(), count()); await bat(DIR, OFF, "1"); },
  async reserved() { log(spawnSync("netsh", ["int", "ipv4", "add", "excludedportrange", "protocol=tcp", "startport=8787", "numberofports=1"], { encoding: "utf8" }).stdout); await bat(DIR, RUN); log(await health(), count(), runlog()); await bat(DIR, OFF, "1"); log("after stop:\n" + procs()); },
};
for (const [k, f] of Object.entries(S)) if (!only || only.includes(k)) { log(`######## ${k}`); try { await f(); } catch (e) { log("ERR", e.stack); } }
kill(/./); process.exit(0);
