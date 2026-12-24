import type { HabitatType } from './habitatCatalog';

/**
 * The published designs and references behind the habitat catalogue, shown at the foot of the
 * Habitats page. Only what notes/types.md and notes/sizing.md actually cite — see SOURCES.md at the
 * repository root for the full list, data sources included.
 */
export interface HabitatSource {
  /** The habitat types this source is behind; empty for a reference used by the sizing model as a whole. */
  types: HabitatType[];
  citation: string;
  url?: string;
  /** A secondary source the design reached this project through, linked after the citation. */
  via?: { label: string; url: string };
}

export const HABITAT_DESIGN_SOURCES: HabitatSource[] = [
  {
    types: ['stanfordTorus'],
    citation: 'NASA SP-413, Space Settlements: A Design Study (1977)',
    url: 'https://upload.wikimedia.org/wikipedia/commons/f/ff/Space_Settlements_-_A_Design_Study_%281977%29.pdf',
  },
  { types: ['dumbbell'], citation: 'Tethered-sphere habitats, arXiv:2004.02241', url: 'https://arxiv.org/abs/2004.02241' },
  { types: ['kalpana'], citation: 'ASCE Library, doi:10.1061/40830(188)127', url: 'https://ascelibrary.org/doi/abs/10.1061/40830%28188%29127' },
  {
    types: ['hempsell'],
    citation: 'Hempsell, Mark (2021), “Space Colonies: An Alternative To The Globus Cylinder”, Journal of the British Interplanetary Society 74, 234',
    url: 'https://www.researchgate.net/publication/377407484_Space_Colonies_An_Alternative_To_The_Globus_Cylinder',
  },
  { types: ['robinsonTerrarium'], citation: 'Kim Stanley Robinson, 2312', url: 'https://en.wikipedia.org/wiki/2312_(novel)' },
  { types: ['bishopRing'], citation: 'Robert L. Forward, Indistinguishable From Magic' },
  { types: ['dysonStatite'], citation: 'Robert L. Forward’s statite concept' },
  {
    types: ['mckendreeCylinder'],
    citation:
      'Thomas L. McKendree, “Implications of Molecular Nanotechnology Technical Performance Parameters on Previously Defined Space System Architectures”',
    url: 'https://www.zyvex.com/nanotech/nano4/mckendreePaper.html',
    via: { label: 'Orion’s Arm Universe Project', url: 'https://www.orionsarm.com/eg-article/48473a892041c' },
  },
  { types: ['virgaSphere'], citation: 'Karl Schroeder, the Virga novels', url: 'https://en.wikipedia.org/wiki/Sun_of_Suns' },
  { types: ['millennialSphere', 'tentedCraters'], citation: 'Marshall Savage, The Millennial Project', url: "https://en.wikipedia.org/wiki/The_Millennial_Project" },
  { types: ['moonBrain'], 
    citation: 'Anders Sandberg, The Physics of Information Processing Superobjects', 
    url: "https://www.jetpress.org/volume5/Brains2.pdf",
    via: { label: 'Orion’s Arm Universe Project', url: 'https://www.orionsarm.com/eg-article/462d990c84198' }, 
  },
];

export const HABITAT_SIZING_SOURCES: HabitatSource[] = [
  { types: [], citation: 'Carry (2012), “Density of asteroids” — how porosity varies with asteroid size' },
  { types: [], citation: 'Lee et al. (2008) — graphene’s intrinsic strength, 130 GPa' },
];
