/**
 * DateRangePicker.web.tsx
 * On web we use the same pure-RN calendar grid — no HTML <input type="date">.
 * This file simply re-exports the native implementation so Metro's platform
 * resolution picks up the same component for all platforms.
 */
export { default } from './DateRangePicker';
export type { DateRangePickerProps } from './DateRangePicker';
