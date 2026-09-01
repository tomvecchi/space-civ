/** Per-planet marker/point colors, shared by PlanetMarkers (planet sprites) and MinorMoonField (coloring each point by which planet it orbits). */
export const PLANET_COLORS: Record<string, number> = {
  mercury: 0x9b9b9b,
  venus: 0xd9c27a,
  earth: 0x5b9bd5,
  mars: 0xc1440e,
  jupiter: 0xd8ae70,
  saturn: 0xe3cfa3,
  uranus: 0x9fd8e0,
  neptune: 0x4f6fdd,
};

/** Every major moon shares one neutral color rather than 20 hand-picked hues — the visual hierarchy that matters is Sun > planet > moon > minor planet, not per-moon identity (names/selection already disambiguate on click). Shared by PlanetMarkers (moon sprites) and PlanetSphereField (to-scale moon meshes), so a moon's color never changes when the sphere takes over from the sprite. */
export const MOON_COLOR = 0xb8bcc4;
