// 合了没验:往 main 合进的代码 PR 里,台账没有「已验」记号的有几个。规矩见 dispatch.md「合了没验」。
//
// 开局 hook(session-start.mjs)和命令 scripts/unverified.mjs 共用这一份 —— 判据只存一份。
// 出处:一个项目的 test 塔暂停了一个月,这期间几十个改代码的 PR 合进 main,没有一个经 test 验收,
//   也没有任何塔或 hook 报出来,用户自己发现的。原则早就有(「dev 自己的测试绿 ≠ 验收过」),缺的是**数出来、报出来**。
//
// 怎么数(全读 origin/main,不 fetch):
//   · 「合进的 PR」= origin/main 第一父链上,标题带 PR 号的提交:squash 的 `…(#123)`、merge 的 `Merge pull request #123`。
//     没带号的(台账直推之类)不算。
//   · 「代码 PR」= 那次提交相对第一父改到的文件里有代码(lib/config.mjs 的 isCodePath:codeDirs 底下或 codeExt 扩展名),
//     而且这些代码文件**不全**落在 verify.excludePaths 里(机器人定时刷新的数据文件之类,项目自己配;默认空)。
//   · 「已验」= docs/journal.md 里含记号(配置 verify.marker,默认「〔test 已验〕」)的行,行里写的每个 #号 都算验过。
//   · 「不验」(销账)= 含不验记号(verify.waiveMarker,默认「〔test 不验〕」)**且记号后面写了「理由」**的行,行里的 #号 不算没验;
//     没写理由的不认 —— 数字归零要靠说清楚为什么不验。
//   · 从哪天起数:配置 verify.since(YYYY-MM-DD,按项目时区比);空 = 往前 30 天。**一直数到那天,不设笔数上限** ——
//     原来最多看 500 笔,台账直推多的项目 6 天就用完,更早的没验 PR 悄悄从数字里消失。
//   · 本地历史不够长(浅克隆,数到头还没到起点)→ 返回 truncatedAt = 实际数到的那天,两处输出都要说出来:少数了不能不吭声。
// 读不了 git 一律返回 null —— 开局 hook 少一行,不崩。
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { config, isCodePath, globRe } from "./config.mjs";
import { nowDate, wallParts } from "./now.mjs";

const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 << 20 });
const ymdOf = (t) => { const p = wallParts(t); return `${p.year}-${p.month}-${p.day}`; };

