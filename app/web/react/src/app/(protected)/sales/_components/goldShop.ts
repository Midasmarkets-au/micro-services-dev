'use client';

import { useEffect, useState } from 'react';
import { fetchAction } from '@/lib/api/browser-client';
import type { GoldShopSalesSetting } from '@/types/sales';

export const GOLD_SHOP_CURRENCY_ID = 156;
export const GOLD_SHOP_LINK_LANGUAGE = 'zh-cn';

const NOT_GOLD_SHOP: GoldShopSalesSetting = { isGoldShop: false, products: [], allowedCategoryIds: null };

const cache = new Map<number, Promise<GoldShopSalesSetting>>();

/** 当前销售账户的金店配置，按 salesUid 缓存；请求失败按非金店处理，下次重新请求。 */
export function loadGoldShopSetting(salesUid?: number | null): Promise<GoldShopSalesSetting> {
  if (!salesUid) return Promise.resolve(NOT_GOLD_SHOP);
  const cached = cache.get(salesUid);
  if (cached) return cached;

  const pending = fetchAction<GoldShopSalesSetting>('getSalesGoldShopSetting', salesUid).then((res) => {
    if (res.success && res.data) {
      return {
        isGoldShop: Boolean(res.data.isGoldShop),
        products: Array.isArray(res.data.products) ? res.data.products : [],
        allowedCategoryIds: Array.isArray(res.data.allowedCategoryIds) ? res.data.allowedCategoryIds : null,
      };
    }
    cache.delete(salesUid);
    return NOT_GOLD_SHOP;
  });
  cache.set(salesUid, pending);
  return pending;
}

export function useGoldShopSetting(salesUid?: number | null): GoldShopSalesSetting | null {
  const [loaded, setLoaded] = useState<{ uid?: number | null; value: GoldShopSalesSetting } | null>(null);

  useEffect(() => {
    let alive = true;
    loadGoldShopSetting(salesUid).then((value) => {
      if (alive) setLoaded({ uid: salesUid, value });
    });
    return () => {
      alive = false;
    };
  }, [salesUid]);

  return loaded && loaded.uid === salesUid ? loaded.value : null;
}

function categoryIdOf(category: unknown): number {
  const item = category as { key?: unknown; id?: unknown; cid?: unknown };
  return Number(item.key ?? item.id ?? item.cid);
}

/** 与 CNH visibleCategories 相同：非金店或分类查询失败时不过滤。 */
export function filterGoldShopCategories<T>(categories: T[], setting: GoldShopSalesSetting | null): T[] {
  if (!setting?.isGoldShop || setting.allowedCategoryIds == null) return categories;
  const allow = new Set(setting.allowedCategoryIds);
  return categories.filter((category) => allow.has(categoryIdOf(category)));
}

export function isGoldShopCategoryHidden(categoryId: number, setting: GoldShopSalesSetting | null): boolean {
  if (!setting?.isGoldShop || setting.allowedCategoryIds == null) return false;
  return !setting.allowedCategoryIds.includes(Number(categoryId));
}

export function goldShopContractSize(setting: GoldShopSalesSetting | null, symbol?: string): number | undefined {
  if (!setting?.isGoldShop || !symbol) return undefined;
  const upper = symbol.toUpperCase();
  const product = setting.products.find((item) => item.name?.toUpperCase() === upper);
  return product && product.contractSize > 0 ? product.contractSize : undefined;
}

export function formatGrams(grams: number): string {
  return Number.isInteger(grams) ? String(grams) : grams.toFixed(2);
}
