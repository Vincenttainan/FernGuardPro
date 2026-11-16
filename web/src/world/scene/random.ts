/** 可重現的亂數（mulberry32）：場景擺設每次載入都一樣，也不違反 render 純函式規則。 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字串 → 32-bit 種子 */
export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 與畫面更新率無關的指數平滑係數 */
export function dampAlpha(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * Math.min(dt, 0.1));
}
