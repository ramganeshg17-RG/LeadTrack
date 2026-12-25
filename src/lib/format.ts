/** Percentage with zero/empty guard — never NaN or Infinity (TC19, TC23). */
export function pct(actual: number, target: number): number {
  if (!Number.isFinite(actual) || !Number.isFinite(target) || target <= 0) return 0;
  return Math.round((actual / target) * 100);
}

export function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function inr(v: unknown): string {
  return '₹' + num(v).toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

/** Normalize an Indian mobile to 10 digits, or null if invalid (TC12). */
export function normalizeMobile(raw: string): string | null {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}
