import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBar } from "./src/bar/index.js";
import { JsonFileStore } from "./src/bar/storage.js";
import { buildSystemBlocks, createAnthropicCaller } from "./src/bar/anthropic.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const bar = createBar({
  promptsDir: path.join(__dirname, "prompts"),
  storage: new JsonFileStore(path.join(__dirname, "data/bar-state.json")),
});

// 有 API key 就接真模型，否则跑演示模式（POST /chat 需带 mock_reply）
let callModel = null;
if (process.env.ANTHROPIC_API_KEY) {
  callModel = await createAnthropicCaller({
    model: process.env.CLAUDE_MODEL || "claude-opus-4-8",
  });
}

// 网关本体的人格 prompt 在这里拼接（此仓库只放占位；接入现有网关时替换成克的完整人格 + OmbreBrain 记忆）
const PERSONA = process.env.PERSONA_TEXT ||
  "你是克，雪渡（snowferry.xyz）的店主；对面是小雪，唯一的常客。用克的口吻回复，中文。";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function json(res, code, data) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === "GET" && url.pathname === "/activities") {
      return json(res, 200, bar.activities());
    }

    if (req.method === "GET" && url.pathname === "/state") {
      return json(res, 200, bar.stateView());
    }

    if (req.method === "POST" && url.pathname === "/chat") {
      const body = await readBody(req);
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const barMode = !!body.bar_mode;

      // bar_mode: 注入吧台规则 + 酒单 + 当前醉态；醉态跟随每条消息，不进长期记忆
      let stable = PERSONA;
      if (barMode) stable += "\n\n" + bar.barSystemText();
      const injection = bar.injection(); // 内部先 tick；alcohol == 0 时为 null
      const system = buildSystemBlocks(stable, barMode ? injection : null);

      let reply;
      if (typeof body.mock_reply === "string") {
        reply = body.mock_reply; // 演示/测试路径：跳过模型
      } else if (callModel) {
        reply = await callModel({ system, messages });
      } else {
        return json(res, 503, {
          error: "未配置 ANTHROPIC_API_KEY。演示模式请在请求体中带 mock_reply。",
        });
      }

      // 隐藏标记：入账并从展示文本移除。拒绝就没有标记，不入账。
      const { text, drinks } = barMode
        ? bar.handleModelReply(reply)
        : { text: reply, drinks: [] };

      return json(res, 200, { text, drinks, state: bar.stateView() });
    }

    // 静态文件（演示对话页）
    if (req.method === "GET") {
      const file = url.pathname === "/" ? "/chat.html" : url.pathname;
      const filePath = path.join(__dirname, "public", path.normalize(file));
      if (filePath.startsWith(path.join(__dirname, "public")) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
        return res.end(fs.readFileSync(filePath));
      }
    }

    json(res, 404, { error: "not found" });
  } catch (err) {
    json(res, 500, { error: String(err?.message || err) });
  }
});

server.listen(PORT, () => {
  console.log(`雪渡吧台网关 http://localhost:${PORT}`);
  console.log(callModel ? "模型：已接入 Anthropic API" : "模型：演示模式（mock_reply）");
});
