# Habitat taxonomy notes

## Background: asteroid types and composition

| Type | Descriptor | Rough composition | Real-world analog |
|----|----|----|----|
| S | Stony | 70% silicate rock (olivine/pyroxene), 20% Fe-Ni metal, 10% troilite/sulfides | Ordinary chondrites (Itokawa, Eros) |
| Q | Fresh stony | 65% silicate, 25% Fe-Ni metal, 10% sulfides | Same as S, less space-weathered — more exposed metal |
| V | Basaltic | 80% basaltic silicate (pyroxene-rich crust), 15% olivine, 5% Fe-Ni metal | HED achondrites, Vesta's crust |
| K | Mixed | 50% silicate, 25% carbon/organics, 15% Fe-Ni metal, 10% sulfides | Intermediate S/C blend |
| C | Carbonaceous | 45% hydrated silicates (clays), 20% carbon/organics, 20% anhydrous silicate, 10% water ice, 5% sulfides | CM/CI carbonaceous chondrites (Mathilde) |
| B | Bright carbonaceous | 40% hydrated silicates, 25% anhydrous silicate, 15% carbon/organics, 15% water ice, 5% magnetite/sulfides | Bennu, Pallas |
| X | Metallic (ambiguous) | 40% Fe-Ni metal, 35% silicate (enstatite-leaning), 15% sulfides, 10% carbon/other | Catch-all — could be M/P/E in reality |
| M | Metallic | 70% Fe-Ni metal, 20% silicate, 10% sulfides (+ trace PGMs) | Iron meteorites, 16 Psyche |
| P | Primitive | 35% anhydrous silicate, 30% carbon/organics/tholins, 25% water ice, 10% sulfides | Dark, low-albedo, between C and D |
| T | Transitional | 30% silicate, 30% carbon/organics, 25% water ice, 15% sulfides | D-like but less extreme |
| D | Icy | 35% carbon/organic tholins, 30% water ice, 30% anhydrous silicate, 5% sulfides | Hektor, comet-nuclei-like, rojans/KBOs |

## Size estimation

* This space civilisation sim assumes that many asteroids are converted into space habitats of various types. Habitat size can be estimated as a function of the asteroid type and size.
* First step in this algorithm is to procedurally generate the asteroid’s density, and from that and diameter, get its mass. Idk what percentage of each type are rubble piles (which can have a large % of empty space) vs solid objects. \[Claude’s smart solution goes here\]
* From the asteroid’s mass and type, habitat size can be estimated.
* The core assumption is that we want to maximise the total habitable space that we can get out of a given asteroid, given a particular habitat type (each of which has its own geometry).
* Most habitat types are dominated by the mass required for radiation shielding. As a simplifying assumption, we can take this to be 10 t per m2 of surface area.
  * To simplify things, we assume that each particular habitat type has a certain aspect ratio, making its required shielding mass a direct function of size.
  * For example, the Millennial Sphere is the simplest case- just a plain spherical shell of shielding.
* Rotating habitats also need to take into account the structural mass, as past a certain size, the structure itself will require more than 10 t per m2 of material just to maintain mechanical strength. We don’t want to go past this point, as then it means material is being wasted- adding extra wall thickness instead of habitable area.
* We also assume that all rotating ones have a further 10 t per m3 of load from internal buildings, equipment, etc.
* The balance between structural and shielding mass will differ depending on the asteroid type, as that affects what materials the habitat can be built out of.
  * E.g. for types K, C, B, P, T, D, carbon can be used as the structural material in the form of carbon fiber, since this is way stronger than necessary, the limiting factor will be how much silicate or ice is available to make up the shielding mass.
  * Metallic asteroids can probably assume the shielding and structure are the same thing. So the size is set at the point where the required wall thickness to support 1 g spin gravity is equal to 10 t per m2. This is a function of material properties.
  * Not sure whether stony asteroids also work this way or if they are more like the carbon-rich ones.
  * \[Claude’s smart algorithm goes here\]

## Types

### Rotating

