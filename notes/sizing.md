# Size estimation

* This space civilisation sim assumes that many asteroids are converted into space habitats of various types. Habitat size can be estimated as a function of the asteroid type and size.
* First step in this algorithm is to procedurally generate the asteroid’s density, and from that and diameter, get its mass.
  * Model bulk density as `grain_density(type) × (1 − macroporosity(type, diameter))` rather than a fixed density per type — porosity (i.e. "how much rubble pile") is driven at least as much by size as by composition.
  * Grain density (the solid material itself, no voids): S/Q/V ~3.3 g/cm³ (ordinary chondrite/basalt), K ~3.0, C/B ~2.4, P/D/T ~2.0 (icier), M/X ~5.5–7.8 g/cm³ (scales with the Fe-Ni fraction from the composition table above).
  * Macroporosity by size regime (this pattern — not the exact numbers — is well-established, e.g. Carry (2012), "Density of asteroids"):
    * Very small (<~0.2 km): mostly monolithic collision fragments, too small to gravitationally reaccumulate. Porosity ~0–10%.
    * Rubble-pile regime (~0.2–200 km): the regime most of this dataset falls in. Porosity peaks here, higher for weaker/more fractured material: C/B/P/D/T ~30–40%, S/Q/V/K ~20–30%, M/X ~30–50% (counter-intuitively high — real measured M-types like Kleopatra imply even metal bodies are often loose rubble at this scale, not solid slugs).
    * Very large (>~200 km, dwarf-planet-adjacent): self-gravity starts compacting/differentiating the body, porosity drops back toward 0–10% (Vesta-scale).
  * Same interpolation approach as `generateSpectralType`'s distance anchors would work here: smooth curve vs diameter rather than a hard per-bucket jump.
  * That curve gives the **centre** of the distribution, not the answer. Porosity is drawn per body,
    normal with σ = 0.08 in absolute porosity points, clamped to 2–65%: a nominally 35% rubble pile
    lands anywhere from ~19% to ~51% at ±2σ. Real measurements scatter at least that widely within a
    single taxonomic class, because porosity records an individual body's collisional history, which
    is the one thing a size-and-type curve cannot know.
  * It matters most at the **Asteroid Caves gate**, which needs ≥25% void. The curve put stony bodies
    exactly on that threshold, so the gate was all-or-nothing per spectral type; now an S-type passes
    about half the time and a C-type nearly always. It also feeds bulk density, so every habitat's
    mass budget inherits the scatter — a 10 km C-type now runs 1,240–1,940 kg/m³ across its p5–p95.
* From the asteroid’s mass and type, habitat size can be estimated.
* The core assumption is that we want to maximise the total habitable space that we can get out of a given asteroid, given a particular habitat type (each of which has its own geometry).
* Most habitat types are dominated by the mass required for radiation shielding. As a simplifying assumption, we can take this to be 10 t per m2 of surface area.
  * To simplify things, we assume that each particular habitat type has a certain aspect ratio, making its required shielding mass a direct function of size.
  * For example, the Millennial Sphere is the simplest case- just a plain spherical shell of shielding.
* Rotating habitats also need to take into account the structural mass, as past a certain size, the structure itself will require more than 10 t per m2 of material just to maintain mechanical strength. We don’t want to go past this point, as then it means material is being wasted- adding extra wall thickness instead of habitable area.
  * **Implemented as one load relation, reused for every ring in the habitat.** A ring at radius `r`, inside a habitat whose 1 g floor is at `R`, has to hold up its own structure plus whatever payload sits on it. Hoop tension is `(ρt + m_p)·ω²r²`; setting that equal to `σ_allow·t` and substituting `ω² = g₀/R` gives the structural areal mass directly:
    * **`ρt = m_p · r² / (r_max·R − r²)`** — so a ring runs out of strength at `√(r_max·R)`, the geometric mean of the two radii.
    * At the hull itself (`r = R`) this reduces to `m_p·R/(r_max − R)`, which equals the payload exactly at **`R = r_max/2`**. That is precisely the "more than 10 t/m² of structure" point this bullet is about, so it becomes a real cap: **`R_useful = r_max/2`**.
    * Consequently `r_max` is *not* a size anything is built to. It's the radius at which a hull can only just hold **itself** together — no shielding, no soil, nobody — and the structural mass diverges there. An asymptote, not a wall.
  * The cap has to be written down explicitly rather than left to emerge from the economics, because spare host mass has no competing use in this model: "build the largest hull the budget affords" would otherwise spend without limit creeping toward the asymptote. Found the hard way — a 13 km metallic body was buying a 4.8 km² torus with 1.6×10¹² t of structure, ten thousand times its own shielding, to gain a few metres of radius.
  * Below about a quarter of `r_max` the whole term is a rounding error (11% of the shielding at `0.1·r_max`, 33% at `0.25·r_max`), which is why the old shielding-only estimate was fine for small habitats and only ever wrong for big ones. It reaches 1× at `0.5·r_max`, 4× at `0.8`, 19× at `0.95`.
* We also assume that all rotating ones have a further load from internal buildings, equipment, etc. Taken as **3.0 t/m² plus the air standing on the floor, on every floor including the outer 1 g surface** — built from its parts rather than left as a round number (and note the original "10 t per m3" here was a slip; an areal load is per m²):
  * 2.0 t/m² landscape — ~1.3 m of soil at 1,500 kg/m³.
  * 1.0 t/m² buildings and infrastructure, averaged over the whole floor rather than the built-up part of it.
  * air: `ρ·h` at 1.2 kg/m³, so **1.2 t/m² under a 1 km ceiling and 0.12 t/m² under a 100 m one** — the mass equivalent of the pressure drop across a sealed level, ~0.12 atm and ~0.012 atm respectively. This is the *sealed-level* figure; an open cylinder carrying a full atmospheric column would be 10.3 t/m² instead.
  * Total is therefore **4.2 t/m² at a 1 km ceiling and 3.12 at 100 m**. It was a flat 4.2 while every cylinder's ceiling was 1 km; it has to track the height now that the height is drawn per habitat (see [types.md](types.md)), or a shallow cylinder pays for air it doesn't contain.
  * The dumbbell's sphere floors carry this too, at their own 100 m spacing — 3.12 t/m². They used to carry nothing, which is the single biggest correction this model has had: see the Dumbbell entry in [types.md](types.md).
  * It carries structure like any other payload, by the same relation above. Charging it on inner levels but not on the 1 g surface would have made multi-level habitats look worse than they are, and would have costed the two floors of a Hempsell differently for no physical reason.
