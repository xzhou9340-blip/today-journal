// Claude 调用封装。网关侧只需要一个 callModel({ system, messages }) → string。
// system 是 content block 数组：第一块（人格/规矩/酒单，稳定）带 cache_control，
// 第二块（【此刻】醉态注入，逐轮变化）不带 —— 位于缓存断点之后，不污染前缀缓存。

export async function createAnthropicCaller({
  model = "claude-opus-4-8",
  maxTokens = 2048,
} = {}) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();

  return async function callModel({ system, messages }) {
    const response = await client.messages.create({
      model,
      max_tokens: maxTokens,
      thinking: { type: "adaptive" },
      system,
      messages,
    });
    if (response.stop_reason === "refusal") {
      return "（克放下了杯子，这个话题今晚不聊。）";
    }
    return response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("");
  };
}

// 把稳定文本 + 每轮醉态注入拼成 system block 数组
export function buildSystemBlocks(stableText, injectionText) {
  const blocks = [
    { type: "text", text: stableText, cache_control: { type: "ephemeral" } },
  ];
  if (injectionText) blocks.push({ type: "text", text: injectionText });
  return blocks;
}
