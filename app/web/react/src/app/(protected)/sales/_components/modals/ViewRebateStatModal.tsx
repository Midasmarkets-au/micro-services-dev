'use client';

import { useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { useServerAction } from '@/hooks/useServerAction';
import { useSalesStore } from '@/stores/salesStore';
import { fetchAction } from '@/lib/api/browser-client';
import type { SalesClientAccount, SalesChildStat, SalesAccountSummaryStat } from '@/types/sales';
import { AccountRoleTypes } from '@/types/accounts';
import {
  ViewRebateStatModal as SharedViewRebateStatModal,
  type RebateChildStat,
  type RebateStatFormat,
} from '@/components/rebate/ViewRebateStatModal';
import { GOLD_SHOP_CURRENCY_ID, goldShopContractSize, useGoldShopSetting } from '../goldShop';
import { buildBeijingTimeCriteria, mergeSymbolRows } from '@/lib/trading/beijingTradeTime';

type RebateStatRow = {
  symbol?: string;
  currencyId?: number;
  volume?: number;
  profit?: number;
  amounts?: Record<string, number>;
};

interface ViewRebateStatModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: SalesClientAccount | null;
}

const GOLD_SHOP_CURRENCY_FILTER = [GOLD_SHOP_CURRENCY_ID];

