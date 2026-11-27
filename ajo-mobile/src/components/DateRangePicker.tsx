/**
 * DateRangePicker — unified visual calendar for native + web.
 * Shows a month grid with prev/next navigation. Tap a date to set
 * the start or end of the range. No external date-picker library needed.
 */
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors, fonts } from '../theme';

export interface DateRangePickerProps {
  start: string;          // 'YYYY-MM-DD' or ''
  end: string;            // 'YYYY-MM-DD' or ''
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
}

// ── helpers ──────────────────────────────────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, '0');
const toKey = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const todayKey = () => toKey(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate());
const parseKey = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return { y, m, d };
};
const daysInMonth = (year: number, month: number) =>
  new Date(year, month, 0).getDate();         // month is 1-based here
const firstWeekday = (year: number, month: number) =>
  new Date(year, month - 1, 1).getDay();      // 0 = Sun

const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAY_LABELS  = ['Su','Mo','Tu','We','Th','Fr','Sa'];

const formatPretty = (key: string) => {
  if (!key) return 'Pick a date';
  const { y, m, d } = parseKey(key);
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
};

// ── subcomponents ─────────────────────────────────────────────────────────────
function MonthNav({
  year, month,
  onPrev, onNext,
}: { year: number; month: number; onPrev: () => void; onNext: () => void }) {
  const today = new Date();
  const canPrev =
    year > today.getFullYear() ||
    (year === today.getFullYear() && month > today.getMonth() + 1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
      <Pressable
        onPress={canPrev ? onPrev : undefined}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Previous month"
        style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: canPrev ? colors.primaryLight : 'transparent', alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 18, color: canPrev ? colors.primary : colors.border, fontWeight: '700' }}>‹</Text>
      </Pressable>
      <Text style={{ fontFamily: fonts.display, fontSize: 15, color: colors.text }}>
        {MONTH_NAMES[month - 1]} {year}
      </Text>
      <Pressable
        onPress={onNext}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Next month"
        style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 18, color: colors.primary, fontWeight: '700' }}>›</Text>
      </Pressable>
    </View>
  );
}

