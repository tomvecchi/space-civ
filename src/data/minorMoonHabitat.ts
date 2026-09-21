import type { OrbitalElements } from '../orbital-mechanics/elements';
import { classifyMinorPlanet } from './minorPlanetClassification';
import { generateHabitat, type HabitatAssignment } from './proceduralHabitat';
import { generateSpectralType } from './proceduralSpectralType';

/**
 * The habitat on one of a gas giant's minor moons.
 *
 * These *are* asteroids — captured Centaurs and Trojans that happen to be bound to a planet — so
 * they get exactly the same rolls a minor planet does, with one substitution: every orbital term
 * reads the **parent planet's heliocentric elements**, not the moon's own orbit around it.
 *
 * That substitution is the whole point. A 6 km rock at Saturn is compositionally and logistically a
 * body at 9.5 AU; its 0.008 AU orbit around Saturn says nothing about its composition, its
 * accessibility, or how much sunlight it gets. Reading the parent also puts Jupiter's irregulars in
 * the Trojan spectral regime and everything further out in the Centaur one — which is precisely
 * where captured satellites are thought to come from, so the classification lands right by
 * construction rather than by special-casing.
 *
 * Generated on demand rather than precomputed: there are a few hundred of these, against the
 * ~1.5M minor planets that earned a precomputed byte each.
 */
export function minorMoonHabitat(
  name: string,
  radiusKm: number,
  parentElements: OrbitalElements,
): HabitatAssignment {
  const category = classifyMinorPlanet(parentElements.a, parentElements.e);
  const spectralType = generateSpectralType(name, category, parentElements.a);
  return generateHabitat(
    name,
    spectralType,
    radiusKm * 2,
    parentElements.a,
    parentElements.e,
    parentElements.iDeg,
    category,
  );
}
