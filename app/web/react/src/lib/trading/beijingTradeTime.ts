// 金店销售（北京时区）查询时间换算。逻辑移植自 CNH-Trading-Web/src/lib/trading/trade-time.ts，
// 自包含、不依赖 siteConfig：北京固定 UTC+8（无夏令时）；MT5 服务器时差按洛杉矶夏令时 +3，否则 +2。

function parseDay(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(value);
}

/** 给定日历日在洛杉矶时区是否处于美国夏令时（与旧门户、CRM ConfigService 同规则）。 */
export function isDateInDST_US(date?: Date | string | number | null): boolean {
  const d = date == null || date === '' ? new Date() : typeof date === 'string' ? parseDay(date) : new Date(date);
  if (Number.isNaN(d.getTime())) return false;
  const zone =
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      timeZoneName: 'short',
    })
      .formatToParts(d)
      .find((part) => part.type === 'timeZoneName')?.value ?? '';
  return zone === 'PDT' || /GMT-0?7/.test(zone) || zone.endsWith('-7');
}

const HOUR_MS = 3_600_000;
const BEIJING_OFFSET_MS = 8 * HOUR_MS;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * CRM 筛选时比较的时间列是哪种时间：
 * - 'utc'：CRM 自己记录的时间（_Matter.StatedOn/PostedOn、_Account.CreatedOn，DateTime.UtcNow 写入）。
 *   入金、出金、返佣、账户流水、客户列表、钱包记录等都是这种。
 * - 'mt5'：CRM 直接读 MT5 库的时间列（mt5_deals.TimeMsc、mt5_positions.TimeCreateMsc），存的是 MT5 服务器
 *   本地时间却标成 UTC，比真实 UTC 快 2 小时（美国夏令时期间 3 小时）。交易记录、交易量是这种。
 */
export type TimeBasis = 'utc' | 'mt5';

function mt5ServerOffsetMs(utcMs: number): number {
  return (isDateInDST_US(utcMs) ? 3 : 2) * HOUR_MS;
}

/**
 * 北京时间某天 00:00:00.000 对应的真实 UTC 毫秒（北京时间固定 UTC+8，没有夏令时）。
 * 格式不对或日期不存在（如 2026-02-31）返回 null。
 */
function beijingDayStartMs(day: string): number | null {
  const match = DAY_RE.exec(day.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const local = Date.UTC(y, m, d);
  const check = new Date(local);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m || check.getUTCDate() !== d) return null;
  return local - BEIJING_OFFSET_MS;
}

/** 真实 UTC 毫秒 → 按时间列的类型转成要发给后端的 ISO（mt5 列加上服务器时差）。 */
function toBasisIso(utcMs: number, basis: TimeBasis): string {
  return new Date(basis === 'mt5' ? utcMs + mt5ServerOffsetMs(utcMs) : utcMs).toISOString();
}

/**
 * 列表筛选日期（YYYY-MM-DD，北京时间的日历日）→ 后端查询用的起止时间。
 * - 'utc' 列：选 2026-11-27 → from 2026-11-26T16:00:00.000Z，to 2026-11-27T15:59:59.999Z。
 * - 'mt5' 列：再加 MT5 服务器时差（现在 +2 小时），to 用次日 00:00（CRM 用 `<`）→ from 2026-11-26T18:00:00.000Z，to 2026-11-27T18:00:00.000Z。
 * toExclusive = 结束日次日 00:00:00.000（给用 `<` 比较的字段）。
 * 已带时间（含 'T'）的值原样传递；格式不对或日期不存在的值不传。
 */
export function buildBeijingTimeCriteria(
  from?: string | null,
  to?: string | null,
  basis: TimeBasis = 'utc',
): { from?: string; to?: string; toExclusive?: string; period?: string } {
  const result: { from?: string; to?: string; toExclusive?: string; period?: string } = {};
  const fromDay = from && !from.includes('T') ? from : null;
  const toDay = to && !to.includes('T') ? to : null;

  if (from?.includes('T')) result.from = from;
  else if (fromDay) {
    const start = beijingDayStartMs(fromDay);
    if (start !== null) result.from = toBasisIso(start, basis);
  }

  if (to?.includes('T')) result.to = to;
  else if (toDay) {
    const start = beijingDayStartMs(toDay);
    if (start !== null) {
      const nextStart = start + 24 * HOUR_MS;
      // MT5 列在 CRM 里用 `TimeMsc < To` 比较（毫秒精度），传 23:59:59.999 会漏掉正好 .999 的成交，所以直接传次日 00:00。
      result.to = basis === 'mt5' ? toBasisIso(nextStart, basis) : toBasisIso(nextStart - 1, basis);
      result.toExclusive = toBasisIso(nextStart, basis);
    }
  }

  if (fromDay && toDay) result.period = `${fromDay},${toDay}`;
  return result;
}

type SymbolRow = Record<string, unknown> & { symbol?: unknown; currencyId?: unknown };

/**
 * 合并两次按品种统计（format=rows，每行 symbol + currencyId）：
 * 返佣金额 amounts 取 UTC 那次（amountRows），交易量 volume、盈亏 profit 取 MT5 时间那次（tradeRows）。
 * 只在一边出现的品种也保留，另一边的字段按 0 / 空处理。不是数组（意外格式）时原样返回 amountRows。
 */
export function mergeSymbolRows(amountRows: unknown, tradeRows: unknown): unknown {
  if (!Array.isArray(amountRows) || !Array.isArray(tradeRows)) return amountRows;
  const keyOf = (row: SymbolRow) => `${String(row.symbol ?? '')}|${String(row.currencyId ?? '')}`;
  const merged = new Map<string, SymbolRow>();
  for (const item of amountRows) {
    if (!item || typeof item !== 'object') continue;
    const row = item as SymbolRow;
    // UTC 那次里没有返佣金额的行只带了错误时间窗的交易量，不要，交易量只认 MT5 那次。
    const amounts = row.amounts && typeof row.amounts === 'object' ? Object.values(row.amounts as Record<string, unknown>) : [];
    const hasAmount = amounts.some((value) => (typeof value === 'number' ? value !== 0 : Array.isArray(value) && value.length > 0));
    if (!hasAmount) continue;
    merged.set(keyOf(row), { ...row, volume: 0, profit: 0 });
  }
  for (const item of tradeRows) {
    if (!item || typeof item !== 'object') continue;
    const row = item as SymbolRow;
    const key = keyOf(row);
    const existing = merged.get(key);
    // MT5 那次里只因返佣（时间窗不对）才出现、没有交易量/盈亏的行不要，否则会多出 0 手 0 金额的空行。
    if (!existing && !Number(row.volume ?? 0) && !Number(row.profit ?? 0)) continue;
    const base = existing ?? { symbol: row.symbol, currencyId: row.currencyId, amounts: {} };
    merged.set(key, { ...base, volume: row.volume ?? 0, profit: row.profit ?? 0 });
  }
  return [...merged.values()];
}