function CalendarGrid({
  year, month,
  start, end,
  selecting,
  onSelect,
}: {
  year: number; month: number;
  start: string; end: string;
  selecting: 'start' | 'end';
  onSelect: (key: string) => void;
}) {
  const today    = todayKey();
  const numDays  = daysInMonth(year, month);
  const startCol = firstWeekday(year, month);  // 0-6

  // Build an array of cells: null = blank, number = day
  const cells: (number | null)[] = useMemo(() => {
    const arr: (number | null)[] = Array(startCol).fill(null);
    for (let d = 1; d <= numDays; d++) arr.push(d);
    return arr;
  }, [year, month, startCol, numDays]);

  return (
    <View>
      {/* Day-of-week header */}
      <View style={{ flexDirection: 'row' }}>
        {DAY_LABELS.map((lbl) => (
          <View key={lbl} style={{ flex: 1, alignItems: 'center', paddingBottom: 6 }}>
            <Text style={{ fontSize: 11, color: colors.muted, fontFamily: fonts.mono }}>{lbl}</Text>
          </View>
        ))}
      </View>

      {/* Grid rows */}
      {chunk(cells, 7).map((row, rowIdx) => (
        <View key={rowIdx} style={{ flexDirection: 'row' }}>
          {row.map((day, colIdx) => {
            if (!day) return <View key={colIdx} style={{ flex: 1 }} />;
            const key      = toKey(year, month, day);
            const isPast   = key < today;
            const isToday  = key === today;
            const isStart  = key === start;
            const isEnd    = key === end;
            const inRange  = start && end && key > start && key < end;
            const isActive = isStart || isEnd;
            const disabled = isPast && !isToday;

            return (
              <Pressable
                key={colIdx}
                accessibilityRole="button"
                accessibilityLabel={`${day} ${MONTH_NAMES[month - 1]}`}
                disabled={!!disabled}
                onPress={() => !disabled && onSelect(key)}
                style={({ pressed }) => ({
                  flex: 1,
                  height: 36,
                  margin: 1,
                  borderRadius: 10,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isActive
                    ? colors.primary
                    : inRange
                    ? colors.primaryLight
                    : isToday
                    ? colors.accentLight
                    : pressed
                    ? colors.border
                    : 'transparent',
                  borderWidth: isToday && !isActive ? 1 : 0,
                  borderColor: colors.accent,
                  opacity: disabled ? 0.3 : 1,
                })}
              >
                <Text style={{
                  fontSize: 13,
                  fontFamily: isActive ? fonts.bodyBold : fonts.body,
                  color: isActive ? colors.white : inRange ? colors.primary : isToday ? colors.clay : disabled ? colors.muted : colors.text,
                }}>
                  {day}
                </Text>
                {/* dot markers */}
                {(isStart || isEnd) && (
                  <View style={{ position: 'absolute', bottom: 2, width: 4, height: 4, borderRadius: 2, backgroundColor: colors.gold }} />
                )}
              </Pressable>
            );
          })}
          {/* fill remainder */}
          {row.length < 7 && Array(7 - row.length).fill(null).map((_, i) => (
            <View key={`fill-${i}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

// split array into rows of n
function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// ── DateSummaryRow ─────────────────────────────────────────────────────────────
function DateSummaryRow({ start, end, selecting, onSwitch }: {
  start: string; end: string; selecting: 'start' | 'end'; onSwitch: (s: 'start' | 'end') => void;
}) {
  const pill = (kind: 'start' | 'end', label: string, value: string) => {
    const active = selecting === kind;
    return (
      <Pressable
        onPress={() => onSwitch(kind)}
        accessibilityRole="button"
        style={{ flex: 1, borderRadius: 12, borderWidth: 1.5, borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primaryLight : colors.white, padding: 10, gap: 2 }}
      >
        <Text style={{ fontSize: 11, fontFamily: fonts.mono, color: active ? colors.primary : colors.muted, letterSpacing: 1 }}>{label}</Text>
        <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: value ? colors.text : colors.muted }}>
          {formatPretty(value)}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
      {pill('start', '📅 START', start)}
      <View style={{ width: 20, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.muted, fontSize: 16 }}>→</Text>
      </View>
      {pill('end', '🏁 DEADLINE', end)}
    </View>
  );
}

// ── Main export ───────────────────────────────────────────────────────────────
export default function DateRangePicker({ start, end, onStartChange, onEndChange }: DateRangePickerProps) {
  const now     = new Date();
  const [year,  setYear]  = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);   // 1-based
  const [selecting, setSelecting] = useState<'start' | 'end'>('start');

  const prevMonth = () => {
    if (month === 1) { setMonth(12); setYear((y) => y - 1); }
    else setMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (month === 12) { setMonth(1); setYear((y) => y + 1); }
    else setMonth((m) => m + 1);
  };

  const handleSelect = (key: string) => {
    if (selecting === 'start') {
      onStartChange(key);
      if (end && end < key) onEndChange('');
      setSelecting('end');   // auto-advance to end after picking start
    } else {
      if (key < (start || todayKey())) {
        // Selecting an end that is before start → reset start instead
        onStartChange(key);
        onEndChange('');
        setSelecting('end');
      } else {
        onEndChange(key);
        setSelecting('start'); // done — reset focus to start for re-pick
      }
    }
  };

  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, padding: 14, gap: 4 }}>
      <DateSummaryRow
        start={start}
        end={end}
        selecting={selecting}
        onSwitch={setSelecting}
      />

      <MonthNav year={year} month={month} onPrev={prevMonth} onNext={nextMonth} />

      <CalendarGrid
        year={year}
        month={month}
        start={start}
        end={end}
        selecting={selecting}
        onSelect={handleSelect}
      />

      {/* Hint text */}
      <Text style={{ textAlign: 'center', marginTop: 8, fontSize: 12, color: colors.muted, fontFamily: fonts.body }}>
        {selecting === 'start' ? 'Tap to set the first round date' : 'Tap to set the collection deadline'}
      </Text>
    </View>
  );
}