* Dumbbell
  * Source: <https://arxiv.org/abs/2004.02241>
  * 2-10 spheres, rotating in a “bolo” or “asterisk” configuration. This configuration minimises the total shielding mass required per unit of volume (since a sphere is the most surface-area-efficient shape).
  * Each sphere is divided up into floors.
  * There may be a “ring road” passageway connecting the spheres, along the 1 g centrifugal-gravity level. This allows people to move between spheres without having to go through the zero-gravity hub.
  * Mass is dominated by the radiation shielding. Larger ones are more mass-efficient.
  * Overall size limited by the material strength of the tether and the need for 1 g spin radius.
  * Population follows the same rules as Millennial Sphere below.

  \
* Stanford torus
  * The classic example of a space colony: a large toroidal shape, its radius set so as to ensure 1 g of spin gravity.
  * Tube width is about 10% of major diameter.
  * Also has 3-7 radial spokes connecting to a central zero-g hub.
  * Inner surface (i.e. the surface area of the outside of the torus, not the inward-facing sides) is built-up to the density of a terrestrial city.
  * Achievable population is a function of the outer surface area, multiplied by urban density- approx 20,000 per km2 is a rough estimate.


* Bernal sphere
  * A rotating sphere with the habitable area located along the equatorial region. Only about \~20 degrees either side of the equator is built-up to an urban environment.
  * The habitat also has a series of separate, toroidal rings above and below the sphere’s poles, which are used for farming
  * Achievable population is scaled with the size of the main sphere’s equatorial strip. Density is similar to in the Stanford torus.


* O’Neill cylinder
  * Cylindrical habitat with an aspect ratio of approx 4:1. Always built in matched pairs to control precession.
    * Note that it is possible to have complexes of more than one pair. 2 is most common, but 4, 6, and 8 should be rarer possibilities.
    * Pairs can be either end-to-end or side-by-side.
  * Internal land area is divided into alternating strips of land and window. Windows have huge angled reflectors on the outside to capture sunlight and direct it into the cylinder.
  * Population density reflects a balance of urban and natural environments, low thousands per square km. Bearing in mind that only half the 1g surface area of each cylinder is land, the rest is window.


* O’Neill subtype: end windows
  * Unlike the classic ONC, this variant has the windows located in the endcap of the cylinder, rather than in the 1 g surface. It thus has twice the available land for a given size.


* O’Neill subtype: ceiling
  * Same as basic O’Neill cylinder, except that it has a transparent ceiling at approximately 1 km “height” above the 1g surface, or 0.25 r, whichever is smaller. This reduces the mass of atmosphere and endcap material required, making it more mass efficient.
  * This version lacks the outside windows and reflectors, so the entire 1g surface is available.


* Kalpana cylinder
  * Source: <https://ascelibrary.org/doi/abs/10.1061/40830%28188%29127>
  * Similar to O’Neill cylinder, but this design is built singly rather than in matching pairs. It has a shorter aspect ratio which avoids the instability of a cylinder revolving along its long axis. Length is set as a factor of 1.3x the radius, based on another paper I saw.
  * No windows, the entire 1g surface is available.
  * Population density similar to ONC.


* Hempsell cylinder
  * Source: Paper by Mark Hempsell


  * Same as Kalpana cylinder, except that it has a transparent ceiling at 1 km “height” above the 1g surface, or 0.25 r, whichever is smaller. This reduces the mass of atmosphere and endcap material required, making it more mass efficient.
  * Because of this, it is more stable, length can be set as 1.6 r.


* “Diskworld”
  * Similar to Stanford torus, except that it is a solid disk, rather than a toroidal shape. Its area is divided up into multiple levels, those closer to the hub experiencing less spin gravity.
  * Levels are 50 m or 0.1 r apart, whichever is smaller, down to a minimum of 5 m. Larger ones may thus have far more than 10 levels.
  * Population density is similar to O’Neill and Hempsell designs, low thousands per square km (taking into account the large surface area offered by multiple levels.)
  * Also needs shielding mass over the whole disk’s area.


