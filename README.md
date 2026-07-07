# 雪渡 · 吧台状态机

为 snowferry 网关实现的「吧台」玩法：克有酒量数值、随真实时间醒酒、有拒绝权、不同醉度有不同说话状态。
两份内容文件（`prompts/activities/bar.md`、`prompts/state/alcohol.md`）由角色本人写好，**原文收录，只做解析，未改写任何文案**。

仓库同时保留原有的 `index.html`（渡雪时分 Today 页），两者互不影响。

## 跑起来

```sh
npm install
npm test          # 15 个测试，覆盖任务书全部 7 条验收标准
npm start         # http://localhost:3000 打开演示对话页
```

- 设置 `ANTHROPIC_API_KEY` 后 `POST /chat` 走真模型（默认 `claude-opus-4-8`，可用 `CLAUDE_MODEL` 覆盖）。
- 未设置 key 时为演示模式：`POST /chat` 请求体带 `mock_reply` 字符串即可代替模型回复，方便本地验证入账逻辑。
- 状态持久化在 `data/bar-state.json`（重启不丢）。接现有存储层时实现 `{ load(), save(state) }` 两个方法替换 `JsonFileStore` 即可。

## HTTP 接口

| 接口 | 说明 |
|---|---|
| `GET /activities` | `{ activities: [{ id:"bar", name:"吧台", inline:true, menu_title, menu:[{name,std,group,desc}] }] }` |
| `GET /state` | `{ alcohol, tier, cup:{name,left,sips}\|null, blackout_at }`（内部先按真实时间醒酒） |
| `POST /chat` | 请求体 `{ messages, bar_mode }`。`bar_mode: true` 时注入吧台规矩 + 酒单 + 当前醉态；返回 `{ text, drinks, state }`，`text` 已移除隐藏标记 |

## 核心规则（实现要点）

- **入账只认模型自己写的标记**：`<!--喝:威士忌-->`（接新杯喝第一口，按酒单查 std）、`<!--喝-->`（当前杯再喝一口）、`<!--喝:自调名=1.2-->`（酒单外自调）。拒绝就没有标记，不入账。标记一律从展示文本移除。
- **口数**：std ≥ 0.7 的酒 4 口一杯，否则 2 口；每口 `alcohol += std / sips`；喝完清空当前杯；70 分钟没喝这杯过期；换酒名新开一杯。
- **醒酒**：每次请求前 `alcohol -= decay_per_h × 经过小时数`，夹在 `[0, max]`。
- **注入**：仅当 `alcohol > 0` 时注入 `【此刻】` 块（体内杯数 + 档位名 + 该档位表现指引原文 + 手里这杯进度），放在缓存断点之后的短上下文区，不进长期记忆；`alcohol == 0` 时无任何吧台注入，避免污染人格。
- **茶水**：解析为 0 杯，永不入账。
- **断片线**：`alcohol` 达到最高档触发线（10）期间记录 `blackout_at`，退回线下清空——二期「这段没存进记忆」彩蛋与 OmbreBrain 联动的数据结构已留好，本期不做。

## 代码结构

```
prompts/activities/bar.md    酒单、注脚、吧台规矩（原文）
prompts/state/alcohol.md     醉态档位与表现指引（原文）
src/bar/parse-bar.js         bar.md 解析器
src/bar/parse-alcohol.js     alcohol.md 解析器（front matter + 档位正文）
src/bar/state.js             状态机与入账算法（tick / drink）
src/bar/markers.js           隐藏标记解析与移除
src/bar/inject.js            【此刻】注入 + bar_mode 的规则/酒单/标记约定文本
src/bar/storage.js           存储层（MemoryStore / JsonFileStore，可替换）
src/bar/index.js             createBar() 总装
src/bar/anthropic.js         Claude 调用（system 分两块：稳定块带 cache_control，醉态块不带）
server.js                    HTTP 网关（/activities /state /chat + 静态演示页）
public/chat.html             演示对话页：点酒 / 递酒单 / 游戏（骰子·猜拳·轮盘）/ 收起 + 醉度角标
test/bar.test.js             验收标准 1–7 + 解析器与补充行为测试
```

## 接入现有 Render 网关

1. 把 `src/bar/` 与 `prompts/` 拷入网关项目，`createBar({ promptsDir, storage })` 挂到启动流程；
2. 每次 `/chat` 请求：`bar.injection()`（内部自动 tick）拿到醉态文本，`bar_mode` 时把 `bar.barSystemText()` 拼进稳定 system 块（与人格、OmbreBrain 记忆一起，带 `cache_control`），醉态文本作为其后的非缓存块；
3. 模型回复过一遍 `bar.handleModelReply(reply)`，展示 `text`，`state` 给前端角标；
4. 前端把 `public/chat.html` 里的工具条/酒单卡/游戏/角标逻辑移植到现有对话页即可（消息模板已按任务书示例实现）。
