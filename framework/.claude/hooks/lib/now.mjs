// 全框架唯一的时刻实现。别在别的 hook 里重写一份 —— 吃过亏:
// 两份 Intl 实现当天就打架(2026-08-25)。时区从 `.claude/belltower.json` 的 timezone 读。
import { config } from "./config.mjs";

const TZ = () => config().timezone;

// 测试钉时钟:只在 CLAUDE_HOOK_TEST=1 时认 BELLTOWER_NOW(ISO 时刻),平时一律用真时刻。
// 为什么:整套测试跑过午夜,「当天」那几条会误红;写死日期的测试第二天全红(装了框架的项目踩过)。
// 测试入口先钉一个时刻,期望值和 hook 用同一个时刻算,就不会跨天。
const now = () => {
  const pin = process.env.CLAUDE_HOOK_TEST === "1" ? process.env.BELLTOWER_NOW : "";
  const d = pin ? new Date(pin) : new Date();
  return isNaN(d) ? new Date() : d;
};

// 「现在」这个时刻本身(测试钉住时就是钉的那个)。要算「多久之前」的地方用它,别自己 new Date()。
export const nowDate = () => now();

export function stamp() {
  const d = now();
  const s = new Intl.DateTimeFormat("zh-CN", {
    timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false, weekday: "short",
  }).format(d);
  return `${s} (${TZ()})`;
}

export function ymd() {
  const d = now();
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
  return p; // YYYY-MM-DD
}

// 某一时刻在某时区的墙钟:{ year, month, day, hour, minute }(都是两位 / 四位字符串,小时 00–23)。
// 别的地方要按时区取年月日时分,一律调这个,别自己再写一份 Intl(lib/brake.mjs 就是这么改过来的)。
export function wallParts(t, tz = TZ()) {
  return Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(t)).filter((x) => x.type !== "literal").map((x) => [x.type, x.value]));
}
