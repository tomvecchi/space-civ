# Types

The catalogue of what an object can be. [distribution.md](distribution.md) decides which one a given asteroid gets; [sizing.md](sizing.md) decides how big it ends up.

Two setting-level decisions that the rest of this list depends on:

* **Population density is drawn per habitat, not per type.** Every rotating design samples its interior density over 500–30,000 residents/km², so a given torus may be an arcology and a given O'Neill cylinder near-empty parkland. The zero-g types do the equivalent on the axis that actually rations them — heat, not floor — drawing a thermal load of 0.1× to 2× the limit a plain sphere can radiate unaided, with anything above 1× running on dedicated external radiator arrays. The densities quoted in the entries below are therefore the *character each design was originally proposed with*, not a rule the generator applies: geometry decides how much room there is, and the draw decides how full it gets.
* **Density falls as habitats get bigger, in both families.** For rotating types this is a density-vs-floor-area rule; for zero-g ones it is how far below its heat-rejection ceiling a habitat is actually settled. Either way the largest structures are landscape with people in it rather than packed volume, and the biggest single habitat anywhere holds roughly what Earth does. Details and the real-world calibration are in [distribution.md](distribution.md).

* **Density falls as habitats get bigger.** A rotating habitat's population density is drawn per object, but centred on a value that slides down with its floor area — a few km² of floor settles at city density, a country-sized one at country density. Both the fit to real settlements and the reasoning are in [distribution.md](distribution.md). It's why the torus entry below says "terrestrial city" and yet the largest cylinders read as parkland: they are not the same kind of place.

* **The Rotating and Zero-g families are roughly evenly split** across the inhabited population. Zero-g is about ten times more mass-efficient per resident, so left to the physics alone it would take over the map entirely. The even split is deliberate: spin gravity is expensive but buys terrestrial agriculture, unadapted physiology, and the option of leaving. Neither family is the default.
* **Nearly every object is developed in some form.** This is the solar system once it is close to fully inhabited, so `Undeveloped` (below) exists as a type but is the residue rather than the background, and it concentrates in the outer system.

### Rotating

* Dumbbell
  * Source: <https://arxiv.org/abs/2004.02241>
  * 2-10 spheres, rotating in a “bolo” or “asterisk” configuration. This configuration minimises the total shielding mass required per unit of volume (since a sphere is the most surface-area-efficient shape).
  * Each sphere is divided up into floors.
  * There may be a “ring road” passageway connecting the spheres, along the 1 g centrifugal-gravity level. This allows people to move between spheres without having to go through the zero-gravity hub.
  * Mass is dominated by the radiation shielding. Larger ones are more mass-efficient.
  * Overall size limited by the material strength of the tether and the need for 1 g spin radius.
  * Population follows the same rules as Millennial Sphere below.

* Stanford torus
  * The classic example of a space colony: a large toroidal shape, its radius set so as to ensure 1 g of spin gravity.
  * Tube width is about 10% of major diameter.
  * Also has 3-7 radial spokes connecting to a central zero-g hub.
  * Inner surface (i.e. the surface area of the outside of the torus, not the inward-facing sides) is built-up to the density of a terrestrial city.
  * Achievable population is a function of the outer surface area, multiplied by urban density- approx 20,000 per km2 is a rough estimate.
    * Superseded: density is a per-object draw now, centred by floor area rather than fixed per type. A torus is small enough that it usually still lands in city territory, so the spirit holds — but a torus can be parkland and an O'Neill can be dense, and which it is depends on the habitat rather than the shape.

* Bernal sphere
  * A rotating sphere with the habitable area located along the equatorial region. Only about ~20 degrees either side of the equator is built-up to an urban environment.
  * The habitat also has a series of separate, toroidal rings above and below the sphere’s poles, which are used for farming
  * Achievable population is scaled with the size of the main sphere’s equatorial strip. Density is similar to in the Stanford torus.

* O’Neill cylinder
  * Cylindrical habitat with an aspect ratio of approx 4:1. Always built in matched pairs to control precession.
    * Note that it is possible to have complexes of more than one pair. 2 is most common, but 4, 6, and 8 should be rarer possibilities.
    * Pairs can be either end-to-end or side-by-side.
  * Internal land area is divided into alternating strips of land and window. Windows have huge angled reflectors on the outside to capture sunlight and direct it into the cylinder.
  * Population density reflects a balance of urban and natural environments, low thousands per square km. Bearing in mind that only half the 1g surface area of each cylinder is land, the rest is window.

