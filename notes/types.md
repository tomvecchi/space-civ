# Types

The catalogue of what an object can be. [distribution.md](distribution.md) decides which one a given asteroid gets; [sizing.md](sizing.md) decides how big it ends up.

Two setting-level decisions that the rest of this list depends on:

* **Population density is drawn per habitat, not per type.** Every rotating design samples its interior density over 500–30,000 residents/km², so a given torus may be an arcology and a given O'Neill cylinder near-empty parkland. The zero-g types do the equivalent on the axis that actually rations them — heat, not floor — drawing a thermal load of 0.1× to 2× the limit a plain sphere can radiate unaided, with anything above 1× running on dedicated external radiator arrays. The densities quoted in the entries below are therefore the *character each design was originally proposed with*, not a rule the generator applies: geometry decides how much room there is, and the draw decides how full it gets.
* **Minor moons get the same rolls as asteroids, because that is what they are.** The gas giants'
  irregular satellites are captured Centaurs and Trojans, so each of the 434 of them takes an
  ordinary habitat roll — with every orbital term read from the **parent planet's** heliocentric
  orbit rather than the moon's own path around it. A 6 km rock at Saturn is compositionally and
  logistically a body at 9.5 AU; its 0.008 AU orbit says nothing about either, and feeding it in
  would classify every irregular satellite in the solar system as a near-Earth object. It also puts
  Jupiter's irregulars in the Trojan spectral regime and the rest in the Centaur one, which is
  exactly where captured satellites come from. 375 of the 434 come out inhabited, ~31 B residents.
  See `src/data/minorMoonHabitat.ts`.

* **The planets and major moons are hand-placed, not rolled.** Twenty-eight bodies people actually
  have opinions about, in `src/data/settledWorlds.ts` — the one authored table in the model. An
  entry left at zero reads as unsettled rather than as a population of zero, so it can be filled in
  a few worlds at a time.

* **Every inhabited habitat reports its energy use**: 5 kW per resident (which covers growing their
  food — ~3 kW of it) plus 1.82 W/m² of ambient lighting on the floor, for the types that don't get
  their light through windows. The lighting is sized for comfort, around 500 lux, rather than
  reproducing daylight; the crops are lit separately and much harder. See [sizing.md](sizing.md).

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
  * ~~Mass is dominated by the radiation shielding. Larger ones are more mass-efficient.~~
    **Amended**: shielding dominates only up to a ~960 m sphere. The floors carry the same internal
    load a cylinder's decks do, and floor area goes as `r³` against the shell's `r²`, so past that
    crossover the *decks* are most of the mass and "larger is more efficient" stops being true.
    * This was the type's one real distortion. The decks were uncosted, so a 3 km sphere got ten
      times its shell area in free living space; it bought floor at 0.61 m²/t against a Kalpana's
      0.08, the advantage *grew* with radius, and it ended up holding 77% of all rotating residents.
      Charging them puts it at 0.13 m²/t and about a third of the family — still the largest single
      rotating type, which is right for the only one that works on a small host.
    * The decks are charged no hoop-tension term, unlike a cylinder's rings: a deck inside a sphere
      is a plate carried by the shell, and the tether is what prices it (now against the whole
      payload rather than just the shells). Charging them hoop tension as well would put a hard wall
      at `T = r_max`, destroying the "cost, not a cap" property below.
  * Overall size limited by the material strength of the tether and the need for 1 g spin radius.
    * Implemented as a **cost, not a cap**. A tether can be tapered past `r_max` — that's the
      space-elevator trick — so its mass is charged against the same host budget as the shells and
      grows exponentially with reach: 1.4× the payload at `r_max`, 33× at 5× `r_max`, 587× at 10×.
      Sphere size therefore self-limits instead of hitting a wall. See [sizing.md](sizing.md).
    * The tether is also what sets the gravity gradient across a sphere. At 10× the sphere radius,
      a sphere spans 1.00–0.80 g — the same band the multi-level cylinders hold their floors to.
      It used to be 3×, i.e. 0.67–1.33 g.
  * ~~Population follows the same rules as Millennial Sphere below.~~ **Superseded**: it follows
    "divided up into floors" instead, which is what this entry said in the first place. Floors are
    100 m apart — an arcology's storeys, not the cylinders' 1 km landscapes — giving a total floor
    area of `V/h`, settled at the same density curve every other spin type uses. Heat rejection
    stays as a ceiling over the top. See [sizing.md](sizing.md).
    * This is why a small sphere is a packed arcology and a 40 km one is a garden suburb: the
      density curve does it, rather than the type needing its own rule.

