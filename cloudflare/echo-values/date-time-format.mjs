// Cache formatter configuration only, never timestamps or formatted values.
// Bound per isolate so valid but varied time zones cannot grow the cache forever.
const capacity = 32;
const formatters = new Map();
export function dateTimeFormatter(locale, options) {
  const key = JSON.stringify([locale, options]);
  if (formatters.has(key)) {
    const formatter = formatters.get(key);
    formatters.delete(key);
    formatters.set(key, formatter);
    return formatter;
  }
  // Invalid options/time zones retain Intl's existing exception behavior.
  const formatter = new Intl.DateTimeFormat(locale, options);
  if (formatters.size >= capacity) formatters.delete(formatters.keys().next().value);
  formatters.set(key, formatter);
  return formatter;
}
