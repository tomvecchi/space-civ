import type { InspectableObject } from './CelestialObject';

/**
 * Which face of a body the inspector shows: the natural body (planet sphere, procedural asteroid) or
 * the habitat it was turned into. One global choice (see the store's `bodyView`), resolved per
 * object by {@link resolveBodyView}, since not every object has both. The map always asks for the
 * habitat.
 */
export type BodyView = 'natural' | 'habitat';

type ViewableObject = Pick<InspectableObject, 'kind' | 'habitat'>;

/** Whether the object has a habitat worth drawing — an undeveloped rock has an assignment, but nothing built. */
function hasHabitatView(object: ViewableObject): boolean {
  return object.habitat !== undefined && object.habitat.type !== 'undeveloped';
}

/** Whether the natural ⇄ habitat toggle means anything for this object: it needs both a habitat and a natural body under it. A synthetic body has no host, so it's habitat-only. */
export function hasBodyViewChoice(object: ViewableObject): boolean {
  return object.kind !== 'synthetic' && hasHabitatView(object);
}

/** The view actually shown for `object` when `requested` is what the toggle says. */
export function resolveBodyView(object: ViewableObject, requested: BodyView): BodyView {
  if (!hasHabitatView(object)) return 'natural';
  if (object.kind === 'synthetic') return 'habitat';
  return requested;
}
