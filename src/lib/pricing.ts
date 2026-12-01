// Package pricing (client-safe): per-person, double / triple sharing, and child price by age.
import { round2 } from "./format";

/** A child up to `upToAge` years pays `percent` % of the per-person price. Rules are checked in age order. */
export type ChildRule = { upToAge: number; percent: number };
export const DEFAULT_CHILD_RULES: ChildRule[] = [
  { upToAge: 4, percent: 0 },
  { upToAge: 11, percent: 60 },
  { upToAge: 17, percent: 100 },
];

export function childPercentFor(age: number, rules: ChildRule[] = DEFAULT_CHILD_RULES) {
  const sorted = [...rules].sort((a, b) => a.upToAge - b.upToAge);
  const r = sorted.find((x) => age <= x.upToAge);
  return r ? r.percent : 100;
}
export function describeChildRules(rules: ChildRule[] = DEFAULT_CHILD_RULES) {
  const sorted = [...rules].sort((a, b) => a.upToAge - b.upToAge);
  let from = 0;
  return sorted
    .map((r) => {
      const s = `${from === 0 ? "Up to" : `${from}–`}${from === 0 ? ` ${r.upToAge}` : r.upToAge} yrs: ${r.percent === 0 ? "free" : `${r.percent}%`}`;
      from = r.upToAge + 1;
      return s;
    })
    .join(" · ");
}

export type ChildDetail = { age: number; percent: number };
export type PriceInput = {
  adults?: number;
  children?: number;
  pricePerAdult?: number; // per person (base)
  priceDouble?: number; // per person on double sharing
  priceTriple?: number; // per person on triple sharing
  adultsDouble?: number;
  adultsTriple?: number;
  childDetails?: ChildDetail[];
  pricePerChild?: number; // older itineraries: flat child price
};
export type PriceLine = { key: string; label: string; qty: number; rate: number; amount: number; note?: string };

/** The per-person price that child percentages are applied to. */
export function childBaseRate(p: PriceInput) {
  return p.pricePerAdult || p.priceDouble || p.priceTriple || 0;
}

/** Splits the adults into double / triple sharing / per-person, and prices each child by age. */
export function priceLines(p: PriceInput): PriceLine[] {
  const adults = Math.max(0, p.adults ?? 0);
  const dbl = Math.min(Math.max(0, p.adultsDouble ?? 0), adults);
  const tpl = Math.min(Math.max(0, p.adultsTriple ?? 0), adults - dbl);
  const rest = adults - dbl - tpl;
  const out: PriceLine[] = [];
  if (dbl) out.push({ key: "double", label: "Adult — double sharing", qty: dbl, rate: p.priceDouble ?? 0, amount: round2(dbl * (p.priceDouble ?? 0)) });
  if (tpl) out.push({ key: "triple", label: "Adult — triple sharing", qty: tpl, rate: p.priceTriple ?? 0, amount: round2(tpl * (p.priceTriple ?? 0)) });
  if (rest) out.push({ key: "adult", label: dbl || tpl ? "Adult — per person" : "Adult", qty: rest, rate: p.pricePerAdult ?? 0, amount: round2(rest * (p.pricePerAdult ?? 0)) });
  const base = childBaseRate(p);
  if (p.childDetails?.length) {
    p.childDetails.forEach((c, i) => {
      const rate = round2((base * c.percent) / 100);
      out.push({ key: `child${i}`, label: `Child (${c.age} yr${c.age === 1 ? "" : "s"})`, qty: 1, rate, amount: rate, note: c.percent === 0 ? "Complimentary" : `${c.percent}% of ${base ? new Intl.NumberFormat("en-IN").format(base) : "per-person price"}` });
    });
  } else if (p.children && p.pricePerChild) {
    out.push({ key: "child", label: "Child", qty: p.children, rate: p.pricePerChild, amount: round2(p.children * p.pricePerChild) });
  }
  return out;
}
export function packageValue(p: PriceInput) {
  return round2(priceLines(p).reduce((s, l) => s + l.amount, 0));
}
