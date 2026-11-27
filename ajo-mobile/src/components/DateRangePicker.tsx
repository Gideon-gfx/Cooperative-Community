/**
 * DateRangePicker — flexible Day / Month / Year form fields for Start date
 * and Collection deadline. Enforces valid month (01-12), valid days per month
 * (including leap years), and prevents past dates.
 */
import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { colors, fonts } from '../theme';
import { s } from './ui';

export interface DateRangePickerProps {
  start: string;          // 'YYYY-MM-DD' or ''
  end: string;            // 'YYYY-MM-DD' or ''
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function splitKey(key: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return { d: '', m: '', y: '' };
  const [y, m, d] = key.split('-');
  return { d, m, y };
}

function buildValidKey(dStr: string, mStr: string, yStr: string): string | null {
  if (!dStr || !mStr || yStr.length !== 4) return null;
  const d = Number(dStr);
  const m = Number(mStr);
  const y = Number(yStr);
  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const maxD = daysInMonth(y, m);
  if (d > maxD) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function formatPretty(key: string) {
  const parts = splitKey(key);
  if (!parts.y) return '';
  return `${Number(parts.d)} ${MONTH_NAMES[Number(parts.m) - 1]} ${parts.y}`;
}

interface SingleDateFieldsProps {
  label: string;
  value: string;
  minKey: string;
  minErrorText: string;
  onChange: (value: string) => void;
}

function SingleDateFields({ label, value, minKey, minErrorText, onChange }: SingleDateFieldsProps) {
  const initial = splitKey(value);
  const [day, setDay] = useState(initial.d);
  const [month, setMonth] = useState(initial.m);
  const [year, setYear] = useState(initial.y);
  const [inputHint, setInputHint] = useState('');

  // Sync if parent resets value externally (e.g. end cleared when start moves past it)
  useEffect(() => {
    if (!value) {
      if (buildValidKey(day, month, year)) {
        setDay('');
        setMonth('');
        setYear('');
      }
      return;
    }
    const currentBuilt = buildValidKey(day, month, year);
    if (value !== currentBuilt) {
      const next = splitKey(value);
      setDay(next.d);
      setMonth(next.m);
      setYear(next.y);
      setInputHint('');
    }
  }, [value]);

  const getMaxDaysForCurrent = (mStr: string, yStr: string) => {
    const mNum = Number(mStr);
    if (!mStr || !Number.isInteger(mNum) || mNum < 1 || mNum > 12) return 31;
    const yNum = yStr.length === 4 ? Number(yStr) : new Date().getFullYear();
    return daysInMonth(yNum, mNum);
  };

  const commit = (nextDay: string, nextMonth: string, nextYear: string) => {
    setDay(nextDay);
    setMonth(nextMonth);
    setYear(nextYear);
    const key = buildValidKey(nextDay, nextMonth, nextYear);
    if (!key || key < minKey) {
      onChange('');
      return;
    }
    onChange(key);
  };

  const cleanDigits = (text: string, maxLen: number) => text.replace(/\D/g, '').slice(0, maxLen);

  const handleDayChange = (raw: string) => {
    const nextDay = cleanDigits(raw, 2);
    if (nextDay === '00') {
      setInputHint('Day must be between 01 and 31.');
      return;
    }
    const maxD = getMaxDaysForCurrent(month, year);
    if (nextDay && Number(nextDay) > maxD) {
      const mNum = Number(month);
      if (mNum >= 1 && mNum <= 12) {
        const yLabel = year.length === 4 ? ` ${year}` : '';
        setInputHint(`${FULL_MONTH_NAMES[mNum - 1]}${yLabel} only has ${maxD} days.`);
      } else {
        setInputHint('Day cannot be greater than 31.');
      }
      return;
    }
    setInputHint('');
    commit(nextDay, month, year);
  };

  const handleMonthChange = (raw: string) => {
    const nextMonth = cleanDigits(raw, 2);
    if (nextMonth === '00') {
      setInputHint('Month must be between 01 and 12.');
      return;
    }
    if (nextMonth && Number(nextMonth) > 12) {
      setInputHint('Month cannot be more than 12.');
      return;
    }
    setInputHint('');
    commit(day, nextMonth, year);
  };

  const handleYearChange = (raw: string) => {
    const nextYear = cleanDigits(raw, 4);
    setInputHint('');
    commit(day, month, nextYear);
  };

  // Compute persistent validation error (e.g. typed 31 then changed month to 02, or past date)
  const dNum = Number(day);
  const mNum = Number(month);
  const yNum = year.length === 4 ? Number(year) : new Date().getFullYear();
  const maxD = mNum >= 1 && mNum <= 12 ? daysInMonth(yNum, mNum) : 31;
  const built = buildValidKey(day, month, year);

  let error = inputHint;
  if (!error) {
    if (month && (mNum < 1 || mNum > 12)) {
      error = 'Month must be between 01 and 12.';
    } else if (day && dNum < 1) {
      error = 'Day must be at least 01.';
    } else if (day && mNum >= 1 && mNum <= 12 && dNum > maxD) {
      const yLabel = year.length === 4 ? ` ${yNum}` : '';
      error = `${FULL_MONTH_NAMES[mNum - 1]}${yLabel} only has ${maxD} days.`;
    } else if (year.length === 4 && (yNum < 2000 || yNum > 2100)) {
      error = 'Enter a valid 4-digit year.';
    } else if (built && built < minKey) {
      error = minErrorText;
    }
  }

  const inputStyle = (hasErr: boolean) => ({
    minHeight: 46,
    borderWidth: 1,
    borderColor: hasErr ? colors.warning : colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: colors.white,
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    textAlign: 'center' as const,
  });

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[s.body, { fontWeight: '700' }]}>{label}</Text>
        {built && !error ? (
          <Text style={{ fontSize: 12, fontFamily: fonts.mono, color: colors.primary }}>{formatPretty(built)}</Text>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontSize: 11, color: colors.muted, fontFamily: fonts.body }}>Day</Text>
          <TextInput
            value={day}
            onChangeText={handleDayChange}
            keyboardType="number-pad"
            maxLength={2}
            placeholder="DD"
            placeholderTextColor={colors.muted}
            accessibilityLabel={`${label} day`}
            style={inputStyle(!!error)}
          />
        </View>

        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontSize: 11, color: colors.muted, fontFamily: fonts.body }}>Month</Text>
          <TextInput
            value={month}
            onChangeText={handleMonthChange}
            keyboardType="number-pad"
            maxLength={2}
            placeholder="MM"
            placeholderTextColor={colors.muted}
            accessibilityLabel={`${label} month`}
            style={inputStyle(!!error)}
          />
        </View>

        <View style={{ flex: 1.4, gap: 3 }}>
          <Text style={{ fontSize: 11, color: colors.muted, fontFamily: fonts.body }}>Year</Text>
          <TextInput
            value={year}
            onChangeText={handleYearChange}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="YYYY"
            placeholderTextColor={colors.muted}
            accessibilityLabel={`${label} year`}
            style={inputStyle(!!error)}
          />
        </View>
      </View>

      {error ? (
        <Text style={{ fontSize: 12, color: colors.warning, fontFamily: fonts.bodyBold }}>{error}</Text>
      ) : null}
    </View>
  );
}

export default function DateRangePicker({ start, end, onStartChange, onEndChange }: DateRangePickerProps) {
  const minToday = todayKey();
  const minEnd = start && start >= minToday ? start : minToday;

  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 14, gap: 14 }}>
      <SingleDateFields
        label="Start date"
        value={start}
        minKey={minToday}
        minErrorText="Start date cannot be before today."
        onChange={(nextStart) => {
          onStartChange(nextStart);
          if (end && nextStart && end < nextStart) onEndChange('');
        }}
      />

      <SingleDateFields
        label="Collection deadline"
        value={end}
        minKey={minEnd}
        minErrorText={start ? 'Deadline cannot be before the start date or today.' : 'Deadline cannot be before today.'}
        onChange={onEndChange}
      />
    </View>
  );
}
