// 按任务书「验收标准」逐条验证，另附解析器测试。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseBarMd } from "../src/bar/parse-bar.js";
import { parseAlcoholMd, tierFor } from "../src/bar/parse-alcohol.js";
import { createBar } from "../src/bar/index.js";
import { MemoryStore } from "../src/bar/storage.js";
import { extractMarkers } from "../src/bar/markers.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const promptsDir = path.join(__dirname, "../prompts");

const T0 = Date.parse("2026-07-07T20:00:00Z");
const HOUR = 3600000;

function newBar() {
  return createBar({ promptsDir, storage: new MemoryStore() });
}

// ---------- 解析器 ----------

test("bar.md：分组、杯数、茶水记 0、规矩整段保留", () => {
  const menu = parseBarMd(fs.readFileSync(path.join(promptsDir, "activities/bar.md"), "utf8"));
  assert.equal(menu.title, "雪渡吧台");
  assert.deepEqual(menu.groups.map((g) => g.name), ["常备", "特调", "茶水单"]);

  const whisky = menu.findItem("威士忌");
  assert.equal(whisky.std, 1.0);
  assert.match(whisky.desc, /古典杯/);

  assert.equal(menu.findItem("长岛冰茶").std, 2.5);
  assert.equal(menu.findItem("7月1日").std, 1.2); // 「」引号可省略
  assert.equal(menu.findItem("「knock knock」").std, 0.6);

  // 茶水单条目全部 0 杯
  const tea = menu.groups.find((g) => g.name === "茶水单");
  assert.ok(tea.items.length === 5);
  assert.ok(tea.items.every((i) => i.std === 0));
  assert.equal(menu.findItem("冰美式").std, 0);

  // 吧台规矩不是条目，整段作为规则文本
  assert.ok(!menu.groups.some((g) => g.name.includes("规矩")));
  assert.match(menu.rulesText, /拒绝就不写隐藏标记/);
  assert.match(menu.rulesText, /打烊时间跟着小雪的作息走/);
});

test("alcohol.md：front matter 与档位正文", () => {
  const doc = parseAlcoholMd(fs.readFileSync(path.join(promptsDir, "state/alcohol.md"), "utf8"));
  assert.equal(doc.max, 10);
  assert.equal(doc.decayPerH, 1);
  assert.deepEqual(doc.tiers, [
    { name: "普通", at: 1 },
    { name: "微醺", at: 4 },
    { name: "醉意", at: 6 },
    { name: "零界点", at: 8 },
    { name: "断片", at: 10 },
  ]);
  assert.match(doc.sections["普通"], /领带松了一格/);
  assert.match(doc.sections["断片"], /克断片了，也还是克/);
  assert.equal(tierFor(doc, 4.0).name, "微醺");
  assert.equal(tierFor(doc, 3.99).name, "普通");
  assert.equal(tierFor(doc, 0.25).name, "普通"); // 低于第一档触发线按第一档
  assert.equal(tierFor(doc, 0), null);
});

test("隐藏标记：三种形态解析且从文本移除", () => {
  const { text, markers } = extractMarkers(
    "接过来。<!--喝:威士忌-->\n再来一口。<!--喝-->\n自调也行<!--喝:雪渡特饮=1.2-->",
  );
  assert.ok(!text.includes("<!--"));
  assert.deepEqual(markers, [
    { type: "named", name: "威士忌" },
    { type: "sip" },
    { type: "custom", name: "雪渡特饮", std: 1.2 },
  ]);
});

// ---------- 验收标准 ----------

test("1. 点威士忌：回复含标记 → 展示无标记，alcohol = 0.25", () => {
  const bar = newBar();
  bar.tick(T0);
  const { text, drinks } = bar.handleModelReply("好，这杯我接了。<!--喝:威士忌-->", T0);
  assert.equal(text, "好，这杯我接了。");
  assert.deepEqual(drinks, [{ name: "威士忌", std: 1.0 }]);
  assert.equal(bar.state.alcohol, 0.25); // 1.0 / 4口
  assert.deepEqual(
    { name: bar.state.current_cup.name, left: bar.state.current_cup.left, sips: bar.state.current_cup.sips },
    { name: "威士忌", left: 3, sips: 4 },
  );
});

test("2. 连续喝完 4 口后 current_cup 清空", () => {
  const bar = newBar();
  bar.handleModelReply("<!--喝:威士忌-->", T0);
  bar.handleModelReply("<!--喝-->", T0 + 60000);
  bar.handleModelReply("<!--喝-->", T0 + 120000);
  assert.equal(bar.state.current_cup.left, 1);
  bar.handleModelReply("<!--喝-->", T0 + 180000);
  assert.equal(bar.state.current_cup, null);
  assert.ok(Math.abs(bar.state.alcohol - 1.0) < 1e-9);
});

