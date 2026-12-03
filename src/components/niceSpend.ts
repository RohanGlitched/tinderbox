/** The spend that sets the spark off, rounded up to two significant figures (at least $1,000), so the default visibly ignites. */
export function niceSpend(spark: number) {
  const t = Math.max(spark, 1000);
  const e = Math.pow(10, Math.floor(Math.log10(t)) - 1);
  return Math.ceil(t / e) * e;
}
