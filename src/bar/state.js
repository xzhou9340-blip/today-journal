// 状态机与入账算法
// state = { alcohol: float, current_cup: {name, std, sips, left, opened_at, last_sip_at} | null,
//           updated_at, blackout_at }

export const CUP_EXPIRY_MS = 70 * 60 * 1000; // 70 分钟未喝，这杯算过期

export function createState() {
  return { alcohol: 0, current_cup: null, updated_at: null, blackout_at: null };
}

// 每次请求前调用：按真实时间醒酒
export function tick(state, config, now = Date.now()) {
  if (state.updated_at != null && now > state.updated_at) {
    const hours = (now - state.updated_at) / 3600000;
    state.alcohol -= config.decayPerH * hours;
  }
  state.alcohol = clamp(state.alcohol, 0, config.max);
  state.updated_at = now;
  syncBlackout(state, config, now);
  return state;
}

// 喝一口。茶水（std <= 0）不入账。
export function drink(state, config, name, std, now = Date.now()) {
  if (!(std > 0)) return state;

  const cup = state.current_cup;
  const lastSip = cup ? (cup.last_sip_at ?? cup.opened_at) : 0;
  const expired = cup && now - lastSip > CUP_EXPIRY_MS;

  if (!cup || expired || cup.name !== name) {
    const sips = std >= 0.7 ? 4 : 2;
    state.current_cup = { name, std, sips, left: sips, opened_at: now, last_sip_at: now };
  }

  const cur = state.current_cup;
  state.alcohol = clamp(state.alcohol + cur.std / cur.sips, 0, config.max);
  cur.left -= 1;
  cur.last_sip_at = now;
  if (cur.left <= 0) state.current_cup = null;

  state.updated_at = now;
  syncBlackout(state, config, now);
  return state;
}

// 断片线（二期彩蛋用）：达到最高档触发线时记 blackout_at，退回线下则清空
function syncBlackout(state, config, now) {
  const line = config.blackoutAt ?? config.max;
  if (state.alcohol >= line) {
    if (state.blackout_at == null) state.blackout_at = now;
  } else {
    state.blackout_at = null;
  }
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
