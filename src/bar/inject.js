import { tierFor } from "./parse-alcohol.js";

// 每轮上下文注入。仅当 alcohol > 0 时返回文本，否则返回 null（不注入任何吧台内容）。
export function buildStateInjection(state, alcoholDoc) {
  if (!(state.alcohol > 0)) return null;

  const tier = tierFor(alcoholDoc, state.alcohol);
  const guide = tier ? (alcoholDoc.sections[tier.name] ?? "") : "";

  let text =
    `【此刻】\n克 体内约 ${state.alcohol.toFixed(1)} 杯（${tier?.name ?? ""}）：${guide}`;
  const cup = state.current_cup;
  if (cup) {
    text += `\n手里这杯：${cup.name}，还剩 ${cup.left}/${cup.sips} 口。`;
  }
  return text;
}

// bar_mode 时注入的静态部分：吧台规矩 + 酒单（可缓存，跟人格 prompt 放一起）
export function buildBarSystemText(bar) {
  const menuLines = [];
  menuLines.push(`# ${bar.title || "吧台"}（酒单）`);
  for (const group of bar.groups) {
    menuLines.push(`\n## ${group.name}`);
    for (const item of group.items) {
      const std = item.std > 0 ? ` · ${item.std} 杯` : "";
      menuLines.push(`- ${item.name}${std}${item.desc ? `：${item.desc.replace(/\n/g, " ")}` : ""}`);
    }
  }
  return (
    `【吧台规矩】\n${bar.rulesText}\n\n${menuLines.join("\n")}\n\n` +
    `【隐藏标记约定】\n` +
    `你（克）对递来的每一杯有拒绝权。若决定喝，在回复中写入隐藏标记（会从展示文本中移除，用户看不到）：\n` +
    `接过新的一杯并喝第一口：<!--喝:酒名-->（按酒单名字）；当前这杯再喝一口：<!--喝-->；\n` +
    `酒单外的自调：<!--喝:名字=标准杯数-->。拒绝就不写任何标记——写了才入账。茶水不入账，不用写标记。`
  );
}