export const DEFAULT_DAYS = 30;
export const prOf = (subject) => {
  const m = String(subject).match(/\(#(\d+)\)\s*$/) || String(subject).match(/^Merge pull request #(\d+)\b/);
  return m ? Number(m[1]) : null;
};

// 台账文本 → 验过的 PR 号集合。只认含记号的行;一行可以写好几个号。
export function verifiedIn(text, marker = config().verify.marker) {
  const s = new Set();
  for (const l of String(text).split("\n")) {
    if (!l.includes(marker)) continue;
    for (const m of l.matchAll(/#(\d+)\b/g)) s.add(Number(m[1]));
  }
  return s;
}

// 「理由」后面先剥掉的分隔符:空白、冒号、中点、逗号 —— 全角的用码位拼(手打的全角常常其实是半角)。
const LEAD = new RegExp(`^[\\s:${String.fromCharCode(0xFF1A)}·,${String.fromCharCode(0xFF0C)}]+`);

// 台账文本 → 销账(不验)的 PR 号集合。行里要有不验记号,记号后面还要有「理由」二字;号取记号到「理由」之间的。
export function waivedIn(text, marker = config().verify.waiveMarker) {
  const s = new Set();
  if (!marker) return s;
  for (const l of String(text).split("\n")) {
    const i = l.indexOf(marker);
    if (i < 0) continue;
    const j = l.indexOf("理由", i + marker.length);
    if (j < 0 || !l.slice(j + 2).replace(LEAD, "").trim()) continue;   // 没理由、理由后面是空的:不认
    for (const m of l.slice(i, j).matchAll(/#(\d+)\b/g)) s.add(Number(m[1]));
  }
  return s;
}

// 起点日期(YYYY-MM-DD,项目时区)。
export function sinceOf(cfg = config()) {
  return cfg.verify.since || ymdOf(nowDate().getTime() - DEFAULT_DAYS * 864e5);
}

// truncatedAt:浅克隆、历史在起点之前就断了时 = 实际数到的那天;否则 null。
// { since, ref, truncatedAt, prs: [{ pr, sha, date, subject }], verified: Set, waived: Set, unverified: [同 prs 的项] } 或 null(读不了 git)
export function unverified({ ref = "origin/main", since } = {}) {
  const cfg = config();
  since ??= sinceOf(cfg);
  let log;
  // 一次 git log 把提交和各自改到的文件(相对第一父)都取回来,不逐个 PR 起 git diff。
  // --since 只为少走历史,往前多放 2 天(时区差),准头靠下面按项目时区比日期;since 不是真日期就不带。
  const from = new Date(`${since}T00:00:00Z`).getTime() - 2 * 864e5;
  const cut = Number.isFinite(from) && from < Date.now() ? [`--since=${new Date(from).toISOString()}`] : [];
  try { log = git("log", ref, "--first-parent", "-m", "--name-only", ...cut, "--format=%x1e%H%x1f%P%x1f%ct%x1f%s"); } catch { return null; }
  const ex = cfg.verify.excludePaths.map(globRe).filter(Boolean);
  const prs = [];
  let truncatedAt = null;
  for (const rec of log.split("\x1e").filter(Boolean)) {
    const [head, ...rest] = rec.split("\n");
    const [sha, parents, ct, subject] = head.split("\x1f");
    const date = ymdOf(Number(ct) * 1000);
    if (date < since) break;               // 第一父链按时间倒序,早于起点就停
    if (!parents) {                        // 没有父提交:真的根,或浅克隆的断口(它的文件清单是整棵树,不能拿来判)
      try { if (git("rev-parse", "--is-shallow-repository").trim() === "true") truncatedAt = date; } catch {}
      break;
    }
    const pr = prOf(subject);
    if (pr == null) continue;
    const files = rest.filter(Boolean);
    const code = files.filter((f) => isCodePath(f, cfg));
    if (code.length && !code.every((f) => ex.some((re) => re.test(f)))) prs.push({ pr, sha: sha.slice(0, 7), date, subject });
  }
  let journal = "";
  try { journal = git("show", `${ref}:docs/journal.md`); } catch { try { journal = readFileSync("docs/journal.md", "utf8"); } catch {} }
  const verified = verifiedIn(journal, cfg.verify.marker);
  const waived = waivedIn(journal, cfg.verify.waiveMarker);
  return { since, ref, truncatedAt, prs, verified, waived, unverified: prs.filter((p) => !verified.has(p.pr) && !waived.has(p.pr)) };
}

// test 塔现在开着没有:读活表(先 origin/main,读不到用工作树的)塔表 test 那一行。
//   "none" = 没这一行 / 没填会话 ID;"paused" = 状态栏写了暂停 / 停 / 断;"open" = 有会话 ID、没写暂停。
//   板块清单里没有 test → null(项目不设 test 塔,这件不报)。
export function testTowerState(ref = "origin/main") {
  if (!config().boards.includes("test")) return null;
  let pool = "";
  try { pool = git("show", `${ref}:docs/session-pool.md`); } catch { try { pool = readFileSync("docs/session-pool.md", "utf8"); } catch { return "none"; } }
  const row = pool.split("\n").find((l) => /^\| test \| `tower-test`/.test(l));
  if (!row || !/session_\w+/.test(row)) return "none";
  const cells = row.split("|").map((c) => c.trim());
  const status = cells[5] ?? "";
  return /暂停|停用|停了|断开|断了|paused/i.test(status) ? "paused" : "open";
}
