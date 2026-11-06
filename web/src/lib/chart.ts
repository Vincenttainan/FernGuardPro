/** 以 1／2／5 × 10ⁿ 為間距，產生約 5 個整齊刻度（含頭尾留白）。 */
export function niceScale(lo: number, hi: number): [number, number, number[]] {
  if (hi - lo < 1e-6) {
    // 平坦資料：上下各留 1 個單位
    lo -= 1;
    hi += 1;
  }
  const span = hi - lo;
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const min = Math.floor(lo / step) * step - (lo % step === 0 ? step : 0);
  const max = Math.ceil(hi / step) * step + (hi % step === 0 ? step : 0);
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
  return [min, max, ticks];
}