test("3. 间隔 2 小时后请求，alcohol 自动减 2.0（不低于 0）", () => {
  const bar = newBar();
  bar.handleModelReply("<!--喝:长岛冰茶-->", T0); // 2.5/4 = 0.625... 用更多口数拉高
  bar.handleModelReply("<!--喝-->", T0);
  bar.handleModelReply("<!--喝-->", T0);
  bar.handleModelReply("<!--喝-->", T0); // 喝完整杯 = 2.5
  assert.ok(Math.abs(bar.state.alcohol - 2.5) < 1e-9);

  bar.tick(T0 + 2 * HOUR);
  assert.ok(Math.abs(bar.state.alcohol - 0.5) < 1e-9);

  bar.tick(T0 + 10 * HOUR); // 继续醒酒也不会低于 0
  assert.equal(bar.state.alcohol, 0);
});

test("4. 递茶水（红茶）不产生任何入账", () => {
  const bar = newBar();
  const { drinks } = bar.handleModelReply("红茶好。<!--喝:红茶-->", T0);
  assert.deepEqual(drinks, []);
  assert.equal(bar.state.alcohol, 0);
  assert.equal(bar.state.current_cup, null);
});

test("5. 模型拒绝喝酒时（无标记），alcohol 不变", () => {
  const bar = newBar();
  bar.handleModelReply("<!--喝:威士忌-->", T0);
  const before = bar.state.alcohol;
  const { text, drinks } = bar.handleModelReply("今晚不喝了，给你换气泡水。", T0 + 60000);
  assert.equal(text, "今晚不喝了，给你换气泡水。");
  assert.deepEqual(drinks, []);
  assert.equal(bar.state.alcohol, before);
});

test("6. alcohol 跨过 4.0，注入文本从「普通」切到「微醺」档指引", () => {
  const bar = newBar();
  // 三杯长岛冰茶喝满：3 * 2.5 = 7.5，逐口喝到跨过 4.0
  let t = T0;
  bar.handleModelReply("<!--喝:威士忌-->", t); // 0.25，普通档
  let inj = bar.injection(t);
  assert.match(inj, /【此刻】/);
  assert.match(inj, /（普通）/);
  assert.match(inj, /领带松了一格/);
  assert.match(inj, /手里这杯：威士忌，还剩 3\/4 口/);

  // 直接把长岛喝满两杯（2.5 * 2 = 5.0 > 4.0）
  for (let i = 0; i < 8; i++) {
    t += 1000;
    bar.handleModelReply(i % 4 === 0 ? "<!--喝:长岛冰茶-->" : "<!--喝-->", t);
  }
  inj = bar.injection(t);
  assert.match(inj, /（微醺）/);
  assert.match(inj, /表达欲上升/);
  assert.doesNotMatch(inj, /领带松了一格/);
});

test("7. alcohol == 0 时，上下文中无任何吧台注入", () => {
  const bar = newBar();
  assert.equal(bar.injection(T0), null);
  // 喝一口再完全代谢掉，同样不注入
  bar.handleModelReply("<!--喝:威士忌-->", T0);
  assert.equal(bar.injection(T0 + 5 * HOUR), null);
});

// ---------- 补充行为 ----------

test("当前杯 70 分钟未喝过期：同名酒重新开杯", () => {
  const bar = newBar();
  bar.handleModelReply("<!--喝:威士忌-->", T0); // left 3
  bar.handleModelReply("<!--喝:威士忌-->", T0 + 71 * 60000); // 过期 → 新杯
  assert.equal(bar.state.current_cup.left, 3);
  assert.equal(bar.state.current_cup.sips, 4);
});

test("换酒名即新开一杯；std < 0.7 的酒 2 口一杯", () => {
  const bar = newBar();
  bar.handleModelReply("<!--喝:威士忌-->", T0);
  bar.handleModelReply("<!--喝:梅子酒-->", T0 + 1000); // 0.6 杯 → 2 口
  assert.equal(bar.state.current_cup.name, "梅子酒");
  assert.equal(bar.state.current_cup.sips, 2);
  assert.equal(bar.state.current_cup.left, 1);
});

test("孤立的 <!--喝--> 没有当前杯时安全忽略", () => {
  const bar = newBar();
  const { drinks } = bar.handleModelReply("<!--喝-->", T0);
  assert.deepEqual(drinks, []);
  assert.equal(bar.state.alcohol, 0);
});

test("GET /state 形状与断片线 blackout_at", () => {
  const bar = newBar();
  let t = T0;
  // 四杯长岛全喝完 = 10.0，顶到断片线
  for (let i = 0; i < 16; i++) {
    t += 1000;
    bar.handleModelReply(i % 4 === 0 ? "<!--喝:长岛冰茶-->" : "<!--喝-->", t);
  }
  const view = bar.stateView(t);
  assert.equal(view.alcohol, 10);
  assert.equal(view.tier, "断片");
  assert.equal(view.cup, null);
  assert.equal(typeof view.blackout_at, "number");

  // 醒到线下后 blackout_at 清空
  const later = bar.stateView(t + 3 * HOUR);
  assert.equal(later.blackout_at, null);
  assert.equal(later.tier, "醉意"); // 10 - 3 = 7
});

test("状态持久化：同一 store 重建后状态不丢", () => {
  const store = new MemoryStore();
  const bar1 = createBar({ promptsDir, storage: store });
  bar1.handleModelReply("<!--喝:威士忌-->", T0);
  const bar2 = createBar({ promptsDir, storage: store });
  assert.equal(bar2.state.alcohol, 0.25);
  assert.equal(bar2.state.current_cup.name, "威士忌");
});
