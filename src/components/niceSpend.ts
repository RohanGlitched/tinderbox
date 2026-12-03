/** A round spend (1, 2 or 5 times a power of ten) a little above the spark, so the default visibly ignites. */
export function niceSpend(spark: number) {
  const t = Math.max(spark * 1.5, 1000);
  const e = Math.pow(10, Math.floor(Math.log10(t)));
  const m = t / e;
  return Math.round((m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e);
}

