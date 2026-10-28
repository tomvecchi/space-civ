import * as THREE from 'three';
import { maxSpinRadiusM, type MaterialTier } from '../../data/asteroidComposition';
import { habitatEnvelope, type HabitatEnvelope } from '../../data/habitatEnvelope';
import type { RotatingDesign } from '../../data/habitatDesign';
import type { HabitatAssignment } from '../../data/proceduralHabitat';
import { finishModel, type HabitatModel } from './habitats/habitatModel';
import { structuralFinish } from './habitats/habitatMaterials';
import { hash } from './habitats/noise';
import { buildAsteroidCaves } from './habitats/asteroidCaves';
import { buildBernalSphere } from './habitats/bernalSphere';
import { buildBishopRing } from './habitats/bishopRing';
import { buildHempsellCylinder, buildKalpanaCylinder } from './habitats/deckedCylinder';
import { buildDiskworld } from './habitats/diskworld';
import { buildDumbbell } from './habitats/dumbbell';
import { buildMcKendreeCylinder } from './habitats/mckendreeCylinder';
import { buildMillennialSphere } from './habitats/millennialSphere';
import { buildMiningComplex, buildMiningRemains } from './habitats/mining';
import { buildModularStation } from './habitats/modularStation';
import { buildMoonBrain } from './habitats/moonBrain';
import { buildOneillCylinder } from './habitats/oneillCylinder';
import { hullCluster } from './habitats/hullCluster';
import { powerSupply, type PowerSupply } from './habitats/powerSource';
import { buildRobinsonTerrarium } from './habitats/robinsonTerrarium';
import { buildBeamedEnergyComplex, buildDysonStatite, buildSolarDatacenter } from './habitats/solarCollectors';
import { buildStanfordTorus } from './habitats/stanfordTorus';
import { buildTentedAsteroid } from './habitats/tentedAsteroid';
import { buildTentedCraters } from './habitats/tentedCraters';
import { buildVirgaSphere } from './habitats/virgaSphere';

export type { HabitatModel } from './habitats/habitatModel';

const CYLINDER_SEGMENTS = 48;

/**
 * Builds the 3D model for a habitat, dispatching on its type — one builder per type under
 * ./habitats/, each returning a HabitatModel (see habitatModel.ts for the contract both viewers rely
 * on). Types without a model of their own yet get a placeholder cylinder sized from their envelope.
 *
 * Structure is finished according to the design's structural material (see structuralFinish), and
 * each type declares how it sits relative to the Sun (see SunAlignment) — callers then `orient` it.
 *
 * `hostRadiusKm` sizes the types whose habitat is the host body itself (see habitatEnvelope). Null
 * for an undeveloped body — callers gate on `resolveBodyView` first, so that never reaches here.
 *
 * `identity` is the body's own id, which seeds the model's cosmetic variation along with its design —
 * see designSeed.
 */
export function buildHabitatModel(habitat: HabitatAssignment, hostRadiusKm: number, identity: string): HabitatModel | null {
  const envelope = habitatEnvelope(habitat.design, hostRadiusKm);
  if (!envelope) return null;
  const seed = designSeed(habitat, identity);
  const geometry = habitat.design.geometry;
  const finish = structuralFinish(habitat.design.structuralMaterial);
  const power = powerSupply(habitat.design);
  switch (habitat.type) {
    case 'stanfordTorus':
      if (geometry.kind === 'rotating') return hullCluster(buildStanfordTorus(geometry, seed, finish, perHull(power, geometry)), geometry.hullCount, 'azimuth');
      return placeholderCylinder(envelope);
    case 'oneillClassic':
      if (geometry.kind === 'rotating') return buildOneillCylinder(geometry, seed, finish, power);
      return placeholderCylinder(envelope);
    case 'bernalSphere':
      if (geometry.kind === 'rotating') return hullCluster(buildBernalSphere(geometry, seed, finish, perHull(power, geometry)), geometry.hullCount, 'axis');
      return placeholderCylinder(envelope);
    case 'kalpana':
      if (geometry.kind === 'rotating') return hullCluster(buildKalpanaCylinder(geometry, seed, finish, perHull(power, geometry)), geometry.hullCount, 'azimuth');
      return placeholderCylinder(envelope);
    case 'hempsell':
      if (geometry.kind === 'rotating') return hullCluster(buildHempsellCylinder(geometry, seed, finish, perHull(power, geometry)), geometry.hullCount, 'azimuth');
      return placeholderCylinder(envelope);
    case 'diskworld':
      if (geometry.kind === 'rotating') return hullCluster(buildDiskworld(geometry, seed, finish, perHull(power, geometry)), geometry.hullCount, 'axis');
      return placeholderCylinder(envelope);
    case 'dumbbell':
      if (geometry.kind === 'dumbbell') return buildDumbbell(geometry, seed, maxSpinRadiusM(structuralTier(habitat)), finish, power);
      return placeholderCylinder(envelope);
    case 'bishopRing':
      if (geometry.kind === 'rotating') return buildBishopRing(geometry, seed, finish);
      return placeholderCylinder(envelope);
    case 'mckendreeCylinder':
      if (geometry.kind === 'rotating') return buildMcKendreeCylinder(geometry, seed, finish);
      return placeholderCylinder(envelope);
    case 'robinsonTerrarium':
      if (geometry.kind === 'terrarium') return buildRobinsonTerrarium(geometry, hostRadiusKm, habitat.composition?.spectralType ?? 'C', seed, finish, power);
      return placeholderCylinder(envelope);
    case 'solarDatacenter':
      if (geometry.kind === 'solarArray') return buildSolarDatacenter(geometry, seed, finish);
      return placeholderCylinder(envelope);
    case 'beamedEnergyComplex':
      if (geometry.kind === 'solarArray') return buildBeamedEnergyComplex(geometry, seed, finish);
      return placeholderCylinder(envelope);
    case 'dysonStatite':
      if (geometry.kind === 'statite') return buildDysonStatite(geometry, seed, finish);
      return placeholderCylinder(envelope);
    case 'moonBrain':
      if (geometry.kind === 'computronium') return buildMoonBrain(geometry, seed, finish);
      return placeholderCylinder(envelope);
    case 'miningComplex':
      if (geometry.kind === 'mining') {
        return buildMiningComplex(geometry, hostRadiusKm, habitat.composition?.spectralType ?? 'S', seed, isSolid(habitat) ? 'openCut' : 'enclosed', finish);
      }
      return placeholderCylinder(envelope);
    case 'miningRemains':
      return buildMiningRemains(hostRadiusKm, habitat.composition?.spectralType ?? 'S', seed);
    case 'tentedCraters':
      if (geometry.kind === 'tented') return buildTentedCraters(geometry, hostRadiusKm, habitat.composition?.spectralType ?? 'C', seed, finish, power);
      return placeholderCylinder(envelope);
    case 'tentedAsteroid':
      if (geometry.kind === 'tented') return buildTentedAsteroid(geometry, hostRadiusKm, habitat.composition?.spectralType ?? 'C', seed, finish, power);
      return placeholderCylinder(envelope);
    case 'millennialSphere':
      if (geometry.kind === 'millennialSphere') return buildMillennialSphere(geometry, habitat.design.population ?? 0, seed, finish);
      return placeholderCylinder(envelope);
    case 'virgaSphere':
      if (geometry.kind === 'millennialSphere') return buildVirgaSphere(geometry, habitat.design.population ?? 0, seed, finish);
      return placeholderCylinder(envelope);
    case 'asteroidCaves':
      if (geometry.kind === 'caves') {
        return buildAsteroidCaves(geometry, hostRadiusKm, habitat.composition?.spectralType ?? 'C', habitat.design.population ?? 0, seed, finish, power);
      }
      return placeholderCylinder(envelope);
    case 'modular':
      if (geometry.kind === 'modular') return buildModularStation(geometry, habitat.design.population ?? 0, seed, finish);
      return placeholderCylinder(envelope);
    case 'undeveloped':
      return placeholderCylinder(envelope);
  }
}

