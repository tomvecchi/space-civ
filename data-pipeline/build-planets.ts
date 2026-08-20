import { mkdirSync, writeFileSync } from 'node:fs';
import { dateToJulianDate } from '../src/orbital-mechanics/elements';
import { buildPlanets } from './planets';

/** The app's fixed narrative "present day" and orbital-position epoch: 500 years from today. */
const EPOCH_JD = dateToJulianDate(2526, 1, 1);

mkdirSync('public/data', { recursive: true });

writeFileSync('public/data/planets.json', JSON.stringify(buildPlanets(), null, 2));
writeFileSync('public/data/epoch.json', JSON.stringify({ epochJD: EPOCH_JD, label: '2526-01-01' }, null, 2));

console.log(`Wrote public/data/planets.json and public/data/epoch.json (epochJD=${EPOCH_JD})`);
