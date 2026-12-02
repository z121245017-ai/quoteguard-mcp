// Prices retain their original decimal lexemes, including scientific notation.
export function decimal(value) {
  const text = String(value);
  const m = /^(-?)(\d{1,90})(?:\.(\d{1,90}))?(?:[eE]([+-]?\d{1,3}))?$/.exec(text);
  if (!m) throw Error('Invalid decimal');
  const scale = (m[3]?.length || 0) - Number(m[4] || 0);
  if (Math.abs(scale) > 120) throw Error('Decimal exponent outside bounds');
  const n = BigInt(m[1] + m[2] + (m[3] || ''));
  return scale >= 0 ? [n, 10n ** BigInt(scale)] : [n * 10n ** BigInt(-scale), 1n];
}
export function cmp(a, b) {
  const [an, ad] = decimal(a), [bn, bd] = decimal(b);
  const v = an * bd - bn * ad;
  return v === 0n ? 0 : v > 0n ? 1 : -1;
}
export function atom(raw) {
  if (typeof raw !== 'string' || !/^[1-9]\d{0,19}$/.test(raw)) throw Error('INVALID_AMOUNT');
  const value = BigInt(raw);
  if (value > 18446744073709551615n) throw Error('INVALID_AMOUNT');
  return value;
}
export function scale(decimals) {
  if (!/^(0|[1-9]\d?)$/.test(String(decimals)) || Number(decimals) > 38) throw Error('UNSUPPORTED_DECIMALS');
  return 10n ** BigInt(decimals);
}
export function expectedOutput(inAmount, inputPrice, outputPrice, inDecimals, outDecimals) {
  const [a,b] = decimal(inputPrice), [c,d] = decimal(outputPrice);
  if (a <= 0n || c <= 0n) throw Error('MISSING_PRICE');
  return [atom(inAmount) * a * d * scale(outDecimals), b * c * scale(inDecimals)];
}
export function deviation(expected, outAmount) {
  const [n,d] = expected;
  const diff = atom(outAmount) * d - n;
  return [(diff < 0n ? -diff : diff) * 10000n, n];
}
export function rounded([n,d], places = 4) {
  const factor = 10n ** BigInt(places);
  const scaled = (n * factor * 2n + d) / (2n * d);
  const digits = scaled.toString().padStart(places + 1,'0');
  return places ? (digits.slice(0,-places) + '.' + digits.slice(-places)).replace(/\.?0+$/, m => m[0] === '.' ? '' : '').replace(/\.$/, '') : digits;
}