/**
 * One hull's share of a habitat's power, for a type drawn one hull at a time and copied (hullCluster):
 * each hull carries its own arrays or plant. The O'Neill draws its whole complex itself, and keeps the
 * total.
 */
function perHull(power: PowerSupply | undefined, geometry: RotatingDesign): PowerSupply | undefined {
  if (power === undefined || geometry.hullCount <= 1) return power;
  return {
    mounting: power.mounting,
    solarArrayAreaM2: power.solarArrayAreaM2 === undefined ? undefined : power.solarArrayAreaM2 / geometry.hullCount,
    powerW: power.powerW / geometry.hullCount,
  };
}

/**
 * Whether a habitat's host is solid rock rather than a rubble pile — which decides how it's mined (open
 * pits, or tented workings). Bodies in the rubble-pile size range are rubble unless they rolled
 * monolithic; outside it they're solid either way (see asteroidComposition). An authored habitat has no
 * host composition, and is taken as rubble, like nearly everything its size.
 */
function isSolid(habitat: HabitatAssignment): boolean {
  const composition = habitat.composition;
  if (!composition) return false;
  return composition.isMonolithic || composition.diameterKm < RUBBLE_PILE_RANGE_KM[0] || composition.diameterKm > RUBBLE_PILE_RANGE_KM[1];
}

/** The size range rubble piles come in, km — asteroidComposition's `inRubbleRegime`. */
const RUBBLE_PILE_RANGE_KM: readonly [number, number] = [0.2, 200];

/**
 * The material tier a habitat is built at — which fixes r_max, and so how a tether tapers. A generated
 * habitat carries it in its host's composition; an authored one only names its material, so it's read
 * from that.
 */
function structuralTier(habitat: HabitatAssignment): MaterialTier {
  if (habitat.composition) return habitat.composition.tier;
  const name = habitat.design.structuralMaterial?.toLowerCase() ?? '';
  if (name.includes('graphene')) return 'graphene';
  if (name.includes('nanotube')) return 'nanotube';
  if (name.includes('pbo')) return 'polymer';
  if (name.includes('fe-ni') || name.includes('steel')) return 'metal';
  return 'fiber';
}

/**
 * A stable per-habitat seed for a model's cosmetic variation (field layout, plating, a Bishop ring's
 * continents). From the design record — so two habitats that look alike are mostly two that *are*
 * alike — and the body's own id, without which identical designs look identical: a constellation's
 * members are drawn from a few shared variants, so a dozen Bishop rings had a dozen copies of the same
 * world.
 */
function designSeed(habitat: HabitatAssignment, identity: string): number {
  const numbers = Object.values(habitat.design.geometry).filter((value): value is number => typeof value === 'number');
  const characters = Array.from(identity, (character) => character.codePointAt(0) ?? 0);
  return Math.floor(hash(...numbers.map((value) => Math.round(value)), ...characters) * 2 ** 31);
}

/** A plain cylinder filling the envelope, spin axis along Y. */
function placeholderCylinder(envelope: HabitatEnvelope): HabitatModel {
  const geometry = new THREE.CylinderGeometry(envelope.radiusKm, envelope.radiusKm, envelope.lengthKm, CYLINDER_SEGMENTS);
  const material = new THREE.MeshStandardMaterial({ color: 0xc8ccd4, roughness: 0.45, metalness: 0.6 });
  return finishModel({ content: new THREE.Mesh(geometry, material), kmPerUnit: 1, sunAlignment: 'azimuth' });
}
