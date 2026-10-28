# Habitat distribution

How an asteroid's natural parameters decide *which* habitat type it becomes. [sizing.md](sizing.md) answers "how big" once the type is known; this page answers "which type" — the step before it.

## What the generator has to work with

Everything already available per object, no new data needed:

| Input | Source | Used for |
|---|---|---|
| `a`, `e`, `i` | real orbital elements | accessibility (Δv + transit), insolation |
| `q = a(1−e)`, `Q = a(1+e)` | derived | the Datacenter's perihelion window, thermal extremes |
| `category` | `classifyMinorPlanet(a, e)` | coarse regional flavor |
| `diameterKm` | measured or H-derived | the dominant driver — see Layer 2 |
| spectral type | real (0.14%) or `generateSpectralType` | composition → what it can be made of and for |
| macroporosity | `sizing.md` size/type model | rubble-pile vs monolithic gates |
| `albedo` | real, where present | optional cross-check only; spectral type already encodes it |

Output: one habitat type, **or `undeveloped`**.

This is a far-future setting: the solar system at the point where it is *nearly fully inhabited*. So `undeveloped` is the exception, not the rule — almost every NEO and main-belt object has been settled, mined, or built on in some form. What survives untouched is what nobody could justify reaching, and that fraction climbs with distance until it dominates the scattered disc. Layer 0 sets it.

Same deterministic pattern as `generateSpectralType`: `seededRandom(identity, 'habitatType')`, no stored table.

## Structure: gates, then weights

Four steps, applied in order. Each asks a different *kind* of question and they shouldn't be collapsed into one weight table:

0. **Development roll** — is this object touched at all? (orbit-driven; almost always yes)
1. **Hard gates** — which types are physically possible here? (size- and composition-driven)
2. **Vocation** — habitat, industry, or mining? (composition- and region-driven)
3. **Family, then type** — for habitats, rotating or zero-g first, then the specific geometry.

Gates before weights matters: a 100 m metallic Centaur should fall out with *nothing* eligible rather than be talked into a Stanford torus by a weight table. And family before type matters for the same reason one step down — it's what keeps the rotating/zero-g balance from drifting as the gates move; see Layer 2.

---

## Layer 0: is it developed at all?

Two filters from the orbit alone. In a nearly-fully-inhabited system they do less work than they would in a frontier one: inside Jupiter they barely fire at all, and their real job is less "whether" than "what" — the same cost numbers that would have decided settlement in a sparser setting instead decide how *good* an address each rock is.

### Accessibility

A crude Δv proxy is enough, and it uses `i` — the element nothing else in the sim reads yet, and the one that most sharply separates "obvious target" from "nobody bothered":

```
v_a  = 29.78 / √a                       # target's circular speed, km/s
Δv1  = 29.78 · (√(2a/(1+a)) − 1)        # departure
Δv2  = |v_a − 29.78·√(2/(a(1+a)))|      # arrival, in-plane
Δv_i = 2·v_a·sin(i/2)                   # plane change
Δv_e = 0.5·v_a·e                        # eccentricity rendezvous penalty
Δv   ≈ Δv1 + √(Δv2² + Δv_i²) + Δv_e
```

| Case | `a` | `e` | `i` | Δv (km/s) | Hohmann transit |
|---|---|---|---|---|---|
| Accessible NEO | 1.1 | 0.05 | 3° | **3.0** | 0.5 yr |
| Typical NEO | 1.5 | 0.35 | 10° | 12.1 | 0.7 yr |
| High-inclination NEO | 1.2 | 0.20 | 25° | 15.9 | 0.6 yr |
| Inner belt | 2.2 | 0.10 | 5° | 10.7 | 1.0 yr |
| Inner belt, high-i | 2.2 | 0.10 | 20° | 14.3 | 1.0 yr |
| Outer belt | 3.3 | 0.15 | 10° | 14.3 | 1.6 yr |
| Trojan | 5.2 | 0.05 | 12° | 15.4 | 2.7 yr |
| Centaur | 8.0 | 0.40 | 15° | 18.2 | 4.8 yr |
| KBO | 44 | 0.08 | 5° | 15.6 | **53 yr** |

Two things fall out of this that are worth building on:

* **Inclination is the strongest single discriminator inside the belt.** A high-i inner-belt object costs the same as an outer-belt one; a 25° NEO costs more than a Trojan. Since nearly everything inside Jupiter is developed regardless, this now shows up as a **gradient in type rather than in emptiness**: cheap, low-`i` objects carry the prestige addresses — large rotating habitats, O'Neill complexes, anything whose mass budget assumes traffic — while expensive high-`i` ones get the cheap-per-tonne options: Millennial spheres, caves, mining. The population still clusters near the ecliptic in the map view; it clusters by *what was built* instead of by *whether anything was*.
* **Δv stops discriminating past Jupiter** (arriving at a slow, distant body is cheap), so the outer system must be gated on **transit time** instead, which explodes as `a^1.5`. Use `Δv + k·t_hohmann` as the cost, not Δv alone, with **`k = 0.25` km/s per year** (see Decisions). This combined cost is what the `undeveloped` roll below reads: nearly flat across the inner system, then climbing steadily outward.

### Dynamical stability — considered, and not used

Earlier drafts made Centaurs a special case: planet-crossing orbits with dynamical lifetimes of order 10⁶ years and frequent close encounters, therefore no place to sink a ten-million-tonne structure. **That penalty is dropped, and the reasoning is worth recording so it doesn't get re-litigated.**

A 10⁶-year lifetime sounds precarious and isn't. It is roughly 10,000× recorded human history, and the drift it implies is slow enough for a mature society to simply *manage*. Order of magnitude: holding a 10 km body (~10¹⁵ kg) against its encounters at ~100 m/s per 10⁵ years costs ~5×10¹⁸ J of kinetic energy, or **under 2 MW averaged continuously** — energy-only, ignoring propellant efficiency, but the margin is wide enough that efficiency won't close it. That is a few hundred residents' worth of the 5 kW/person budget, spent to station-keep an object housing far more than a few hundred people. A civilisation that routinely moves ten-million-tonne habitats does not abandon a rock over a drift that cheap to cancel.

So Centaurs are **ordinary hosts, priced by cost like everywhere else** — volatile-rich D/P bodies, artificially lit, more expensive than Trojans and cheaper than the Kuiper belt, with their orbits under active control. Nothing in the model now treats them differently, and there is no `stability[]` term anywhere in the pseudocode.

The remaining categories were never in question: SDOs are limited by cost alone (extreme `Q`, century-scale transits), and NEOs, MBOs, Trojans, and resonance-protected KBOs are stable on civilisational timescales without any help.

### Suggested undeveloped fractions

Read this as the residue, not the rule — **every one of these categories is majority-developed, the scattered disc included**:

| Category | Typical `a` | **Undeveloped** | Dominant flavour of the rest |
|---|---|---|---|
| NEO | 1–1.3 AU | **~0.5%** | prime real estate + all industry; nothing spare left |
| MBO | 2.2–3.3 AU | **1–2.5%** | the bulk of the civilisation |
| Trojan | 5.2 AU | **~5%** | volatile-rich, artificially lit |
| Centaur | 8–25 AU | **~7.5%** | as Trojans but colder; orbits actively station-kept |
| KBO | 40–50 AU | **~20%** | sparse, huge, cold, decades out |
| SDO | `q`~30, `Q` 100+ | **~33%** | outposts on the perihelion-accessible minority |

