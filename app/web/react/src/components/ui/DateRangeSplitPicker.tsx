'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { DatePicker, type DateRange } from './radix/DatePicker';

type DatePickerSize = 'sm' | 'md';

export interface DateRangeSplitPickerProps {
  value?: DateRange;
  onChange?: (range: DateRange | undefined) => void;
  size?: DatePickerSize;
  className?: string;
  startPlaceholder?: string;
  endPlaceholder?: string;
}

/** 开始时间、结束时间两个独立选择框，值仍是 DateRange，可直接替换 mode="range" 的 DatePicker。 */
export function DateRangeSplitPicker({
  value,
  onChange,
  size = 'sm',
  className,
  startPlaceholder,
  endPlaceholder,
}: DateRangeSplitPickerProps) {
  const t = useTranslations('sales');

  const emit = (from: Date | undefined, to: Date | undefined) => {
    if (!from && !to) {
      onChange?.(undefined);
      return;
    }
    if (from && to && from > to) {
      onChange?.({ from: to, to: from });
      return;
    }
    onChange?.({ from, to });
  };

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <DatePicker
        size={size}
        value={value?.from}
        onChange={(date) => emit(date, value?.to)}
        placeholder={startPlaceholder ?? t('fields.startDate')}
      />
      <span className="text-text-secondary">-</span>
      <DatePicker
        size={size}
        value={value?.to}
        onChange={(date) => emit(value?.from, date)}
        placeholder={endPlaceholder ?? t('fields.endDate')}
      />
    </div>
  );
}
