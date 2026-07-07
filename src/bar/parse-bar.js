// bar.md 解析器
// - `##` 为分组（常备 / 特调 / 茶水单 / 吧台规矩）
// - 形如 `**名字 · X 杯**` 的行是含酒条目，X 为标准杯数（float）
// - 标题含「茶水」的分组里，条目直接记 0 杯
// - 条目后直到下一个条目前的散文，作为该条目的 desc
// - 「吧台规矩」分组不解析为条目，整段作为规则文本注入用

const ENTRY_RE = /^\*\*(.+?)\*\*$/;
const STD_RE = /^(.+?)\s*·\s*(\d+(?:\.\d+)?)\s*杯$/;

export function normalizeName(name) {
  return name.replace(/[「」\s]/g, "");
}

export function parseBarMd(text) {
  const lines = text.split(/\r?\n/);
  let title = "";
  const groups = [];
  const items = [];
  let rulesText = "";

  let currentGroup = null;
  let currentItem = null;
  let inRules = false;
  const rulesLines = [];

  const closeItem = () => {
    if (currentItem) {
      currentItem.desc = currentItem.descLines.join("\n").trim();
      delete currentItem.descLines;
      currentItem = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();

    if (line.startsWith("# ") && !line.startsWith("## ")) {
      title = line.slice(2).trim();
      continue;
    }

    if (line.startsWith("## ")) {
      closeItem();
      const name = line.slice(3).trim();
      inRules = name.includes("规矩");
      currentGroup = inRules ? null : { name, items: [] };
      if (currentGroup) groups.push(currentGroup);
      continue;
    }

    if (inRules) {
      rulesLines.push(line);
      continue;
    }

    if (!currentGroup) continue; // 标题前的引言，不解析

    const entry = line.trim().match(ENTRY_RE);
    if (entry) {
      closeItem();
      const bold = entry[1].trim();
      const isTea = currentGroup.name.includes("茶水");
      let name = bold;
      let std = 0;
      const descLines = [];

      const m = bold.match(STD_RE);
      if (m && !isTea) {
        name = m[1].trim();
        std = parseFloat(m[2]);
      } else if (isTea) {
        // 茶水条目没有杯数标注，直接记 0；「冰美式 · 每日限一杯」这类注记并入 desc
        const parts = bold.split("·").map((s) => s.trim());
        name = parts[0];
        if (parts.length > 1) descLines.push(parts.slice(1).join(" · "));
      }

      currentItem = { name, std, group: currentGroup.name, descLines };
      currentGroup.items.push(currentItem);
      items.push(currentItem);
      continue;
    }

    if (currentItem && line.trim()) {
      currentItem.descLines.push(line.trim());
    }
  }
  closeItem();
  rulesText = rulesLines.join("\n").trim();

  const byName = new Map();
  for (const it of items) byName.set(normalizeName(it.name), it);

  return {
    title,
    groups,
    items,
    rulesText,
    findItem(name) {
      return byName.get(normalizeName(name)) ?? null;
    },
  };
}
