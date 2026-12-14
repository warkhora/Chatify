/**
 * Chatify's UI is English, so dates use English month and weekday names, while the clock
 * follows the system preference (12-hour or 24-hour).
 */
export const UI_LOCALE = "en";

const systemHourCycle = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hourCycle;

/** A DateTimeFormat in the UI language that keeps the system's 12/24-hour clock. */
export function dateFormat(options: Intl.DateTimeFormatOptions) {
  const hasTime = options.hour !== undefined || options.timeStyle !== undefined;
  return new Intl.DateTimeFormat(UI_LOCALE, hasTime && systemHourCycle ? { ...options, hourCycle: systemHourCycle } : options);
}

const medium = dateFormat({ dateStyle: "medium", timeStyle: "short" });
const long = dateFormat({ dateStyle: "long" });
const full = dateFormat({ dateStyle: "full", timeStyle: "short" });

export const formatDateTime = (d: Date) => medium.format(d);
export const formatLongDate = (d: Date) => long.format(d);
export const formatFull = (d: Date) => full.format(d);
export const formatNumber = (n: number) => n.toLocaleString(UI_LOCALE);
