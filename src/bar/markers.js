// 隐藏标记解析。模型回复中可能出现：
//   <!--喝:威士忌-->        接过这杯并喝第一口（按酒单查 std）
//   <!--喝-->               当前这杯再喝一口
//   <!--喝:自调名字=1.2-->   不在酒单里的自调，指定标准杯数
// 解析后从展示文本中移除。拒绝就没有标记——入账只认模型自己写的标记。

const MARKER_RE = /<!--\s*喝([^>]*?)\s*-->/g;

export function extractMarkers(text) {
  const markers = [];
  const cleaned = text.replace(MARKER_RE, (_, tail) => {
    tail = tail.trim();
    if (!tail) {
      markers.push({ type: "sip" });
    } else if (tail.startsWith(":") || tail.startsWith("：")) {
      const body = tail.slice(1).trim();
      const eq = body.indexOf("=");
      if (eq >= 0) {
        const std = parseFloat(body.slice(eq + 1));
        markers.push({
          type: "custom",
          name: body.slice(0, eq).trim(),
          std: Number.isFinite(std) ? std : 0,
        });
      } else {
        markers.push({ type: "named", name: body });
      }
    }
    // 无论是否识别成功，标记本身都从展示文本移除
    return "";
  });
  return { text: cleaned.replace(/[ \t]+\n/g, "\n").trim(), markers };
}