These are half the values an earlier draft carried. The reasoning behind the cut: a fusion-propelled civilisation that has already decided a 53-year transfer is worth making does not then leave 65% of the scattered disc untouched. Δv and patience set *where the frontier thins*, and they should shape the gradient — but at this level of technology they are not a hard barrier anywhere in the system, and treating them as one made the outer regions read as abandoned rather than as thinly settled.

These are checkpoints on one continuous curve, not per-category constants. At `k = 0.25` the costs they're fitted against are:

| Case | Δv | `t_hohmann` | **Cost** | → undeveloped |
|---|---|---|---|---|
| Accessible NEO | 3.0 | 0.5 yr | **3.1** | ~0% |
| Inner belt | 10.7 | 1.0 yr | **11.0** | ~1% |
| Outer belt | 14.3 | 1.6 yr | **14.7** | ~2.5% |
| Trojan | 15.4 | 2.7 yr | **16.1** | ~5% |
| Centaur | 18.2 | 4.8 yr | **19.4** | ~7.5% |
| KBO | 15.6 | 53 yr | **28.9** | ~20% |
| SDO (`a`~65) | ~16 | ~95 yr | **~40** | ~33% |

Note how little of the Centaur figure is transit — 1.2 km/s of a 19.4 total. Centaurs are expensive because their orbits are eccentric and inclined, not because they're far, which is why they land nearer the Trojans than the Kuiper belt despite being at 8–25 AU. The Kuiper belt is the reverse: 13 of its 28.9 is pure waiting.

Two encoding notes:

* **Interpolate, don't step.** Drive `p_undeveloped` off the continuous cost `Δv + k·t_hohmann` and treat the table as checkpoints to fit against, the same way `generateSpectralType` uses distance anchors. A hard per-category jump would draw a visible seam at every category boundary — most obviously across the 2:1 resonance and at the Trojan/Centaur line — and those seams are artefacts, not features. Within a category, `i` and `e` still modulate it, so a 30° high-eccentricity KBO can be undeveloped while its low-`i` neighbour isn't.
* **Small objects inside the belt are not undeveloped, they're spent.** Below the smallest habitat floor there is nothing to build, but in a fully-worked inner system there is also no reason such a fragment was never touched — it reads far better as Mining Remains, the dregs of an operation, than as pristine rock a hundred million people flew past. Route sub-floor objects to Remains inside ~5 AU and to `undeveloped` outside it.
* **Watch where that floor sits, because it decides more than it looks.** Below it the *habitat* vocation is empty, so a body that also fails the dry-silicate industrial gate has nowhere left to go but mining — at 100%, regardless of any weight. That single interaction was what made mining dominate the NEOs, whose median object is only ~160 m across. See the floor discussion in the size regimes below.

---

## Layer 1: sunlight, and what it actually constrains

Worth settling before the gates, because it's easy to over-constrain here.

| Distance | Insolation | Mirror area for Earth-daylight interior |
|---|---|---|
| 1.0 AU | 1,361 W/m² | ×1 |
| 2.2 AU | 281 W/m² | ×4.8 |
| 3.3 AU | 125 W/m² | ×10.9 |
| 5.2 AU | 50 W/m² | ×27 |
| 8 AU | 21 W/m² | ×64 |
| 44 AU | 0.7 W/m² | ×1,936 |

**Mirror mass never binds.** Aluminised film runs ~0.1 kg/m². Lighting an O'Neill's land area to ~500 W/m² at 5.2 AU needs about 1 kg of mirror per m² of land, against 12,500 kg/m² of shielding — 0.008% of the mass budget. Even at 44 AU it's ~0.6%. So there is *no mass-based* reason a Trojan can't have windows, and the generator shouldn't pretend there is.

What does bind is architecture: a mirror 10–30× the habitat's own area becomes the dominant structure, dwarfing what it illuminates and needing active shape control while tracking the sun past a rotating hull. So treat this as a **design-plausibility weight, not a gate**: past ~4 AU, sunlight-fed designs give way to artificially lit ones running on fusion or on beamed power from the inner system. That last option is a pleasing loop — outer-system habitats are the customers that justify the Beamed Energy Complexes clustered around 1 AU.

Practical encoding — tag each type `sunlit` or `artificial` and taper the sunlit weight with distance (say ×1 inside 3 AU, ×0.4 at 5 AU, ×0.05 beyond 10 AU):

* **Sunlit:** O'Neill cylinder, Bernal sphere, Stanford torus, Tented craters, Tented asteroid, and any water-shielded (transparent) Millennial Sphere.
* **Artificial:** Kalpana, Hempsell, Diskworld, Asteroid caves, opaque Millennial Sphere, Robinson terrarium, Modular station (its solar arrays are for power, not light).

---

## Layer 2: size (c)

### The spin-comfort floor — a hard minimum host size

`sizing.md` derives maximum sizes (`r_max`, crossover diameters) but never a minimum, and there is a sharp one. At 1 g, spin radius and rotation rate are locked together by `ω = √(g/R)`:

| Rate | Required `R` at 1 g |
|---|---|
| 1 rpm | 895 m |
| **2 rpm** | **224 m** |
| 3 rpm | 99 m |
| 4 rpm | 56 m |
| 6 rpm | 25 m |

Comfort studies put the tolerable ceiling around 2 rpm (up to ~4 with adaptation), so **`R ≥ 224 m` is the practical floor for a 1 g habitat** — and since each geometry's `R` is set by its mass budget, that converts directly into a minimum *host asteroid* diameter:

| Type | C-type (ρ 1.56) | S-type (ρ 2.48) | D/P-type (ρ 1.30) | M-type (ρ 3.9, 70% usable) |
|---|---|---|---|---|
| Stanford torus | 131 m | 112 m | 139 m | 113 m |
| Diskworld | 167 m | 143 m | 178 m | 144 m |
| Bernal sphere | 213 m | 183 m | 227 m | 184 m |
| Kalpana | 222 m | 190 m | 236 m | 192 m |
| Hempsell | 228 m | 196 m | 243 m | 197 m |
| O'Neill cylinder † | 372 m | 319 m | 395 m | 321 m |

These sit ~5–8% above the shielding-only figures originally tabulated here, because the budget now also carries `sizing.md`'s 4.2 t/m² internal load on every floor. Structure is *not* what moves them — at a 224 m hull it is under a third of a percent of the shielding, which is exactly the regime the old estimate called a rounding error. The M-type column moves least in relative terms despite its far lower `r_max`, for the same reason: 224 m is only a ninth of metal's 1.96 km asymptote.

The Hempsell's row is the one figure not at a 1 km ceiling: its ceiling is capped at 0.25R (see sizing.md), 56 m at a 224 m hull, so its smallest floor carries less air (it was 233 / 199 / 247 / 201 m before the cap).

† O'Neills are built in matched pairs, so the mass budget covers two hulls — diameters are the single-hull figure × 2^⅓ = 1.26. Larger complexes (4, 6, 8) scale the same way and should require correspondingly larger hosts, which is a good reason for them to be rare.

**The Dumbbell is the exception, and that's its whole point.** Its spin radius is the tether length, not any habitat dimension, so it can put small spheres on a 300 m tether and hit 2 rpm at 1 g from a host far too small for any other rotating design. It should therefore **dominate the small end of the rotating range** (~50–150 m hosts) where every other spin type is gated out. That also matches its source paper's framing as the minimum-shielding-mass configuration.

### The efficiency ranking — a correction worth noting

Population per tonne of shielding, which is what actually decides what a mass-limited civilisation builds:

**Caveat, added later:** the population column assumed one fixed population density per geometry — 20,000/km² urban for the ring and sphere designs, ~3,000/km² mixed for the cylinders and disks. That assumption is gone (see *Density is a separate draw* below), so the right-hand column is now only the *expected* value across many habitats, not a property of the type. The area column is unaffected and remains exact.