* The balance between structural and shielding mass will differ depending on the asteroid type, as that affects what materials the habitat can be built out of.
  * E.g. for types K, C, B, P, T, D, carbon can be used as the structural material in the form of carbon fiber, since this is way stronger than necessary, the limiting factor will be how much silicate or ice is available to make up the shielding mass.
  * Metallic asteroids can probably assume the shielding and structure are the same thing. So the size is set at the point where the required wall thickness to support 1 g spin gravity is equal to 10 t per m2. This is a function of material properties.
  * Stony asteroids pattern like the carbon-rich ones:
    * Raw stone/basalt (the silicate fraction of S/Q/V/K) has poor tensile strength (~10–30 MPa) despite being fine in compression — it can never be the load-bearing member of a spinning hull, same problem carbon-rich types have with raw regolith.
    * S/Q/V/K happen to carry 15–25% Fe-Ni metal (see composition table). That's the resource they use the way C/B/P/D/T use their carbon fraction: refine it into steel/alloy for the structural skeleton, and let the majority silicate fraction serve as pure inert shielding mass (crushed rock, no processing needed).
    * So mechanically S/Q/V/K group with the carbon-rich family, not with M/X: the structural material comes from a minority fraction, refined, while the majority mass is raw shielding.
    * Only M/X are metal-dominant enough (≥40% Fe-Ni) that it's simplest to treat structure and shielding as the same forged/sintered Fe-Ni material, per the bullet above. Useful mechanical shortcut: for a thin rotating shell, hoop stress σ = ρ·g·r is *independent of wall thickness* (same relation that caps flywheel rim speed or a space-elevator cable), so the crossover radius is just `r_max ≈ σ_allow / (ρ_metal · g)` — σ_allow being forged Fe-Ni's working tensile strength (yield roughly 250–400 MPa, divided by a safety factor), ρ_metal ~7800 kg/m³. That's a constant you compute once per material and reuse, independent of the 10 t/m² shielding figure.
    * Important consequence of r_max being a pure material/spin constant, independent of mass: since the mass-derived radius grows with the asteroid (∝ mass^0.5 ∝ diameter^1.5), while r_max doesn't grow at all, there's a fixed **crossover diameter** per material where the two curves cross. Below it, the habitat is mass-limited (bigger rock → bigger habitat, as normal). Above it, it's permanently structure-limited: the habitat plateaus at **`r_max/2`** regardless of how much bigger the source asteroid gets — extra mass beyond that point just becomes surplus/exportable material, not more habitable area. (Originally written as a plateau at `r_max`; halved once the structural term above was actually charged.)
    * Caveat found via a worked Stanford Torus example (500 m asteroid, 1g, 10 t/m² shielding): with a *steel* skeleton (σ_allow ~150 MPa raw/lightly-refined meteoritic iron), r_max comes out to ~1.96 km — and the crossover diameter for steel works out to only **~470–480 m**. So steel does **not** get the same free pass carbon fiber does (carbon fiber's r_max was ~95.6 km in the same example, crossover diameter ~8.2 km, a ~65× margin at the 500 m test size) — practically every realistic habitat-candidate asteroid above ~500 m is *already* past steel's crossover, meaning every M-type (or steel-skeleton S/Q/V/K) habitat converges on the same fixed ~1.96 km torus (~96,600 population) no matter whether the source rock is 500 m or 50 km.
    * Decision: use **basalt/silicate fiber** instead of steel as the structural material for S/Q/V/K, drawn from their majority silicate fraction rather than refining out the minority metal. Continuous basalt fiber: tensile strength ~4.8 GPa at ~2700 kg/m³ → specific strength ≈1.8×10⁶ J/kg, in carbon fiber's league and ~30–50× better than steel's ≈3–5×10⁴ J/kg. That puts S/Q/V/K's crossover diameter out at the same **~8.2 km** fiber-tier ceiling as the carbon-rich family, instead of ~480 m — so they now scale with asteroid size the way C/B/P/T/D already do, rather than plateauing into an identical fixed-size torus almost immediately. It's also simpler to produce than steel — melt-and-draw straight from the majority silicate, no smelting/magnetic separation of the minority metal fraction needed — matching real ISRU proposals for basalt fiber from asteroidal/lunar regolith.
      * The two bullets above are the original decision record, and their crossover figures (~480 m steel, ~8.2 km fiber) predate the structural-mass term — see the worked torus below for the current values. The decision itself is untouched by that: it rests on the ~30–50× specific-strength gap between steel and fiber, which is a material property and moves with neither the ceiling nor the load terms.
      * Tradeoff: basalt fiber is brittle like fiberglass and needs a matrix to behave as a real composite. S/Q/V (unlike K, which has ~25% carbon) have essentially no carbon in the table for a resin, so this implies either an imported/synthesized binder, or a sintered mineral/glass matrix instead.
* **Maraging steel and PBO (2026-10-18).** Two further refinements to which material a host's structure is made from — strength numbers only; shielding is unaffected and names no material.
  * **M/X → maraging steel.** The metal tier was crude forged meteoritic iron (150 MPa allowable), which is what made every M/X habitat converge on the same ~2 km torus. Maraging steel (grade 250, Fe-18Ni-8Co-5Mo) is iron-nickel with cobalt — meteoritic metal is already most of the way there and needs topping up with Co and Mo rather than alloying from scratch. 1.7 GPa yield over a safety factor of 2 → 850 MPa at 8000 kg/m³ → `r_max ≈ 10.8 km`, 5.5× the old figure. Still ~8× under fiber, so metal hosts remain a poor habitat choice — the trap is shallower, not gone.
  * **D/P/T → PBO fiber.** The organic-rich bodies (30–35% carbon, with nitrogen and oxygen in their organics and ices) can make a rigid-rod polymer, the strongest fiber that feedstock offers. PBO is 5.8 GPa ultimate at 1560 kg/m³; taken over a safety factor of **2.5**, not 2, because polymers lose strength under permanent load (stress rupture) and to moisture, and a hull is loaded for its whole life → 2.32 GPa → `r_max ≈ 151.6 km`, 1.7× carbon fiber. UHMWPE was rejected: higher specific strength on paper, but it creeps under sustained load badly enough that a realistic safety factor erases the advantage. Aramid was rejected as simply weaker than PBO from the same feedstock.
  * Net effect: total settled population 11.89 T → 12.14 T (+2.1%). Four of the golden habitats (all X-type) changed type — a stronger hull makes bigger designs eligible on the same rock — and no non-metal row moved.

### Worked algorithm: Stanford Torus

* Geometry (per the classic-design assumptions above):
  * Major radius `R` set so 1 g spin gravity holds at the deck: `g = ω²R`.
  * Tube (minor) radius `r = 0.1·R` similar to original 1970s Stanford Torus paper.
  * Habitable deck width ≈ tube diameter = `0.2·R` (simplifying stand-in for the walkable arc of the tube's cross-section).
  * ~~Total shielded skin area (torus surface area) = `4π²·R·r = 0.4π²·R² ≈ 3.95·R²`.~~ **Amended: the tube is flattened.** With the deck slung across a round tube's middle, everything under it was enclosed and shielded for nothing — at a 45 km radius, a 9 km-deep void. Pressure doesn't demand the round section at that scale (1 atm in a 4.5 km tube is ~0.5 t/m² of fibre in hoop tension, against 10 t/m² of shielding), so the cross-section is now a **shallow valley** `2r` wide — level across the middle at the spin radius, rising `0.3r` toward the axis at its edges as `0.3r·b⁴` (`stanfordValleyRise`) — under a **semicircular glass arch** of radius `r`. The land lies in the valley and the hull follows the same curve just beneath it: from outside, a rounded bowl under a glass dome. Swept round the axis, each part at its own radius: the bowl `∫2πρ√(1+ρ′²)dy ≈ 1.36·R²` (integrated numerically), the arch `0.2π·(0.97π − 0.2)·R² ≈ 1.79·R²` — **≈ 3.15·R²**, a fifth less than the round tube, for the same land. (An interim version had a flat floor and vertical side walls, ≈ 3.42·R²; the bowl is both cheaper and more distinctive.)
  * Habitable floor area = `2πR × 0.2R = 0.4π·R² ≈ 1.257·R²`.
* Steps:
  1. From the asteroid's diameter and type, get bulk density (`grain_density × (1 − macroporosity)`) and mass.
  2. Get the shielding-eligible mass:
     * Fiber- and polymer-tier types (S, Q, V, K, C, B — basalt or carbon fiber; P, T, D — PBO fiber): ≈100% of mass. The fiber skeleton's own feedstock need is a rounding error (see the ~65× margin found in the worked example), so it isn't worth splitting off for a sizing estimate.
     * Metal-tier types (M, X): just the Fe-Ni metal fraction (≥40% of mass) — this is both the shielding and structural material (the structural share refined to maraging steel); the silicate/sulfide gangue is a separate byproduct, not used here.
  3. Required mass at a trial radius `R` — three terms now, not one:
     * shielding: `10,000 kg/m² × 3.15·R²` (was `0.4π²·R²`, the round tube)
     * internal load: `4,200 kg/m² × 0.4π·R²` (the habitable floor, not the shielded skin; 4,200 because a torus doesn't stack and so sits at the default 1 km ceiling)
     * structure holding each of those up, per the load relation above — at the hull both sit at `r = R`, so both are multiplied by `R/(r_max − R)`.
  4. Material ceiling: `r_max = σ_allow / (ρ_material · g)` — a property of the structural material and spin gravity alone, independent of the asteroid entirely.
     * Polymer-tier (PBO fiber, ρ 1560 kg/m³, σ_allow 2.32 GPa): `r_max ≈ 151.6 km`, so `R_useful ≈ 75.8 km`.
     * Fiber-tier (carbon or basalt fiber, ρ ~1600–2700 kg/m³, σ_allow ~1.5–2.4 GPa): `r_max ≈ 90.6 km`, so `R_useful ≈ 45.3 km`.
     * Metal-tier (maraging steel, ρ 8000 kg/m³, σ_allow 850 MPa): `r_max ≈ 10.8 km`, so `R_useful ≈ 5.4 km`. (Crude forged Fe-Ni at 150 MPa / 7800 kg/m³, the original metal tier, gave `r_max ≈ 1.96 km` — see *Maraging steel and PBO* below. Figures in this file quoting 1.96 km / 980 m for metal-tier predate that change.)
  5. Actual radius: the largest `R ≤ R_useful` whose required mass fits the budget. Required mass rises monotonically with `R` (and diverges at `r_max`), so a bisection always brackets it; there is no closed form once stacked levels are in play, so the same solve is used for every geometry.
  6. Floor area = `0.4π·R²`; population = floor area (km²) × the habitat's own sampled density — which is centred on that floor area, not fixed, so a bigger habitat is also a thinner one. See *Density is a separate draw* in [distribution.md](distribution.md).
* Crossover diameter (where the habitat first reaches `R_useful` and stops scaling with the source rock): **~0.37 km** metal-tier *(crude Fe-Ni; roughly 1.2 km with maraging steel, scaling as `R_useful^(2/3)`)*, **~5.7 km** fiber-tier, at C-type density (0.39 and 6.1 km as a round tube: less to shield, so it plateaus on slightly smaller rocks). Below the crossover, bigger asteroid → bigger torus; above it, every asteroid of that material tier converges on the same fixed-size torus, and the extra mass is just surplus.
  * These are ~0.83× the figures this section originally carried (~480 m and ~8.2 km), and the shift is worth following: halving the ceiling cuts the mass needed to reach it by 4×, but the structural term at the ceiling doubles it back and the internal load adds ~13% more, for a net ~0.57× mass → ~0.83× diameter. So charging structure makes habitats plateau on *smaller* hosts, not larger ones.

### Worked algorithm: O'Neill Cylinder

* Geometry:
  * Radius `R` set for 1 g at the inner surface, same as the torus.
  * Length `L = 4 × diameter = 8·R` (4:1 aspect ratio).
  * Lateral (curved) surface area = `2πR·L = 16π·R²`; two end caps add `2π·R²`.
  * Classic ONC alternates land/window strips along its length — half the lateral area is windows (no shielding mass, not habitable), half is land (shielded, habitable). End caps are structural/shielding only (docking, low-gravity — not counted as habitable land).
  * Shielded area = `0.5×16πR² + 2πR² = 10π·R²`. Habitable land area = `0.5×16πR² = 8π·R²`.
* Steps: identical to the torus algorithm above, just swapping in this geometry:
  1–2. Same mass and shielding-eligible-mass steps as the torus.
  3. Required mass at a trial radius `R`: shielding `10,000 kg/m² × 10π·R²`, internal load `4,200 kg/m² × 8π·R²`, and the structure holding both.
  4. Material ceiling `r_max` — **identical values to the torus** (it's a material/spin property only, not shape-dependent): ~151.6 km polymer-tier, ~90.6 km fiber-tier, ~10.8 km metal-tier (was 1.96 km before maraging steel), so the same `R_useful = r_max/2` applies.
  5. Actual radius: same bisection as the torus, capped at `R_useful`.
  6. Land area = `8π·R²`; population = land area (km²) × the habitat's own sampled density. (The fixed ~3,000/km² this step used to specify, against the torus's 20,000/km², is gone: density is drawn per habitat and centred by floor area, so the cylinder reads sparser than the torus because it is bigger, not because it is a cylinder.)
* Comparison to the torus: for the *same* shielding mass, `R_torus / R_ONC = √(100,000π / 4,000π²) = √(25/π) ≈ 2.82` — the torus reaches a far larger radius. Careful, though: that's a comparison of *radii*, not of area. The ONC's area coefficient (`8πR²`) is 20× the torus's (`0.4πR²`), which more than cancels the 2.82× radius advantage — per tonne of shielding the ONC actually delivers **~2.5× more habitable area** (0.80 m² per shielded m² vs the torus's 0.32 — 0.40 since the torus's tube was flattened, which narrows this to ~2×). The torus only wins once population *density* is applied: 20,000/km² urban vs ~3,000/km² mixed puts it **~2.65× ahead on people per tonne**, while remaining well behind on room per person. So the two aren't ranked — the torus is the dense-city option, the cylinder the spacious one. See [distribution.md](distribution.md) for the population-per-tonne ranking across all geometries. Since mass ∝ diameter³, the 2.82× radius gap also means an O'Neill Cylinder needs about **8× the mass (≈2× the diameter)** of a torus to hit the same ceiling — so its crossover diameters are roughly double the torus's: **~1.04 km** for metal-tier, **~16.2 km** for fiber-tier.

### Worked algorithm: multi-level cylinders

* The observation this starts from: in a cylinder, only a small fraction of the host's mass ends up as load-bearing structure — the rest is shielding. Shielding is bought once, for the *outside* of the habitat. So extra floors hung inward of the 1 g surface need no additional shielding at all, only their own structure and internal load.
* **Applies to the artificially-lit cylinders only: Kalpana and Hempsell.** The O'Neill lights its interior through the hull, and a floor hung inward would shade the one below it — it stays single-floor. The torus and Bernal sphere aren't cylinders; the Diskworld is already tiered by its own definition (see below). (The O'Neill ceiling subtype used to stack too, and was the best of them at it — see the note in [types.md](types.md) on why it no longer exists.)
  * This falls out neatly for one of the two: types.md already gives the Hempsell "a transparent ceiling at approximately 1 km height above the 1 g surface". A level *is* that sealed layer, repeated inward, and a Kalpana gains the ceiling it already had.
  * **The Hempsell's ceiling is capped at 0.25R** once its radius is known (`maxCeilingFraction`). That ceiling is the transparent one over its open vacuum core, so it sets how wide the core is: with a full 1 km draw on a small hull, the core all but closes and the habitat is a Kalpana with a pinhole skylight. The cap never changes whether a habitat stacks, because levels only run inward to 0.8R and a ceiling over 0.2R has no second floor anyway. It changes a small single-floor Hempsell's ceiling, and so the air on its floor (`internalLoadKgPerM2`).
* Geometry:
  * Spin gravity is linear in radius at fixed ω, so a floor at radius `r` feels `g·r/R`. Levels run from `R` inward to **`0.8R`** — the 0.8 g line. Below that the floors stop feeling terrestrial, which is the point of a cylinder, and a structure tiered the whole way to the hub is a Diskworld.
  * Spacing equals the ceiling height, which is **drawn log-uniformly over 100 m – 1 km** per habitat (see [types.md](types.md)). 1 km is the generous landscape reading; 100 m is an arcology's storeys.
  * Floor area at radius `r` is `2πr·L`, with `L` the cylinder's own length. Level count is `⌊0.2R / h⌋`, so the smallest radius that gains a level is `5h` — **5 km at a 1 km ceiling, 500 m at 100 m**. The fiber ceiling at `R = 45.3 km` gives 9 extra levels at 1 km spacing and 90 at 100 m.
* Each level must be **its own pressure vessel**. This isn't optional: one connected atmosphere through a deep stack would leave the innermost level at ~0.25 atm (8.4 km scale height), and would also put the full 10.3 t/m² atmospheric column on the outer hull instead of 1.2 t/m² per sealed level. Sealing per level is what makes the air term cheap.
* Sizing: unchanged in shape — each level is just another ring in the required-mass sum, carrying its ceiling's internal load (`3,000 + 1.2h` kg/m²) plus `m_p·r²/(r_max·R − r²)` of structure. Because an inner level sits well inside `√(r_max·R)`, its structural surcharge is much smaller than the hull's, which is exactly why stacking is cheaper than growing.
* What it buys, per m² of floor: a level costs 4.2 t/m² plus structure, where extending the 1 g surface costs 10 t/m² of shielding × the geometry's shielded-to-habitable ratio — 17.7 t/m² for a Kalpana, 16.3 for a Hempsell — *plus* the same 4.2 and its own structure. Roughly a 3–4× better exchange rate, and it does not have to be paid before the habitat exists.
* Habitable area per shielded m², at the fiber ceiling (compare the flat figures in [distribution.md](distribution.md)'s efficiency ranking):

  | Type | single floor | at `R_useful`, 10 floors |
  |---|---|---|
  | Kalpana | 0.57 | **5.09** |
  | Hempsell | 0.62 | **5.54** |

* **Stacking is a coin flip, not the optimum.** Whether a habitat that *could* stack actually does is rolled per object at 50/50 — see "the level roll" below.
* Host size that first earns a second floor (C-type density): **Kalpana ~1.9 km, Hempsell ~2.0 km.** Metal-tier hosts never qualified while their `R_useful` was 980 m, well under the 5 km a 1 km spacing needs. With maraging steel it is 5.4 km — just past that line, so a large metal host can now stack a second level at a 1 km ceiling (and more at the shorter drawn ceilings), though nowhere near as many as a fiber-tier one.
* Net effect across the dataset: the structural term alone costs roughly a third of all rotating capacity, and the levels earn most of it back. Total settled population moved 88.98 T → 92.25 T (+3.7%).

#### The level roll

* The two designs are both legitimate builds of the same rock, and the mass budget is the thing being spent either way. Stacking trades spin radius for floors; the single-level alternative puts the same mass into hull and gets one enormous 1 g surface.
* **Stacking wins on area every time** — 1.6× at the smallest host that can do it, rising to 9× at the structural ceiling. So it cannot be left to the economics: "maximise area" means every large Kalpana on the map is the same stacked cylinder, and the variety disappears.
* So it's **a 50/50 roll per habitat**, the same kind of decision as the rotating/zero-g family split — a setting choice, recorded as one, rather than a derivation. A civilisation that builds for the view from a single 1 g floor, spending its host on radius and leaving the surplus unused, is the more interesting neighbour.
* Worked example — Kalpana on a 6 km C-type, the same budget both ways:

  | | Spin radius | Levels | Floor area |
  |---|---|---|---|
  | Stacked | 21.5 km | 5 | 17,040 km² |
  | Single floor | 26.4 km | 1 | 5,708 km² |

* Across the map, ~31,700 habitats are large enough for the roll to decide anything. The two populations come out genuinely distinct: stacked ones average an 11.3 km radius and 14,314 km² of floor, single-level ones a 12.9 km radius and 5,074 km².
* **The intent falls back when it can't be realised.** Required mass steps up discontinuously the moment the first level appears, so a budget landing inside that step would otherwise solve to just under the 5 km threshold — a habitat that paid the stacking price and got a single floor anyway, *smaller* than the single-level design would have built. A stacking intent that fits no level re-solves as single-level.
* Rolled from its own seed stream, for the same reason `rotatingPopulationDensity` has one: the sizing stream's first value is the O'Neill hull count, which the eligibility gate re-derives independently, so a draw inserted ahead of it would silently desync the gate from the sizing.
* The roll changes no habitat *types* — the eligibility gate asks about a 224 m hull, far below the 5 km threshold, and the crossover weighting uses a shielding-only proxy. It is purely a sizing decision, so the precomputed type assignment is unaffected by it.

### Worked algorithm: Dumbbell — the tether

* The one rotating type whose spin radius is not a habitat dimension: spheres swing on a tether, so
  it reaches 1 g at 2 rpm from a host far too small for any other spin design. Two things about that
  tether were unmodelled, and both mattered.
* **Its length sets the gravity gradient across a sphere.** With the sphere's outer face at 1 g, its
  inner face sits at `1 − 2/ratio` g. The tether was fixed at 3× the sphere radius, i.e. **0.67 g to
  1.33 g across a single sphere** — a 2:1 range, and the reason the type was given a weightless
  population rule in the first place: with that much variation there is no coherent floor to stand
  on. It is now **10×**, which puts the whole sphere inside the same 1.00–0.80 g band the multi-level
  cylinders keep their floors within.
* **It is a 1 g rotating structure, so `r_max` applies to it** — and it was the only one in the model
  never checked against its own material. Spin radii ran to 593 km against carbon fiber's 90.6 km,
  and 83.5% of metal-tier dumbbells were past their material's limit outright.
* A tether is nonetheless the one rotating structure that legitimately *can* pass `r_max`, because
  it can be tapered: hold the stress at `σ_allow` everywhere and the cross-section grows toward the
  hub. That is the space-elevator result, and it costs exponentially. For a constant-stress tether
  spun so its tip sits at 1 g, `A(r) = A_tip·exp[(T² − r²)/(2·r_max·T)]`, and integrating ρA along the
  arm gives

  > `m_tether / m_payload = √π · u · e^(u²) · erf(u)`,  with `u = √(T / 2·r_max)`

  | Tether length | Mass, as a multiple of the spheres it swings | Taper ratio |
  |---|---|---|
  | 0.1 × `r_max` | 0.10 | 1.1× |
  | 1 × `r_max` | 1.41 | 1.6× |
  | 2 × `r_max` | 4.06 | 2.7× |
  | 5 × `r_max` | 33.3 | 12.2× |
  | 10 × `r_max` | 587 | 148× |

* **So there is no wall, only a bill**, which is deliberately the same shape the hulls get from the
  ring relation: the mass budget self-limits rather than a hard cap clipping the type at a
  threshold. Sphere radius is solved by bisection against `shells + tether ≤ host budget`, so it now
  grows roughly as `budget^¼` at the large end instead of `budget^½` — a 100,000× richer host buys a
  42× bigger sphere where it used to buy a 316× one.
* Measured across the map: sphere radius maxes at **40 km** rather than 198, spin radius at **401 km**
  rather than 593, the tether outweighs its own spheres on **25.9%** of dumbbells, and **23.5%** still
  reach past `r_max` — allowed, but paid for. The type's population falls from 3.46 T to **1.05 T**.
### Worked algorithm: Dumbbell — the floors

* Once the tether ratio put a whole sphere inside 1.00–0.80 g, the case for populating it by
  weightless volume went away, and notes/types.md had always said "each sphere is divided up into
  floors". It now is.
* **Geometry.** Level surfaces in a tethered sphere are cylinders about the spin axis — near-flat at
  a 10:1 tether. Slicing at spacing `h`, the floor at height `x` from the sphere's centre has area
  `π(r² − x²)`, and integrating over the diameter gives a total of exactly

  > **`floor area = V / h`**

  the same relation the multi-level cylinders have, which is what makes the two types comparable at
  all.
* **Spacing is 100 m**, the bottom of the range the cylinders now draw across, and that is the
  point: a cylinder level can be an open landscape with a sky, a dumbbell sphere is always a tall
  arcology with real storeys. A 39 km sphere comes out with 786 floors.
* **Those floors carry mass** — the same `3,000 + 1.2h` internal load a cylinder deck pays, so
  3.12 t/m² at 100 m. This is the correction that matters most in the whole model, and it was missing:
  * The cluster was charged for its *shells alone*. Floor area is `V/h`, i.e. `r/300` times the shell
    area, so a 3 km sphere was getting ten times its shell area in uncosted living space — and the
    advantage grew linearly with radius while a cylinder's structural surcharge grew *against* it.
  * Measured: the type bought floor at **0.61 m²/t** against a Kalpana's 0.08, needed **1,422 t of
    structure per resident** against 6,019, and held **77.2% of all rotating residents**.
  * Charging the decks changes the type's scaling, which is the real fix. Shells go as `r²` and decks
    as `r³`, so past `r ≈ 960 m` (where `10.4·r` overtakes the 10 t/m² shell) the decks dominate,
    affordable radius grows as `budget^⅓` rather than `^½`, and floor area becomes **linear** in host
    mass instead of superlinear. Floor per tonne is then bounded by `1/internal load`.
  * After: **0.13 m²/t**, 5,270 t per resident, **34.7%** of rotating residents, mean sphere radius
    1.30 km rather than 2.13. Still the largest single rotating type, which is right for the only one
    that reaches 1 g on a host no cylinder can spin.
  * **No hoop-tension term on those decks**, unlike a cylinder's rings. A deck inside a sphere is a
    plate carried by the shell, which is carried by the tether — so `tetherMassRatio` is what prices
    it, now against shells *plus* decks rather than shells alone. Charging the decks hoop tension as
    well would also put a hard wall at `T = r_max`, where `ringStructuralMassKgPerM2` diverges,
    destroying the "no wall, only a bill" property above.
* **Density is the same curve every other spin type uses** — which is the whole reason for the
  change. Applied to cluster floor area it produces exactly the gradient the type needed: a 200 m
  sphere pins against the 30,000/km² arcology clamp, a 40 km one settles at ~1,100/km², garden
  suburb. The dumbbell is no longer the one spin-gravity type exempt from the ceiling.
* **Heat rejection stays as a hard ceiling** over the top, at the full physical capacity — *without*
  the `zeroGOccupancy` term the weightless types carry. That term answers "how full is this built",
  and the density draw now answers the same question; applying both would discount one decision
  twice. It binds on 2.7% of dumbbells, all at the large end.
* Consequence worth being explicit about: this **raised** the type from 1.05 T to **2.64 T**, where a
  first pass that kept occupancy on the thermal ceiling would have cut it to 0.81 T. The volume rule
  had been suppressing dumbbells through a mechanism built for weightless habitats; removing that
  and pricing them like the spin-gravity habitats they are puts them at 30.4 M residents per object
  against a Millennial Sphere's 26.0 M — two comparable designs now costed comparably.
* What binds, across the map: host shielding mass **67%**, tether mass **31%**, heat rejection **1%** (was 73.1 / 24.2 / 2.7 before the decks were charged — heavier clusters reach 1 g on shorter tethers relative to their mass, so the tether binds more often and the thermal ceiling almost never).

### Worked algorithm: the megastructures

* **Exotic tiers.** `r_max = σ_allow/(ρg)` is material-only, so it is the one number that changes:
  90.6 km for carbon/basalt fibre, **2,352 km** for CNT fibre (30 GPa allowable at 1300 kg/m³) and
  **3,012 km** for graphene (65 GPa at 2200). Both are literature ultimates halved, the same safety
  factor this document applies to Fe-Ni's yield and carbon fibre's tensile strength.
* `R_useful = r_max/2` therefore reaches **1,176 km** and **1,506 km** — and note that under the
  existing rules this ceiling is *geometry-independent*: a torus, a cylinder and a disk all stop at the
  same radius, because the crossover is about the hull holding itself up, not about its shape. What
  geometry changes is the mass and floor area obtained there, not the limit.
* The published designs sit inside it untuned: a 1,000 km Bishop ring is 85% of CNT's `R_useful`
  (structural surcharge 0.74× payload), a 460 km McKendree cylinder 39% (0.24×).
* Rotation is a non-issue at this scale — 33.4 and 22.7 minutes per revolution, three orders of
  magnitude inside the 2 rpm comfort ceiling, which is a *floor* on radius and never a cap.
* **Both are authored, never generated**, and that is enforced by a gate rather than a weight: the
  weight table is read as `BASE_TYPE_WEIGHT[type] ?? 1`, so leaving a type out of it grants weight
  *one*. The `.bin` assets are byte-identical before and after adding them, which is the proof.
* **The Bishop ring pays no shielding.** A full atmospheric column is `P/g₀` = 10,329 kg/m², within 3%
  of the 10 t/m² of regolith every roofed type buys — so its own sky is the radiation shield, and the
  mass is breathable air rather than dead rock. Its floor therefore carries that whole column instead
  of a sealed level's `ρ·h`, exactly the case the internal-load section above already anticipated.
  Result: 72.8 Tt for a 1,000 km ring. The McKendree cylinder is now open the same way and pays no
  shielding either, but a single-level 460 km cylinder costs 220.3 Tt: its open surface runs ten radii
  along the axis and carries the full column over all of it (177.2 Tt of the total is that load).
* **The McKendree cylinder's level count dominates everything.** At 460 km the 0.8 g line is 92 km in:

  | ceiling | levels | floor area (pair) | residents |
  |---|---:|---:|---:|
  | 1 km | 93 | 2.23×10⁹ km² (4.4 Earths) | 2,239 B |
  | 2 km | 47 | 1.12×10⁹ km² | 1,124 B |
  | 5 km | 19 | 4.56×10⁸ km² | 256 B |
  | unstacked | 1 | 2.66×10⁷ km² | 28 B |

  (Re-derived when the type became open to its axis: the open surface is now the whole lateral wall
  rather than half of it, which doubles the unstacked figure and adds a little to every stacked one.)

  A 1 km ceiling would put a quarter of the entire civilisation inside one object. The authored fleet
  uses the 5 km ceiling, stacked and single-level in a 3:4 mix, which is also what the type's own
  50/50 stacking argument would produce.

### What limits the fleet

* **Not material, once you look past the inner system.** Summing every Mining Remains body in the
  catalogue — 177,757 of them, the only material in this model that was ever *exported*, since every
  ordinary habitat is built from its own host's mass — gives 73,495 Tt of rubble, 9,140 Tt of carbon
  and 7,547 Tt of water. Against that the fleet is bounded at a few dozen, and the binding term is
  volatiles rather than carbon or bulk, because a McKendree's air demand is set by its enclosed volume
  (and is therefore *independent of deck spacing* — more decks each hold a thinner column).
* But that pool is **0.006% of the carbon in the catalogue**, and essentially 0% of the outer system:
  the catalogued Kuiper and Scattered Disk bodies alone hold 144 million Tt of carbon and 121 million
  Tt of water, which is ~180,000 Galileo-class cylinders. Mass concentrates in the largest bodies, and
  those *are* catalogued, so this conclusion needs no debiasing — which matters, because this document
  deliberately declines to debias the outer system at all.
* So the Mining Remains total measures **how much mining has happened**, not how much material exists,
  and it is not the constraint. The real one is demographic: what share of the civilisation should live
  in megastructures. The fleet is sized to **~10%** — comparable to the gas giants' 12.6%, well under
  the main belt's 68% — which costs 4,249 Tt of carbon, 46% of what has already been mined.
* The dial is the number of *stacked* McKendrees. Each is ~255 B residents, 2.2% of the map on its own;
  Bishop rings are 3–32 B and are effectively landmarks. Doubling the rings barely moves the total,
  while a fourth stacked cylinder adds a full 2%.
* Megastructure atmospheres being Kuiper-sourced is a worldbuilding consequence worth noting: the
  census currently has only 1.3% of KBOs mined against 15.4% in the belt, so the supply chain implied
  here is not yet visible in the distribution.

### Worked algorithm: Robinson Terrarium

* Deliberately breaks from the other rotating types' fixed-1 g assumption, to keep it mechanically distinct: instead of solving for a max radius at a fixed gravity, this fixes the radius (whatever the source asteroid is) and solves for the max gravity it can sustain — so **bigger asteroids get progressively lower cavity gravity** rather than plateauing at a fixed size.
* Disregard the macroporosity step, we are assuming Terraria only get built from objects that are already solid. Suitable asteroids are rare, making this habitat type quite uncommon. I’m assuming that there are some in that 0.2-200 km size range that are solid, just not many.
* Geometry: cavity diameter = 0.5 × asteroid diameter (`f = a/b = 0.5`, arbitrary but a reasonable match to the novel's "walls at least 2 km thick" on its larger examples).
* This is the same annular-rotating-disk physics behind the crossover-diameter idea above, just solved for the other variable — instead of fixing `g` and finding max radius, fix the asteroid's radius `b` and find the max sustainable spin, then read off whatever gravity results at the cavity wall:
  * `g(f) = [f / (1 + 0.212·f²)] × 4σ_allow / ((3+ν)·ρ·b)`, with `b` = asteroid radius, `f` = cavity/asteroid radius ratio, `ν ≈ 0.3`.
  * At the chosen `f = 0.5`, this simplifies to `g ≈ 1.15 × σ_allow / (ρ · D_asteroid)` — literally the torus/cylinder's `r_max = σ_allow/(ρg)` formula rearranged, same material constants, just solving for `g` given a fixed `D` instead of for a max `D` given a fixed `g`.
* Below a per-material **crossover diameter**, there's enough strength margin to just target a full 1 g like the other habitat types; above it, gravity is capped by material strength and falls off as `1/D_asteroid`:
  * Raw rock (unrefined — no fiber reinforcement, that's the whole "just spin it" appeal — σ_allow ~7.5 MPa, ρ ~3300 kg/m³): crossover ~267 m. A 10 km rock terrarium only reaches ~0.03 g at the cavity wall.
  * Raw Fe-Ni metal (Niven's actual "blown metal" version, σ_allow ~150 MPa, ρ ~7800 kg/m³): crossover ~2.26 km. A 10 km metal terrarium reaches ~0.23 g; a 50 km one, only ~0.045 g.

### Worked algorithm: Diskworld

* Core difference from the Torus: instead of using a thin ring near the rim, the whole disk out to the rim is habitable. "Levels" (spaced `min(50 m, 0.1·R)`, minimum 5 m) are concentric radial bands partitioning that one flat area into roughly-constant-gravity zones — they don't stack to multiply the area, since gravity varies continuously with radius and a single floor can't span zero-g at the hub to 1 g at the rim.
  * Not to be confused with the stacked levels of a multi-level cylinder above, which *do* multiply area: those are concentric floors at one radius each, all within the 1–0.8 g band, and the Diskworld's "levels" are radial bands of a single surface spanning the full gravity range. Keeping the Diskworld out of the stacking list is what keeps the two types distinct.
* Habitable area = the full disk = `π·R²`, vs. the torus's `0.4π·R²` — **2.5× the area at the same outer radius R.**
* That comparison isn't free, though: the torus only shields one thin curved skin (`0.4π²·R² ≈ 3.95·R²` as a round tube; ≈ 3.15·R² flattened), while Diskworld has to shield *both flat faces* of the disk (`2π·R² ≈ 6.28·R²`, ignoring the thin rim edge) — a much bigger shielded area per unit of R. So for the same shielding-mass budget, Diskworld can't reach as large an R: `R_disk = R_torus × √(3.95/6.28) ≈ 0.79·R_torus`.
* Working that through the area formulas, the net gain **for the same source asteroid** is smaller than the same-radius figure suggests: **Diskworld ≈ 1.57× the habitable area of a Torus**, not 2.5×.
  * Concrete check, reusing the 500 m carbon-rich (C-type) mass-limited example from the torus section (shielding mass 81.7 Mt): Torus → R = 1.44 km, area = 2.60 km². Diskworld with the same shielding mass → R = 1.14 km, area = 4.08 km². Ratio 4.08/2.60 = 1.57, as expected.
  * `r_max` itself is unchanged (same material/spin-gravity property, independent of shape), so the same crossover-diameter logic applies — Diskworld's crossover is about 1.17× the torus's (from `(6.28/3.95)^(1/3)`), i.e. slightly larger asteroids needed to hit the structural ceiling.

### Energy use — what a habitat runs on

Every inhabited type reports a power draw, and it has two terms that behave completely differently.

**Per resident: 5 kW** (`POWER_PER_RESIDENT_W`, already the thermal ceiling's basis). Worth checking
against the biggest thing inside it, which is **growing the food**: at a 30 mol/m²/day light integral
for staple crops and 3.5 µmol/J horticultural LED efficacy, crop lighting runs 99 W/m² continuous;
at 30 m² per person (CELSS-style high-yield multi-tier cropping) that is **2.98 kW of the 5**, leaving
~2 kW for domestic use, industry and life support. Tight but not implausible, which is the right
place for a figure this load-bearing to sit — and it means the figure needs no change now that
lighting is modelled explicitly.

**Per m² of floor: 1.82 W** (`AMBIENT_LIGHTING_W_PER_M2`). This is the ambient lighting of the
habitat itself, and it is sized for **comfort, not daylight**. There is no reason to reproduce direct
sun's ~100,000 lux: 500 lux is a bright indoor level comparable to an overcast day, the crops are lit
separately and far harder inside the per-capita figure, and at 160 lm/W for good white LEDs that
comes to 3.13 W/m² while lit, or 1.82 W/m² averaged over a 14-hour lit day. Reproducing daylight
instead would cost ~200× more and dominate everything.

Who pays it:

* **Artificially lit types only** — whichever `HABITAT_SUNLIT` marks false. A sunlit design pays
  nothing, because notes/distribution.md establishes that mirror *mass* never binds, so its light
  really is free. That is a large part of why anyone still builds windows this far out.
* **Types with a floor.** The weightless types (Millennial Sphere, Asteroid Caves, Modular station) are charged
  nothing per m²: there is no landscape to illuminate, only the packed structure people are actually
  in, which scales with the population and so already sits inside the per-capita figure.

The split matters because the two terms scale against each other:

| Habitat density | Lighting, as a share of total draw |
|---|---|
| 30,000/km² (arcology) | 1.2% |
| 10,000/km² | 3.5% |
| 4,000/km² | 8.3% |
| 1,000/km² (the floor) | 26.7% |

Floor area has to be lit whether or not anyone is standing on it, so lighting is a rounding error on
a packed habitat and a quarter of the bill on a country-scale one. The inspector names the share
whenever it clears half a percent.

**One consequence, on the Dumbbell.** It is the one type whose population is capped by heat
rejection *and* has a floor, so its lighting competes with its residents for the same radiator
budget. That makes the sizing self-referential, and it resolves cleanly: a cluster whose heat budget
runs out before its floors do simply stops fitting them out, so each resident costs their own draw
plus the lighting for their share of floor:

> `pop · P + (pop / density) · L = radiated`  →  `pop = radiated / (P + L/density)`

Charging the full geometric floor area instead had the largest clusters spending two thirds of their
energy lighting empty storeys. Their **Habitable area** row therefore reports what was built and lit,
which is the sphere's full capacity only when mass, not heat, is the binding constraint.

### Worked algorithm: Millennial Sphere

* No spin, no shielding-mass-vs-structure tradeoff like the rotating types — the two competing constraints here are the 1,000 m³/resident volume rule and how much waste heat the outer surface can radiate away, per the notes above.
* `N_volume(R) = (4/3)π·R³ / 1,000` (volume ∝ R³) vs. `N_thermal(R) = 4π·R²·εσT⁴ / P_person` (surface ∝ R², Stefan-Boltzmann radiating capacity at room temperature). Actual population = `min(N_volume, N_thermal)`.
* Since volume grows faster than surface area, there's a **crossover radius**, independent of the source asteroid's mass or composition (same flavor of result as `r_max` for the rotating types — a pure consequence of geometry and the chosen per-person constants):
  * `R_crossover = 3·εσT⁴·V_person / P_person`.
  * Using room temp T = 293 K (20°C), radiator emissivity ε = 0.9 (`εσT⁴ ≈ 376 W/m²`), and the notes' own 1,000 m³/person and 5 kW/person: `R_crossover ≈ 226 m` (diameter ≈ 450 m), at a population of about **48,000**.
* Practical implication: that threshold is small. Any Millennial Sphere much past ~450 m diameter — i.e. essentially every "impressive," multi-km version — is already thermally limited, not volume-limited. Past this point population grows only as R² instead of R³, so bigger spheres get progressively less space-efficient per m³, exactly as the existing note anticipated.
  * **The thermal figure is a ceiling, not a target.** Filling a sphere to exactly `N_thermal` means engineering it with no margin at all, and since shielding mass and radiating area are both `4πR²`, it also makes population come out exactly proportional to host mass — which put 115 billion people in the largest single sphere, each with 686,000 m³ to themselves. How full a habitat is actually built therefore declines with its radius: `occupancy = 0.02 + 0.98 × (R / 1 km)^−0.5`, capped at 1. A small sphere runs up against its limit because material is scarce; a 500 km one was built for room and is settled accordingly. See *The same question for zero-g* in [distribution.md](distribution.md).
* **The pressure wall.** This is the one type that has to *resist* its own atmosphere rather than
  merely hold it down, and it went unmodelled for a long time. Every other habitat spins, so its air
  sits on a floor and the hull carries only the air's weight (the 1.2 t/m² inside the internal load,
  borne by the ring relation). A weightless sphere has nothing holding the gas down at all.
  * Thin-walled sphere: `σ = P·r/2t`, and `σ/ρ = g₀·r_max`, so

    > **`ρt = P·r / (2·g₀·r_max)`**

    — **linear in radius at constant pressure**. Double the sphere and you double the wall thickness
    for the same 1 atm, which is why it is invisible at ordinary sizes and decisive at the top end.
  * Against the 10 t/m² shielding, a single shell crosses over at **`1.936 · r_max`** — the third
    appearance of that constant, after the rotating hull ceiling and the dumbbell's tether.
  * But notes/types.md doesn't describe a single shell: "divided up into 13 smaller spheres in an
    optimal packing arrangement. Each of these in turn is subdivided in the same way." Read as
    pressure boundaries, `d` levels of 13-in-a-sphere packing (radius ratio 0.3624) give `13^d` cells
    of radius `k^d·r`; wall area rises as `(13k²)^d` while each wall thins as `k^d`, so total wall
    mass goes as `(13k³)^d = 0.619^d`. At the two levels the notes specify that is **0.383**, moving
    the crossover out to **`5.06 · r_max`** — 458 km fiber-tier, 9.9 km metal-tier. It is also simply
    what anyone would build: a single 1-atm volume 500 km across has one failure mode and it is total.
  * Charged against the mass budget rather than capped, like the tether and the hull structure, so it
    self-limits: shielding alone would give `√(M / 4πS)`, and the wall term pulls that down
    progressively. A 10⁹× richer host buys a 15,000 km sphere where shielding alone would have
    promised 89,000 km.
  * Effect: **median sphere unchanged** (a 2.6 km sphere's wall is 0.06 t/m², under 1% of its
    shielding), the largest fiber-tier ones trimmed from 289 km to ~219 km, and metal-tier hit hard —
    its crossover is under 10 km, so it loses more than half its residents. The type falls from
    10.14 T to 8.82 T, and the whole map from 14.25 T to **12.93 T**.
  * Everything here is linear in pressure, so a 0.5 atm high-oxygen mix (Skylab ran 0.34 atm) would
    halve the wall and double the crossover radius. A plausible design choice for exactly this
    reason, and the single biggest lever on how large a weightless sphere can get.
* **The atmosphere itself**, which the pressure-wall work above walked straight past. The wall was
  modelled; the *gas it contains* was not, and this type was the only one not paying for it.
  * Every other pressurised habitat already buys its air, through the `ρ·h` term `internalLoadKgPerM2`
    charges on each floor — and exactly, not approximately: a floor every `h` metres over area `A`
    encloses `A·h` and is charged `A·ρ·h`, so a cylinder or a dumbbell pays `ρ · volume`. The sphere
    has no floors, so it paid nothing.
  * `air = (4/3)πr³·ρ`, i.e. `ρr/3` per m² of shell. Against the flat 10 t/m² shielding it crosses
    over at **`r = 3S/ρ` = 25 km** — and note what that expression does *not* contain: `r_max`. Unlike
    every other ceiling in this document, **the air crossover is completely independent of the
    structural material.** No exotic material moves it.
  * It therefore beats the pressure wall comfortably at fiber tier — the two are at a fixed ratio of
    `0.4 · 2·g₀·r_max / (factor·P)`, **18× in the air's favour**, both being `r³` terms — while at
    metal tier, whose `r_max` is 46× smaller and whose wall is correspondingly thicker, the wall still
    wins at 0.4×. Both `Atmosphere mass` and `Pressure wall` remain reachable limiting factors, one
    per tier.
  * Effect: the type falls from 9.97 T to **6.32 T** and the whole map from 12.14 T to **8.48 T**;
    mean sphere radius 5.88 km → 4.86 km. The tail is what moves — objects holding a billion residents
    or more drop from 1,130 to **207** — because this is an `r³` cost against an `r³` population.
  * `Atmosphere mass` does not actually fire anywhere on the current map: no procedural sphere reaches
    25 km, so all of them are still bound by room-per-resident (77.9%), heat rejection (20.1%) or host
    mass (1.9%). It is reachable, and it is what will bind an authored megasphere — which is precisely
    the case where the material ceiling has stopped mattering and this one hasn't.
* Solar heating (the other factor flagged above) eats into the radiating budget before waste heat gets a share, shrinking the crossover further. Averaging absorbed sunlight (reflective coating, α ≈ 0.2) over the whole sphere:
  * Main belt (~2.7 AU): solar only adds ~9 W/m² — crossover barely moves, ~220 m.
  * NEO (~1 AU): solar adds ~68 W/m², a real bite out of the ~376 W/m² budget — crossover shrinks to **~185 m**.
  * Inside ~0.43 AU: absorbed sunlight alone would already push equilibrium above room temperature with *zero* population inside, regardless of size — this is the "close to the sun" case the notes flag as needing a dedicated Saturn-ring-style radiator rather than relying on the shielding shell's own surface.

### Power for the weightless types

Millennial Spheres and Modular stations show what they run on. Both draw `P = N · 5 kW` and have no
floor to light.

* **Inside 5 AU: solar arrays** of `P / (S(d) · 0.3)`, stored on the design as `solarArrayAreaM2`.
  For a sphere that's large. In the thermal regime, `N` scales with shell area, so the array is a
  roughly fixed multiple of it: 4–6 times the sphere's own cross-section. The model draws it
  to scale anyway.
* **Past 5 AU: a fusion plant**, derived from `P` alone (`fusionPlant`), so nothing extra is stored.
  * Reactor volume: heat `P / 0.4` at 1 MW/m³. That's a mature compact design, ~40× ITER's power
    density.
  * Radiators: `P · (1/0.4 − 1) / (2εσ · 950⁴)`, which is 83 kW/m² from two faces.
  * Hot radiators keep it small: a 270 km sphere's 46 TW needs ~830 km² of fins, where the same power
    from sunlight at 2.7 AU would need ~820,000 km² of array — a thousand times more.
* An authored sphere with no `solarArrayAreaM2` reads as fusion. That suits the Virga spheres, whose
  suns are fusion suns.

### More hulls past the ceiling (2026-10-18)

A hull can't grow past `R_useful = r_max/2`, so a host past the crossover diameter used to leave its
surplus unused. Measured across the catalogue that was only ~0.9% of rotating habitats wasting over half
their host, but they were the big ones: 18.7% of all rotating hosts' mass went unspent (44.5% for the
Stanford torus), ~80% of it on metal-tier hosts.

* **Now every rotating type builds more hulls instead** (`rotatingHullCount`): the rolled count (1, or
  an O'Neill's 2/4/6/8) when a hull's share stays under the ceiling, otherwise
  `ceil(budget / mass at the ceiling)` hulls with an equal share each. Every hull sits a little under the
  ceiling and nothing is left over. O'Neills round up to whole pairs. There's no cap, so a 30 km
  metal host can build hundreds of tori. The O'Neill's roll was never budget-driven, so it had the same
  problem, just halved by the pair.
* Residual waste is now ~0% (Kalpana/Hempsell 0.2%, their stacked-plan fallback). Total settled
  population 12.14 T → 12.25 T (+0.9%). Rotating types gain 4–36%, the torus most.
* The type draw never sees the hull count, so no habitat's type moved. Only the two golden rows on hosts
  past the ceiling changed.
* **Still open:** `crossoverFit` in proceduralHabitat.ts still marks a rotating type down on hosts past
  its crossover "because the rest of the rock is wasted", which is no longer true. Removing it would
  shift large hosts from tented/cave builds toward rotating clusters, a distribution change left for a
  separate decision.
* Display: the inspector draws a cluster as a grid of copies square to the sunlight (`hullCluster`),
  at most 64 of them. The "Hulls"/"Cylinders" row gives the true count.

### Power for the spun types (2026-10-18)

The spun habitats draw `P = N · 5 kW` plus their lighting (`habitatPowerW`), and get the same 5 AU
solar/fusion split. Inside it, `solarArrayAreaM2 = P / (S(d) · 0.3)` is stored on the design; where the
panels go is derived from it (`powerMounting`), so the inspector and the model can't disagree.

* **The hard limit on hull mounting.** Spinning doesn't help or hurt: a panel turned through the Sun
  averages exactly what the hull's shadow intercepts. So panels on a hull can deliver at most
  `S(d) · 0.3 · (cross-section to the Sun)`, and the test is `solarArrayAreaM2 ≤ cross-section`.
* **Only three types may try**: Kalpana and Hempsell (side-on: `2R · L` per hull) and the Stanford torus
  (ring edge-on: its bowl's band, `2R · 2r`). They use the hull whenever the panels fit at all. Measured
  over the catalogue, the median need is ~1.3–1.7× the cross-section, so roughly a third of them fit.
  The installed area is π times the sun-pointing area, since the band wraps right round.
* **Everything else uses separate, stationary arrays.** The O'Neill, Bernal and Diskworld turn lit
  habitat, windows or a mirror's light path to the Sun, and a terrarium's rock collects only a quarter of
  what its panels would facing the Sun. Axis-to-Sun types get an annulus square to the Sun past
  everything sunward of it, so it shades nothing. Axis-across-Sun types get a pair of wings on bearings
  off the docking end.
* **The Diskworld's annulus rings its rim** (2026-10-20), in the disk's own plane, on a bearing race
  the disk turns inside. Nothing is sunward of a disk's rim, so it shades nothing there either. It stays
  still rather than spinning with the disk because the panels need 2–10× the disk's own area, so the
  ring is usually several rim radii across. A ring spun at the disk's rate holds itself together only
  out to `√(r_max · R)`, at least √2 R, and 82% of a sample of 400 designs needed more than that.
* **The dumbbell's hull option is a disk across its tethers**, square to the Sun along the spin axis,
  used when `solarArrayAreaM2 ≤ π(R − 2r)²` (inside the spheres' inner faces). Otherwise it gets an
  annulus like the other axis-to-Sun types.
* The open-to-space megastructures (Bishop ring, McKendree cylinder) carry no `solarArrayAreaM2`: they
  run on the fusion suns that light them.
* **The rock-built types follow the same rules**: Asteroid caves, Tented craters and Tented asteroids
  store `solarArrayAreaM2` (5 kW per resident, plus nothing for lighting, since caves have no floor to
  bill and tents are sunlit). None of them mounts panels on the rock. The tented types' surface is
  sunlit land, and hull mounting stays reserved for the three side-on spun hulls. They get stationary
  wings on an axle out of the rock's underside, or a fusion plant there past 5 AU, as the terrarium does.

### The cylinders' radiator ring (2026-10-20)

The Kalpana and Hempsell radiator ring is sized from heat, as the Millennial Sphere's belt is
(`radiatorBelt`). It used to be a fixed ring from 1.01 to 1.38 R whatever the population.

* **Heat.** Everything the habitat draws ends up as heat: `designPowerW`, its residents' 5 kW each
  plus its floor lighting. The light the sun mirror lets in is assumed to arrive at the level its lamps
  would otherwise give.
* **Hull first.** The hull's skin (`shieldedCoefficient · R²` per hull) sheds what it can at
  `habitatRadiatingCapacityWPerM2(a)`. Only the rest goes to the ring, at `beltRadiatorFluxWPerM2(a)`
  per m² of one face. The ring is edge-on to the Sun, radiates from both faces, and runs at 300 K.
  `radiatorAreaM2` is stored only when there is an excess, and the ring isn't drawn otherwise.
* **Few cylinders need one.** In a sample of 600 the hull shed everything on 96–97% of them. The
  exceptions are deep, densely settled stacks of up to ~90 levels, which pack many floors of people
  and lighting behind one hull. Those need up to ~12× the old fixed ring, out to ~3.4 R.
* **Stationary**, on a bearing race round the waist, like the Diskworld's annulus. A ring that wide
  can't be spun with the hull, and an edge-on ring gains nothing from turning. Its mass isn't charged,
  as with the sphere's belt.

### The stacking cylinders' sun mirror (2026-10-18)

Kalpana and Hempsell cylinders are artificially lit (`HABITAT_SUNLIT: false`), because sunlight
down the axis only reaches the innermost level. Every other level is lit by the sky under the deck above.

* **Mirror cutoff.** A cylinder of up to `MIRROR_MAX_LEVELS` = 10 levels has a sun mirror at its lit
  end. A deeper stack has none, since the mirror's share of the floor falls as 1/levels. The model drops
  it, and a Kalpana's lit dome is plated over.
* **Lighting credit.** A mirrored cylinder isn't billed lighting for the floor the mirror lights
  (`mirrorLitAreaM2`). That floor is `2π · r_inner · L` per hull, with
  `r_inner = R − (levels − 1) · ceiling`. On a single-level cylinder it is the whole floor, so the
  lighting bill is zero. The credit is derived from the stored geometry, not stored, and it sizes the
  arrays and the energy row alike (`designPowerW`).
* **Hand-placed habitat.** Deimos Relay (single-level Kalpana) gets its array recomputed from 1.158 to
  1.137 km², a 1.8% cut, which was its whole lighting share.

### Worked algorithm: Modular station

* For hosts that can't afford a Millennial Sphere of 50 m radius (see [types.md](types.md)), and
  gated below on the old 10 m sphere's mass, so the habitat floor is unchanged.
* A module is a cylinder `r = 4 m`, `L = 16 m`: skin `2πrL + 2πr² = 503 m²`, volume `πr²L = 804 m³`.
* Mass per module:
  `skin · (S + P·r / (g₀·r_max)) + volume · ρ_air`.
  * The wall is a cylinder's: hoop stress `P·r/t` is twice a sphere's. At 4 m it's a few kg/m²
    against the 10 t/m² shielding, so it barely registers; it's charged so the gate agrees with the
    sizing.
  * About **5.0×10⁶ kg** per module, nearly all shielding.
* `modules = ⌊M_shielding / mass per module⌋`. The 10 m-sphere floor (1.26×10⁷ kg) buys 2; a host
  just short of a 50 m sphere (3.2×10⁸ kg) buys ~62.
* `N = modules · 804 / 150`: **150 m³ per resident**, a spacecraft's allowance (the ISS gives ~130).
* Power `N · 5 kW`:
  * Solar arrays of `P / (S(d) · 0.3)` inside 5 AU, fusion past it.
  * Radiators of `P / (2εσ·300⁴ − 0.05·S(d))`, edge-on to the Sun like a sphere's radiator belt.
  * Neither is charged against the budget: at the 5 kg/m² the industrial arrays assume, together
    they come to under 0.01% of a module's shielding.
* Per tonne of shielding, a station encloses about a tenth of a 50 m sphere's volume: a 4 m
  cylinder holds 1.6 m³ per m² of skin against the sphere's 17. But it packs people 6.7× tighter,
  so it houses about two-thirds as many per tonne. Hence a step at the hand-over: the last stations
  hold ~330 people, the first spheres ~520.

### Worked algorithm: Solar Datacenter

* Inverts every other type's constraint: mass is never the bottleneck here. Solar arrays are extremely light per unit area (single-digit kg/m² including support structure) versus the 10 t/m² that dominates every shielded habitat type. Even the smallest asteroid this type is built from (silicon-rich S/Q/V, up to 1 km) is absurd overkill: a 1 km S-type asteroid is ~213 million tonnes, enough at ~5 kg/m² for a **>40,000 km² array** — tens of km on a side, from a source rock barely a km across.
* The actually interesting physics is thermal, but there are **two** heat problems here, not one, and the array's is the binding one:
  * **The compute radiator.** Electrical power delivered to the computers has no external energy sink — thermodynamically all of it ends up as heat — so a dedicated radiator has to shed it. Note this is only the *electrical* fraction `η·S`, not the whole absorbed flux `α·S`: the array never hands the rest of what it absorbs to the computers in the first place.
  * **The array itself.** The panel sits in unshaded, full sunlight permanently — that's its entire job — and everything it absorbs but doesn't export as electricity (`(α−η)·S`, roughly two thirds of the absorbed flux) has to leave as thermal radiation from the panel's own two faces. Nothing else in the design can help with this.
* The array's balance is the key result, because it contains **no free area term** — a thin sheet radiating from both faces has exactly the same area collecting and rejecting, so panel temperature depends only on distance, not on how big you build it:
  * `(α − η)·S(d) = 2·ε_p·σ·T_panel⁴`  →  `T_panel = [ (α−η)·S(d) / (2·ε_p·σ) ]^¼`, i.e. `T_panel ∝ d^(−½)`.
  * With α ≈ 0.9, η ≈ 0.30, ε_p ≈ 0.9 (both faces): 131 K at 5.2 AU, 182 K at 2.7 AU, **299 K at 1 AU**, 357 K at 0.7 AU, 423 K at 0.5 AU, 546 K at 0.3 AU. (The ~300 K at 1 AU is a good sanity check — it's the temperature real spacecraft arrays actually run at.)
* That gives the type a **hard floor distance set by the photovoltaics, not the radiator** — the point where the panel reaches its own maximum operating temperature. PV degrades steeply with temperature and cells eventually fail outright; taking `T_panel,max ≈ 375 K` (~100 °C, generous, concentrator-cell tier):
  * **`d_min ≈ 0.64 AU`** — outside Venus. This is a far more restrictive floor than the radiator's, and unlike the radiator it is *intensive*: it cannot be bought off with more area, better geometry, or a bigger spine, because both sides of the equation scale with the same `A_panel`. Same character as the Millennial Sphere's "sunlight alone exceeds room temperature" limit.
  * For comparison, the compute radiator's own floor — residual solar exposure `α_r ≈ 0.05` on an edge-on, double-sided radiator at 330 K — sits at only **~0.24 AU**. The array hits its limit ~2.7× farther out, so the radiator floor never binds in practice.
* Inside `d_min` the array can still function, but only by *de-rating its own illumination* — tilting off normal incidence, partial shading, or spectrally selective cells that reflect out-of-band photons instead of absorbing them. All of these cap the intercepted flux at `S_eff,max = 2·ε_p·σ·T_panel,max⁴ / (α−η) ≈ 3,360 W/m²` (~2.5 suns), so **power per m² of panel saturates at ~1 kW regardless of how close you get.** Going closer buys no extra power density at all — it only costs more radiator.
* Radiator sizing, corrected for both points above (only `η·S` needs rejecting, and a radiator sheet also radiates from two faces, with residual solar `α_r·S` subtracted from its budget):
  * `A_radiator / A_panel = η·S_eff / (2·ε_r·σ·T_r⁴ − α_r·S)`
  * At `T_r = 330 K` (`2εσT⁴ ≈ 1,210 W/m²` gross): **~1.3%** at 5.2 AU (Trojans), **~4.7%** at 2.7 AU (main belt), **~36%** at 1 AU (NEO), **~97%** at the 0.64 AU floor.
  * **Why 330 K.** It's what conventional electronics' coolant runs at, piped straight to the radiator. This was 400 K, which was implicitly hot-running hardware (silicon carbide and the like) with nothing saying so. The other way to reach 400 K, a **heat pump** lifting 320 K coolant, never pays. Its work `Q·(T_h/T_c − 1)/f` is ~50% of the compute load at half the Carnot efficiency (f = 0.5), and has to come from more panel and leave as more heat. Per kW of compute, at equal 5 kg/m² for panel and radiator, that's 4.27 m² against 3.45 m² unpumped at 1 AU, and 23.6 against 16.3 in the main belt. In general, raising the radiator's temperature only helps while its flux at the coolant temperature is under `(4f − 1)` times the panel's electrical output per m². That's 1× at f = 0.5, against ~2.5× at 1 AU and ~19× in the belt, where the panel dominates and the radiator hardly matters. Even an ideal Carnot pump only gains ~2% at 1 AU, pumping to ~335 K.
  * These are ~5× thinner than a naive "radiator sheds everything the panel collects, from one face" estimate. The visual conclusion survives and gets stronger: a big square panel with a genuinely slender spine, thinning further with distance — near-invisible at Trojan distance, still clearly minor at 1 AU, and only approaching "panel plus half a panel" for a habitat sitting at the inner optimum.
* Since mass never binds, total output is just a function of however large an array is chosen (1% of the host's mass, a construction-practicality assumption rather than a hard physical limit) and its solar distance: `P_electrical = A_panel × min(S(d), S_eff,max) × η`, with the radiator sized from the ratio above. **The radiator comes out of the same 1%**, at the same 5 kg/m², so `A_panel = 0.01·M_host / (5 kg/m² · (1 + A_r/A_p))`. It used to come on top, uncharged, which was negligible in the belt but a free ~16% at 1 AU (and would be ~36% at 330 K).
* Bonus, since the notes call the Beamed Energy Complex "similar in appearance": it should need a *smaller* radiator than a Datacenter of the same panel size, not the same one — a datacenter converts ~100% of its electrical power into local waste heat, while a beamed-energy system deliberately *exports* most of it as a coherent beam aimed elsewhere, so only conversion inefficiency stays home. Its spine should read visibly thinner. But the panel floor at ~0.64 AU applies to it identically — that limit comes from the array, which the two types share, so neither can be sited closer.
* **Optimal orbital distance for compute-per-mass:** with array cooling included this stops being an interior optimum and becomes a **corner solution sitting right at the panel floor**. Outside `d_min`, power per panel m² rises as `1/d²` while radiator mass stays a small fraction, so W/kg climbs steadily inward. Inside `d_min`, power per panel m² is pinned at the saturation value while the radiator keeps growing against rising residual solar — so W/kg only declines. With `m_p = m_r ≈ 5 kg/m²`:

  | Distance | W per m² panel | A_r/A_p | W/kg |
  |---|---|---|---|
  | 5.2 AU (Trojans) | 15 | 1.3% | 3.0 |
  | 2.7 AU (main belt) | 56 | 4.7% | 10.7 |
  | 1.0 AU (NEO) | 408 | 36% | 60 |
  | **0.64 AU (panel floor)** | **1,009** | **97%** | **103** |
  | 0.5 AU | 1,009 | 108% | 97 |
  | 0.3 AU | 1,009 | 222% | 63 |
  | 0.2 AU | 1,009 | — | 0 (inside the radiator floor) |

  * The peak is ~103 W/kg at the floor (it was ~143 at a 400 K radiator). The curve inside it is a **plateau**, though a narrower one than the hotter radiator gave: ~0.44 to ~0.71 AU is within 10% of optimal. Closer than that, the cooler radiator's bigger share starts to bite, and it can't reject anything inside ~0.24 AU. The penalty for sitting too far is still the severe one (~10× worse at the main belt).
  * Sensitive mainly to cell temperature tolerance, which is now the single most important parameter in the whole model: `T_panel,max` of 350 K pushes the optimum out to 0.73 AU, 400 K pulls it to 0.56 AU, 420 K to 0.51 AU. Higher conversion efficiency helps twice over (more power exported *and* less heat retained): η = 0.40 moves the floor to 0.58 AU. Spectrally selective cells that cut absorptance to α ≈ 0.7 without losing conversion efficiency move it to 0.52 AU — the strongest single lever short of active cooling.
  * Practical implication, unchanged in direction but sharpened: main-belt objects (2.1–3.3 AU) sit permanently far down the declining tail, never remotely close to optimal, and only NEOs can reach the sweet spot — an NEO-sited Datacenter should outperform even the best-placed MBO one by roughly an order of magnitude in compute-per-mass. But the siting rule is now **perihelion-driven**: an eccentric NEO's array must survive its closest approach, so the relevant number isn't semi-major axis but `q`, and an NEO with `q` well inside ~0.64 AU is *worse* placed than one parked at it, not better. The ideal host is a low-eccentricity NEO with `q ≈ 0.6–0.7 AU` — a fairly specific and uncommon orbit, which is a nice reason for this habitat type to be rare and for its siting to look deliberate.

### Worked algorithm: Dyson statite

* The hover rule is one identity, and it fixes a **ratio** rather than a size. Radiation pressure
  balances solar gravity, and since `S = S₀·(1 AU/r)²` the `r²` divides out of both sides:

      S₀·(1 AU)²·A / (c·r²) = GM☉·m / r²   →   m/A = S₀·(1 AU)²/(GM☉·c)

  = **0.766 g/m² (1,306 m²/kg)**, at every distance. Verified in code the blunt way, by evaluating
  the two accelerations separately at 0.2, 1 and 5 AU: their ratio is 1.000000000 at all three.
* **One `S/c`, not `2S/c`, because the sail is graphene.** A monolayer absorbs 2.3% and transmits
  97.7%, reflecting ~nothing, so these sails are black and each photon deposits its momentum once.
  A mirror would need 1.531 g/m²; the absorber needs half that. Picking the material first and then
  the momentum rule is the right order — the textbook statite figure assumes a reflector.
* **Thickness is forced, and lands exactly where it has to.** 0.766 g/m² over graphite's 2,267 kg/m³
  is 338 nm, ~1,008 layers. Solving `(1 − 0.977ᴺ)/N = m_layer/K` for the self-consistently hovering
  stack gives N = 994–1,008 (the same number by either route), and at that N transmission is 10⁻¹⁰ —
  so the sail is already fully opaque at the thickness that makes it hover. The function is monotone,
  so that solution is unique.
* **Then the only real constraint: how close in it can sit.** And the answer is not what the material
  datasheet suggests.
  * Carbon is the most refractory element — sublimation point 3,915 K at 1 atm, higher than any metal
    melts. That is why graphene is the material, the thermal counterpart of the specific-strength
    argument that gives the rotating megastructures their `r_max`.
  * But at 338 nm the sail cannot afford to lose material. Allowing 10% mass loss over a 1,000-year
    life caps the Langmuir evaporation flux at `J = m·0.1/(t·2 faces)` = 1.2×10⁻¹⁵ kg/m²/s, and
    `J = p_vap·√(M/2πRT)` inverts to a permitted carbon vapour pressure of 3.1×10⁻¹² Pa. Clausius–
    Clapeyron from the sublimation point then gives **T_max = 1,435 K** — a factor of 2.7 below the
    temperature at which the material nominally fails. The *rate* binds, not the *point*.
  * A black sail re-radiates from both faces (ε ≈ 1 in the thermal IR too, graphene's absorption being
    near frequency-independent), so `S₀/d² = 2σT⁴` and

        d_min = √(S₀ / 2σT_max⁴) = **0.0532 AU = 11.4 R☉**

    just outside Parker Solar Probe's 9.86 R☉ perihelion. Sited at 0.055 AU for a 3% margin.
  * **The answer barely depends on the assumed life**, which is the mark of a constraint worth
    trusting — the dependence is logarithmic:

    | Design life | T_max | d_min |
    |---|---|---|
    | 100 yr | 1,493 K | 10.6 R☉ |
    | **1,000 yr** | **1,435 K** | **11.4 R☉** |
    | 10,000 yr | 1,382 K | 12.3 R☉ |

* **The refractory-metal mirror was checked and loses on both counts.** Tungsten is the best option at
  this areal density: 61 nm of it, 1.187 g/m² at `(1+R)/2` for R = 0.55, sublimation-limited at
  1,814 K and therefore able to sit *closer*, 9.6 R☉. But it only reflects 55%, so per sail it
  redirects 11.8 PW against graphene's 15.1 PW absorbed, for 37 kt of mass against 24 kt. Closer and
  still worse. High-reflectivity refractory alternatives fail on mass outright — a HfO₂ dielectric
  stack is ~1 µm and 9.7 g/m², an order of magnitude over budget.
* With the floor fixed, the remaining numbers are linear in a freely chosen area:
  * `massKg = A × 0.766 g/m²`
  * `interceptedPowerW = A × S₀/d²`
  * span, for display, `√A` (a reading of the area, not a second stored dimension that could disagree)
* The authored array picks a 100 km-radius disc: `A = 3.14×10¹⁰ m²`, 24,050 t, 14.1 PW each at
  0.055 AU. 1,050 per pole in a 35° cap, 29,700 PW total.
* **Only ever one shell per pole.** `W/kg` rises monotonically inward — 6.3×10⁸ at the floor against
  7.1×10⁶ at 0.5 AU, a factor of 88 — and a statite gains *nothing* from distance, so there is no interior optimum and
  no graded array worth building. Nested shells pay only in the Matrioshka-brain cascade, where each
  layer runs on the previous one's rejected heat at a lower temperature; a swarm whose every layer
  takes raw sunlight is just one shell with some of its sails parked pointlessly far out.
  * Mutual shadowing never enters into it either way: filling factor 4×10⁻⁷, mean spacing ~1,350 sail
    diameters (270,000 km). The sails are nowhere near each other.
* **Compare the Solar Datacenter, which shares "mass never binds" and almost nothing else.** Both
  limits are intensive — area appears on both sides of each thermal balance, so neither can be bought
  off by building bigger. But the datacenter's floor comes with a W/kg plateau to sit in, and a
  perihelion-driven siting rule; the statite's constrains *mass per area*, so distance drops out of
  the hover condition entirely and the array simply belongs at its floor. The statite can also be
  built arbitrarily large, which the datacenter cannot — what the model never prices is making 66
  million km² of 338 nm membrane, 13% of Earth's surface area in film.
* Population: none, and no habitable area — the validator rejects both outright on this geometry, the
  same as it does for a Moon Brain. It also now rejects any `referenceDistanceAU` inside `d_min`.