export function ViewRebateStatModal({ open, onOpenChange, account }: ViewRebateStatModalProps) {
  const t = useTranslations('sales');
  const { execute } = useServerAction({ showErrorToast: true });
  const salesAccount = useSalesStore((s) => s.salesAccount);
  const goldShop = useGoldShopSetting(salesAccount?.uid);
  const isGoldShop = Boolean(goldShop?.isGoldShop);

  const isSales = account?.role === AccountRoleTypes.Sales;
  const isAgent = account?.role === AccountRoleTypes.IB;
  const isClient = !isSales && !isAgent;
  // 代理走返佣 symbol-grouped，金额列是返佣金额；
  // 客户与 Sales 行一样走交易 symbol-grouped，金额列是利润（该接口 profit 已按 ×100 返回，返佣接口的 profit 是原值）。
  const useTradeStat = isSales || isClient;
  const rebateStatFormat: RebateStatFormat = useTradeStat ? 'sales' : 'ib';

  const fetchChildStat = useCallback(async (uid: number, from?: string, to?: string) => {
    if (!salesAccount) return { success: false as const, data: null };
    // 金店销售：from/to 是北京日历日（YYYY-MM-DD），汇总走 utc 列；否则直接用已换算好的值。
    const time = isGoldShop ? buildBeijingTimeCriteria(from, to, 'utc') : { from, to };
    const params: Record<string, unknown> = { uid };
    if (time.from) params.from = time.from;
    if (time.to) params.to = time.to;
    if (isSales) {
      return execute(() =>
        fetchAction<SalesChildStat>('getSalesChildStat', salesAccount.uid, params),
      );
    }

    // 客户：入金 / 出金 / 转账；代理：入金 / 出金 / 总返佣 / 个人返佣 / 钱包余额
    const res = await execute(() =>
      fetchAction<SalesAccountSummaryStat>('getSalesAccountSummaryStat', salesAccount.uid, uid, { from: time.from, to: time.to }),
    );
    if (!res.success || !res.data) return { success: false as const, data: null };
    const s = res.data;
    const data: RebateChildStat = isAgent
      ? {
          depositAmounts: s.depositAmounts,
          withdrawalAmounts: s.withdrawalAmounts,
          rebateAmounts: s.rebateAmounts,
          receivedRebateAmounts: s.receivedRebateAmounts,
          walletBalances: s.walletBalances,
        }
      : {
          depositAmounts: s.depositAmounts,
          withdrawalAmounts: s.withdrawalAmounts,
          walletTransferInAmounts: s.walletTransferInAmounts,
          accountTransferInAmounts: s.accountTransferInAmounts,
          accountTransferOutAmounts: s.accountTransferOutAmounts,
        };
    return { success: true as const, data };
  }, [salesAccount, execute, isSales, isAgent, isGoldShop]);

  const fetchRebateStat = useCallback(async (uid: number, from?: string, to?: string) => {
    if (!salesAccount) return { success: false as const, data: null };

    // 销售 / 客户：按品种交易统计（volume + profit），走 mt5 列。
    if (useTradeStat) {
      const time = isGoldShop ? buildBeijingTimeCriteria(from, to, 'mt5') : { from, to };
      const params: Record<string, unknown> = { uid, format: 'rows' };
      if (time.from) params.from = time.from;
      if (time.to) params.to = time.to;
      return execute(() =>
        fetchAction<RebateStatRow[]>('getSalesRebateStatBySymbol', salesAccount.uid, params),
      );
    }

    // IB：按品种返佣统计。金额列是 utc、交易量/盈亏是 mt5；金店销售按北京日分别查两次再合并（对齐 CNH）。
    if (isGoldShop) {
      const amountTime = buildBeijingTimeCriteria(from, to, 'utc');
      const tradeTime = buildBeijingTimeCriteria(from, to, 'mt5');
      const splitSymbols = Boolean(amountTime.from || amountTime.to);
      const amountParams: Record<string, unknown> = { uid, format: 'rows' };
      if (amountTime.from) amountParams.from = amountTime.from;
      if (amountTime.to) amountParams.to = amountTime.to;
      const tradeParams: Record<string, unknown> = { uid, format: 'rows' };
      if (tradeTime.from) tradeParams.from = tradeTime.from;
      if (tradeTime.to) tradeParams.to = tradeTime.to;

      const amountRes = await execute(() =>
        fetchAction<RebateStatRow[]>('getSalesIbRebateStatBySymbol', salesAccount.uid, amountParams),
      );
      if (!splitSymbols || !amountRes.success) return amountRes;
      const tradeRes = await execute(() =>
        fetchAction<RebateStatRow[]>('getSalesIbRebateStatBySymbol', salesAccount.uid, tradeParams),
      );
      if (!tradeRes.success) return tradeRes;
      return {
        success: true as const,
        data: mergeSymbolRows(amountRes.data, tradeRes.data) as RebateStatRow[],
      };
    }

    const params: Record<string, unknown> = { uid, format: 'rows' };
    if (from) params.from = from;
    if (to) params.to = to;
    return execute(() =>
      fetchAction<RebateStatRow[]>('getSalesIbRebateStatBySymbol', salesAccount.uid, params),
    );
  }, [salesAccount, execute, useTradeStat, isGoldShop]);

  const contractSizeOf = useCallback(
    (symbol: string) => goldShopContractSize(goldShop, symbol),
    [goldShop],
  );

  const categoryLabels = useMemo(() => (isAgent
    ? {
        rebate: t('menu.totalRebate'),
        receivedRebate: t('menu.receivedRebate'),
        walletBalance: t('menu.walletBalance'),
      }
    : undefined), [isAgent, t]);

  const volumeUnits = useMemo(
    () => ({ gram: t('trade.grams'), lot: t('trade.lotUnit') }),
    [t],
  );

  // 金店配置加载完成前不打开，避免先按非金店口径请求一次
  if (open && account && goldShop === null) return null;

  return (
    <SharedViewRebateStatModal
      open={open}
      onOpenChange={onOpenChange}
      account={account}
      translationNamespace="sales"
      fetchChildStat={fetchChildStat}
      fetchRebateStat={fetchRebateStat}
      rebateStatFormat={rebateStatFormat}
      truncateTotalsToTwoDecimals
      currencyFilter={isGoldShop ? GOLD_SHOP_CURRENCY_FILTER : undefined}
      contractSizeOf={isGoldShop ? contractSizeOf : undefined}
      volumeUnits={isGoldShop ? volumeUnits : undefined}
      amountColumnTitle={isClient ? t('fields.profit') : isAgent ? t('dashboard.rebateAmount') : undefined}
      categoryLabels={categoryLabels}
      splitDatePicker
      rawDateForFetch={isGoldShop}
      defaultCurrentMonth
    />
  );
}