* Robinson terrarium
  * Source: *2312* by Kim Stanley Robinson
  * An asteroid that has been spun-up, and a large cylindrical cavity excavated out of the interior.
  * Size of this cavity is based on the material properties of the asteroid- i.e. the “walls” must be thick enough that they have enough strength to support 1 g on the inside surface.
  * For simplicity this can be modeled as a cylinder with a 1 g spin rate and size limited by the mechanical strength of the raw asteroid material (basalt, iron, ice, or whatever).
  * Low population density: 2312 depicts terraria as refuges for Earth ecosystems, so they don’t have a high population. Low hundreds per square km of interior 1g surface area.

### Zero-g

* Millennial sphere
  * Source: *The Millennial Project* by Marshall Savage
  * This is a spherical, zero-gravity habitat, i.e. no rotation.
  * Shielding mass (regolith, water, etc) covers the outside of the sphere, the inside is a shirt-sleeve weightless environment. If using water for shielding, then the outer layer is transparent.
  * Inside, it is divided up into 13 smaller spheres in an optimal packing arrangement. Each of these in turn is subdivided in the same way, giving it a fractal structure. (No more than 2 levels of the fractal need to be rendered).
  * Population density is set as 1,000 m3 per resident. However, at larger sizes, the limiting factor is actually thermal radiation- if the population is too large, then they will not be able to radiate all their waste heat from the sphere’s surface area. So the population is set by either the 1,000 m3 volume limit, or whatever the maximum population is before the sphere reaches a thermal equilibrium above room temperature. (This means larger spheres are less volume-efficient.)


* Tented craters
  * Source: *The Millennial Project* by Marshall Savage
  * Resembles an unmodified asteroid, except that its craters have been covered over by transparent material, and the insides terraformed into a low-gravity ecosystem. Idk how easy this is to render though. If it’s nontrivial, just stick some domes at random on the asteroid surface.
  * Population is based on the area of craters that have been enclosed in this way, times by some low density (low hundreds per km2).
  * Ballpark estimate that this is about 20% of the total surface area.
  * All asteroids >100 km in size are either this or Tented Asteroid, representing the impracticality of converting such large objects into habitats.


* Tented asteroid
  * In this variant, the entire asteroid has been enclosed in a transparent membrane above its surface, and the surface terraformed.
  * Population density is still low hundreds, but over the entire surface area of the asteroid.


* Asteroid caves
  * This type of habitat leverages the low density of rubble-pile asteroids, which can be as much as 50% empty space.
  * The internal caverns of the asteroid have been transformed into a shirtsleeve, zero-g environment.
  * Population follows the same rules as for a Millennial Sphere: based on volume or thermal constraints, whichever is lower. Noting that only a fraction of the asteroid’s volume is available.

    \

### Uninhabited

* Solar datacenter
  * Asteroid that has been converted into a solar-powered datacenter complex, running highly-advanced computing hardware used by far-future AI and uploaded human minds.
  * In terms of visual appearance this type is dominated by its power collection arrays. It looks like a giant square of solar cells, with a “spine” of radiators coming from the back, shaded from direct sunlight and orientated edge-on to the sun (while the panels face it).
  * Exclusively found in NEOs and MBOs.
  * Only built from asteroids <1 km in size.


* Beamed energy complex
  * Similar in appearance to Solar Datacenter, except it has a laser emitter on the back (resembling a phased-array antenna), used for transmitting power to other colonies, propelling lightsail spacecraft, etc.
  * Exclusively found in NEOs and MBOs.
  * Only built from asteroids <1 km in size.


* Mining complex
  * An asteroid that is in the process of being disassembled, its valuable resources being shipped off to other colonies.
  * Appears as an asteroid (procedurally generated) whose surface is dotted with mining sites and mass-drivers.
  * Mining sites resemble clusters of cylinders, like an industrial plant or oil terminal, with radiator panels for cooling and solar arrays for power. Radiator panels can be distinguished by their red-hot blackbody glow.
  * Mass drivers resemble a long straight pair of rails pointing off into space, supported by guy wires.


* Mining remains
  * An asteroid that has been completely mined out.
  * Visual appearance is just a small cloud of rubble floating in space, representing the dregs left over from mining.


