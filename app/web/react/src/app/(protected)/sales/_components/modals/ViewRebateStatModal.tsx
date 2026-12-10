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
    const params: Record<string, unknown> = { uid };
    if (from) params.from = from;
    if (to) params.to = to;
    if (isSales) {
      return execute(() =>
        fetchAction<SalesChildStat>('getSalesChildStat', salesAccount.uid, params),
      );
    }

    // 客户：入金 / 出金 / 转账；代理：入金 / 出金 / 总返佣 / 个人返佣 / 钱包余额
    const res = await execute(() =>
      fetchAction<SalesAccountSummaryStat>('getSalesAccountSummaryStat', salesAccount.uid, uid, { from, to }),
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
  }, [salesAccount, execute, isSales, isAgent]);

  const fetchRebateStat = useCallback(async (uid: number, from?: string, to?: string) => {
    if (!salesAccount) return { success: false as const, data: null };
    const params: Record<string, unknown> = { uid };
    if (from) params.from = from;
    if (to) params.to = to;
    params.format = 'rows';

    type RebateStatRow = {
      symbol?: string;
      currencyId?: number;
      volume?: number;
      profit?: number;
      amounts?: Record<string, number>;
    };

    if (useTradeStat) {
      return execute(() =>
        fetchAction<RebateStatRow[]>('getSalesRebateStatBySymbol', salesAccount.uid, params),
      );
    }
    return execute(() =>
      fetchAction<RebateStatRow[]>('getSalesIbRebateStatBySymbol', salesAccount.uid, params),
    );
  }, [salesAccount, execute, useTradeStat]);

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
    />
  );
}
