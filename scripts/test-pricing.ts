// Unit tests for package pricing.  Run: npx tsx scripts/test-pricing.ts
import { childPercentFor, packageValue, priceLines } from "../src/lib/pricing";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `  — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
const rules = [{ upToAge: 4, percent: 0 }, { upToAge: 11, percent: 60 }, { upToAge: 17, percent: 100 }];
eq("age 3 free", childPercentFor(3, rules), 0);
eq("age 5 → 60%", childPercentFor(5, rules), 60);
eq("age 11 → 60%", childPercentFor(11, rules), 60);
eq("age 12 → 100%", childPercentFor(12, rules), 100);
eq("age beyond rules → 100%", childPercentFor(25, rules), 100);
eq("rules in any order", childPercentFor(5, [{ upToAge: 11, percent: 50 }, { upToAge: 4, percent: 0 }]), 50);

eq("simple per person", packageValue({ adults: 2, pricePerAdult: 20000 }), 40000);
const mix = { adults: 5, pricePerAdult: 25000, priceDouble: 22000, priceTriple: 20000, adultsDouble: 2, adultsTriple: 3 };
eq("2 double + 3 triple", packageValue(mix), 2 * 22000 + 3 * 20000);
eq("remaining adults at per-person rate", packageValue({ ...mix, adultsTriple: 0 }), 2 * 22000 + 3 * 25000);
eq("sharing counts capped at adults", packageValue({ adults: 2, priceDouble: 10000, adultsDouble: 5 }), 20000);
const fam = { adults: 2, pricePerAdult: 20000, priceDouble: 18000, adultsDouble: 2, childDetails: [{ age: 5, percent: 60 }, { age: 3, percent: 0 }] };
eq("child 60% of per-person (not sharing) price", priceLines(fam).find((l) => l.key === "child0")?.amount, 12000);
eq("family total", packageValue(fam), 36000 + 12000 + 0);
eq("child % uses double price when no per-person price", priceLines({ adults: 2, priceDouble: 15000, adultsDouble: 2, childDetails: [{ age: 6, percent: 50 }] }).at(-1)?.amount, 7500);
eq("old flat child price still works", packageValue({ adults: 2, children: 1, pricePerAdult: 10000, pricePerChild: 7000 }), 27000);
console.log(`\nPASSED ${pass}  FAILED ${fail}`);
process.exit(fail ? 1 : 0);