| Type | Habitable area / shielded area | Population per shielded m² |
|---|---|---|
| **Millennial sphere** | — (volumetric) | **0.073** |
| Bernal sphere | 0.62 | 0.0123 |
| Stanford torus | 0.40 | 0.0080 |
| O'Neill cylinder | 0.80 | 0.0024 |
| Hempsell | 0.62 → **5.54** ‡ | 0.0019 |
| Kalpana | 0.57 → **5.09** ‡ | 0.0017 |
| Diskworld | 0.50 | 0.0015 |

‡ **The stacking types no longer have a single area ratio** — it depends on size, *and* on a roll. The first figure is one floor — what every host below a 5 km spin radius gets, and what half of the larger ones get too, since stacking is a 50/50 choice rather than the area-maximising answer (see *the level roll* in [sizing.md](sizing.md)). The second is a stacked habitat at the fiber structural ceiling, 10 floors. See *multi-level cylinders* in [sizing.md](sizing.md). This reorders the ranking outright above ~2 km hosts: the two artificially-lit stacking cylinders go from the bottom of the area table to several times the top of it, which is the intended consequence — shielding is bought once for the outside of a habitat, so floors added inside it are close to free.

The torus's row was re-derived when its round tube was flattened to a valley-shaped bowl under a glass
arch (same land, a fifth less shielding: area ratio 0.32 → 0.40, minimum and crossover hosts a few
percent smaller). The Bernal's row was re-derived when its land widened from ±20° to ±38° of latitude — out to where its
window ring begins, at the same ~0.8 g the stacked cylinders stop at — which nearly doubled its area
ratio (0.34 → 0.62) and lifted its minimum and crossover hosts a few percent, since floors cost mass.

Two results here contradict things assumed elsewhere in the notes:

* **The O'Neill family beats the torus on habitable *area* per tonne, by 2.5×.** `sizing.md` concludes the opposite ("the torus is a far more area-efficient shape") but that comparison was of *radii*, not areas: yes `R_torus = 2.82·R_ONC` for the same mass, but the ONC's area coefficient is 20× larger, so it wins overall. The torus used to come out ahead once population *density* was applied (20,000/km² urban vs 3,000/km² mixed), winning by 2.65× on people while losing on room per person — "the torus is the dense-city option, the O'Neill the spacious one". **That conclusion no longer holds**, because density is now drawn per habitat rather than fixed per geometry. With the same density distribution applied to both, the area result is the whole result: the O'Neill family delivers ~2.5× the people per tonne of shielding, and a dense torus is dense because of who settled it, not because it is a torus.
* **Zero-g wins outright on paper, by 10–12×, at every size above R ≈ 20 m.** Above the thermal crossover the Millennial Sphere's population-per-tonne is *constant* at ~0.073 (population and shielding both scale as R²), which is an order of magnitude better than the best spin habitat. Taken literally, that argument doesn't just favour zero-g — it ends the conversation, and the map resolves to Millennial Spheres everywhere.

### The even split — a decision, not a derivation

**Rotating and zero-g habitats are held at a roughly 50/50 split across the inhabited population.** This overrides the mass economics above, deliberately, and it is worth being explicit that it is a setting decision rather than a result.

The in-fiction justification is that mass stopped being the binding constraint long before this era did. A civilisation that has worked its way out to the Kuiper belt is not rationing regolith; what it is actually rationing is people's willingness to live a particular way. Zero-g is a **commitment**, not a saving: generations adapt to it, terrestrial crops and large animals stay impractical, and children raised in it can't easily visit a planet afterwards. Spin gravity costs ten times the shielding and buys terrestrial agriculture, unmodified physiology, and the option of leaving. Roughly half the civilisation takes each side of that, and neither reads as the default — which is also the more interesting map, since the two families look nothing alike at render time.

**Encode it as a family roll, not as weights.** Don't try to reach 50/50 by tuning per-type weights: the eligible set changes with every host, so any weight table calibrated on the median asteroid drifts at both ends of the size range. Instead pick the *family* first — 50/50 among whichever families the gates left standing — and only then pick a type within it. Where one family is empty the other takes the object outright, which is what should happen: above 100 km only tented types survive, and below ~150 m only the Dumbbell holds up the rotating side. That means the realised global split lands a little zero-g-heavy; see **Expected global shape**.

The `massEfficiencyPrior` term this replaces is therefore gone from the pseudocode. Population-per-tonne still matters — it's the right prior for choosing *within* the rotating family, where the ranking above is uncontested — it just no longer decides the family.

### Density is a separate draw

The efficiency table above, and the per-type constants behind it, quietly assumed that a habitat's *shape* decides how its residents choose to live — a torus is a city, an O'Neill is countryside. There's no reason that should hold. The same torus can be packed to arcology density or left as parkland; the geometry fixes how much floor exists, not what goes on it.

So population density for every rotating type is **sampled per object**, independent of geometry: log-normal, with a spread of 0.356 decades, so a habitat can land roughly 8× either side of its centre at 2.5σ. Log-normal rather than uniform because density is a ratio spanning orders of magnitude — uniform in linear space would make nearly everything dense, and uniform in log space would make an arcology as common as an ordinary town.

### ...but it is not independent of *size*

Independent of geometry, yes. Independent of **area**, no — that was a mistake, and a visible one. With a flat 500–30,000/km² draw, the largest habitats could roll the densest interiors: a 135,000 km² cylinder holding **4.1 billion people**, a structure the size of Bangladesh packed at the density of Manhattan. Nothing on Earth or in the literature looks like that. Past a certain size a habitat stops being a city and becomes a country, and countries are not dense.

So the *centre* of the draw slides with floor area, as a power law decaying onto a floor:

> `median = 1,000/km² + 3,000/km² × (floor area / 50 km²)^−0.4`

**The real world follows this law closely.** Fitting Manhattan, Paris, Singapore, Hong Kong, Greater London, Tokyo metro, Belgium, the Netherlands, Bangladesh, the UK, Germany, Japan and France — four orders of magnitude of area — gives `density ∝ area^−0.55`, with R² = 0.93.

This curve departs from the terrestrial one in three ways. Two come from the same root cause — **a habitat has no wasteland**, since every m² of its floor was built on purpose:

* **Flatter exponent.** A country's density is dragged down by land nobody can live on — mountain, desert, tundra, ice — and it accumulates more of that the bigger it gets. A habitat never does, so it thins out with size more gently than Japan does.
* **A floor at 1,000/km²**, rather than declining indefinitely. This is the important one. The terrestrial curve keeps falling because countries keep accumulating emptiness; a habitat's "countryside" is inhabited parkland. So a habitat of *any* size settles around garden-suburb density, and France- or Japan-like sparseness (120–330/km²) sits about 2σ down — uncommon but perfectly possible — rather than being where the largest habitats typically land.

And one from the opposite direction:

* **A reference point below the terrestrial curve, because a habitat feeds itself.** A 50 km² habitat is not a 50 km² slice of city: it grows its own food, processes its own air and holds its own water inside that same 50 km². Manhattan is fed by a continent.

What it produces, measured over the 524,000 rotating habitats on the map:

| Habitat size | Count | Median density | Comparable to |
|---|---|---|---|
| < 10 km² | 110,151 | 9,500/km² | Singapore (8,000) |
| 10–100 km² | 240,064 | 4,500/km² | Greater London (5,700) |
| 100 km²–1k | 126,758 | 2,600/km² | Tokyo metro (2,800) |
| 1k–10k | 38,495 | 1,630/km² | Bangladesh (1,100) |
| 10k–100k | 7,707 | 1,260/km² | garden suburb, at Belgium's scale |
| 100k–1M | 823 | 1,130/km² | garden suburb, at France's scale |

