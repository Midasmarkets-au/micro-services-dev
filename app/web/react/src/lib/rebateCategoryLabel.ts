/** 返佣产品分类中文名，与 CNH-Trading-Web lib/ib/link-catalog.ts 的 CATEGORY_ZH 保持一致。 */
const CATEGORY_ZH: Record<string, string> = {
  A50: 'A50',
  BTC: '比特币',
  Commodities: '现货指数',
  Crypto: '加密货币',
  'D Forex': '直盘',
  ETH: '以太坊',
  Energy: '能源期货',
  Forex: '交叉盘',
  Fu_Energy: '能源期货',
  GAUCNH: '黄金人民币',
  GAGCNH: '白银人民币',
  Gold: '黄金',
  HKG50: '恒生指数',
  Index: '现货指数',
  JPN225: '日经JPN225',
  'Natural Gas': '天然气',
  OIL: '原油/布伦特原油',
  'Precious Metal': '贵金属',
  Shares: '股票',
  'Silver 1000OZ': '白银人民币',
  'Silver 5000OZ': '白银人民币',
  US100: '纳斯达克US100',
  US30: '道琼斯US30',
  US500: '标普US500',
};

/** 简体中文且有映射时返回 CNH 中文名，否则返回 undefined，由调用方回退到原有显示。 */
export function rebateCategoryZh(raw: string, locale: string): string | undefined {
  if (locale !== 'zh') return undefined;
  return CATEGORY_ZH[raw] ?? CATEGORY_ZH[raw.replace(/\./g, '_')];
}

/** 简体中文按 CNH 映射翻译，其它语言或没有映射的分类保留后端原名。 */
export function rebateCategoryLabel(raw: string, locale: string): string {
  return rebateCategoryZh(raw, locale) ?? raw;
}