* Stanford torus
  * The classic example of a space colony: a large toroidal shape, its radius set so as to ensure 1 g of spin gravity.
  * Tube width is about 10% of major diameter.
  * **Not a round tube** (amended). SP-413 slung its deck across the middle of a round tube, the space under it holding life support — fine at 830 m, but at a 45 km radius a 9 km-deep void, enclosed and shielded for nothing. So the cross-section is the round tube's top half — a **glass arch** — over a **shallow valley**: level across the middle at the 1 g spin radius, curving up at its edges to meet the arch. The land lies in the valley, keeping its lakes and river to the level part, and the hull follows the same curve just beneath it, so from outside it's a rounded bowl under a glass dome. Same land, a fifth less shielding — see [sizing.md](sizing.md).
  * Also has 3-7 radial spokes connecting to a central zero-g hub.
  * Inner surface (i.e. the surface area of the outside of the torus, not the inward-facing sides) is built-up to the density of a terrestrial city.
  * Achievable population is a function of the outer surface area, multiplied by urban density- approx 20,000 per km2 is a rough estimate.
    * Superseded: density is a per-object draw now, centred by floor area rather than fixed per type. A torus is small enough that it usually still lands in city territory, so the spirit holds — but a torus can be parkland and an O'Neill can be dense, and which it is depends on the habitat rather than the shape.

* Bernal sphere
  * A rotating sphere with the habitable area located along the equatorial region. ~~Only about ~20 degrees either side of the equator is built-up to an urban environment.~~ **Amended**: the land runs to **±38°** — out to where the window ring begins on the sun side, and the same on the other. Spin gravity there is cos 38° ≈ 0.79 g, the 0.8 g line the stacked cylinders stop at, so all of it counts as habitable: `4πR²·sin 38°`, 1.8× the old band.
  * That land is a valley that isn't level under its own gravity — tilted up to 38° off at its rims — so it holds **no lakes**: standing water would run downhill and pool along the equator. Instead one straight river runs round the equator, the valley floor.
  * The habitat also has a series of separate, toroidal rings above and below the sphere’s poles, which are used for farming
  * Achievable population is scaled with the size of the main sphere’s equatorial strip. Density is similar to in the Stanford torus.

* O’Neill cylinder
  * Cylindrical habitat with an aspect ratio of approx 4:1. Always built in matched pairs to control precession.
    * Note that it is possible to have complexes of more than one pair. 2 is most common, but 4, 6, and 8 should be rarer possibilities.
    * Pairs can be either end-to-end or side-by-side.
  * Internal land area is divided into alternating strips of land and window. Windows have huge angled reflectors on the outside to capture sunlight and direct it into the cylinder.
  * Population density reflects a balance of urban and natural environments, low thousands per square km. Bearing in mind that only half the 1g surface area of each cylinder is land, the rest is window.

  * *Superseded: there used to be two further subtypes here — **end windows** (windows moved into the endcaps, doubling the land for a given size at the cost of more shielding) and **ceiling** (a transparent ceiling ~1 km above the 1 g surface in place of outside windows, which freed the whole 1 g surface and let it stack levels). Both were folded into the single O’Neill cylinder above, which absorbed their share of the distribution. The generator now builds one O’Neill geometry: land-and-window strips, single floor. Worth knowing what that gave up — the ceiling subtype was the longest-scaling geometry in the catalogue, so the largest hosts no longer have a cylinder that keeps absorbing rock past ~16 km.*

