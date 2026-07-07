// alcohol.md 解析器
// - YAML front matter：max（上限）、decay_per_h（每小时代谢杯数）、tiers（档位名与触发杯数）
// - 每个 `## 档位名` 小节的正文，是该档位的表现指引，注入时原文使用

export function parseAlcoholMd(text) {
  const lines = text.split(/\r?\n/);

  let i = 0;
  const fmLines = [];
  if (lines[0]?.trim() === "---") {
    i = 1;
    while (i < lines.length && lines[i].trim() !== "---") {
      fmLines.push(lines[i]);
      i++;
    }
    i++; // 跳过收尾的 ---
  }

  let max = 10;
  let decayPerH = 1;
  const tiers = [];
  for (const fm of fmLines) {
    let m;
    if ((m = fm.match(/^\s*max:\s*(\d+(?:\.\d+)?)/))) max = parseFloat(m[1]);
    else if ((m = fm.match(/^\s*decay_per_h:\s*(\d+(?:\.\d+)?)/)))
      decayPerH = parseFloat(m[1]);
    else if ((m = fm.match(/-\s*\{\s*name:\s*([^,}]+?)\s*,\s*at:\s*(\d+(?:\.\d+)?)\s*\}/)))
      tiers.push({ name: m[1].trim(), at: parseFloat(m[2]) });
  }
  tiers.sort((a, b) => a.at - b.at);

  const sections = {};
  let currentTier = null;
  let body = [];
  const closeSection = () => {
    if (currentTier) sections[currentTier] = body.join("\n").trim();
    body = [];
  };
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("## ")) {
      closeSection();
      currentTier = line.slice(3).trim();
    } else if (currentTier) {
      body.push(line);
    }
  }
  closeSection();

  return { max, decayPerH, tiers, sections };
}

// 当前酒精量对应的档位：取 at <= alcohol 的最高档；
// 0 < alcohol < 第一档触发线时按第一档处理；alcohol <= 0 返回 null。
export function tierFor(doc, alcohol) {
  if (alcohol <= 0) return null;
  let tier = doc.tiers[0] ?? null;
  for (const t of doc.tiers) {
    if (alcohol >= t.at) tier = t;
  }
  return tier;
}