* O’Neill subtype: end windows
  * Unlike the classic ONC, this variant has the windows located in the endcap of the cylinder, rather than in the 1 g surface. It thus has twice the available land for a given size, but requires more shielding.

* O’Neill subtype: ceiling
  * Same as basic O’Neill cylinder, except that it has a transparent ceiling at approximately 1 km “height” above the 1g surface, or 0.25 r, whichever is smaller. This reduces the mass of atmosphere and endcap material required, making it more mass efficient.
  * This version lacks the outside windows and reflectors, so the entire 1g surface is available.
  * **Multi-level** (see the shared note below): the ceiling becomes the floor of the level above it. Earns a second level from a host of about 3.9 km, and reaches 10 floors at the structural ceiling.

* Kalpana cylinder
  * Source: [https://ascelibrary.org/doi/abs/10.1061/40830(188)127](https://ascelibrary.org/doi/abs/10.1061/40830%28188%29127)
  * Similar to O’Neill cylinder, but this design is built singly rather than in matching pairs. It has a shorter aspect ratio which avoids the instability of a cylinder revolving along its long axis. Length is set as a factor of 1.3x the radius, based on another paper I saw.
  * No windows, the entire 1g surface is available.
  * Population density similar to ONC.
  * **Multi-level** (see below) — having no windows at all, it's the cleanest case of the three. Earns a second level from a host of about 1.9 km.

* Hempsell cylinder
  * Source: Paper by Mark Hempsell
  * Same as Kalpana cylinder, except that it has a transparent ceiling at 1 km “height” above the 1g surface, or 0.25 r, whichever is smaller. This reduces the mass of atmosphere and endcap material required, making it more mass efficient.
  * Because of this, it is more stable, length can be set as 1.6 r.
  * **Multi-level** (see below). Earns a second level from a host of about 2.0 km, and is the most common stacking type on the map.

* **Multi-level cylinders — applies to the three types above (Kalpana, Hempsell, O’Neill ceiling)**
  * Extra habitable floors are hung inward of the 1 g surface, 1 km apart, down to the 0.8 g level (i.e. to 0.8 of the spin radius). The 1 km spacing is deliberately generous — each level is a landscape with a sky, not a deck — and it is the same 1 km ceiling height the Hempsell and ceiling subtypes already specify.
  * The point of this is mass: shielding is bought once, for the outside of the habitat, so inner floors need none of it. They cost only their own structure and internal load, which is a 3–4× better exchange rate than extending the 1 g surface. See [sizing.md](sizing.md).
  * Each level is separately pressurised — one connected atmosphere through a deep stack would leave the innermost level at roughly a quarter of an atmosphere.
  * Only these three, because they don’t need a clear radial light path. The Classic and end-windows O’Neills light their interiors through the hull, so a floor hung inward would shade the one below it; they stay single-floor. Distinct from the Diskworld, whose “levels” are radial bands of one surface rather than stacked floors.
  * Nothing below a 5 km spin radius gains a level at all, and metal-tier hosts never reach that — so this is a fiber-tier (C/B/P/T/D and S/Q/V/K) feature in practice.
  * **Not every eligible habitat takes it.** Where a host is big enough for either design, it's a 50/50 roll between stacking and spending the same mass on one much larger single floor — so a 13 km rock might carry a 44.8 km-radius Kalpana stacked 9 levels deep, or a 45.3 km-radius one with a single 1 g surface and material left over. Both should show up on the map. See [sizing.md](sizing.md).

* “Diskworld”
  * Similar to Stanford torus, except that it is a solid disk, rather than a toroidal shape. Its area is divided up into multiple levels, those closer to the hub experiencing less spin gravity.
  * These are radial bands of a single flat surface spanning the full gravity range, *not* the stacked floors of a multi-level cylinder — they partition the area rather than multiplying it.
  * Levels are 50 m or 0.1 r apart, whichever is smaller, down to a minimum of 5 m. Larger ones may thus have far more than 10 levels.
  * Population density is similar to O’Neill and Hempsell designs, low thousands per square km (taking into account the large surface area offered by multiple levels.)
  * Also needs shielding mass over the whole disk’s area.

* Robinson terrarium
  * Source: *2312* by Kim Stanley Robinson
  * An asteroid that has been spun-up, and a large cylindrical cavity excavated out of the interior.
  * Size of this cavity is assumed as half the diameter, spin rate set as the maximum that the asteroid can mechanically sustain.
  * Note that this only works if the asteroid is solid, and fully-solid objects are assumed to be rare. So this is an uncommon habitat type.

### Zero-g

* Millennial sphere
  * Source: *The Millennial Project* by Marshall Savage
  * This is a spherical, zero-gravity habitat, i.e. no rotation.
  * Shielding mass (regolith, water, etc) covers the outside of the sphere, the inside is a shirt-sleeve weightless environment.
  * Population is capped by what the shell can radiate, but not *built* to that cap — large spheres are deliberately settled well below it, so a 267 km one holds billions rather than a hundred billion. See [distribution.md](distribution.md). If using water for shielding, then the outer layer is transparent.
  * Inside, it is divided up into 13 smaller spheres in an optimal packing arrangement. Each of these in turn is subdivided in the same way, giving it a fractal structure. (No more than 2 levels of the fractal need to be rendered).
  * We assume a density of 10 kg/m3 aside from shielding- this represents the mass of internal equipment, zero-g buildings, and so on.
  * Population density is set as 1,000 m3 per resident. However, at larger sizes, the limiting factor is actually thermal radiation- if the population is too large, then they will not be able to radiate all their waste heat from the sphere’s surface area. So the population is set by either the 1,000 m3 volume limit, or whatever the maximum population is before the sphere reaches a thermal equilibrium above room temperature. (This means larger spheres are less volume-efficient.)
  * I’ve seen estimates from 1-10 kW per person for a space colony, going to pick a reasonable compromise of 5 kW
  * Also, the waste heat needs to account for solar radiation. Close to the sun, the equilibrium temperature just from sunlight might actually be above room temp- requiring a Saturn-like equatorial radiator ring to shed the excess.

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

### Uninhabited

* Solar datacenter
  * Asteroid that has been converted into a solar-powered datacenter complex, running highly-advanced computing hardware used by far-future AI and uploaded human minds.
  * In terms of visual appearance this type is dominated by its power collection arrays. It looks like a giant square of solar cells, with a “spine” of radiators coming from the back, shaded from direct sunlight and orientated edge-on to the sun (while the panels face it).
  * Exclusively found in NEOs and MBOs. Only made from silicon-rich types below 1 km in size.

* Beamed energy complex
  * Similar in appearance to Solar Datacenter, except it has a laser emitter on the back (resembling a phased-array antenna), used for transmitting power to other colonies, propelling lightsail spacecraft, etc.
  * Exclusively found in NEOs and MBOs.
  * Only built from asteroids <1 km in size- this is unglamorous infrastructure, not something that competes for prime real estate of large objects. Only made from silicon-rich types.

* Mining complex
  * An asteroid that is in the process of being disassembled, its valuable resources being shipped off to other colonies.
  * Appears as an asteroid (procedurally generated) whose surface is dotted with mining sites and mass-drivers.
  * Mining sites resemble clusters of cylinders, like an industrial plant or oil terminal, with radiator panels for cooling and solar arrays for power. Radiator panels can be distinguished by their red-hot blackbody glow.
  * Mass drivers resemble a long straight pair of rails pointing off into space, supported by guy wires.

* Mining remains
  * An asteroid that has been completely mined out.
  * Visual appearance is just a small cloud of rubble floating in space, representing the dregs left over from mining.

* Undeveloped
  * An asteroid that has never been settled, mined, or built on at all. Rendered as the bare procedurally-generated body, with no structures of any kind.
  * Distinct from Mining remains, which is a body that *was* worked and is now spent. This one was never touched.
  * The fraction rises with distance from the sun, and that gradient is the point of having the type at all — it is the main thing that makes remoteness legible on the map:
    * NEOs and MBOs: almost none — a couple of percent. Anything that close and that cheap to reach has been used for something, and fragments too small to shield show up as Mining remains rather than as pristine rock.
    * Trojans and Centaurs: a scattering — around 5% and 10%. Centaurs are *not* a special case despite their planet-crossing orbits: a 10⁶-year dynamical lifetime is slow enough that a society at this level simply station-keeps against it, for a power budget smaller than the habitat it protects.
    * KBOs and SDOs: the largest share anywhere, roughly a fifth to a third, and the characteristic note past 30 AU. Transit times run to decades and sunlight is effectively zero — but with fusion propulsion that thins the frontier rather than stopping it, so even the scattered disc stays majority-settled.
