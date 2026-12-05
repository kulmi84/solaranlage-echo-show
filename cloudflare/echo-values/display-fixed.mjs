export function fixed(value, digits = 2, grouping = false) {
  const bytes = new DataView(new ArrayBuffer(8));
  bytes.setFloat64(0, value);
  const bits = bytes.getBigUint64(0), exponent = Number((bits >> 52n) & 2047n);
  let n = (bits & ((1n << 52n) - 1n)) | (exponent ? 1n << 52n : 0n);
  const shift = (exponent || 1) - 1023 - 52;
  n *= 10n ** BigInt(digits);
  if (shift >= 0) n <<= BigInt(shift);
  else {
    const d = 1n << BigInt(-shift), q = n / d, r = n % d;
    n = q + (r * 2n > d || (r * 2n === d && q % 2n) ? 1n : 0n);
  }
  let s = n.toString().padStart(digits + 1, '0');
  let whole = digits ? s.slice(0, -digits) : s;
  if (grouping) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return ((bits >> 63n) ? '-' : '') + whole + (digits ? ',' + s.slice(-digits) : '');
}
