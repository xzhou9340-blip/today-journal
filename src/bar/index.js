import fs from "node:fs";
import path from "node:path";
import { parseBarMd } from "./parse-bar.js";
import { parseAlcoholMd, tierFor } from "./parse-alcohol.js";
import { createState, tick, drink } from "./state.js";
import { extractMarkers } from "./markers.js";
import { buildStateInjection, buildBarSystemText } from "./inject.js";
import { MemoryStore } from "./storage.js";

// 吧台状态机总装。用法：
//   const bar = createBar({ promptsDir, storage: new JsonFileStore("data/bar-state.json") })
//   bar.activities() / bar.stateView() / bar.injection() / bar.handleModelReply(text)
export function createBar({ promptsDir = "prompts", storage = new MemoryStore(), now = Date.now } = {}) {
  const menu = parseBarMd(
    fs.readFileSync(path.join(promptsDir, "activities/bar.md"), "utf8"),
  );
  const alcohol = parseAlcoholMd(
    fs.readFileSync(path.join(promptsDir, "state/alcohol.md"), "utf8"),
  );
  const config = {
    max: alcohol.max,
    decayPerH: alcohol.decayPerH,
    // 断片线 = 最高档触发线（二期彩蛋的数据结构，本期只记 blackout_at）
    blackoutAt: alcohol.tiers.at(-1)?.at ?? alcohol.max,
  };

  const state = storage.load() ?? createState();

  const save = () => storage.save(state);

  const api = {
    menu,
    alcohol,
    config,
    state,

    // 每次请求前调用：按真实时间醒酒并落盘
    tick(t = now()) {
      tick(state, config, t);
      save();
      return state;
    },

    // 解析模型回复中的隐藏标记：入账 + 从展示文本移除
    handleModelReply(text, t = now()) {
      const { text: cleaned, markers } = extractMarkers(text);
      const applied = [];
      for (const m of markers) {
        if (m.type === "sip") {
          const cup = state.current_cup;
          if (cup) {
            drink(state, config, cup.name, cup.std, t);
            applied.push({ name: cup.name, std: cup.std });
          }
        } else if (m.type === "named") {
          const item = menu.findItem(m.name);
          if (item && item.std > 0) {
            drink(state, config, item.name, item.std, t);
            applied.push({ name: item.name, std: item.std });
          }
          // 茶水或未知名字：不入账（茶水不入账；未知名字按拒绝处理）
        } else if (m.type === "custom") {
          if (m.std > 0) {
            drink(state, config, m.name, m.std, t);
            applied.push({ name: m.name, std: m.std });
          }
        }
      }
      if (applied.length) save();
      return { text: cleaned, drinks: applied };
    },

    // GET /state 的形状
    stateView(t = now()) {
      this.tick(t);
      const tier = tierFor(alcohol, state.alcohol);
      return {
        alcohol: Math.round(state.alcohol * 100) / 100,
        tier: tier?.name ?? null,
        cup: state.current_cup
          ? {
              name: state.current_cup.name,
              left: state.current_cup.left,
              sips: state.current_cup.sips,
            }
          : null,
        blackout_at: state.blackout_at,
      };
    },

    // 每轮注入的【此刻】文本；alcohol == 0 时返回 null
    injection(t = now()) {
      this.tick(t);
      return buildStateInjection(state, alcohol);
    },

    // bar_mode 时注入的吧台规则 + 酒单 + 标记约定（可缓存部分）
    barSystemText() {
      return buildBarSystemText(menu);
    },

    // GET /activities 的形状
    activities() {
      return {
        activities: [
          {
            id: "bar",
            name: "吧台",
            inline: true,
            menu_title: menu.title,
            menu: menu.items.map(({ name, std, group, desc }) => ({
              name,
              std,
              group,
              desc,
            })),
          },
        ],
      };
    },
  };

  return api;
}