* Kalpana cylinder
  * Source: [https://ascelibrary.org/doi/abs/10.1061/40830(188)127](https://ascelibrary.org/doi/abs/10.1061/40830%28188%29127)
  * Similar to O’Neill cylinder, but this design is built singly rather than in matching pairs. It has a shorter aspect ratio which avoids the instability of a cylinder revolving along its long axis. Length is set as a factor of 1.3x the radius, based on another paper I saw.
  * No windows, the entire 1g surface is available.
  * Population density similar to ONC.
  * **Multi-level** (see below) — having no windows at all, it's the cleanest case. Earns a second level from a host of about 1.9 km.

* Hempsell cylinder
  * Source: Hempsell, Mark (2021), "Space Colonies: An Alternative To The Globus Cylinder", *Journal of the British Interplanetary Society* 74, 234, <https://www.researchgate.net/publication/377407484_Space_Colonies_An_Alternative_To_The_Globus_Cylinder>
  * Same as Kalpana cylinder, except that it has a transparent ceiling at 1 km “height” above the 1g surface, or 0.25 r, whichever is smaller. This reduces the mass of atmosphere and endcap material required, making it more mass efficient.
  * Because of this, it is more stable, length can be set as 1.6 r.
  * **Multi-level** (see below). Earns a second level from a host of about 2.0 km, and is the most common stacking type on the map.

* **Multi-level cylinders — applies to the two types above (Kalpana, Hempsell)**
  * Extra habitable floors are hung inward of the 1 g surface, down to the 0.8 g level (i.e. to 0.8 of the spin radius).
  * ~~1 km apart. The 1 km spacing is deliberately generous — each level is a landscape with a sky, not a deck — and it is the same 1 km ceiling height the Hempsell already specifies.~~ **Amended**: the ceiling height is now **drawn per habitat, log-uniform over 100 m – 1 km**, rounded to 10 m. The 1 km end is still the Hempsell's sourced figure and still produces the generous landscape-with-a-sky reading; the 100 m end is the dumbbell's floor spacing, and it lets a cylinder be an arcology with real storeys instead. Both are legitimate builds of the same rock — the same argument the 50/50 stacking roll makes — so which one got built is a draw.
  * **Amended again, Hempsell only**: the drawn ceiling is capped at **0.25R**, which keeps its open core at least three-quarters of the radius across. Without the cap, a small Hempsell with a 1 km ceiling is a Kalpana with a pinhole skylight. See sizing.md.
    * The ceiling is drawn whether or not the habitat stacks, because a single floor still carries the air standing under it. That air is the only part of the internal load that moves with the height: 4,200 kg/m² at 1 km, 3,120 at 100 m.
  * The point of this is mass: shielding is bought once, for the outside of the habitat, so inner floors need none of it. They cost only their own structure and internal load, which is a 3–4× better exchange rate than extending the 1 g surface. See [sizing.md](sizing.md).
  * Each level is separately pressurised — one connected atmosphere through a deep stack would leave the innermost level at roughly a quarter of an atmosphere.
  * Only these two, because they don’t need a clear radial light path. The O’Neill lights its interior through the hull, so a floor hung inward would shade the one below it; it stays single-floor. Distinct from the Diskworld, whose “levels” are radial bands of one surface rather than stacked floors.
  * The smallest radius that gains a level is `5 × the ceiling height` — 5 km at a 1 km ceiling, but only 500 m at 100 m. ~~Nothing below a 5 km spin radius gains a level at all, and metal-tier hosts never reach that — so this is a fiber-tier (C/B/P/T/D and S/Q/V/K) feature in practice.~~ **Amended**: this is the larger consequence of drawing the height. At a flat 1 km only the largest 23% of cylinders could stack at all, and of those the average managed 1.9 floors; across the drawn range 63–65% stack, averaging 2.8, and the deepest reach 80 levels.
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

### Synthetic swarms and rings

Hand-authored, non-catalogue bodies: the Lagrange swarms, the orbital rings, the cyclers and the
industrial constellations. **5,711 objects holding 95 B residents, 0.8% of the population** — scaled
up from an earlier 0.03%, which had cis-lunar space holding 100 M people against Earth's 31 B and was
not a plausible civilisation.

The scaling went mostly into *size* rather than count, because population per object is what the
density curve actually rations: an O'Neill pair at 3.2 km holds 1 M, at 26 km it holds 35 M, and at
40 km — near the fiber-tier ceiling of 45.3 km — it holds 80 M. The swarms now run large habitats.

* **Earth-Moon L4/L5** — 800 each. 8 km tori, 26 km O'Neill pairs, 4 km Bernal spheres. 13.5 B each.
* **Sun-Earth L4/L5** — 800 each, and the largest of anything that isn't a megastructure: 12 km tori,
  40 km O'Neill pairs, 6 km Bernals. 30 B each. Free space with no Moon to crowd them.
* **Sun-Mars L4/L5** — 300 each, the one swarm spanning both families: tori, Bernals and weightless
  spheres together. 0.76 B each.
* **Geosynchronous rings** — 700 around Earth, 300 around Mars, evenly spaced all the way round.
  These are the one orbit kind with no free parameters: a synchronous orbit has exactly one radius
  (`∛(GM·T²/4π²)` against the *sidereal* day — 42,164 km at Earth, 20,428 km at Mars) and it must lie
  in the parent's **equator**, which is 23.44° to the ecliptic at Earth and 26.72° at Mars. Both are
  derived from PLANET_SIDEREAL_DAY_S and PLANET_POLE_J2000_DEG rather than stated, so an author cannot
  contradict the definition. 6.0 B and 0.8 B.
* **Venus L4/L5 datacenters** and the **sun-synchronous datacenter ring** hold no residents at all.
* **Aldrin cyclers** are left deliberately tiny — 4 each, a few thousand people. They are transports,
  and their orbit encodes the Earth–Mars synodic period exactly (a = 1.65823 AU), so they are the one
  entry not to rescale.

### Megastructures

Far-future, exotic-material, **hand-authored only** — no asteroid can ever be assigned one (see
`SYNTHETIC_ONLY_TYPES`). They assume carbon nanotube or graphene rather than the carbon/basalt fibre
and Fe-Ni every other type is built from: `r_max` goes from 90.6 km to **2,352 km** (CNT, 30 GPa
allowable at 1300 kg/m³) or **3,012 km** (graphene, 65 GPa at 2200), so `R_useful` — the largest
radius worth building, `r_max/2` — reaches 1,176 km and 1,506 km. Those are measured materials at the
same safety factor of 2 the other tiers use, not speculation, which is why the range stops there.

Worth noting that both canonical published designs land just *inside* that ceiling with no tuning on
either side: a 1,000 km Bishop ring is 85% of CNT's `R_useful`, a 460 km McKendree cylinder 39%.

**The fleet as placed: 37 objects, 15.8% of all residents.** 24 Bishop rings at Sun-Earth L4/L5 (20
flat, 4 stacked) and 7 McKendree pairs at Sun-Jupiter L4/L5 (3 stacked,
4 single-level). Sized against the material the setting has actually mined: see
[sizing.md](sizing.md)'s "What limits the fleet".

* Bishop ring
  * Source: Forward, *Indistinguishable From Magic* — an open ring, 1,000 km in radius and 500 km
    wide, spinning for 1 g at the rim. 33.4 minutes per revolution.
  * **No roof and no shielding**, which is the whole design. A full 1-atm column is `P/g₀` =
    10,329 kg/m², within 3% of the 10 t/m² of regolith every other type buys — so *the atmosphere is
    the radiation shield*, and the mass that would have been dead rock is breathable air instead. The
    ring's floor carries that full column rather than a sealed level's `ρ·h`; [sizing.md](sizing.md)
    already named this case before there was a type to use it.
  * Consequently cheap: 72.8 Tt. The McKendree, now open in the same way, pays no shielding either,
    but a single-level one costs 220.3 Tt per cylinder — its open surface is ten radii long and carries a
    full atmospheric column over all of it.
  * Habitable area `2πR·0.5R = πR²` = 3.14 million km², about 0.6% of Earth's surface. Single, not
    paired — an open ring has no counter-rotating twin in the settings this is drawn from.
  * ~~Does not stack: there is no hull to hang an inner floor from.~~ **Amended: it stacks exactly as
    a Kalpana does.** The outermost deck sits at 1 g and the rest run inward from it to the 0.8 g line.
    Inward is *toward the axis*, so each deck is at lower gravity than the one outside it — and the
    innermost layer, the one under the open sky, is the ring's visible **surface, at 0.8 g rather
    than 1 g**.
    * Which way round the stack runs is a mass argument, not a detail. The open surface carries a full
      atmospheric column, 8.6× what a sealed deck carries, and `ringStructuralMassKgPerM2` charges a
      floor by `r²/(r_max·R − r²)` — so putting the heaviest floor at the *smallest* radius is the
      cheap arrangement. Hanging sealed decks inward of a 1 g open surface, with the sky on the
      outside, would put the heavy floor exactly where structure costs most.
    * Deck height is drawn over **2–8 km**. The 8 km top is the atmospheric scale height: a sealed
      deck taller than ~8.6 km cannot hold more air than the open surface already carries, so a
      deeper one would mean nothing (see `internalLoadKgPerM2`'s clamp).
    * A stacked ring is therefore substantial: 26 decks at the 8 km ceiling, 34 at 6 km, and up to 101
      at 2 km — 59 B to 287 B residents against a flat ring's 3.1 B. The fleet authors only the two
      shallowest-stack ceilings, so a stacked ring stays comparable to a single-level McKendree.
    * **Nothing is sunlit.** ~~Only the innermost layer is sunlit~~ — **Amended**: lying flat to the Sun,
      the ring's land never sees it (rays in the ring's plane meet the near side's hull first), so an
      artificial "hamburger" sun at the centre lights it, shaded above and below so none of its light is
      wasted on space. Every floor — open surface and sealed decks alike — is therefore billed at
      AMBIENT_LIGHTING_W_PER_M2: a flat ring spends 27% of its energy on lighting, a 34-deck one 31%.

* McKendree cylinder
  * Source: Tom McKendree's nanotube cylinders, as Orion's Arm draws them — 460 km in radius and ten
    radii (4,600 km) long, **two of them end to end on one axis**, counter-rotating so the pair carries
    no net angular momentum.
  * **A Bishop ring stretched along its axis**: no roof and no windows, its land the *whole* lateral
    wall (`2πR·10R = 20πR²`), held down by spin gravity and closed at each end by a wall, its own air the
    radiation shield exactly as the ring's is (`openToSpace`, nothing shielded). Was an O'Neill scaled up
    — half land, half window, 12πR² shielded — until the artwork it's drawn from said otherwise.
  * **Lit by a linear sun** down the shared axis, since land that faces the axis all the way round can
    never see the real one — so, like the ring, every floor is billed for its light: 34% of the energy
    of a single-level cylinder, 39% of a stacked one.
  * Stacks as the ring does — open surface innermost, sealed decks under it — at its own spacious
    1–5 km ceilings (see [sizing.md](sizing.md)).

* Virga sphere
  * Source: Karl Schroeder's *Virga* books — a nanotube balloon 5,000 km across, full of breathable
    air at no gravity, lit from inside by its own fusion suns. Mechanically it is a Millennial Sphere
    scaled up and built of nanotube, so it shares that geometry exactly.
  * **The pressure wall is not what limits it, and that is the surprising part.** The wall crossover
    for nanotube is at 11,898 km of radius; the *air* crossover — where the atmosphere outweighs the
    shielding — is at 25 km, and contains no material term at all. A 2,500 km sphere is 100× past the
    air crossover and only a fifth of the way to the wall's. Its wall is 0.21× its shielding; its air
    is **100×**. Any sphere worth the name is limited by what it costs to fill, never by its skin.
  * Hence 78,540 Tt of atmosphere each — more than every Mining Remains body in the catalogue put
    together, which is why they are sited at 40 AU, out where the ice is. The cold sky helps too: the
    radiating capacity that caps a zero-g population is 5.4× better at 40 AU than at 1 AU.
  * 234 B residents each, thermally limited and settled far below that ceiling (occupancy 0.04 at this
    size), so the limiting factor reads *Room per resident* — it is a decision, not a constraint.
  * Rendered as the Millennial Sphere's glass shell (tinted sky-blue, though the real skin is opaque)
    with no compartments inside. Lit by Candesce at the centre and 12 lesser suns scattered through
    the volume, each a point light. The people live in **web cities**, one per 50 M residents (~4,700),
    clustered round the lesser suns — none round Candesce, too hot. Every city has the same fixed
    20 km geometry: a hub with three orb-webs of cable at right angles, hung with buildings, with no
    city-block texture. From afar, each sun and city is drawn as a beacon dot a few pixels across.

* Moon brain
  * A moon rebuilt as a computer. The concept is Bradbury's (Jupiter brains, Matrioshka brains) and the
    physics is Sandberg's *Physics of Information Processing Superobjects*; what those agree on is not
    a canonical radius but the two things that bound one, so the size is taken from the name: **Luna's
    radius, 1,737 km.** At the chosen density that is 6.6×10²² kg, within 10% of Luna's real mass.
  * **Heat is the first bound.** A computer turns all its input into heat, so throughput is capped by
    what it can radiate, not by its volume — the interior is structure and coolant, which is why nobody
    proposes a solid planet-sized computer. At 500 K the skin radiates 3,189 W/m² against a habitat's
    376, which alone gives **121 PW**. Hotter wins twice: radiated power goes as `T⁴` and Landauer's cost
    per bit as `T`, so useful computation scales as `T³`.
  * **Most of the heat goes out through liquid-metal streams** — the droplet-stream radiators of Orion's
    Arm, and of real liquid-droplet radiator studies, at the scale of a moon. Sheets of molten-metal
    droplets are flung up off the surface, radiate as they fly and are caught again downrange; nothing
    holds them up, so they can be far bigger than any built radiator, and there's nothing solid for a
    meteoroid to hole.
    * **They need a hot tier of computronium.** The metal has to leave colder than the hardware it
      cools, and a stream only glows visibly above ~800 K. Pumping heat from the 500 K skin tier up to
      a ~1,100 K stream costs more work than it moves at half the Carnot efficiency, and still most of
      it at 0.75 — so the streams are fed directly by a separate tier running at **1,350 K**, which
      launches the metal at **1,300 K** and catches it at **900 K**. That tier pays Landauer's price,
      2.7× the skin tier's per bit, and is far ahead anyway on power.
    * **What a sheet radiates.** Radiating from both faces at emissivity ε (0.7 — liquid metal is a
      poor emitter, but a sheet several droplets deep is a near-black cavity), a sheet cools as
      `ṁc·dT/dx = −2Wεσ T⁴`. The mass flow cancels between the length it takes to cool and the heat it
      sheds, leaving `q = 3εσ(T_l − T_c)/(T_c⁻³ − T_l⁻³)` per m² of radiating face: **52 kW/m²**, 16×
      the skin.
    * **The layout.** Twelve fountains at the vertices of an icosahedron, each throwing five streams in
      a fan toward the centres of the faces round it. Each is launched steeply (80°), so most of its
      length — and its time to radiate — is climb and fall rather than travel, peaking at half the
      radius and landing ~20° downrange. Each sheet is 0.05R wide and 1.09R long along its arc. All 60
      come to 0.52× the skin's area, and radiate **8.5× its heat: 1.15 EW** in all for a Luna-sized
      brain, 1,027 PW of it through the streams.
  * **Latency is the second.** 3,475 km across is 11.6 ms for light, so no thought spans the whole
    object quickly. This is the argument against going much larger, and it is independent of the heat.
  * **Sited close in, and the distance is derived rather than chosen.** Sunlight intercepted by the
    cross-section equals everything it radiates — skin and streams — at
    `d = √(πS / (4π·εσT⁴ + (A_streams/R²)·q))`. The radius cancels, since the streams scale with it,
    leaving **0.106 AU**. Inside that a brain has surplus light; outside it cannot gather enough. They
    sit at 0.1 AU, just inside the line. (With the skin alone the line was at 0.327 AU, and they sat at
    0.3 AU; the streams moved them in by a factor of three.)
  * **Not a habitat**: industrial vocation, no residents, the same call `solarDatacenter` makes. What
    lives in one is not modelled beyond the power it draws.
  * Worth noting the material scale: each is a moon's worth of mass, ~900× the *entire* Mining Remains
    pool. These are converted bodies, not structures assembled from rubble, and the mining economy that
    sizes every other megastructure is simply irrelevant to them.

* Dyson statite
  * Source: Forward coined *statite* — a sail light enough that sunlight pressure cancels solar gravity
    outright, so it hovers instead of orbiting — and the application he proposed for it was a **polar**
    one, hanging over the Sun's pole where no orbit can go. That is exactly the use here, scaled from
    one observatory to a collector array.
  * **The defining number is an areal density, and it contains no distance.** Radiation pressure and
    gravity both fall as 1/r², so the r² cancels on both sides of the balance and

        m/A = S₀·(1 AU)² / (GM☉·c) = 0.766 g/m²

    for *any* distance from the Sun. Nothing else in this project has a ceiling that is scale-free in
    this way — every rotating type has an `r_max` and every sphere a crossover radius; a statite is
    either light enough or it is not, and where it sits never enters into it.
  * **No factor of 2, because the sail is graphene and graphene is black, not mirrored.** A monolayer
    absorbs 2.3% and *transmits* 97.7%, reflecting essentially nothing — so an absorbed photon
    deposits `E/c` once rather than the `2E/c` a mirror gets, and the permitted mass halves from the
    textbook statite's 1.53 g/m². This also resolves an inconsistency the mirror figure was hiding:
    quoting `2S/c` while assuming a carbon sail would have been using two reflectivities at once.
  * **Graphene is the right exotic material here for a different reason than elsewhere.** The rotating
    megastructures use it for specific strength, which sets their `r_max`; a statite needs
    refractoriness, and carbon is the most refractory element there is — it sublimes at 3,915 K, higher
    than any metal melts. Graphene also happens to do *both* jobs: a 200 km membrane 338 nm thick is
    only self-supporting because it is the strongest material known.
  * **And the two conditions agree, which is a genuinely lucky coincidence.** The areal density above
    is ~1,008 layers, 338 nm — and at that thickness transmission is 0.977¹⁰⁰⁸ ≈ 10⁻¹⁰, so the sail is
    *already opaque* at exactly the thickness that makes it hover. Thinner and it would be partly
    transparent (and the hover condition would become a fixed-point problem); thicker and it would
    fall in. There is one solution and the physics lands on it.
  * **What limits it is the sublimation *rate*, not the sublimation *point* — 1,435 K, not 3,915 K.**
    This is the surprise, and the thinness is what causes it: at 338 nm the sail cannot afford to lose
    much material at all, so shedding a tenth of its mass over a millennium caps the Langmuir
    evaporation flux at ~1.2×10⁻¹⁵ kg/m²/s per face, which needs a carbon vapour pressure under
    ~3×10⁻¹² Pa, which Clausius–Clapeyron puts at 1,435 K. Same shape of result as the Millennial
    Sphere, where the binding constraint also turned out not to be the one the datasheet suggests.
    See [sizing.md](sizing.md).
  * **Hence a floor at 0.0532 AU — 11.4 solar radii, just outside Parker Solar Probe's perihelion of
    9.86.** A black sail re-radiates from both faces, so `S/d² = 2σT⁴` and `d = √(S/2σT⁴)`. The array
    is sited at **0.055 AU**, 3.4% outside the floor, which makes these by far the innermost objects on
    the map — 5.6× closer in than Mercury's perihelion, and 1.9× closer than the Moon Brains.
  * **One shell per pole, and the single-shell part is the point.** Power per kg rises monotonically
    inward and a statite gains nothing whatever from distance, so a graded set of shells is strictly
    worse than putting everything at the floor. Nested layers only earn their keep when each runs on
    the previous one's rejected heat — the Matrioshka-brain cascade — and these all take raw sunlight.
    An earlier draft had three shells per pole at 0.25/0.35/0.5 AU with counts rising as r²; that rule
    made all three deliver *identical* power, which is as clean a demonstration as one could want that
    the outer ones were pure waste.
  * 1,050 sails per pole filling a 35° cap, each a 100 km-radius disc: 31,416 km² of film, 24,050 t.
    14.1 PW intercepted each, **29,700 PW** for the array — 7.8×10⁻⁶ % of the Sun's output, which is
    the honest scale of the thing. Still a Dyson swarm at its very beginning, not an enclosed star, but
    48× the three-shell version at *half* its mass.
  * Mutual shadowing is a non-issue and worth recording as such: the filling factor is 4×10⁻⁷ and mean
    spacing ~1,350 sail diameters, so the sails neither shade each other nor the system below them.
  * Material cost is the opposite extreme to the Moon Brains': 50.5 Mt of film for all 2,100, against
    73,495 Tt of mined rubble — one part in 1.5 billion. The mining economy that bounds the McKendree
    fleet at a few dozen would not notice this array. What bounds it is manufacturing **66 million km²**
    of 338 nm membrane — 13% of Earth's surface area in film — which this model doesn't represent.
  * **Not a habitat**: industrial vocation, no residents, no floor — the same call `solarDatacenter`
    and the Moon Brains make. The row is *Intercepted* power rather than redirected or delivered: a
    black sail absorbs all of it, and what the array does with 1,435 K heat is as unmodelled here as
    computation is inside a Moon Brain.
  * The one modelling wrinkle: a hovering body has no orbital elements, but every position on the map
    is read out of `computePosition`. So the `statite` orbit kind emits the circular element set that
    *evaluates* to the intended point at the fixed epoch and flags the body `hovers`, which is what
    stops the UI drawing a loop through those elements or quoting a period from them. The inspector
    shows a Distance from Sun instead of an Orbit block.

* Millennial sphere
  * Source: *The Millennial Project* by Marshall Savage
  * Smallest built: a 50 m radius (100 m across). A host that can't afford one builds a Modular station instead.
  * **Power**, at 5 kW per resident, is drawn to scale on a mast through the poles, clear of any
    radiator belt:
    * Inside 5 AU, two **solar wings**, one above the north pole and one below the south, facing the
      Sun. Their total area matches the design's `solarArrayAreaM2`, at 30% panel efficiency. At that
      scale they're routinely wider than the sphere: a sphere's people need 4–6 times its own
      cross-section in array.
    * Past 5 AU, a **fusion plant** on a boom off the north pole. Its reactor's size comes from its
      heat output at 1 MW/m³, and two fins radiate the 60% of that heat that isn't converted, glowing
      at 950 K. Beside a large sphere the reactor is a speck: a 270 km sphere's 46 TW comes from a
      drum about 530 m across, with ~830 km² of fins.
  * This is a spherical, zero-gravity habitat, i.e. no rotation.
  * Shielding mass (regolith, water, etc) covers the outside of the sphere, the inside is a shirt-sleeve weightless environment.
  * Population is capped by what the shell can radiate, but not *built* to that cap — large spheres are deliberately settled well below it, so a 267 km one holds billions rather than a hundred billion. See [distribution.md](distribution.md). If using water for shielding, then the outer layer is transparent.
  * A sphere settled *past* that cap, over 1× its thermal load (only small ones are), sheds the rest through a **radiator belt** round its equator: a flat ring radiating from both faces at 300 K, held edge-on to the Sun as a Kalpana's is. Its area is the residents' heat (5 kW each) beyond what the skin sheds at the sphere's distance, over `2εσT⁴ − 0.05·S` per m² of belt.
  * Inside, it is divided up into 13 smaller spheres in an optimal packing arrangement. Each of these in turn is subdivided in the same way, giving it a fractal structure. (No more than 2 levels of the fractal need to be rendered).
    * Those cells are taken as **pressure boundaries**, not just districts, which is what makes large
      spheres possible at all. A thin-walled sphere needs wall mass proportional to its *radius* at
      constant pressure, so a single 1-atm shell would overtake the shielding at 175 km; two levels
      of 13-cell packing cut the total wall mass to 38% of that and push the crossover to 458 km.
      It is also the obvious safety argument — one puncture shouldn't empty a 500 km sphere.
      See [sizing.md](sizing.md).
  * We assume a density of 10 kg/m3 aside from shielding- this represents the mass of internal equipment, zero-g buildings, and so on.
    * **Not implemented, and worth a decision.** What *is* now charged is the atmosphere alone, at
      1.2 kg/m³ (`millennialSphereAirMassKg`) — the term every floored habitat already paid through
      its decks and this one didn't. That crosses over the 10 t/m² shielding at `3S/ρ` = **25 km**.
    * At the 10 kg/m³ this line asks for, the crossover is at **3 km** instead, which is *below* the
      current mean sphere radius of 4.86 km — so essentially every sphere on the map would become
      contents-limited and the type's population would fall much further than the 37% the air term
      cost it. That is a large enough swing to be a deliberate choice rather than a correction.
    * Note the crossover `3S/ρ` contains no material term at all. Unlike every other ceiling in this
      project, **no exotic material moves it** — which makes it the binding constraint on any
      far-future megasphere, where `r_max` has stopped mattering.
  * Population density is set as 1,000 m3 per resident. However, at larger sizes, the limiting factor is actually thermal radiation- if the population is too large, then they will not be able to radiate all their waste heat from the sphere’s surface area. So the population is set by either the 1,000 m3 volume limit, or whatever the maximum population is before the sphere reaches a thermal equilibrium above room temperature. (This means larger spheres are less volume-efficient.)
  * I’ve seen estimates from 1-10 kW per person for a space colony, going to pick a reasonable compromise of 5 kW
  * Also, the waste heat needs to account for solar radiation. Close to the sun, the equilibrium temperature just from sunlight might actually be above room temp- requiring a Saturn-like equatorial radiator ring to shed the excess.

* Modular station
  * The bottom of the size range: the hosts too small for a Millennial Sphere worth the name. Below a
    100 m sphere, its compartments would be ~33 m across and the "cities" on its strands tens of
    metres long — a building, not a city. So a host that can't afford a 50 m-radius sphere builds an
    ISS-like station instead: pressurised modules docked together, with solar arrays and radiators.
    In the catalogue that is hosts of roughly 20–80 m.
  * **Modules** are identical cylinders, 8 m across and 16 m long. That's twice an ISS module's
    diameter, since nothing here has to fit a launch fairing, and about Skylab's size. The host's mass
    buys as many as it can shield, each at the usual 10 t/m² over its whole skin (barrel and both ends),
    plus its pressure wall and air. That comes to 2 modules at the bottom of the band and ~60 at the top.
  * **Population** is the pressurised volume at **150 m³ per resident**: a spacecraft's allowance, not
    the 1,000 m³ of open sky a Millennial Sphere gives. The ISS gives each of its seven crew ~130 m³.
    At 1,000 m³, one module the size of the whole ISS would house less than one person. Stations
    come out at 11–330 residents.
  * **Not thermally limited.** Like any spacecraft it sheds all its heat (5 kW per resident) through
    radiators, edge-on to the Sun as a Millennial Sphere's radiator belt is, so there's no thermal load.
  * **Power:** solar arrays out to 5 AU, a fusion plant past that (sized as for a Millennial sphere). Every station in the current
    catalogue is inside 5 AU, since hosts this small are only catalogued nearby.
  * Rendered ISS-style:
    * **Modules** branch out from a root node on a cubic lattice, mostly along one main stack. They
      join through spherical nodes with docking tunnels, and end in domed caps. About 15% are
      glowing-green greenhouses.
    * **A truss** runs across the top on a pylon.
    * **Radiator wings** stand out level from the truss, edge-on to the Sun.
    * **Solar wings** hang above and below the truss's ends, outboard of the modules, facing the Sun.
      Each is two blankets on a mast, ISS-like.
    * Wing areas match the design's exactly. A fusion-powered station has no solar wings, and a
      reactor on a boom instead.
  * It is gated on the same host mass as the old smallest habitat (a 10 m sphere), so the floor below
    which nothing can be built hasn't moved. Introducing the type changed only the 4,525 small
    Millennial Spheres it replaced.

* Tented craters
  * Source: *The Millennial Project* by Marshall Savage
  * Resembles an unmodified asteroid, except that its craters have been covered over by transparent material, and the insides terraformed into a low-gravity ecosystem. Idk how easy this is to render though. If it’s nontrivial, just stick some domes at random on the asteroid surface.
  * Rendered as the host rock with a field of natural craters (bowls with raised rims) covering the enclosed fraction of its surface. Each crater's floor is terraformed land, under a tent anchored round its rim, with landing pads, solar arrays and the like on the bare rock between.
  * Population is based on the area of craters that have been enclosed in this way, times by some low density (low hundreds per km2).
    * That density is drawn per body rather than fixed, on the same curve the rotating types use — it thins with enclosed area and varies object to object, staying in the low hundreds throughout. See [distribution.md](distribution.md).
  * Ballpark estimate that this is about 20% of the total surface area.
  * Tented Craters keeps a 20 km floor: it roofs *individual craters*, so the body has to be big
    enough to have a crater field worth picking from rather than being one crater's worth of rubble.
    Tented Asteroid has no such need and now reaches down to 0.2 km — see its entry.
  * All asteroids >100 km in size are either this or Tented Asteroid, representing the impracticality of converting such large objects into habitats.

* Tented asteroid
  * In this variant, the entire asteroid has been enclosed in a transparent membrane above its surface, and the surface terraformed.
  * Rendered as the host rock, all of it terraformed land, inside a closed geodesic envelope of flat membrane panels standing a few percent of the radius clear of the ground, with a cable along every seam. It's the same tent construction as the tented craters, closed right round.
  * Population density is still low hundreds, but over the entire surface area of the asteroid.
    * True of the large bodies this entry was written about. It now reaches down to **0.2 km** hosts
      too, where three km² of ground under one membrane is a settlement rather than a landscape and
      the density curve asks for thousands per km². It walks from ~8,600/km² on a sub-km rock to
      ~220/km² on a dwarf planet.
  * **Reaches all the way down, unlike Tented Craters.** It is Asteroid Caves turned inside out —
    caves seal the voids inside a rubble pile, a tent seals the outside of one — and neither needs
    spin, a mass budget, or anything but a body to work with. There was never a reason for one to
    start at 0.2 km and the other at 20.
  * Uncommon at the small end all the same, and that is a weighting rather than a gate: on a small
    body a tent is a *poor* use of it. A tent gets you the surface, `πD²`, where a sphere or a cave
    system gets you what the body's mass can build, growing as `D³` — a Millennial Sphere on the same
    1 km rock has 26× the room. Above 20 km that stops mattering: the body is too big to spin and too
    compacted to hollow out, and a tent is the only thing left. So its share climbs with size:
    0.5% of sub-km bodies, 4% at 5–20 km, 28% above 100 km.

* Asteroid caves
  * This type of habitat leverages the low density of rubble-pile asteroids, which can be as much as 50% empty space.
  * The internal caverns of the asteroid have been transformed into a shirtsleeve, zero-g environment.
  * Population follows the same rules as for a Millennial Sphere: based on volume or thermal constraints, whichever is lower. Noting that only a fraction of the asteroid’s volume is available.
  * Rendered as the host rock, worked over with surface structures, with up to 4 **window wells** bored
    in as on the Robinson terrarium: a shaft through the rock, glazed where it opens into a cavern.
    * Inside, the rock is modelled as a rubble pile of 36 lumpy boulders, blended where they touch. The
      caverns are the gaps between them, and their walls are extracted as a surface (surface nets on a
      56³ grid). The boulders are scaled so the gaps take the design's `cavernVolumeM3` share of the
      rock, and the caverns stop at 75% of the rock's radius in every direction, so none breaks out.
    * The walls are terraformed land at the population's density over the wall area — fields, woods
      and towns, with no rivers or lakes, since there's no down for water to run toward. Up to 10 small
      artificial suns float in the widest gaps, each lighting its own cavern.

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
  * **How it's dug depends on the rock.** The excavations together take out about the body's extraction fraction of its volume, one mass driver standing at the middle of each.
    * A **solid** body (a monolith, or anything outside the 0.2–200 km rubble-pile range) is worked in terraced open-cut pits.
    * A **rubble pile**, nearly every host this size, can't be: it has almost no cohesion, so it won't hold a bench, and in its negligible gravity every scoop would throw loose regolith off into space. Its workings are smooth bowls **enclosed under tents**, the membrane keeping the dust in. That follows the large-scale mining concepts, which enclose and process (bagging, optical mining) rather than dig open pits. It's also the tented-craters look, which the two types share.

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
