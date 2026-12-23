import React from 'react';
import { Calendar } from 'lucide-react';
import { DateRangePreset } from '../utils/istDate';

interface DateRangeBarProps {
  preset: DateRangePreset;
  monthStr: string;
  customFrom: string;
  customTo: string;
  maxDate: string;
  loading?: boolean;
  label?: string;
  onChange: (next: {
    preset: DateRangePreset;
    monthStr?: string;
    customFrom?: string;
    customTo?: string;
  }) => void;
}

const PRESETS: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '3_days', label: '3 Days' },
  { id: '7_days', label: '7 Days' },
  { id: 'month', label: 'Month' },
  { id: 'custom', label: 'Custom' },
];

export const DateRangeBar: React.FC<DateRangeBarProps> = ({
  preset,
  monthStr,
  customFrom,
  customTo,
  maxDate,
  loading = false,
  label,
  onChange,
}) => {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-1">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={loading}
            onClick={() => onChange({ preset: p.id })}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              preset === p.id
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:bg-white hover:text-zinc-900'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {preset === 'month' && (
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 min-h-[34px]">
          <Calendar className="w-3.5 h-3.5 text-zinc-500" />
          <input
            type="month"
            value={monthStr}
            max={maxDate.slice(0, 7)}
            onChange={(e) => {
              if (e.target.value) {
                onChange({ preset: 'month', monthStr: e.target.value });
              }
            }}
            className="text-xs font-mono-num text-zinc-800 outline-none bg-transparent"
          />
        </div>
      )}

      {preset === 'custom' && (
        <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs">
          <input
            type="date"
            value={customFrom}
            max={customTo || maxDate}
            onChange={(e) => {
              if (e.target.value) {
                onChange({
                  preset: 'custom',
                  customFrom: e.target.value,
                  customTo: customTo < e.target.value ? e.target.value : customTo,
                });
              }
            }}
            className="font-mono-num text-zinc-800 outline-none bg-transparent"
          />
          <span className="text-zinc-400">to</span>
          <input
            type="date"
            value={customTo}
            min={customFrom}
            max={maxDate}
            onChange={(e) => {
              if (e.target.value) {
                onChange({
                  preset: 'custom',
                  customFrom: customFrom > e.target.value ? e.target.value : customFrom,
                  customTo: e.target.value,
                });
              }
            }}
            className="font-mono-num text-zinc-800 outline-none bg-transparent"
          />
        </div>
      )}

      {label && (
        <span className="text-[11px] font-mono-num text-zinc-500">{label}</span>
      )}
    </div>
  );
};
