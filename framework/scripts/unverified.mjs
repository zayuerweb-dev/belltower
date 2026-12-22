#!/usr/bin/env node
// 合了没验:列出往 main 合进、台账里还没有「已验」记号的代码 PR(规矩见 .claude/skills/tower-meta/references/dispatch.md「合了没验」)。
// 判据在 .claude/hooks/lib/verify.mjs,开局 hook 用同一份。
//
//   node scripts/unverified.mjs [--since YYYY-MM-DD] [--ref <ref>] [--json]
//
// 默认读 origin/main、从配置 verify.since 起数(空 = 往前 30 天);**不 fetch** —— 要最新的先 `git fetch origin main`。
// 退出码:0 = 数完了(有没验的也是 0,数字在输出里);2 = 参数错或读不到 git。
import { unverified, testTowerState } from "../.claude/hooks/lib/verify.mjs";
import { config } from "../.claude/hooks/lib/config.mjs";

const USAGE = "用法:node scripts/unverified.mjs [--since YYYY-MM-DD] [--ref <ref>] [--json]";
const a = { json: false };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const x = argv[i];
  if (x === "--json") a.json = true;
  else if (x === "--since" || x === "--ref") {
    const v = argv[++i];
    if (!v || (x === "--since" && !/^\d{4}-\d{2}-\d{2}$/.test(v))) { console.error(`${x} 后面要跟${x === "--since" ? "一个 YYYY-MM-DD 日期" : "一个 ref"}\n${USAGE}`); process.exit(2); }
    a[x.slice(2)] = v;
  } else { console.error(`不认识的参数:${x}\n${USAGE}`); process.exit(2); }
}

const r = unverified({ ref: a.ref ?? "origin/main", since: a.since });
if (!r) { console.error(`读不到 ${a.ref ?? "origin/main"}(先 git fetch origin main?)`); process.exit(2); }
const test = testTowerState(r.ref);
const TEST = { none: "没开", paused: "暂停中", open: "开着" };

if (a.json) {
  const waived = r.prs.filter((p) => r.waived.has(p.pr) && !r.verified.has(p.pr)).map((p) => p.pr);
  console.log(JSON.stringify({ since: r.since, ref: r.ref, truncatedAt: r.truncatedAt, codePRs: r.prs.length, waived, unverified: r.unverified, testTower: test }, null, 2));
} else {
  const v = config().verify;
  const nw = r.prs.filter((p) => r.waived.has(p.pr) && !r.verified.has(p.pr)).length;
  console.log(`合了没验:${r.unverified.length} 个(${r.since} 起合进 ${r.ref} 的代码 PR 共 ${r.prs.length} 个,其中销账不验 ${nw} 个;` +
    `已验记号「${v.marker}」${v.waiveMarker ? `、不验记号「${v.waiveMarker}」要带理由` : ""})`);
  for (const p of r.unverified) console.log(`  #${p.pr} · ${p.date} · ${p.sha} · ${p.subject}`);
  if (r.truncatedAt) console.log(`⚠ 只数到 ${r.truncatedAt}:本地是浅克隆,更早的没数进来。补历史:git fetch --shallow-since=${r.since} origin main`);
  if (test) console.log(`test 塔:${TEST[test]}`);
  if (test && test !== "open" && r.prs.length) console.log("⚠ test 塔不在跑,合进 main 的代码没人验收 —— 报用户。");
}
