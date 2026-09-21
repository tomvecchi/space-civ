import { mkdirSync, writeFileSync } from 'node:fs';
import { dateToJulianDate } from '../src/orbital-mechanics/elements';
import { buildPlanets } from './planets';

/**
 * The app's fixed narrative "present day" and orbital-position epoch.
 *
 * Was 2526 — "500 years from today", picked arbitrarily. 2900 is the conservative end of what the
 * depicted civilisation would actually take to build, working from the one thing that genuinely
 * constrains it.
 *
 * Nothing physical binds. The habitats consume **0.87% of the main belt's mass**; their 73 PW draw
 * is 2×10⁻¹⁰ of the Sun's output; a Hohmann transfer to the Kuiper belt is ~55 years against a
 * timeline of centuries. Even the building is affordable per head: 1,525 t of engineered mass per
 * resident sounds enormous, but in steady exponential growth only the *increment* gets built each
 * year — ~30 t per person per year at 2% growth, against the ~12.5 t every human already extracts
 * today.
 *
 * What binds is **making people**, and the industrial and biological ceilings happen to agree:
 * growing at 5%/yr would demand ~76 t per person per year of engineered mass, roughly 6× today's
 * per-capita rate, right as fertility reaches the Hutterite ceiling of ~4.1%/yr — the highest any
 * real population has sustained.
 *
 * Earth's billions don't count toward the total: they are on Earth, and mass emigration is far
 * harder than birth in situ. Taking colonisation as beginning ~2100 and reaching ~10⁷ people
 * off-world by 2200, the 27.35 T this map depicts is **21.4 doublings** away. At 2%/yr — the
 * 20th century's peak sustained rate, and the conservative choice — that is 749 years, landing
 * just before 2950. Rounded to 2900.
 *
 * For reference, the optimistic cases: 3%/yr (US frontier, 1800s) arrives ~2694, and 4%/yr, close
 * to the biological ceiling, ~2570. Anything earlier needs ectogenesis at scale to break the
 * gestation limit outright.
 */
const EPOCH_JD = dateToJulianDate(2900, 1, 1);

mkdirSync('public/data', { recursive: true });

writeFileSync('public/data/planets.json', JSON.stringify(buildPlanets(), null, 2));
writeFileSync('public/data/epoch.json', JSON.stringify({ epochJD: EPOCH_JD, label: '2900-01-01' }, null, 2));

console.log(`Wrote public/data/planets.json and public/data/epoch.json (epochJD=${EPOCH_JD})`);