Everything past ~10,000 km² sits on the floor, which is the intent: at that size the median habitat is a garden suburb wrapped around a landscape, not a country of mountains and tundra. The **typical** population of the largest habitats is therefore about `area × 1,000` — roughly 700 million for a France-sized one — with the densest 2σ outliers reaching ~4 billion. That upper figure is close to the 4.1 billion that prompted this change, but it is a different animal: London's density over a France-sized floor as a rare draw, rather than Manhattan's density over a Bangladesh-sized floor as an ordinary one.

The variety survives, which was the point of the draw in the first place: the spread is held constant *in log space*, so a country-sized habitat has exactly as much room to be unusually crowded or unusually empty as a town-sized one — it just varies around a different centre. Roughly 9% of habitats sit at 3× their size class's median or above, and 9% at a third of it or below.

### Why the density rule moves the headline numbers so much

Worth writing down, because the size of the effect is surprising and the reason is not obvious:
**population is area-weighted, and nearly all of the floor area is in a handful of huge habitats.**

| Size band | Habitats | Share of all rotating floor area |
|---|---|---|
| < 100 km² | 350,215 | 1.9% |
| 100 km²–1k | 126,758 | 7.3% |
| 1k–10k | 38,495 | 22.2% |
| 10k–100k | 7,707 | 39.6% |
| 100k–1M | 823 | 28.7% |
| > 1M km² | 1 | 0.2% |

Habitats above 10,000 km² are **1.6% of the count but 68.5% of the area**, because floor area grows with host size far faster than the number of large hosts falls. So `Σ(area × density)` is decided almost entirely by what density the *biggest* habitats get, and the whole model collapses to one number — the area-weighted mean density:

| Model | Area-weighted mean | Rotating residents |
|---|---|---|
| Flat draw, 500–30,000/km² | 5,300/km² | 2.85 T |
| Gradient, no floor | 750/km² | 0.40 T |
| **Gradient + 1,000/km² floor** | **1,933/km²** | **1.04 T** |

Three things follow, and they're the practical guide to tuning this:

* **The floor is the dominant dial now.** It sets the area-weighted mean almost single-handedly, since everything past ~10,000 km² sits on it. Doubling the floor roughly doubles the rotating population; the exponent and reference only redistribute among the small habitats, which carry ~2% of the area between them.
* **The fall from 2.85 T is the gradient's doing, not the floor's.** The floor *raised* the total 2.58× from where the bare power law left it. Quoting the two changes together makes it look as though adding a floor cost population, which is backwards.
* **The small end gained.** Habitats under 100 km² went from 56.1 B to 61.8 B residents, because at that size the gradient centres *above* the old flat 3,873/km². The change is not a uniform thinning — it is a rotation of the whole distribution about roughly the 300 km² mark.

(The flat model's area-weighted mean is 5,300 rather than its 3,873 median because a log-normal's mean sits above its median. That factor applies identically to all three rows, so it cancels out of the comparison.)

### Tented bodies get the same treatment, with their own calibration

The tented types were the last flat number in the model: every tented world was settled at exactly
200/km², so two of them differed only in size. They now draw from the same distribution the rotating
types use — log-normal at the same spread, around a median that decays with enclosed area onto a
floor — with constants of their own:

> `median = 100/km² + 200/km² × (enclosed area / 20,000 km²)^−0.4`

They need the size term as much as the rotating types do: enclosed area spans **7,900×**, from a
6,300 km² crater field on a 100 km body to Pluto's 50 million km². The calibration keeps the whole
of that range inside notes/types.md's "low hundreds per km²" — ~410/km² at the small end, ~300 at the
median tented world, ~110 for the dwarf planets — with the per-object draw spanning roughly 8× either
side, and clamped to 25–1,500 so an outlier can't read as suburbia under a tent.

The reference sits well below the rotating one, and should. A tent covers natural ground at a few
hundredths of a g: there is no soil until someone makes it, the terrain is whatever the cratering
left, and nothing tall gets built under a membrane. It is the one habitat type that settles a
landscape rather than building one.

### The same question for zero-g — a different answer

The zero-g family looked like it had the same problem, and on inspection it mostly didn't. Population there is thermally limited, growing as R² while enclosed volume grows as R³, so **room per resident already rises linearly with radius**: the largest spheres sat near 10⁶ m³ per person. That is the same room per person as a country-scale rotating habitat at the 1,000/km² floor under a 1 km ceiling. On space per resident the two families were already consistent, and nobody in a 500 km sphere was short of room.

What *was* wrong is subtler. The median habitat sat at exactly **1.0× its thermal ceiling**, and two things follow from that:

* Every habitat is engineered with no margin at all, its population landing precisely where its own skin saturates.
* A sphere's shielding mass and its radiating area are both `4πR²`, so thermal population came out *exactly* proportional to host mass. The biggest rocks therefore produced **115 billion people in a single object** — fourteen times Earth's population — each with 686,000 m³ to themselves. The number was large purely because the object was.

So the ceiling stays a ceiling and stops being a target. How full a habitat is typically built now declines with its radius, on the same shape as the rotating rule:

> `occupancy = 0.02 + 0.98 × (radius / 1 km)^−0.5`, capped at 1

A small sphere is built to house as many people as scarce material allows and runs right up against its limit; a 500 km one was built by people who wanted a world, and is settled accordingly. The per-object thermal-load draw is unchanged and now varies a habitat *around* that centre, so its asymmetry keeps its original meaning — the upper tail still buys external radiator arrays — while becoming unreachable on anything large.

The result: the most populous habitat in the solar system is a 267 km Millennial Sphere holding **9.3 billion**, which is a good place for it to land — the largest single structure anywhere holds about what Earth does. Nothing exceeds 10 billion. Median room per resident barely moved (6,400 → 7,900 m³), so small and mid-sized habitats are essentially untouched; this bites only at the top, which is where the implausibility was.

A habitat sitting well below its thermal ceiling is no longer *limited* by heat rejection in any meaningful sense, so the inspector's Limiting factor reads **Room per resident** rather than **Heat rejection** below 0.85× — naming the decision rather than the constraint.

**Cost of both changes together: total settled population falls from 92.25 T to 16.57 T**, rotating from 2.85 T to 1.04 T and zero-g from 65.5 T to 10.8 T. Almost all of that was coming from a few thousand giants that were either implausibly dense or implausibly saturated. The 50/50 *count* split between the families is untouched, and the population ratio between them actually improves, from about 1:23 to 1:10.

Two consequences worth being explicit about:

* **It decouples the type distribution from the population distribution.** The largest settlements are no longer predictable from the habitat's shape; you have to look. That's the point.
* **It invalidates the population-per-tonne ranking as a *type* property** (see the caveat on the table above). The base weights that pick between spin geometries still use that ranking, which is now better read as a designer's preference ordering than as a derived efficiency — worth revisiting if the within-rotating mix ever needs retuning.

### The zero-g equivalent: thermal load

