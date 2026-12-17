export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const chance = (p) => Math.random() < p;
export function pickWeighted(list, weightOf = (x) => x.weight) {
  let total = 0;
  for (const x of list) total += weightOf(x);
  let r = Math.random() * total;
  for (const x of list) {
    r -= weightOf(x);
    if (r <= 0) return x;
  }
  return list[list.length - 1];
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
