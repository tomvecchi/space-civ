# Sources

The external data and references this project draws on, as they are cited in the code and notes.
Each entry links to the file that uses it. This lists only sources that are actually cited
somewhere; figures that are not cited yet are not listed here.

## Data fetched by the pipeline

| Data | Source | Used in |
|----|----|----|
| Asteroid orbits and physical parameters (`sb-kind=a`, H defined; \~1.56M bodies) | JPL Small-Body Database query API, <https://ssd-api.jpl.nasa.gov/sbdb_query.api> | `data-pipeline/fetch-sbdb.ts`, `reduce-sbdb.ts`, `build-minor-planets.ts` |
| Major-moon and minor-moon orbital elements | JPL Horizons API, <https://ssd.jpl.nasa.gov/api/horizons.api> | `data-pipeline/fetch-horizons-moons.ts`, `moons.ts`, `build-minor-moons.ts` |
| Planetary-satellite mean elements | JPL Solar System Dynamics, <https://ssd.jpl.nasa.gov/sats/elem/> | `data-pipeline/fetch-satellite-catalog.ts` |
| Planetary-satellite physical parameters | JPL Solar System Dynamics, <https://ssd.jpl.nasa.gov/sats/phys_par/> | `data-pipeline/fetch-satellite-catalog.ts` |
| Phobos and Deimos shape models (stereophotoclinometry, 98,306 vertices each: `phobos_g_148m_spc_obj_0000n00000_v004`, `deimos_g_083m_spc_obj_0000n00000_v002`) | Ernst et al. 2023, *Earth, Planets and Space* 75:103, <https://doi.org/10.1186/s40623-023-01814-7>, as distributed by the Small Body Mapping Tool, <https://sbmt.jhuapl.edu/shared-files/> | `data-pipeline/build-moon-shapes.ts`, `src/scene-inspector/shapes/referenceShapes.ts` |

Raw responses are cached in `data-pipeline/cache/`, which is not committed.

## Tabulated data

| Data | Source | Used in |
|----|----|----|
| Planet mean orbital elements (J2000) | Standish, JPL, "Keplerian Elements for Approximate Positions of the Major Planets" | `data-pipeline/planets.ts` |

## Surface maps

The moon maps are public-domain NASA/JPL/USGS/LPI mosaics from Wikimedia Commons. Their files,
credits and licences are listed in `src/assets/planetTextures/SOURCES.md`.

## Scientific literature

| Reference | What it supports | Used in |
|----|----|----|
| Carry (2012), "Density of asteroids" | The pattern of macroporosity against asteroid size | `notes/sizing.md`, `src/data/asteroidComposition.ts` |
| Lee et al. (2008) | Graphene monolayer intrinsic strength, 130 GPa | `src/data/asteroidComposition.ts` |
| DeMeo & Carry (2014), "the taxonomic distribution of asteroids" | Spectral-type mix across the main belt | `src/data/proceduralSpectralType.ts` |
| Emery et al. (2011); Grav et al. (2012) | Jupiter Trojans mostly D-type, the rest mostly P-type | `src/data/proceduralSpectralType.ts` |
| Tegler & Romanishin, and later work | Grey/red colour split of Centaurs and KBOs | `src/data/proceduralSpectralType.ts` |
| Jewitt et al. | \~600,000 Jupiter Trojans over 1 km | `data-pipeline/build-statistics.ts` |
| Sheppard et al. | \~44,000 Centaurs over 1 km | `data-pipeline/build-statistics.ts` |

## Habitat designs

| Habitat type | Source | Used in |
|----|----|----|
| Stanford torus | [NASA SP-413, *Space Settlements: A Design Study* (1977)](https://upload.wikimedia.org/wikipedia/commons/f/ff/Space_Settlements_-_A_Design_Study_%281977%29.pdf) | `notes/types.md`, `notes/sizing.md`, `src/data/habitatCatalog.ts` |
| Dumbbell (tethered spheres) | <https://arxiv.org/abs/2004.02241> | `notes/types.md`, `src/scene-inspector/shapes/habitats/dumbbell.ts` |
| Kalpana cylinder | <https://ascelibrary.org/doi/abs/10.1061/40830(188)127> | `notes/types.md` |
| Hempsell cylinder | Hempsell, Mark (2021), "Space Colonies: An Alternative To The Globus Cylinder", *Journal of the British Interplanetary Society* 74, 234, <https://www.researchgate.net/publication/377407484_Space_Colonies_An_Alternative_To_The_Globus_Cylinder> | `notes/types.md` |
| Robinson terrarium | Kim Stanley Robinson, *[2312](https://en.wikipedia.org/wiki/2312_(novel))* | `notes/types.md` |
| Bishop ring; Dyson statite | Robert L. Forward, *Indistinguishable From Magic* (the ring); Forward's *statite* concept | `notes/types.md` |
| McKendree cylinder | Thomas L. McKendree, "[Implications of Molecular Nanotechnology Technical Performance Parameters on Previously Defined Space System Architectures](https://www.zyvex.com/nanotech/nano4/mckendreePaper.html)"; via [Orion’s Arm Universe Project](https://www.orionsarm.com/eg-article/48473a892041c) | `notes/types.md` |
| Virga sphere | Karl Schroeder, [the *Virga* novels](https://en.wikipedia.org/wiki/Sun_of_Suns) | `notes/types.md` |
| Millennial sphere; tented craters | Marshall Savage, *The Millennial Project* | `notes/types.md` |