The same argument applies to the volume-or-thermal types (Millennial spheres, the Dumbbell's spheres, Asteroid caves), but the quantity to vary is different. Their interiors aren't rationed by floor area — they're rationed by **heat**. Above ~450 m across, every one of them is thermally limited rather than volume limited, so the number that decides how crowded it feels is how hard it runs against its own heat-rejection ceiling.

So draw a **thermal load** per habitat, as a multiple of what a plain sphere can radiate unaided from its own skin: **0.1× to 2×, median exactly 1**.

The two ends are not symmetric, and the distribution reflects that:

* **Above 1×** the habitat has to shed heat through dedicated external radiator arrays instead of its own surface. That's an engineering feat with a real ceiling — around 2× before the arrays dominate the structure — so this half is tight, and about a quarter of habitats sit in it.
* **Below 1×** the place is simply not filled to capacity, which requires no justification whatsoever. So this is where the long tail goes, running out to 0.1× for the genuinely near-empty.

Two-sided log-normal, then, rather than one spread across an asymmetric range: a symmetric draw would either never reach 0.1× or put implausible weight on habitats running at twice their unaided capacity. As drawn, ~33% land within 15% of the limit, ~27% are above it on radiators, and ~15% are under half-filled.

The volume allowance still caps the result — a small sphere fills up at 1,000 m³/resident before heat rejection ever binds, which is why the realised m³/resident distribution has a hard floor at 1,000 and a long tail above it (median ~6,800).

### Size regimes

| Host diameter | What's possible | Notes |
|---|---|---|
| **< ~20 m** | Mining remains; `undeveloped` only past ~5 AU | Below anything's floor — see Layer 0 |
| **~20–80 m** | Modular station (2–62 modules, 11–330 residents), Mining | The smallest thing worth shielding. A Millennial Sphere needs a 100 m sphere's worth of mass, which arrives between ~45 and ~80 m depending on the host's density; the two never share a host |
| **~50–150 m** | Millennial sphere (once the host affords 100 m), Dumbbell, Datacenter, Beamed energy, Mining | Dumbbell is the only spin option |
| **~150 m–1 km** | + Torus, Diskworld, Bernal, Kalpana, Hempsell; O'Neills from ~350 m | The `<1 km` industrial types live entirely here |
| **~1–6 km** | Everything. Prime real estate | Below every fiber-tier crossover — bigger rock genuinely means bigger habitat. Stacking types earn their second level from ~2 km |
| **~6–16 km** | Torus/Diskworld/Bernal plateau; the O'Neill and the stacking cylinders still scaling | See the ladder below |
| **~16–100 km** | Tented craters, Asteroid caves, Mining complex | All geometries past crossover; surplus mass |
| **> 100 km** | Tented craters, Tented asteroid only | Existing rule in types.md, and consistent: these bodies are self-compacted (low porosity, no caves) and far too large to spin |

### The crossover ladder

`sizing.md`'s crossover diameter — where the habitat reaches `R_useful = r_max/2` and stops growing with its host — differs per geometry, and that ordering is itself a generation rule. Fiber-tier (C-type density, single hull except where noted):

| Type | Crossover host diameter | if stacked ‡ |
|---|---|---|
| Stanford torus | 5.7 km | — |
| Diskworld | 7.3 km | — |
| Bernal sphere | 9.3 km | — |
| Kalpana | 9.7 km | **12.7 km** |
| Hempsell | 10.1 km | **13.5 km** |
| O'Neill cylinder † | 16.2 km | — |

‡ The stacking types have two crossovers, one per design, because the level roll decides how much mass the habitat has to absorb before it plateaus. A stacked build keeps using a bigger rock for longer. Which one a given habitat gets is the 50/50 roll in [sizing.md](sizing.md), so both rungs are occupied on the map.

**Rule: bias the choice toward geometries whose crossover exceeds the host's diameter.** Below ~6 km everything is still scaling and the choice is free. Between 6 and 16 km, picking a torus wastes most of the rock while an O'Neill complex still uses it — so the type distribution should climb this ladder as hosts get bigger, which produces the satisfying pattern that the largest habitable asteroids carry the largest and most elaborate structures without that being hardcoded.

Two changes from the version of this table that assumed a plateau at `r_max` and no structural mass:

* **Every rung moved down** (the torus from 7.3 to 6.1 km), because halving the ceiling cuts the mass needed to reach it by 4× while the structural term at the ceiling doubles it back — net ~0.83× on diameter. Charging structure makes habitats plateau on *smaller* hosts, not larger ones.
* **The ladder stretched at the top, and the stacking types climbed it — when they stack.** A stacked Kalpana or Hempsell moves up past the Bernal sphere. Their levels are extra mass to absorb, so they keep using a bigger rock for longer, which is the desired outcome: the most elaborate structure is also the one reserved for the largest hosts. A single-level build of the same type plateaus earlier, which is the cost of that design choice and part of what makes the two visibly different.
* **The top of the ladder came down when the O'Neill subtypes were folded in.** A stacked O'Neill ceiling used to reach 28.1 km, the longest-scaling geometry by a clear margin and the reason the ladder ran to 28 km at all. With only the classic O'Neill left, at 16.2 km, nothing keeps absorbing rock past that — so hosts between ~16 and ~30 km now have surplus mass no rotating geometry can spend, and land on tented or cave builds instead.

### Metal-tier is where this bites hardest

> **Superseded figures (2026-10-18):** the metal tier is now maraging steel, `r_max ≈ 10.8 km` and `R_useful ≈ 5.4 km` (see *Maraging steel and PBO* in sizing.md). Crossover diameters scale roughly as `R_useful^(2/3)`, so the list below moves up ~3.1× (torus ~1.2 km, O'Neills ~3–4 km), and a large metal host can now just fit a second level. The conclusion — metal bodies are better mined than settled — still holds, at ~8× less radius than fiber instead of 46×. The paragraphs below are kept as written for the crude Fe-Ni tier.

For M/X hosts, `r_max` collapses from ~90.6 km to 1.96 km — so `R_useful` is just **980 m** — and the crossover diameters collapse with it: **0.37 km (torus), 0.47 (Diskworld), 0.60 (Bernal), 0.62 (Kalpana), 0.65 (Hempsell), 1.04–1.28 (O'Neills)**. Essentially every M/X asteroid above ~1 km is already past the ceiling, so all of them converge on the same fixed-size habitat regardless of host size, wasting the rest. This is a strong, physically-grounded reason for metallic bodies to be **mined rather than settled** — which is also exactly what the composition table says they're worth.

A note on the level roll: it is deliberately *not* another axis of the type distribution. It changes no habitat types — the eligibility gate asks about a 224 m hull, far below the 5 km a level needs, and the crossover weighting uses a shielding-only proxy — so the precomputed type assignment is untouched by it. It varies what a given type *looks like*, which is the layer this document otherwise leaves alone.

The multi-level rule sharpens this considerably. A level needs 1 km of radial room inside the 0.8 g line, so it takes a 5 km spin radius to fit even one — five times what a metal-tier host can ever reach. **Stacked levels are a fiber-tier privilege outright**, and a metal-tier cylinder is now beaten by its fiber-tier equivalent not by the old 46× on radius alone but by that again on floors. The trap is deeper than it was.

### Porosity gates

* **Asteroid caves** require an actual rubble pile: macroporosity ≥ ~25%, so the 0.2–200 km regime, and preferentially C/B/P/D/T (30–40%) or M/X (30–50%). Usable cavern volume ≈ 30% of void volume. Above ~4 km diameter caves go thermally limited rather than volume limited (regolith is an insulator — they need dedicated surface radiators, worth showing visually).
* **Robinson terrarium** requires monolithic rock, which the porosity model makes rare, *and* lands in a narrow size band once spin comfort and useful gravity are both applied:
  * Raw rock: spin-comfort floor at **D ≥ 488 m**, and gravity falls below 0.1 g past **D ≈ 2.7 km** → band **0.5–2.7 km**.
  * Raw Fe-Ni: **1.4–22.6 km**, reaching a more respectable 0.2–0.3 g in the 8–12 km range.
  * A narrow band, intersected with a rare porosity roll, is enough to make this type genuinely uncommon without an arbitrary rarity dial.

---

## Layer 3: spectral type (b)

The composition table splits cleanly into three industrial families, and the split holds up against every constraint above.

| Family | Types | Has | Lacks | Vocation |
|---|---|---|---|---|
| **Volatile/carbon-rich** | C, B, P, T, D (+K) | 10–30% water ice, 15–35% carbon/organics, fiber- or polymer-tier structure | metal, dry silicate | **Human habitation** |
| **Dry silicate** | S, Q, V | 65–95% anhydrous silicate, basalt-fiber feedstock, minority Fe-Ni | water, carbon | **Energy & compute** |
| **Metal** | M, X | 40–70% Fe-Ni | everything else | **Mining** |

Why each holds:

* **Volatile-rich types are the only ones that can close a life-support loop locally.** C/B carry 10–15% water ice plus 40–45% hydrated silicates with extractable bound water, and 15–20% carbon for biomass; P/T/D carry 25–30% ice and 30–35% organics. They're also fiber-tier structurally (carbon fiber, `r_max` ~90 km) — or, for P/T/D, polymer-tier (PBO fiber, `r_max` ~152 km) — so nothing caps their habitats early. K is the best hybrid — 25% carbon and 15% Fe-Ni, structure and biology from one rock.
* **S/Q/V make the best solar cells and the worst farms.** The Datacenter and Beamed Energy notes already restrict to "silicon-rich," and the reason is specifically *dry* silicate: hydrated clays are poor feedstock for high-purity silicon reduction, so C/B's silicate content doesn't substitute despite being comparable in quantity. V is the extreme case at 80% basaltic silicate — ideal for both cells and basalt fiber, and with essentially no water or carbon at all. A habitat on an S/Q/V host is possible and structurally excellent, but permanently dependent on imported volatiles, so it should be **less likely, not impossible** — and when it happens it's plausibly a company town attached to industry rather than a colony in its own right.
* **M/X are a trap for habitats and a prize for mining**, per the metal-tier crossover collapse above.

### Suggested weights

Habitat (any inhabited type), industrial (Datacenter / Beamed energy), mining:

| Type | Habitat | Industrial | Mining | Rationale |
|---|---|---|---|---|
| C | 1.00 | 0.05 | 0.30 | ice + carbon + fiber |
| B | 1.00 | 0.05 | 0.30 | as C, slightly more ice |
| K | 0.90 | 0.30 | 0.35 | best hybrid; some silicon |
| P | 0.80 | 0.05 | 0.35 | ice-rich, silicate-poor |
| T | 0.80 | 0.05 | 0.35 | as P |
| D | 0.70 | 0.02 | 0.35 | most ice, least usable rock |
| S | 0.35 | 1.00 | 0.40 | dry; import volatiles |
| Q | 0.35 | 1.00 | 0.50 | as S, more exposed metal |
| V | 0.30 | 0.90 | 0.20 | driest; best cells & fiber |
| X | 0.25 | 0.30 | 0.80 | metal-tier ceiling |
| M | 0.15 | 0.05 | 1.00 | metal-tier ceiling; the prize |

Note mining isn't only a metal business: water is the most valuable export in the outer system, which keeps C/P/D mining plausible out past Jupiter where metal mining wouldn't be worth the transit.

### Interaction with distance

Spectral type is itself distance-correlated (`generateSpectralType`), so these weights compound with Layer 0 automatically and produce the right emergent picture without any extra rule:

* Inner belt (~2.2 AU): 55% S, 12% X, 6% V → **industrial and mining heartland**, habitats on the C/K minority.
* Outer belt (~3.3 AU): 30% C, 12% P, 10% D, 8% B → **the population centre**, and simultaneously where sunlight is still workable for windowed designs.
* Trojans (5.2 AU): 50% D, 20% P → volatile-rich but artificially lit, and Datacenters essentially absent (both because D/P can't make cells and because 5.2 AU is ~34× off the compute-per-mass optimum).
* KBO/SDO: D/P only, no solar, decades of transit → tented and cave types on huge bodies, nothing industrial.

---

## Special case: the Solar Datacenter and Beamed Energy Complex

These are the only types with a real *optimal* location rather than a preference, per `sizing.md`'s array-cooling result, and they should be sited on `q`, not `a`:

* **Hard gate: `q ≥ 0.64 AU`** — inside that the array exceeds its own maximum operating temperature no matter how it's built. This is the one genuinely hard orbital gate in the whole model.
* **Peak compute-per-mass at `q ≈ 0.64 AU`**, on a plateau: within ~10% of optimal anywhere from 0.44–0.71 AU, ~1.7× worse at 1 AU, **~10× worse at the main belt** (with the 330 K compute radiator; see `sizing.md`).
* So the ideal host is a **low-eccentricity NEO with `q ≈ 0.6–0.8 AU`** — specific enough to be uncommon, which suits infrastructure that should look deliberately placed. Weight by `q`: ×1.0 for 0.64–0.9 AU, ×0.6 at 1.0–1.3 AU, ×0.15 for MBOs, ~0 beyond 4 AU.
* Both types keep the existing `< 1 km` and dry-silicate restrictions. Between them, split by region: Datacenters cluster at the optimum, Beamed Energy Complexes spread wider (they're aiming at customers, so proximity to inhabited regions matters more than raw efficiency) — a Beamed Energy Complex at 1.5 AU makes sense in a way a Datacenter there doesn't.

## Mining Complex vs Mining Remains

Sequential states of the same process, so the split should be a time-like roll, not a composition one: perhaps 25% active complexes, 75% remains among mined objects, biased toward remains for smaller and more accessible bodies (mined out earlier). Remains are also a good sink for objects that pass no other gate — a sub-floor fragment near a settled region reads much better as the dregs of an industrial operation than as an untouched rock.

### Mining pressure: how much of the map is a quarry

The spectral weights in Layer 3 answer "how attractive is this body as a mining target", which is **not** the question the generator actually needs answered. What it needs is "how many objects are in that state right now" — and those differ, because mining is a *phase* an object passes through, not a permanent vocation. A civilisation this old has already worked through most of what it wanted; what you see is the fraction caught mid-process, plus the remains of everything finished earlier.

Left unscaled, the weights put **40%+ of the belt in the mining vocation**, which is wrong twice over: it overstates the industry relative to a settled civilisation, and it makes the map repetitive to explore, since clicking at random lands on a quarry nearly half the time. So apply a single global **mining pressure** multiplier to the mining vocation weight, and hold the result to a ceiling of **no more than 20% of any category inside the Kuiper belt**.

A single global multiplier is the right shape for this, rather than per-category tuning: it damps mining's share of the vocation roll while leaving the habitat and industrial weights to renormalise among themselves in exactly their existing proportions, so the rotating/zero-g/industrial balance is preserved untouched. Anything freed up goes back to those three in the ratio they already had.

---

## Putting it together

```
generateHabitat(identity, a, e, i, D_km, spectralType, category):
    rng = seededRandom(identity, 'habitatType')

    # 0. developed at all? — the exception, not the rule
    cost    = deltaV(a,e,i) + 0.25 · hohmannTime(a)     # k = 0.25 km/s per year
    p_undev = undevelopedCurve(cost)             # ~0 at cost 3 … ~0.65 at cost 40
    if rng() < p_undev: return 'undeveloped'

    # 1. hard gates
    eligible = ALL_TYPES
        .filter(minHostDiameter(type, spectralType) <= D)
        .filter(maxHostDiameter(type) >= D)      # the >100 km rule, cave/terrarium bands
        .filter(porosityGate(type, D, spectralType))
        .filter(orbitGate(type, q))              # datacenter q >= 0.64 AU
    if eligible is empty:                        # sub-floor fragment
        return a < 5 ? 'miningRemains' : 'undeveloped'

    # 2. vocation — what is this object *for*?
    vocation = weightedChoice({
        habitat:    w_hab[spectralType],
        industrial: w_ind[spectralType] · qWeight(q),      # 0 unless D < 1 km, NEO/MBO
        mining:     w_min[spectralType] · demand(a),
    }, rng)                                                # weights: Layer 3 table

    # 3. within habitat, pick the FAMILY before the type — the even split
    if vocation is habitat:
        families  = [zeroG, rotating].filter(f => eligible ∩ f is non-empty)
        family    = weightedChoice(equalWeights(families), rng)
        candidates = eligible ∩ family
    else:
        candidates = eligible ∩ vocation

    # 4. weights within the chosen family
    for type in candidates:
        w[type] = baseWeight[type]
                · categoryWeight[type][category]
                · sunlightWeight(type, a)        # taper for 'sunlit' types
                · crossoverFit(type, D)          # prefer crossover >= D
                · efficiencyPrior(type)          # pop-per-tonne, *within* family only
                · regionBias(bucket(a, i), type) # see below
    return weightedChoice(w, rng)
```

The three-level shape — develop? → vocation → family → type — matters more than any individual weight. Each level is a different kind of question, and collapsing them into one table is what makes distributions drift when the gates change: a single flat table over ~20 types has no way to hold "half of habitats rotate" fixed while the eligible set moves under it.

### One addition worth making: cluster, don't sprinkle

Independent per-object draws produce salt-and-pepper randomness — every neighbourhood looks like the global average, which reads as noise rather than as a civilisation. Real settlement clusters: colonies found colonies, industry follows industry, and asteroid families share both composition and accessibility.

Cheap fix that stays stateless: derive a second seed from the object's *orbital neighbourhood* rather than its identity — e.g. `seededRandom(bucket(a, i), 'region')` on a coarse grid (say 0.1 AU × 5°) — and use it to skew that region's weights toward one or two dominant types. Neighbouring objects share the bucket and so share a flavour, while remaining individually deterministic and requiring no storage. The map then shows recognisable regions — a Kalpana-heavy stretch of the outer belt, a low-inclination NEO band thick with Datacenters — which is a far stronger read at the zoom levels this sim actually gets viewed at.

## Expected global shape

Rough targets, kept because they're what the reasoning above predicts. For what the implementation *actually* produces across all 1.5M objects, see **[habitat-census.md](habitat-census.md)**, regenerated by `npm run report:habitats` — that file is the measurement, this section is the intent, and where they disagree the census wins.

### The date — why 2900

The map is drawn at a fixed epoch, **2900-01-01** (`data-pipeline/build-planets.ts`), which is also
the civilisation's in-fiction present. It was 2526 — "500 years from today", picked arbitrarily —
and 2900 is the conservative end of what this much building would actually take.

Nothing physical constrains it. The habitats consume **0.87% of the main belt's mass**, their 73 PW
draw is 2×10⁻¹⁰ of the Sun's output, and a Hohmann transfer to the Kuiper belt is ~55 years against
a timeline of centuries. Even construction is affordable per head: 1,525 t of engineered mass per
resident sounds enormous, but steady exponential growth only builds the *increment* each year —
~30 t per person per year at 2% growth, against the ~12.5 t every human already extracts today.

**What binds is making people**, and the two ceilings agree, which is the reassuring part: growing
at 5%/yr would demand ~76 t per person per year of engineered mass, about 6× today's per-capita
rate, exactly as fertility reaches the Hutterite ceiling of ~4.1%/yr — the highest any real
population has sustained.

Earth's billions don't count toward the total: they are on Earth, and mass emigration is far harder
than birth in situ. Taking colonisation as beginning ~2100 and reaching ~10⁷ people off-world by
2200, the 27.35 T here is **21.4 doublings** away:

| Sustained growth | Doubling | Elapsed | Arrives |
|---|---|---|---|
| **2%/yr** — the 20th century's peak, and the choice here | 35 yr | 749 yr | **~2950, rounded to 2900** |
| 3%/yr — US frontier, 1800s | 23 yr | 494 yr | 2694 |
| 4%/yr — near the biological ceiling | 17 yr | 370 yr | 2570 |
| 5%/yr — Hutterite ceiling | 14 yr | 305 yr | 2505 |

Anything earlier than ~2500 needs ectogenesis at scale to break the gestation limit outright — which
this setting arguably implies anyway, since it runs uploaded minds in solar datacentres.

Changing the epoch costs nothing to rebuild beyond `npm run data:planets`: minor-planet records
carry their own SBDB epoch and are propagated to the app's epoch at render time, so the binary
asset is unaffected.

### Catalogue completeness — what the whole model is a sample of

Everything above is computed over the JPL SBDB catalogue, which is a *detected* sample: a body had
to be bright enough to find. Completeness varies by seven orders of magnitude between classes, so
the statistics page debiases it — anchoring each class on a published population estimate at a
diameter where the survey is believed complete, then continuing the size-frequency distribution
below it as `N(>D) ∝ D^-b` down to 100 m.

| Class | Catalogued (>100 m) | Estimated true | Complete | Anchor |
|---|---|---|---|---|
| NEO | 14,589 | 4.5 × 10⁴ | 33% | ~1,000 over 1 km, ~95% found; 25,000 over 140 m |
| Main belt | 1,489,224 | 1.2 × 10⁸ | 1.2% | complete above 5 km; b = 2.0 gives ~1.2M over 1 km |
| Jupiter Trojan | 17,383 | 7.6 × 10⁷ | 0.02% | ~600k over 1 km (Jewitt); complete above 10 km |
| Centaur | 1,038 | 3.5 × 10⁶ | 0.03% | ~44,000 over 1 km (Sheppard) |
| KBO | 6,322 | 1.0 × 10¹¹ | 0.000006% | ~10⁵ over 100 km → ~10⁹ over 1 km |
| SDO | 961 | 7.8 × 10⁹ | 0.00001% | scaled from KBO by the catalogued ratio above 100 km |

**Population is far less sensitive to this than the object count**, and that is the result worth
keeping: 85% of residents live on 1–30 km bodies, which is exactly where the surveys are strongest.
What is missing is overwhelmingly sub-kilometre rubble holding almost nobody. Debiasing the inner
system therefore only **doubles** the population, 13.75 T → **27.35 T**, despite multiplying the
object count by ~70,000.

**The outer system is deliberately left at its catalogued value**, and this is a judgement call
rather than a derivation. Extrapolating Centaurs, KBOs and SDOs the same way gives ~10⁴ T residents
and swings twenty-fold on a slope nobody can currently pin down — it would also ask a great many
remote, energy-poor bodies to be densely settled, on an extrapolation spanning six orders of
magnitude in diameter from a population we only see the very top of (the smallest catalogued KBO is
10 km across). The KBOs already in the catalogue are the large bright ones, which are also the ones
anyone would actually settle. So past Neptune the catalogue is taken as the answer, and only the
*object count* is debiased.

Planets, major moons and minor moons are folded into the statistics as a seventh location
category, **Planets & moons** — not a dynamical class like the other six, but the split a reader
actually wants: people on worlds against people on small bodies. 462 bodies against a million and a
half, carrying **1.41 T** between them, 9.3% of the catalogued total. Inside it the three groups are
settled three different ways: planets and major moons take hand-authored populations (the only
underived numbers in the model, `src/data/settledWorlds.ts`), while minor moons take ordinary habitat
rolls and so land in the real families and types alongside the minor planets.

The map can colour its point cloud by four different quantities, chosen in the filter panel, and the
choice of palette follows from which *kind* of quantity each one is:

| Mode | Kind | Palette |
|---|---|---|
| Region | categorical (identity) | the six dynamical-class hues, shared with the legend and filters |
| Habitat | categorical (identity) | four hues plus a de-emphasis grey for Unsettled |
| Diameter | sequential (magnitude) | **viridis**, 8 steps, positioned on **log** diameter |
| Population | sequential (magnitude) | **magma**, 8 steps, plus a reserved grey for uninhabited |

The two sequential modes use matplotlib's perceptually uniform colormaps rather than the single-hue
ramp a sequential scale normally takes. A one-hue ramp encodes magnitude in lightness alone, which
gives five or six steps anyone can tell apart — enough for "darker here than there", not enough to
read a value off a legend, which is what a dense scatter of 1.5M points actually needs. This is not
the "never a rainbow" case that rule guards against: jet and hsv are banned for being perceptually
non-uniform and reversing in luminance, and viridis and magma exist to fix exactly that. Both are
truncated to their brighter ~60% — their dark ends are near-black by design, and full magma starts
at 1.52:1 against this map's background.

Two further decisions worth recording. **Habitat colours 5 groups, not 19 types** — nineteen simultaneous
hues is far past the point where any two are distinguishable, and these are the same groups the
filter checkboxes already use. **Population ships as a precomputed byte** per object
(`minor-planets-population.bin`, written by `npm run data:habitats` alongside the type byte): it
needs the full `habitatMetrics` solve, ~20 s over the dataset, which cannot happen at load. Only
rank matters for a ramp, so one byte over eight decades of log population is ample.

The app carries the same measurement in its **Statistics** view: headline totals, population by region and by habitat family, and the urbanisation split. It reads `public/data/statistics.json`, built by `npm run data:statistics`. Both that and the census run the full generator over every object, so **re-run both after touching `proceduralHabitat.ts` or `habitatSizing.ts`** or the page and the inspector will disagree.

* **~97% of objects developed.** The dataset is so main-belt-dominated that the global figure is set almost entirely by the MBO row of the Layer 0 table; the outer-system fractions barely move the total even though they dominate their own regions on screen. Expect ~2–3% `undeveloped` overall against 20–33% of anything past Neptune — and that discrepancy is the point, not a bug to tune out.
* Of the developed population: **habitats are the clear majority**, mining is capped at a fifth of any inner-system category, and industry is a low-single-digit percentage outside the NEOs (where it's the largest single vocation).
* **Within habitats, an even zero-g / rotating split by construction.** In practice zero-g should come out a few points ahead, since both extremes of the size range fall to it — the >100 km tail is tented-only, and below every rotating floor except the Dumbbell's there is nothing but Millennial spheres and, at the very bottom, Modular stations. ~55/45 is a healthy landing; past 60/40 the family roll needs a thumb on it.
* Within rotating, the crossover ladder should sort by host size: Dumbbells at the small end, tori/Bernals/Kalpanas through the 1–7 km bulk, O'Neill complexes reserved for the rare 10–20 km hosts. If Dumbbells are more than about half the rotating population, the size distribution is doing too much work relative to the ladder.
  * **This check was failing, at 77.2%, and the cause was a missing mass term rather than the size distribution.** A dumbbell's sphere floors were uncosted while every cylinder's decks paid a full internal load, so the type bought floor at 0.61 m²/t against a Kalpana's 0.08 — and, because floor area goes as `r³` against shell area's `r²`, the advantage *grew* with radius. Charging the decks puts it at **34.7%**, inside the target. See [sizing.md](sizing.md)'s "Dumbbell — the floors".
  * Worth noting the check only ever failed on *population*. By count the Dumbbell was 16% of rotating habitats throughout, so the ladder itself was sorting correctly — which is why this went unnoticed for so long, and an argument for reading both columns of [habitat-census.md](habitat-census.md) rather than the share one.
* Robinson terraria should number in the dozens to low hundreds — held there by the monolithic-porosity roll intersected with a narrow size band, not by a rarity dial.
* Industrial: low thousands, tight inside 1.3 AU with a thin main-belt scatter, and absent past Jupiter.
* Centaurs: no longer a special case — a slightly thinner, colder version of the Trojan mix, artificially lit and volatile-rich, at roughly ~15% undeveloped.
* `undeveloped` should read as a **gradient, not a texture**: near-invisible in the belt, a scattering among the Trojans, the dominant note past 30 AU. If it looks like even salt-and-pepper noise at every zoom level, the cost curve has been flattened.

## Decisions

The three knobs this page originally left open are now settled:

* **Comfort rpm: 2 rpm, unchanged.** `R ≥ 224 m` stands; the minimum host diameters in Layer 2 have been retabulated for the internal-load term but the constant behind them has not moved. It remains the most influential constant in the size gates, but it is no longer the dial for rotating-habitat *abundance* — the family roll sets that directly. Reach for rpm only if the rotating population's internal *shape* looks wrong (all Dumbbells, no tori), not its size.
* **Zero-g vs rotating: an even split**, overriding the 10× mass advantage on fiction-side grounds. See "The even split" in Layer 2.
* **Development: near-universal**, with `undeveloped` scaling in with distance rather than dominating. See Layer 0.
* **`k = 0.25` km/s per year** in `Δv + k·t_hohmann`. This is a mature spacefaring civilisation with fusion propulsion, so a decades-long Hohmann transit is a real cost but not a wall — 53 years of waiting prices in at 13 km/s, about one extra main-belt trip's worth. The Kuiper belt comes out roughly 2.6× the inner belt's cost: remote, not prohibitive.
* **No dynamical-stability penalty.** Centaurs are ordinary hosts. A 10⁶-year instability is slow enough to station-keep against for a couple of MW, so it changes nothing about what gets built there. See Layer 0.

## Remaining knobs

Smaller, and all of them tuning rather than worldbuilding:

* **The family roll (0.5).** Fixed by decision, but the *realised* split depends on how much of the population sits at the size extremes where one family is gated out. Measure before adjusting.
* **Region-bias strength** in the clustering rule: too weak and the map is salt-and-pepper again, too strong and every neighbourhood is a monoculture.
* **Mining pressure** — the global multiplier on the mining vocation. Bounded above by the 20%-per-category ceiling and below by mining becoming invisible in the Trojans and Centaurs, which have the least of it to start with.
* **The minimum habitat size.** It decides far more than the handful of objects near it, because below it a non-silicate body has no vocation left but mining. The NEOs are almost entirely inside a few hundred metres, so this floor sets their character.
  * The bottom of the habitable range is now **Modular stations**, gated on the same host mass the smallest Millennial Sphere used to need, so adding them moved no object across the floor. Where they hand over to Millennial Spheres (a 50 m-radius sphere) is a separate knob, and it only decides *which* habitat a ~45–80 m host gets.
* **The density and thermal-load spreads.** Both medians are pinned (the geometric mean of 500–30,000 for rotating, exactly 1× for zero-g); what's open is how wide the tails run. Tighter makes the classes homogeneous again, wider makes the extremes routine.
* **Mining complex vs remains** (25/75), and the `a`-dependence of mining demand.
* **The shape of `undevelopedCurve`** between the anchors above. `k` is now fixed, but how the curve bends from cost 16 to cost 29 — linear, or flat then steepening — still decides whether the Trojan-to-Kuiper stretch reads as a smooth thinning or as a distinct frontier.
