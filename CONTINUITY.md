# CONTINUITY

Everything a new person (or a future me) needs to pick this up. Written to be
read top to bottom once, then used as reference.

Last updated 14 December 2026 (two websites), against `VERSION` 1.1.0.

---

## 1. What this is

Eight gas regulator sizing tools, each on two websites: hollandsupplycompany.com
and the USG site. Each one is a form on a Concrete CMS page that sizes a USG regulator and returns a model,
capacity, part numbers, capacity tables and a downloadable PDF summary.

They replaced embedded Streamlit apps (iframes pointing at `*.streamlit.app`).
Nothing Streamlit remains in production.

**The algorithms are Python and stay Python.** They are the original engineering
scripts with only the interactive `input()`/`print()` sections removed. They are
compiled to JavaScript by a translator in this repo, and the tests prove the
JavaScript behaves identically. Nobody hand-writes the sizing logic in
JavaScript.

---

## 2. How a sizing gets from Python to a visitor

```
tools/<tool>/algorithm_<model>.py        the Python you edit  (source of truth)
      │
      │  build/build.py  →  build/transpile.py
      ▼
dist/usg-<tool>.js               generated bundle, committed to the repo
      │
      │  served by jsDelivr from GitHub, at @main (section 3)
      ▼
blocks/hsc/block_<model>.html      pasted into a Concrete page - one per tool
blocks/usg/block_<model>_usg.html  on each of the two websites; each loads the
                                 bundle with a <script src> and renders results
```

`tools/<tool>/wrapper_<model>.js` sits between the two: it does the unit conversion,
validation, oversize maths and result formatting that the Streamlit front end
used to do, then calls the transpiled algorithm. `tools/<tool>/reference_<model>.py` is
its Python twin, and exists purely so the tests can compare the whole pipeline
rather than only the algorithm.

---

## 3. The single most important operational fact

**There are two deployable artefacts and they update by different routes.**
Nearly every "I made the change but nothing happened" moment traces to this.

| What you changed | Where it lives | How it reaches the site |
| --- | --- | --- |
| `algorithm_<model>.py`, `wrapper_<model>.js` — sizing results, validation messages, unit conversion, **and everything in the PDF's Inputs table** | `dist/usg-*.js`, served by jsDelivr | **push** — CI rebuilds and publishes, and the pages pick it up within minutes. No block is touched |
| `block_<model>.html` — page markup, styling, PDF layout, page copy, form fields | the pasted block | re-paste the block; instant |

### The blocks load `@main` — a push goes live on its own

Each block loads its bundle from the `main` branch:

```
https://cdn.jsdelivr.net/gh/my-usg/sizingtool@main/dist/usg-<tool>.js
```

Nobody edits or re-pastes a block to release an algorithm change. (From
October to December 2026 the blocks were pinned to a commit hash instead, which
meant editing the hash in every block and re-pasting it on every release. That
was dropped on 2 December 2026.)

**What happens when you push** a change to `algorithm_<model>.py`, `wrapper_<model>.js` or
`VERSION`:

1. CI builds each tool and runs the translation check (`difftest.py`). That is
   the **only** thing that can stop a release, and a data or rule change never
   trips it: it runs the website's JavaScript and the Python on the same new
   data and fails only if they disagree, which would mean the site telling
   customers something the Python would not.
2. CI regenerates every `fixtures_<model>.json` and prints which answers in the test
   set changed — in the Actions log, under **"Update expected results"**. This
   is a report, not a gate (it used to fail the build).
3. CI commits the rebuilt `dist/` and fixtures as **"Rebuild sizing bundles
   from algorithms [skip ci]"**, then purges jsDelivr's cache twice, 90 seconds
   apart.
4. A few minutes after the run goes green the pages serve the new bundle.
   Check with `USGSizing.versions` (below) against section 5.

**The trade-off.** Any push to `main` reaches customers within minutes, with
nothing in between but the translation check. A mistyped capacity goes live as
fast as a fix does. So after an algorithm push, read the "Update expected
results" step in the Actions log and make sure the changed answers are the ones
you meant. To undo a change, revert it and push.

**If a page still shows the old hash** a few minutes after a green run:

1. Hard-refresh (Ctrl+Shift+R), or open the page in a private window — the
   browser may be holding its own copy.
2. In the Actions run, confirm the **publish** job ran and committed. It is
   skipped when any "verify" job fails.
3. Open the purge link for that bundle, **on its own**:
   `https://purge.jsdelivr.net/gh/my-usg/sizingtool@main/dist/usg-<tool>.js`
4. Failing all that, jsDelivr refreshes `@main` by itself within 12 hours.

If `@main` ever proves unreliable in practice, the fix is to serve `dist/` from
GitHub Pages (enable Pages for the repo and add `https://my-usg.github.io` to
the site's `script-src`) — not to go back to pinning.

**Freezing a page on purpose.** Put a commit hash in place of `main` in a
block's script address and that page stays on that commit's bundle until the
address is changed back. Useful for an emergency rollback without touching the
repo; easy to forget, so note it in section 5 if you do it.

**Pull before you commit from a local copy.** CI commits `dist/` and fixtures
back to `main` after every algorithm push, so a local copy goes stale. A stale
`dist/` or `fixtures_<model>.json` is harmless now — CI rebuilds both from the
algorithms — but an old `algorithm_<model>.py` uploaded over a newer one undoes the
newer change.

**Order matters when a release changes both a block and its bundle.** The
block goes live the moment it is pasted; the bundle a few minutes after the
push. Pasted against the old bundle, a new block can be actively wrong — the
IRV default (section 6) made the form send 0, which the old algorithm read as
"no IRV can pass", so every IRV request fell back to a monitor until the bundle
caught up. The same would have happened with the MAIP units, read as psi. So:
push, confirm the new `sources` hash is live, *then* paste.

### Checking what a live page is running

Open its console and enter:

```js
USGSizing.versions
```

It answers with one entry per bundle on the page, for example:

```
{ 'model-121': { version: '1.1.0', algorithm: 'sha256:5dcb0364c49d', sources: 'sha256:fcd0af94eaca' } }
```

Each tool reports two hashes. **`algorithm`** covers `algorithm_<model>.py` only;
**`sources`** covers the algorithm, the wrapper and `VERSION`. A wrapper-only
change — a validation message, a unit conversion, a summary line — moves
`sources` and leaves `algorithm` alone, so check `sources` against section 5.

The address of the bundle actually loaded is in the page source (search for
`sizingtool@`) or the Network tab. It should read `@main`; anything else is a
frozen page (above).

---

## 4. Repository layout

```
tools/<tool>/                     one folder per sizing tool, 7 files each,
│                                 every name ending in the tool's model
├─ algorithm_<model>.py           THE PYTHON YOU EDIT
├─ tool_<model>.json              entry function, injected globals, output name, page
├─ wrapper_<model>.js             units, validation, result shaping
├─ reference_<model>.py           Python twin of the wrapper, for the tests
├─ scenarios_<model>.json         test inputs: edge_cases, fixtures, fuzz ranges
├─ fixtures_<model>.json          expected output - generated, but committed
└─ form-map_<model>.js            how the browser test drives that form

blocks/                           one block per tool per website
├─ hsc/block_<model>.html         hollandsupplycompany.com
└─ usg/block_<model>_usg.html     the USG site - slightly different markup

```

`<model>` is the folder name without "model-": tools/model-143/ holds
algorithm_143.py, tools/model-rpc/ holds algorithm_rpc.py, and
tools/all-models/ holds algorithm_all-models.py; the 143's blocks are
blocks/hsc/block_143.html and blocks/usg/block_143_usg.html. The build scripts
find files by this rule, so a file named any other way is invisible to them.

```
build/
├─ transpile.py              Python → JavaScript translator
├─ build.py                  builds one tool or all
├─ difftest.py               proves the JavaScript matches the Python
├─ fault_sweep.py            finds inputs an algorithm cannot answer
├─ make_fixtures.py          regenerates expected results
├─ run_js.js                 runs a bundle over a batch of inputs
└─ browser_test.js           drives a block in a headless browser

dist/usg-<tool>.js          generated bundles - PUBLISHED via jsDelivr
.github/workflows/build.yml  build, check, commit dist + fixtures, purge the CDN
README.md, DEPLOYING.md, VERSION
```

---

## 5. The eight tools

| Tool | Page | Bundle | `algorithm` | `sources` |
| --- | --- | --- | --- | --- |
| all-models | `/resources/regulator-sizing-tools/general` | `usg-all-models.js` | `09e7061b47f1` | `15b7f9d7c3e9` |
| model-046 | `…/model-046` | `usg-model-046.js` | `eb5541651495` | `8ff31e335984` |
| model-121 | `…/model-121-122` | `usg-model-121.js` | `6ffc1abc5adc` | `9f55b60318de` |
| model-143 | `…/model-143` | `usg-model-143.js` | `33f40a7290fd` | `ba76fc9aceab` |
| model-243 | `…/model-243` | `usg-model-243.js` | `0774cfcb227c` | `6cb133864d5d` |
| model-461 | `…/model-441-461` | `usg-model-461.js` | `216036c49f40` | `c85867faeb44` |
| model-496 | `…/model-496` | `usg-model-496.js` | `d4b10a7ed4ca` | `965f62c3f500` |
| model-rpc | `…/model-243-rpc` | `usg-model-rpc.js` | `3ecdeb14f743` | `8d1a4ed27243` |

All sixteen blocks, on both sites, load `@main`. **Every row is from 23
December 2026** (`updated`: monitor setpoint limits, orifice selection, the
441/461's Single/Double orifice names, worker-monitor wording, plus the two
return fixes in section 14). The notes that follow give earlier values. The all-models, 046 and 461
rows are from 22 December 2026 (`updates` and `seats`: new 441/461 inlet
limits, the general tool's new model choice, seat names); before that they read
`5f2bf491783e` / `5626979430a3`, `c55afe249166` / `fbd2d2f75b77` and
`78eeeb70d5b9` / `fa6172e010ff`. For the other rows, the `sources` column is from
the 22 December 2026 wrapper change that lists every input in the PDF (section
12); it moved every `sources` hash and no `algorithm` hash. Before it the
`sources` column read, in table order, `6aab37928cfe`, `cdd6434c314d`,
`f7b579b200cb`, `833653f4247f`, `564866b0d41c`, `03a6cc9339f1`, `378df8c94259`,
`9a531b86925c`. The `algorithm` column is the hashes after the 2 December 2026
release (new `data046` in both the 046 and all-models copies), except the 046
121, 143, 243, 461, 496 and RPC rows, which are from 22 December 2026
(fail-open capacity, section 6);
before that they read `cb860a1ca1ef` / `9a008b9c2b9a` and `5dcb0364c49d` /
`fcd0af94eaca`. Update the table
whenever a push changes a bundle — CI's rebuild commit lists the files that
moved, and each one's hashes are near the end of it (search for `sources:`).
Before that release the 046 and all-models rows read `d929fe2c5c0c` /
`6415985e9e0e` and `ab4ee3ccf0ac` / `6d78d64eba68`; a page still showing either
is running the old bundle.

A comment-only edit to an algorithm still changes both hashes, because they
cover the file's text: on 21 December 2026 new `# Fail Open Function`
headings moved six rows while the JavaScript stayed identical line for line.
To tell a cosmetic change from a real one, look at CI's rebuild commit: if
only the hash lines in `dist/` changed and no `fixtures_*.json` did, nothing
a customer sees has changed.

Bundles join a shared `window.USGSizing` namespace rather than replacing it
(`sizeAllModels`, `sizeModel046`, …), so two tools could coexist on one page.

### What differs between them

They look alike but the shapes genuinely differ; do not assume one is a copy of
another.

* **all-models** picks between every model family except the **496**, which
  was removed from it on 21 December 2026 (`remove496`). No capacity tables. Its
  entry point returns five values. Its copy of `run_regulator_selection461`
  also takes `vp_preference`, supplied as an injected global (the 441/461 tool
  passes it as a function argument instead).
* **model-143, model-496** the simplest: IRV-only protection, a flat set of
  capacity tables, no monitor option.
* **model-046** IRV *or* monitor; tables grouped into labelled sections, and an
  IRV request shows **both** the IRV and Monitor families.
* **model-243** the most conditional tables: which family appears depends on
  outlet pressure and protection type across standard and high-pressure data,
  and an IRV request at ≥2 psi outlet is drawn as monitor tables.
* **model-121** returns **six** values (standard map, V-Port map, 122 map, then
  the selection). Tables list **body size** rather than orifice, drop six
  registers with no V-Port variant, and gate the PDF button on a separate
  `apply121` flag. Has a min-flow field, and a **V-Port preference**
  (`vp_preference`, `"standard"` or `"vport"`) supplied as an injected global —
  the 441/461 tool has the same input but passes it as a function argument.
* **model-461** entry takes the flows as **arguments**; tables come from the
  algorithm's own `build_standard_table()` / `build_vport_table()` with six
  columns including Qmax/Qmin. No pipe-size input. Has a V-Port preference
  input, passed as an argument rather than injected.
* **model-rpc** the only tool with a **model selector** (N/A (any) / 243-RPC /
  -A / -B), passed as `model_input`.

---

## 6. Making a change

### Change how sizing works

1. Edit `tools/<tool>/algorithm_<model>.py`.
2. `python3 build/build.py` — fails loudly if the Python uses a construct the
   translator does not support (see section 8).
3. `python3 build/difftest.py <tool>` — must report zero mismatches.
4. `python3 build/fault_sweep.py <tool>` — should report no new faults.
5. `python3 build/make_fixtures.py <tool>` — read the diff to see which
   answers changed and confirm they are the ones you meant. Optional before a
   push: CI regenerates and commits fixtures itself and prints the same diff.
6. `node build/browser_test.js <tool>`.
7. **Run the full `difftest.py` with no tool named**, not just the tool you
   changed. It compares every tool's Python against the bundle committed in
   `dist/`, so it also catches a change somebody else made and never rebuilt —
   that is how a dropped `data496` column was found.
8. Commit `algorithm_<model>.py` and push. It goes live on its own (section 3); read
   the "Update expected results" step in the Actions log once it has run.

Steps 2-7 are good practice, not requirements: CI runs the build and the
translation check itself, and nothing else can stop a push.

Two copies of the same logic is the normal state here: all-models carries its
own copy of every family's functions. Change one, change the other, and say
in the commit which ones.

### Change the page, PDF layout or copy

Each tool has a block on **two websites**: `blocks/hsc/block_<model>.html` for
hollandsupplycompany.com and `blocks/usg/block_<model>_usg.html` for the USG
site. They differ slightly (the USG blocks have no cart, prices or lead times,
and send customers to Holland's sizing tools page instead), so a change to one
usually needs making by hand in the other. Edit the block, run
`node build/browser_test.js <tool>`, then re-paste it on its site. No push
required for the site, but push anyway so GitHub matches what is live.

**Leave every script address at `@main`**, on both sites. The browser test
fails a block that loads anything else. Until 14 December 2026 the USG blocks
were still pinned to `a822d31` / `7ccdaff`, so they never received the
December 2 `data046` change; a copy of the HSC blocks pinned to `20b912b`
nearly went into the repo the same day.

The browser test drives only the HSC blocks through the scenarios. For the USG
blocks it checks just the bundle address, so check a USG page by hand after
changing its block.

jsdom, which the browser test uses, does no layout, so it cannot tell whether
fields line up or a label wraps. For layout work, render the block in headless
Chromium (`pip install playwright` then `playwright install chromium`) at a
desktop, a mid and a phone width, measure element positions, and look at a
screenshot. That caught a broken phone layout and an over-stretched grid that
no test would have.

### What else needs touching

| Change | Also update |
| --- | --- |
| Capacity numbers, thresholds, spring ranges, selection order, part-number format | Nothing |
| A new **output** field (new key in the `match` dict) | `wrapper_<model>.js` **and** `reference_<model>.py` field lists |
| A new **input** the user supplies | a control in `block_<model>.html`, its `buildInput()`, plus `wrapper_<model>.js` and `reference_<model>.py`; add it to `scenarios_<model>.json`'s `random` block |
| Renaming injected globals, the entry signature, or `match` keys | `wrapper_<model>.js`, `reference_<model>.py`, `tool_<model>.json` |

`wrapper_<model>.js` and `reference_<model>.py` **must change together** — they are compared
field for field, so editing one alone fails the differential test. That is the
point of having both.

### The 121/122, three rules worth knowing

Both live in `will_work_vp()` and `run_regulator_selection121()`, and both exist
in **two copies** — `tools/model-121/` and the 121 section of
`tools/all-models/`. Change one, change the other.

* **A 122 is not offered on a high-efficiency or generator load.**
  `will_work_vp()` returns `"No"` when `pload > 0` and the register starts
  `R122`. It sits in that function rather than in the selection loop so the 122
  capacity table reports "No" for the same reason the body was passed over,
  instead of the row silently disappearing from contention. Note that `pload` is
  the *share* of the load, so ticking the box and leaving the slider at 0 leaves
  the 122 available — the two cannot be told apart from `pload` alone.
* **The V-Port preference decides which valve type is tried first**, and the
  other is tried when the first produces no match, so the preference only
  changes the answer where both would work. One consequence is not obvious:
  `gen_match121()` ignores `result122` entirely on a V-Port pass, because the
  122 has no V-Port variant, so **a V-Port preference effectively removes the
  122 from contention** — every input that selected a 122 under "Standard"
  selected a 121-12 V-Port under "V-Port" in a sweep of the pressure range. If
  the 122 should still win where it fits, the V-Port pass has to consider it.
* **The outlet pipe size note depends on inlet *and* outlet pressure.**
  `body_size_min121(ip, op, reg)` looks the answer up in `pipe_size121`, read
  off the heavy dashed lines in the capacity tables of brochure USG-SB-007
  Rev. 2, pages 4-7. Each regulator lists its setpoint columns (an outlet
  ceiling) and, in each, its inlet bands; both are "less than or equal to".
  R1210813 at a 7" wc outlet reads the 7" wc column, where 2" pipe runs from
  just above 3 psi up to 50 psi inclusive, so 50 psi gives 2" and 51 psi gives
  3". It replaced an inlet-only rule that ignored the outlet. Note its callers:
  all-models calls it **inside** `algorithm_<model>.py`, but model-121 calls it from
  **`wrapper_<model>.js` and `reference_<model>.py`**, outside the algorithm, so a signature
  change there is three edits, not two (section 7). Three readings of the
  drawing are awaiting confirmation from USG (section 13).

### Pressures, units and validation

* **Unit conversion lives in the wrapper**, in `toPsi()` (`to_psi()` in
  `reference_<model>.py`): bar × 14.5, kPa ÷ 6.89476, in wc ÷ 28, oz ÷ 16. The block
  sends the number and the unit name exactly as typed; the algorithm only ever
  sees psi. Every tool has its own copy, so a factor change is sixteen edits.
* **The MAIP takes psi, bar or kPa**, converted like the inlet. In psi it is
  truncated to a whole number, as it always was; a converted figure keeps its
  decimals, because truncating 8.62 bar (124.99 psi) to 124 would put it below
  an inlet of the same 8.62 bar and fail "MAIP must be >= inlet". The PDF
  summary shows it in the unit entered.
* **Pressure differential.** The general, 441/461 and 046 tools refuse an
  application whose inlet **or** MAIP is more than 600 psi above the outlet:
  "Pressure differential (> 600 psi) too large — consider two pressure cuts."
  Exactly 600 is allowed — checked by brute force over every one- and
  two-decimal pair, in Python and JavaScript, because floating-point
  subtraction can leave a nominal 600 a hair over. The MAIP only counts when
  one is entered. On the general tool the older rule — an outlet under 3 psi
  above a 175 psi inlet — still applies below 600, and only one of the two
  messages is ever shown.

### The IRV pressure limit

* **The form's IRV field starts at 0, meaning "use the default".** The four
  `will_irv_work*()` functions turn 0 into: 2 psi below a 2 psi outlet and 5 psi
  from 2 psi up for the 143, 243 and 496; outlet + 10 psi for the 046. A typed
  value is used as entered. The wrapper and reference defaults are 0 to match.
* **0 also means no cap on a monitor setpoint.** The old default of 2 capped
  monitor setpoints *below* outlets above 2 psi — a 243 at a 3 psi outlet got a
  1-2 psi monitor spring.
* **The limit used is reported**: on the PDF's inputs line ("5.0 (default)",
  or "Default (not used)" when the result has no IRV), and as a Sizing
  Adjustments row whenever the result was sized with an IRV. Partial-IRV
  results get no row — the body has an IRV but no limit was checked.
* **The wrapper repeats the default rule** rather than reading it from the
  algorithm, so the two must change together. It was verified by typing each
  reported default back in and getting the same regulator, in all four model
  tools.
* **On the general tool each family uses its own default in the same run**, so
  the 143 is held to 5 psi while the 046 gets outlet + 10. An 046-2 can win only
  because its default is looser; type the same number in and the 143 takes it
  (17 of 146 default runs in a sweep). The report is accurate either way; see
  section 13.
* The 143 no longer declines IRV above a 2 psi outlet — that check is
  commented out in both copies — and the 243 keeps its own early "No" for IRV
  at 2 psi and up, so its 5 psi default branch is never reached.

### Fail-open capacity (every tool except the general one)

`failopen_046(reg, inlet_p, outlet_p, opp)` in `algorithm_046.py` gives the
flow through the selected regulator if it fails wide open, for sizing a relief
valve. It uses an orifice coefficient K (1/8" 33, 3/16" 74, 1/4" 132, 5/16" 206,
3/8" 292, 1/2" 520) with absolute pressures P1 and P2: `K·√(P2·(P1−P2))` below a
pressure ratio of 1.894, otherwise `K·P1/2` (critical flow). Then ×0.7 for a
monitor, and × the gas-type multiplier.

* It is set in `gen_match046()` on **every selection**: the 046, the 046 with a
  monitor, and the 046-2 (IRV and partial IRV), which is passed as "IRV" so it
  gets no monitor reduction. All six orifice sizes have a K, so every selection
  gets a value.
* It shows as the **last row of Sizing Adjustments**, "Full-Open Capacity
  (CFH)", rounded to whole CFH, on both sites' blocks, and so also in the PDF's
  Sizing Adjustments (see "Where the full-open capacity shows" below).
* It passes through `wrapper_046.js` and `reference_046.py` as `failopen`,
  formatted like the capacity. The browser test checks it is shown when the
  algorithm gives one and absent when it does not.

The **121/122** has the same feature, added 22 December 2026:
`failopen_121(reg, inlet_p, outlet_p, opp)` in `algorithm_121.py`, the same
formula with K by **body size** from `body_type121()`: 3/4" or 1" 1400,
1" 1400 (the 122-8 1" body, `R1220810`, which `body_type121()` labels
separately), 1-1/4" 1750, 1-1/2" 2750, 2" 4750, 2-1/2" 5250, 3" 11000. Every selection
branch in `gen_match121()` sets it (121, 121-8-HP, 122, standard and V-Port),
and the 122 bodies use the same K as the 121 body of the same size. It shows
in Sizing Adjustments on both sites' 121 blocks, through
`wrapper_121.js` / `reference_121.py`, like the 046's.

Every body size has a K, so every 121/122 selection shows a value. A body
label missing from `failopen_121()` would give K = 0 and the page would quietly
show no fail-open line, which is how the 122-8 1" was caught: if a body size is
added to `body_type121()`, add its K too.

The **143, 243, 496 and RPC** followed the same day, each with its own
`failopen_<model>()` using the same formula, K by **orifice** label from
`orifice_type<model>()`:

| Tool | K by orifice |
| --- | --- |
| 143 | 1/8" 33, 9/64" 42, 5/32" 52, 3/16" 74, 1/4" 132, 5/16" 206, 3/8" 292, 1/2" 520, 5/8" 820 |
| 243 | 0.207" 90, 1/4" 132, 3/8" 292, 1/2" 520, 3/4" (10° or 30°) 1100, 1" 1800, 1-1/4" 2480 |
| 496 | 1/8" 33, 3/16" 74, 1/4" 132, 5/16" 206, 3/8" 292, 1/2" 520 |
| RPC | 1/4" 132, 3/8" 292, 1/2" 520, 3/4" 1100, 1" 1800, 1-1/4" 2480 |

Every label each `orifice_type<model>()` can return has a K (checked label by
label). The 143 and 496 pass `"None"` or `"IRV"` as the protection, so never
get the monitor reduction; the 243 and RPC pass the real one.

The **441/461** is different: its `failopen` is set to `max_capacity`, the same
number it shows as Calculated Capacity, so the two lines always match. A
non-selection carries `"N/A"`, which the wrapper skips.

All seven, and the general tool, carry it through each tool's wrapper and
reference as `failopen`. A sweep of each tool's random inputs found no
selection without a value.

**Where the full-open capacity shows** (changed 22 December 2026, on all 16
blocks). It used to be a line under Calculated Capacity, "Fail-Open Capacity
(CFH, for sizing relief valves)". It is now the last row of **Sizing
Adjustments**, labelled **"Full-Open Capacity (CFH)"**. The block adds it, not
the algorithm: `adjustmentsOf(body)` copies `body.adjustments` and appends the
row when `body.failopen` is set, and both the page table and `lastRun.adjustments`
use it, so the PDF's Sizing Adjustments carries the row too. A selection with no
other adjustments now still shows the table, holding just this row. The
browser test expects the row after the algorithm's adjustments, and fails if
the old "Fail-Open Capacity" line comes back.

**All Models** shows the same line, from whichever family was selected,
through `wrapper_all-models.js` / `reference_all-models.py` (21 December 2026).
Its algorithm carries its own copies of `failopen_046()`, `failopen_121()`,
`failopen_143()` and `failopen_243()`, each identical to its tool's, and the
441/461 section's `max_capacity`, so every family it can pick shows a value
(a sweep of its random inputs found none missing). `failopen_046()` was added
last (`046update`, 21 December 2026). The 496 family is no longer in All
Models at all.

### Data tables worth knowing

* **`data496` runs to a 125 psi inlet**, with the 125 column an exact copy of
  the 100 column so capacity reads flat from 100 to 125. It was dropped once
  without anyone meaning to, which silently removed every 496 answer above a
  100 psi inlet; nothing pinned that range, and only a stale bundle gave it
  away. Its 0.5 psi outlet section holds whole numbers.
* **`data143` has outlet sections at 0.125, 0.25, 0.5, 2 and 6 psi.** 0.125
  duplicates 0.25, and 2 duplicates 6 except that only 2 carries a 5 psi inlet
  row — which is what keeps the 143 out above a 2 psi outlet below a 10 psi
  inlet (section 14).
* **A single 122 with no monitor** gets an internal-control worker
  (`…INTCON…`) and no control line kit, in both copies of `hsc_pnc121()`.

### Adding a ninth tool

Copy an existing `tools/<slug>/` folder, drop in the Python, fill in
`tool_<model>.json`, adapt `wrapper_<model>.js` + `reference_<model>.py` + `block_<model>.html` + `form-map_<model>.js`,
add a `random` block to `scenarios_<model>.json`, and **add the slug to `matrix.tool`
in `.github/workflows/build.yml`** — otherwise CI silently ignores it.

---

## 7. Verification, and why it is not optional

* **`build/difftest.py`** runs the same inputs through the Python and through
  the exact JavaScript the site loads, comparing the **entire** result object:
  every selection field, capacity, part number, warning, adjustment, summary
  line, error message, and every cell of every capacity table. ~10,000 inputs
  per tool. Any difference fails the build — the only check that can.
* **`build/browser_test.js`** loads each real block in a headless browser and
  checks the rendered page against `fixtures_<model>.json`. 456 checks
  currently: eight are the USG blocks' bundle addresses (section 6), sixteen the
  PDF-inputs-match-the-form checks (section 12), and the
  count moves with how many blocks have pricing on (`PRICING_ON`, section 10).
  Each one adds seven logged-in and anonymous price display checks
  (section 12): 456 with none on, 504 with all eight. In CI
  it is **report only**: CI never deploys a block, so a block problem must not
  hold back a bundle — but a red result there still deserves a look. As
  well as the sizing result it pins the cart link, the quantity box defaults,
  the account-pricing note and its position, the Items Needed layout and seat
  display names (`ITEMS_LAYOUT` lists the tools held to them — all eight), and
  the include-kit checkbox: present exactly when there is a kit, ticked to
  begin with, and removing only the kit from the cart when unticked. Many of
  these checks run inside an existing scenario, so the count does not move when
  one is added; when adding one, break the block on purpose and confirm it
  fails.
* **`build/fault_sweep.py`** walks each tool's input ranges looking for inputs
  the algorithm cannot answer (a spring colour missing from a table, and so on).
* **`fixtures_<model>.json`** pins exact expected output. Since 2 December 2026 CI no
  longer fails when it is stale: it regenerates it, commits it, and prints the
  answers that changed in the "Update expected results" step. That keeps data
  changes from being blocked, but it moves the job of catching an *accidental*
  change from the build to whoever reads that log.

### Real bugs the differential test caught

Keep it in the pipeline. Every one of these was invisible by inspection:

* Python `list + list` concatenates lists; the naive JavaScript translation did
  string concatenation — wrong part numbers in one branch.
* `'N/A'['color']` raises `TypeError` in Python but silently returns `undefined`
  in JavaScript, producing a corrupted part number (`R.441-57S…None.I`) where
  Python correctly refused to size.
* `format(9.05, '.1f')` is `9.1` in Python; a scaled-rounding implementation
  gave `9.0`.
* `f"{x:,}"` keeps the decimal on a float (`5000.0` → `"5,000.0"`), which
  matters because model-121 computes min flow after the float conversion while
  other tools keep it an integer.
* `$GLOBALS` was hardcoded with the all-models global names, so a tool that did
  not inject a given global still reported it present via
  `'name' in globals()` — and then referenced an undefined variable. It is now
  generated per tool from `tool_<model>.json`.
* Computing the elevation reduction before validation made Python raise
  `ZeroDivisionError` when inlet equals outlet while JavaScript produced `NaN`.
  All eight tools had it; all now validate first.
* A bulk rename left "Model 461/122" in a user-facing message.
* Adding a parameter to `run_regulator_selection461` without updating its call
  site in `allmodels_selector` raised `TypeError` on every 461 selection.
* The same again, quieter: `body_size_min121` gained an outlet argument and the
  model-121 calls in `wrapper_<model>.js` and `reference_<model>.py` kept passing two. Python
  raised `TypeError`, which the wrapper's `try` swallowed, so it showed **no**
  pipe note; JavaScript filled the missing argument with `undefined`, which
  compares false against every column, so it fell through to the last column
  and showed **a wrong** one. The build was clean; only this test noticed.

When changing a signature, grep the whole tool folder, not just
`algorithm_<model>.py` — call sites live in `wrapper_<model>.js` and `reference_<model>.py` too:

```
grep -rn "function_name" tools/
```

---

## 8. The translator is a tool this team now owns

`build/transpile.py` (~600 lines) understands only the subset of Python the
algorithms currently use:

* `if`/`elif`/`else`, `for … in`, function definitions, assignment, augmented
  assignment, comparisons, arithmetic, f-strings, list/dict literals, slices,
  single-generator comprehensions
* builtins `abs`, `all`, `any`, `float`, `int`, `isinstance`, `len`, `list`,
  `max`, `min`, `round`, `sorted`, `str`, `globals`
* methods `.append`, `.get`, `.index`, `.items`, `.join`, `.keys`, `.lower`,
  `.strip`, `.startswith`, `.endswith`, `.upper`, `.values`

Anything else — `try`/`except`, `while`, classes, `import`, generators, sets —
**stops the build** with the offending line:

```
Unsupported stmt Try at line 2
```

That loud failure is deliberate: it can never emit questionable JavaScript.
When it happens, either rewrite that line within the subset or extend the
translator. Python semantics that had to be implemented carefully and should
not be "simplified": dicts become JS `Map`s (so numeric keys still sort
numerically), banker's rounding, value-preserving `and`/`or`, `.index()`
raising rather than returning `-1`, and subscript errors raising like Python's.

---

## 9. Known algorithm defects

Run `python3 build/fault_sweep.py` after any algorithm change. Current state:
**six of eight clean, one defect in two tools.**

### all-models and model-461: monitor sizing, 85–100 psi outlet (OPEN)

Both share `spring_57S()` / `spring_X57()`, so both carry it. `gen_match` sets a
monitor setpoint of `outlet_input + 15`; above 85 psi outlet that exceeds
100 psi, past the top of the 57S spring table, so `spring_57S()` returns the
string `'N/A'` and the next line subscripts it.

Reproduce in either tool: inlet 180 psi, outlet 90 psi, flow 800,000 CFH,
monitor protection. The page catches it and asks the customer to contact
Holland — safe but unhelpful.

**Left open deliberately: it needs a product decision, not a code fix.** The
57S series has no spring above 100 psi, so answering it means deciding what
monitor spring a 57S should use up there. Options, in the order we would
consider them:

1. **Reject the candidate**, so the selection loop falls through to
   `461-X57` / `441-X57`, whose table covers 75–250 psi. Safest, and probably
   what the logic intends.
2. **Borrow `spring_X57(monset)`** while keeping the 57S body. One line, but it
   asserts that spring fits that body — only USG can confirm.
3. **Leave it.** The window is narrow and the customer reaches a human.

Do **not** simply return `None` for the monitor spring: the tool would then
present a monitor selection with no monitor spring named, which is worse than
declining. Whichever you choose, apply it to **both**
`tools/all-models/algorithm_all-models.py` and `tools/model-461/algorithm_461.py` — they hold
separate copies. The input is pinned as an edge case in both.

### Fixed, for the record

* **all-models and model-121**: `hsc_pnc121()` built the diaphragm segment as
  `'8-HP'` where the part number wants `'8HP'`, so every `121-8-HP` came out as
  `R.121-8-HP.STD.…​.8-HP.…` instead of `…​.8HP.…`. Two copies again. Only a
  narrow band of inputs reaches a 121-8-HP at all — in all-models the sweep
  found none, because the 121/122 sits last in the priority order — so this was
  rare in the field and is thinly covered by tests. `model-121`'s
  `scenarios_<model>.json` pins one case; keep it.

* **all-models and model-461**: `diap_map` was keyed `'8" AL'` while the sizing
  code emits `'8" Al'`, so the lookup missed, `diap` fell through to `'EXTCON'`
  and the line that promotes the model to `461-8-S` never fired. Every 461-S on
  an 8" aluminium diaphragm came out as `R.461-S.…` instead of `R.461-8-S.…` —
  a wrong model segment in a part number, silent, and in **both** copies. Like
  the spring defect above, one character, fixed twice.
* **model-046**: `will_irv_work046()` looked the spring up with
  `spring_map[spring]`; `spring_046()` returns `Gray` above 125 psi outlet and
  `None` above 200, so it raised `KeyError` and broke **every** IRV request with
  an outlet above ~125 psi (568 inputs on the sweep grid). The data settles it —
  the Gray spring's range reads "cannot be used with 046-2", and the 046-2 *is*
  the IRV body — so it now answers `"No"`.
* **model-rpc**: `spring_RPC()` tested `elif op < 35` with no `else`, returning
  `None` at 35 and above. Broke plain sizing at exactly 35 psi outlet (which
  validation allows) and **all** monitor sizing at ≥32 psi outlet, since the
  setpoint is capped at 35. Changed to `<= 35`.
* **model-rpc**: `model_input` is `"RPC"` when no variant is pinned — an
  internal sentinel, not a model name — and it reached the output verbatim,
  giving `Model: RPC` and a part number of `R.RPC.…`. Now translated through the
  existing label map to `243-RPC`.
* **model-rpc**: `output['contorlline']` (letters transposed) in three places
  would have silently hidden the control line kit on that tool only.

---

## 10. Add to Cart

> **Switched off again (14 December 2026).** All eight HSC blocks show **Contact
> for a Quote** in place of Add to Cart, linking to
> `https://hollandsupplycompany.com/contact`, with no prices, line total or
> account-pricing note. Lead times, the quantity box and the include-kit
> checkbox still work. It was on for one day: the price endpoint turned out not
> to recognise a logged-in customer (open item 17), so every customer would see
> list price.
>
> History: off from November, restored on 14 December (commit `pricing1`),
> logged-in pricing added the same day (`pricing2`, section 12), then off again
> (`pricingundo`). The All Models block alone was switched back on for testing
> (`price4`) and off again later that day. Pricing can be switched per block.
>
> **Nothing was deleted**, including the logged-in pricing. Each switched-off
> line is a comment marked `PRICING OFF`, in four places per block; the first,
> beside `CART_ENDPOINT`, explains the rest. Pricing is set **per block** in
> `build/browser_test.js`: `PRICING_ON` lists the tools whose blocks have it on
> (none today). Those get the full cart and logged-in pricing checks;
> every other block is held to the quote button. A block whose state does not
> match the list fails the test.
>
> **To turn pricing back on:** in each of the eight HSC blocks, search for
> `PRICING OFF` and do what each note says (uncomment the line or lines after
> it; in the results, also delete the two Contact for a Quote lines). Delete
> `QUOTE_URL` and its note. Add the tool to `PRICING_ON` in the browser test,
> run it (it must pass), then paste the block. It is a block-only
> change, so no push is needed for it to work. Following the notes gives back
> the `pricing2` blocks byte for byte; that was checked when switching off.
> Fix the endpoint first (open item 17), or customers who are logged in will
> see list price.
>
> The USG blocks have never had prices or a cart (section 6). Everything below
> describes the cart as it works when switched on.

A result with a control line kit shows an **"Include control line kit"**
checkbox, ticked by default. Unticked, the kit leaves the cart URL and the
total, its quantity box locks (keeping its value) and its price dims. Lines are
tracked by position, so unticking the kit does not disturb the regulators'
quantities.

Each result renders an **Add to Cart** control pointing at a site endpoint that
takes matched `part[]` / `qty[]` pairs, adds each to the cart and redirects to
the cart page (or to a CMS "contact us" page if any part number is
unrecognised).

It is a bare `<button>` carrying the URL in `data-cart`, with a click handler
that navigates — not an `<a href>`. The button is deliberately unstyled so the
site theme's own button rules give it its colour, padding and radius and it
matches every other button on the site; the same arrangement as the 441
configurator. Adding any colour, border or padding rule for it in the block
would out-specify the theme, since every rule there is `#usg-sizing-tool`
scoped.

```
https://hollandsupplycompany.com/api/sizing-tool/add-to-cart?part[]=…&qty[]=1&part[]=…&qty[]=2
```

Rules the blocks implement:

* Regulators first (worker, then monitor), each at quantity 1, then the control
  line kit at its own `controllineqty` — which the customer can now change, see
  section 12.
* Values are `encodeURIComponent`'d and then `%2F` is **restored to `/`** —
  part numbers contain slashes (`R.143-1.3/4.16.11`) and the endpoint's
  documented example shows them unencoded. Spaces stay `%20` and the inch mark
  in `CONTROL LINE KIT - 441-1/2"` stays `%22`; both decode correctly.
* Pairs must alternate `part[],qty[]` so they line up server-side. The browser
  test parses the URL back apart and asserts this.

`hsc_pnc*` returns a dict: `worker`, optional `monitor`, optional `controlline`
and `controllineqty`. The kit appears on the page below the part numbers as
`CONTROL LINE KIT: 2` and in the cart, but **deliberately not in the PDF**.

### Open item: NetSuite reconciliation

A generated part number that is not in NetSuite cannot be added to the cart, and
the endpoint then redirects the whole attempt to the contact page — so one bad
part blocks an otherwise valid cart.

The tools can only emit a **finite** set: **1,358 distinct SKUs** (1,355
regulator part numbers plus 3 control line kits) as at the sweep below. That
figure is stale whenever an algorithm gains orifices or springs — the 143's
9/64" and 5/32" orifices added `R.143-2.{3/4,1}.{30,31}.{11,13,20}`, and the
`8" Al` fix turned some `R.461-S.*` numbers into `R.461-8-S.*`. The list was produced by
sweeping 12,000 randomised inputs per tool plus every pinned edge case, and
delivered as `usg-sizing-tool-skus.csv`. HSC is loading the missing ones into
NetSuite.

Check these three first — they are the only SKUs with spaces, one ends in an
inch mark, and they are the newest addition to the cart, so exact-string
matching is the likely failure:

```
CONTROL LINE KIT
CONTROL LINE KIT - 243-3/8
CONTROL LINE KIT - 441-1/2"
```

Caveats: the list is thorough but produced by sampling, not exhaustive
enumeration — a combination reachable only from a very narrow input window could
be missed. It should be regenerated after any algorithm change, since new
orifices or springs mean new part numbers. Worth promoting the ad-hoc script to
`build/list_skus.py`.

If gaps persist, the options considered were: a pre-flight validation endpoint
(best experience — fails before the click), an exception list shipped in the
bundle (no endpoint work, goes stale), and passing the attempted part numbers to
the contact page so it can show them and prefill a quote form.

---

## 11. Site configuration

Content Security Policy needs both CDNs:

```
script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com;
```

`cdn.jsdelivr.net` serves the algorithms; `cdnjs.cloudflare.com` serves jsPDF
for the Download PDF Summary button. The old
`frame-src https://*.streamlit.app` entry from the iframe era is not needed.

`connect-src` matters too, for the lead time lookup (section 12). The policy
already carries `*.hsc.faxon.tech`, which covers the production endpoint at
`orchestrator.hsc.faxon.tech`. It does **not** cover the staging host
`orchestrator.hsc-staging.faxon.tech` — `hsc-staging` is a different label, so
the wildcard misses it and the browser refuses the request before it leaves,
with `Refused to connect` in the console and nothing on the page. Pointing the
blocks at staging therefore needs a CSP entry as well as a URL change. The
price endpoint is same-origin and needs nothing.

The repository **must stay public** — jsDelivr cannot read a private repo, and
neither can a visitor's browser.

CI's purge step is what makes a push show up within minutes: without it
jsDelivr may keep serving the previous `@main` bundle for up to 12 hours. It
purges twice, 90 seconds apart (section 3).

---

## 12. Page layout conventions

All eight blocks follow the same shape, and the browser test pins the order:

1. Breadcrumb, `<h1>`, intro copy and notes (merged in from the old
   "text-only" blocks; the separate blocks were deleted from the pages)
2. Inputs (below)
3. Run Sizing
4. **Results**: Regulator Selection (model, sizes, seat, spring, capacity, as a
   card with a Copy button; see below), then
   **Items Needed** — a Regulator (Worker Regulator plus Monitor Regulator when one was
   sized), then the Control Line Kit, each a bold black 16 px title (the card's
   size; until 22 December 2026 "Operating Regulator" in 24 px product-page
   blue) with its part number
   underneath and its price and lead time below that — then the total, the
   account note and Add to Cart, then the PDF button, capacity tables and
   Sizing Adjustments

The PDF button sits in its own section (rules above and below) with no
heading, styled as in the relief valve sizing tool: a plain white button,
"📄 Download PDF summary" (`#usg-pdf-btn`, 22 December 2026; it used to have a
"Download PDF Summary" heading and a ⬇️ icon).

### Inputs

Since 22 December 2026 every block (both sites) uses one design for its
inputs, replacing the original Streamlit-style layout: a single bordered form
(`usg-sheet`) in sections, each named in a light band across its top
(`usg-fs-head`), with its fields below (`usg-fs-panel`). Labels sit above
their boxes.

| Section | Holds |
| --- | --- |
| **Pressure** | inlet, outlet and MAIP in one row, each a value box with its units fused on the right (`usg-ig`) |
| **Gas Load/Flow Rate** | max flow, min flow (121, 441/461, general), units, in one row |
| **Overpressure Protection** | "required?" on the left; on the right the follow-up that applies: partial IRV when No (046, 143, 243, 496, general), IRV-vs-monitor when Yes (046, 243, general). The 121, 441/461 and RPC have no follow-up |
| **Application** | left: RPC model (RPC), pipe size (all but the 441/461), gas type with specific gravity under it when Other; right: generator/boiler with the % slider under it when Yes |
| **⚙️ Advanced Settings** | a section of the form that is collapsed to begin with: V-Port preference and 441/461-vs-121/122 priority where present and the IRV limit (046, 143, 243, 496, general) on the left; oversize override (+ slider) and altitude (+ atmospheric pressure) on the right. Tools with none of the left-hand settings put oversizing left and altitude right |

Then **Run Sizing** (navy, left-aligned) in a footer band. Before the first
run the results area shows a "No results yet" panel.

* Yes/No and other choices are segmented buttons (`usg-seg`) over the native
  radio inputs, which stay in the page, so the script and keyboard use them as
  before. The long IRV/monitor choice stacks (`usg-seg-stack`).
* A question revealed by an earlier answer sits in a light blue panel
  (`usg-f-follow`).
* Required fields get a red "Required" tag (from the `usg-req` class the script
  toggles); max allowable inlet pressure and min flow carry a grey "Optional" tag.
* The 143 and 496 IRV limit stays in Advanced Settings, inside
  `usg-opp-yes-block` (so it appears when protection is Yes); on the 046, 243
  and general tool it is `usg-irv-input-block`.
* Every input kept its id, name, options and value, which is all the script and
  the browser test rely on, so neither changed. Labels and Details text are
  unchanged. The layout was generated from each block's own controls by
  `sheet_all.py` (kept outside the repo).
* The look (navy `#1f3864`, outlined white boxes with a navy focus ring, system
  font, smaller headings, restyled alerts, selection card and table headers) is
  one CSS block at the end of each block's styles, headed "DESIGN (22 December
  2026)"; it overrides the older rules above it, which were left in place.
  Green and red Yes/No in the sizing tables are unchanged.
* Narrower screens: below 860 px the pressure row becomes two columns; below
  600 px every row is one column and Run Sizing spans the width.

### Details under inputs, and the Regulator Selection card

Both follow the relief valve sizing block (added 22 December 2026, all 16
blocks; the script that made the change is kept as `blocks_ui.py` outside the
repo).

* **Details**: a quiet "› Details" toggle (`<details class="usg-details">`,
  chevron `usg-chev`, notes `usg-note`, "Note:" in bold) right under the input's
  label, opening to the explanatory text. The (i) tooltips were removed on 22
  December 2026 (the Details carry their text); "Oversize regulator by:" was
  the one input with only a tooltip, and its advice ("Recommended to oversize
  the regulator by 20-30%") became its Details.
  Inputs with Details: inlet, outlet, MAIP, min gas load,
  pipe size, overpressure protection, partial IRV, IRV-vs-monitor priority,
  generator/boiler, V-Port, 441/461-vs-121/122, IRV limit, oversize override —
  whichever the tool has.
* The **overpressure protection** text differs by tool: all-models, 243 and 046
  (IRV or worker-monitor); 143 and 496 (full-capacity IRV); RPC, 461 and 121
  (worker-monitor).
* The **IRV limit** default is stated per tool, matching the algorithms: 143,
  243, 496 use 2 psi below a 2 psi outlet and 5 psi at 2 psi and up; the 046
  uses the outlet plus 10 psi; the general tool's note gives both. If an
  algorithm's default changes, change this note.
* **Regulator Selection card**: `usg-rec-card` with one `usg-rec-line`
  ("Label: value", nothing bold, on the page or when copied) per selection field and Calculated Capacity, and a Copy
  button (`usg-copy`, `#usg-copy-btn`) in the top right. Copy puts plain text
  ("Regulator Selection" then one "Label: value" per line) and simple HTML on
  the clipboard, falling back to plain text, then to `execCommand('copy')`; the
  icon turns to a green check for 2 s. The button is guarded with `!important`
  against the theme's button rules. The browser test checks the card and its
  button are there.
* The blocks grew to about 87 KB (HSC) and 58 KB (USG); the browser test's
  "block carries no capacity data" limit was raised from 80,000 to 120,000
  bytes. An inlined algorithm would add several hundred KB, so the check still
  catches that. With the 22 December 2026 design the HSC blocks are 94-111 KB and the
  USG blocks 66-83 KB, so the largest (the 243 and 046) are within about 9 KB
  of the limit; raise it again if a later change needs the room.

Advanced Settings is a native `<details>`, so it works by keyboard and screen
reader. Everything in it keeps its default and is sent whether or not the
section was opened; a value set and then closed away still applies, and shows
in the PDF's input summary.

The general tool's model question reads "Prioritize choosing 441/461 model or
121/122 model?" with **Model 441/461** the default; the options carry the values
`441/461` and `121/122`, mapping to the old No and Yes of "prefer combustion
regulator". The PDF summary says "Prioritize 441/461 or 121/122 Model: Model
441/461" (or 121/122); until 22 December 2026 it said "Combustion Regulator
Preferred: Yes / No".

### The PDF's Inputs list (every input, every tool)

Since 22 December 2026 the wrappers list **every input the form has**, on every
result, in the same order on every tool, with defaults spelled out — not just
the ones that applied. `wrapper_<model>.js` and `reference_<model>.py` build it
the same way, so it moves the `sources` hash (section 5) and is live once the
bundle is. Where a value was left to its default or the form hid or ignored it:

| Input | Shown as, when defaulted or not used |
| --- | --- |
| Max Allowable Inlet Pressure | "Same as inlet (default)" when it was left at 0 |
| Min Flow Rate (121, 441/461, general) | the max flow, "(default: same as max)" |
| Select Regulator with IRV (partial IRV) | "N/A (protection required)" when protection was required |
| Protection Type (046, 243, general) | the choice, "(not used)" when protection was not required |
| IRV Protect Downstream Pressure To | "5.0 (default)" when the default was used; "Default (not used)" or "3.0 (not used)" when no IRV was sized |
| Feeding a Generator or High-Efficiency Boiler | Yes / No (new row) |
| Override percentage regulator is oversized by | Yes / No (it used to carry the percentage) |
| Oversize Regulator By | always shown, "25% (default)" when not overridden (new row) |
| Specific Gravity | always shown; "N/A (set by gas type)" unless Gas Type is Other |
| Atmospheric Pressure | always shown; "14.4 (default)" when the altitude question is No |

Orifice preference and the general tool's model priority are always listed
where the tool has them, as is the RPC model. The page itself shows no inputs
list; this is the PDF (and print fallback) only. Only `summary` changed in the
fixtures when this went in: no sizing answer moved.

### Headings and notes moved into Details (22 December 2026)

"Sizing Adjustments" is now **"Sizing Adjustments/Details"**, on the page and in
both PDF routes. The general tool lost its "Fill in the inputs above…" line under
the heading, and the 121 and 441/461 their V-Port note (the V-Port question's
Details already says it). The model notes under the other headings moved into a
Details: the RPC variant note is the RPC model question's Details; the 496's
IRV note is a "Note:" at the bottom of the overpressure question's Details; the 243's and 046's are a "Note:" at the bottom of the IRV-vs-monitor
question's Details. The 121's note about covering both models stays under its
heading. The 143's note ("cannot size an internal relief valve above 2 psi set
point…") was dropped rather than moved: the 143 no longer has that limit
(section 6, IRV pressure limit).

The browser test holds each tool's PDF Inputs list to the fields that tool's
form has, on both sites' blocks: every summary label in its fixtures must map
(`SUMMARY_FIELD`) to a field label on the block, so a row copied in from another
tool's wrapper fails the test. A new summary row needs an entry there.

### Price, lead time and quantity

Each part number on a result is followed by a panel holding its price and an
availability estimate. Both are fetched from the customer's own browser after
the result has rendered, so a slow or failing lookup never delays the sizing,
and both slots stay hidden when a lookup fails — the panel with them.

* **Price**: `GET /api/chatbot/products?sku=…`, one call per SKU, same-origin
  with `credentials: 'include'`. Without the session cookie the endpoint
  answers with list price rather than the customer's price, so the credentials
  are not optional.
* **Logged-in pricing** (written 14 December 2026; switched off with the rest
  of pricing, section 10). The block shows `price`,
  falling back to `list_price`. When `price` is below `list_price` the list
  price is shown **struck through** in front of it, so the customer sees the
  discount and not just a number; "your account price" follows when the
  endpoint sets `is_customer_specific` ("your price" for a discount without
  that flag). The line total uses the same price. The "You may qualify for
  lower pricing… Login" note hides itself once any part on screen comes back
  on account pricing; a logged-in customer whose prices are all list price
  still sees it, since the tool cannot tell them from an anonymous visitor.
  Prices are fetched once per page load, so a customer who logs in in another
  tab must reload the sizing page. The browser test fakes the endpoint both
  ways (logged in at $80 against $100 list, and anonymous) and checks all of
  this, including that the request sends the login cookie. Whether the real
  endpoint returns a logged-in customer's price is outside the test: check it
  from the browser console while logged in, as in section 13.
* **Lead time**: `POST` to `LEAD_TIME_ENDPOINT`, one call for the whole
  selection (it takes 1-8 items; a selection is at most three). An estimate is
  quoted *for a quantity*, so it is cached against one and re-requested when
  the quantity changes, debounced by 500 ms. While the new estimate loads the
  old one dims rather than disappearing.
* Failures are silent to the customer and **loud in the console**, prefixed
  `[USG sizing]`. That is the only way to tell a blocked request from an empty
  answer; without it the page just shows nothing and says nothing.
* Neither figure reaches the PDF. Prices are session-specific and lead times
  move, so a saved file must not carry them — the same reasoning that keeps the
  control line kit out of the PDF.
* **Quantity** is an editable box, on the control line kit only. Regulators are
  one per selection and have no box. Changing it rewrites the cart URL in
  place, recomputes the line total and re-asks for the estimate. The boxes are
  keyed by **line position, not part number**: a monitor can carry the same
  part number as its worker, and keying on the SKU made the two lines share one
  quantity, with the last one on the page winning.

Item titles (Regulator, or Worker Regulator and Monitor Regulator when a
monitor was sized, then Control Line Kit; since 23 December 2026 a single
regulator is titled just "Regulator") are black,
bold, 16 px, the same size as the Regulator Selection card; part numbers sit under them at 16 px regular, the kit's at 14 px. Seats
are shown by their customer-facing names — Buna-N, Poly-U Tan, Poly-U Red — on
the page and in both PDF routes, while part numbers keep the codes (PT, PR,
BUNA / B). Since 22 December 2026 the 046, 441/461 and general algorithms emit
those names themselves and `hsc_pnc461()` maps them back to codes; the blocks'
`SEAT_NAMES` map (BUNA, Poly-Tan, Poly-Red) is now a pass-through for them and
only matters if an old code comes back. The 441/461's single-port orifices
(11/16" and 1" single) now get **Poly-U Red** (`PR`) where they had Poly-Tan.

Details that were deliberate and are easy to undo by accident:

* Sizes are in **px**, not `rem`, with `!important` guards. The Concrete theme
  sets a non-16px root size and restyles headings, so rem-based sizing shrank
  the whole tool and the theme recoloured the headings.
* Number inputs have no +/- steppers and native spinners are suppressed.
* There are no (i) icons any more (removed 22 December 2026, with their CSS
  and script); explanations live in each input's Details. The form maps assert
  there are none.
* Capacity tables scroll horizontally on narrow screens rather than squashing.
  Since 22 December 2026 they follow the relief valve tool: each "Will … Work"
  answer is a Yes/No pill (green `is-yes`, red `is-no`), and the rest of the row
  is green when every answer is Yes and red when any is No (`usg-row-ok` /
  `usg-row-no`), so a "Yes / No" row is red with a green Yes pill. The block's
  `tableView()` also tidies the algorithm's tables for display only: "Calculated
  Capacity (CFH)" is headed **Qmax (CFH)**, the 441/461's Y/N read Yes/No, and a
  441/461 row whose Applicable Models is N/A shows N/A for Qmax and Qmin. The
  algorithms and fixtures still carry the old form; the browser test applies the
  same rules (written separately) before comparing, and checks every row's
  colour and pill.
* **The 121 and RPC tables use the same layout** (22 December 2026), with a
  **Model** column on the left in place of Body Size: merged per model, a solid
  line between models, the same classes (`usg-df-bodies`, `usg-body-cell`,
  `usg-group-start`). The 121 shows one table per section, titled "Standard
  Valves" / "V-Port Valves" in the 441/461's table-title style (16 px,
  semi-bold) instead of the old large blue section label; the model is the
  per-model table's title without "Model " (121-8, 121-12, 122-8, …). The RPC
  shows one untitled table; its models are the algorithm's titles ("243-RPC or
  243-RPC-A", "243-RPC-B"). The monitor caption stays under the heading.
  `renderModelTable()` and `groupOf()` build it on the page; the browser test's
  `GROUPED` table lists which tools combine their tables and by what column.
* **The 243 and 046 tables are grouped by protection type** (22 December
  2026): "Standard" (no protection), "Models with Internal Relief Valve (IRV)"
  (the algorithm's "With IRV" and "With Partial IRV" sections) and
  "Worker-Monitor Set" ("With Monitor"), each one table titled in the
  table-title style, with "Capacity reduction due to monitor shown." under the
  Worker-Monitor Set title. Each has **two** merged columns on the left, Model
  and Body Size, because a 243 section mixes models (243-8, 243-12, 243-12-1);
  the model cell spans all its bodies, the solid line falls between bodies and
  does not cross a model cell that carries on. Both come from the per-body
  table's title ("Model 243-8, 1-1/4\" Body"; "Model 046, 046-M or 046-2M, 3/4\"
  Body"). "Model 243-12-1 with External Control Line" has no body in its title
  and shows a dash for it. `sectionTitle()`, `splitTitle()`, `groupedTable()`
  and `renderSectionTable()` in the blocks; the PDF and print fallback take
  `groupCols` merged columns. The browser test's `GROUPED` entries for these
  two use `headers` + `keys` (two columns) and it checks the titles and the
  monitor notes.
* **Sizing tables in the PDF** (143, 496, 441/461, and since the same day the
  121, RPC, 243 and 046 — every tool except the general one, which has no
  tables). They start on a new page after Sizing Adjustments/Details (page 2
  unless the summary itself runs over), under "Sizing Tables", drawn as the
  page shows them: green and red rows, Yes/No pills, and on the 143 and 496 the
  Body Size column with a solid line between body sizes. The 441/461 keeps its
  Standard / V-Port tables, titled, with its caption when there is one. The
  header row repeats on every page a table runs onto, and so does the body size.
  `pdfTables()` shapes the data (from `lastRun.tables` / `lastRun.sections`,
  through `tableView()`), the jsPDF code draws it, and `pdfTablesHtml()` gives
  the print fallback the same tables on a new printed page. jsPDF cannot run
  under jsdom, so the browser test does not see this: after changing it,
  download a real PDF (headless Chromium with jsPDF from npm works).
* **The 143 and 496 show one sizing table**, not one per body (22 December
  2026): a Body Size column on the left, its cell merged down each body's rows
  (`rowspan`) and kept in plain text colour, and a solid line
  (`usg-group-start`) where the body changes. The heading reads "Regulator
  Sizing Table" and the table is titled "Model 143" / "Model 496". (Since
  changed: the heading reads **"Sizing Tables"** and the combined table has no
  title above it; the browser test finds it by its `usg-df-bodies` class.)
  `renderBodyTable()` builds it from the algorithm's per-body tables (the body
  comes from each title, "Model 143, 3/4\" Body"); if the per-body tables ever
  stop sharing headers it falls back to separate tables. The browser test
  rebuilds the combined table from the fixtures and checks the merge and the
  break lines (`COMBINED` in `browser_test.js`).
* The V-Port question is worded per tool: "Standard or V-Port orifice preferred
  if applicable?" on the general tool, which sizes every family, and "Standard
  or V-Port orifice preferred?" on the 121 and 441/461 tools. The (i) note is
  the same on all three. The PDF summary does not reuse the form wording — it
  says "Orifice Preference" — so relabelling the question is a block-only
  change, while the summary line is not.
* Each block's PDF and print-fallback subtitle must match its own `<h1>`. Three
  blocks once shipped with "Model 121 Sizing Tool" in the PDF heading because
  they were derived from that block; there is now a test for it.
* The PDF build is **reproducible** — no timestamp is embedded — so `dist/` only
  changes when sources change. A clock in there caused CI to republish every
  bundle on every push.

---

## 13. Open items

1. **The 85–100 psi monitor spring defect** (section 9) — awaiting a product
   decision from USG; apply to both all-models and model-461.
2. **NetSuite SKU reconciliation** (section 10) — HSC loading missing part
   numbers; verify the three control line kits first.
3. **Promote the SKU lister** to `build/list_skus.py` so regenerating the list
   is one command. More pressing now that two algorithms have gained part
   numbers.
4. **Confirm the workflow in GitHub is current.** Runs finish in about 46
   seconds, which is short for eight tools at ~10,000 cases each. Open a run:
   the current workflow shows eight "verify" jobs and a "publish" job, and the
   publish job waits 90 seconds between its two purges.
5. **Quantity** is editable for the control line kit only; regulators are fixed
   at 1 each. Add boxes for them if customers should be able to order several.
6. **Lead time status vocabulary.** The integration guide documents
   `IN_STOCK`, `BUILD_TO_ORDER`, `INCOMING`, `PARTIAL`, `MADE_TO_ORDER`,
   `CONTACT` and `NOT_FOUND`; the orchestrator renames some of them and the
   blocks map what it actually sends (`AVAILABLE_TO_ORDER`,
   `PARTIAL_AVAILABILITY`, `CONTACT_US`). If a Suitelet status ever passes
   through unchanged it renders under a generic "Availability" heading, and
   `CONTACT` would not be recognised as a contact case, so the phone number and
   email would not appear. Map both vocabularies.
7. **No timeout on the lead time request.** The guide's own helper waits four
   seconds then shows a neutral "contact us" message. The blocks have no
   deadline, so a request that hangs leaves the panel hidden for good — quiet
   and safe, but the customer gets nothing where the guide would give them a
   phone number.
8. **The lead time endpoint is called from the browser**, which the integration
   guide advises against: a public URL in page source can be used to read the
   stock position part number by part number. There is no real alternative
   here, since the sizing tools compute their part numbers in the browser and
   have no PHP template to render a badge from, and the NetSuite Suitelet
   address does stay private behind the orchestrator. Worth confirming the
   orchestrator has origin restriction or rate limiting; if not, a same-origin
   proxy would be a one-line change to `LEAD_TIME_ENDPOINT`.
9. Optional: exhaustive SKU enumeration from the capacity tables rather than
   sampling.
10. **Decide whether a V-Port preference should exclude the 122** (section 6).
   It does today, as a side effect of the 122 having no V-Port variant.
11. **Five behaviours nothing pins**, so each could be reverted by a later edit
   without a test noticing. Inputs that reach them:
   * the 243 external control line body — inlet 25 psi, outlet 2 psi,
     18,000 CFH;
   * a 122 under a high-efficiency load in all-models — inlet 14 psi, outlet
     0.25 psi, 30,000 CFH, min flow 3,000, with a high-efficiency load;
   * a 121-8-HP part number in all-models;
   * a 496 inlet above 100 psi — 115 psi, 0.5 psi, 700 CFH;
   * a single 122 with no monitor — 121 tool, 3 psi, 0.5 psi, 1,000 CFH, min
     flow 300.
12. **Per-family IRV defaults on the general tool** (section 6). Decide whether
   one default should apply to every family in a run, so a 143 is not passed
   over for an 046 only because the 046's default is looser.
13. **psi MAIP truncation.** 60.9 psi is treated as 60, which admits an orifice
   rated to exactly 60 psi; the same pressure entered as 4.2 bar correctly rules
   it out. Keeping psi exact would close the gap.
14. **all-models `will_irv_work046()` lacks the Gray-spring fix** the 046 tool
   has (`spring_map.get()`). No swept input reaches it there, but the copies
   differ in a way that matters.
15. **The out-of-range warning** still names the inlet when it is the outlet
   that falls outside a table — and it is also what a customer sees for the
   143's deliberate low-inlet gap, where it reads as the tool being broken.
16. **Confirm three 121 pipe-size readings with USG** (section 6). The brochure
   is marked Draft, and in each case the drawing drops the dashed line to the
   bottom of the table, meaning no larger pipe is ever needed:
   * page 5, 121-8 and 121-8HP 1-1/2", 2" and 2-1/2": only the 2 psi column
     steps up (above 40 psi). The 3, 5 and 10 psi columns never do; the old
     rule stepped the 121-8HP up above 40 psi;
   * page 4, 121-8HP 1" and 1-1/4": the 10 psi column never steps up, though
     the 5 psi column does;
   * page 7, 121-16: above a 7" wc outlet there is no 6" band at all.

   If USG reads any of these differently, it is a data change to
   `pipe_size121` in **both** `tools/model-121/` and `tools/all-models/`.
17. **The price endpoint does not recognise a logged-in customer**, which is
   why pricing is switched off (section 10). Tested 14 December 2026 while
   logged in: `/api/chatbot/products` returned status 200 with
   `"user": {"id": null, "email": null, "company_id": null}`, list price and
   `is_customer_specific: false`, exactly as for an anonymous visitor. One
   request from the same browser returned an HTML page instead of JSON. Both
   are for the endpoint's maintainer; the blocks already send the session
   cookie and show a discount when one comes back (section 12). To retest,
   logged in as a customer with account pricing, on any sizing tool page, run
   in the browser console:
   `fetch('/api/chatbot/products?sku=' + encodeURIComponent('R.143-2.3/4.15.20'), {credentials:'include'}).then(r=>r.json()).then(console.log)`
   (encode the part number as the blocks do; its `/` belongs in the value).
   `user.id` must not be `null`, and for a part with a discount `price.amount`
   should be below `list_price.amount`. Then turn pricing back on.
18. **Watch the first few releases on `@main`** (section 3). The blocks went
   back to it on 2 December 2026 after an earlier report that `@main` stayed
   stale for hours after a purge — a report never confirmed, since the stale
   page seen on 9 November turned out to be pinned. If a page lags more than a
   few minutes after a green run, move `dist/` to GitHub Pages.
---

## 14. Things that bit us, in one list

* **An early return with the wrong number of values.** The 23 December 2026
  `updated` push gave the 121 and 441/461 selectors a new early exit ("Cannot
  determine monitor setpoint when worker is set > 8 psi" / "> 225 psi")
  copied from the 243, returning four values. `run_regulator_selection121()`
  returns six and `run_regulator_selection461()` three, so every 121 or
  general-tool monitor sizing raised an error (the page would have said to
  contact Holland), and on the 441/461 the Python and JavaScript disagreed.
  The translation check stopped the release, so nothing reached customers.
  Fixed in both copies (121 and the general tool's) by returning the six or
  three values the callers expect; the 441/461 reference also lost a dead
  `result461` branch the JavaScript never had. When adding a return, match the
  function's other returns, and remember the same warning text can exist in
  several tools' copies inside the general tool.

* **An indentation slip stopped every release.** The 22 December 2026
  `updates` push left the new model-choice block in `allmodels_selector()`
  indented one level too far. The build refused it ("not valid Python"), so CI
  published nothing — not the general tool's change, and not the 441/461 or
  seat changes pushed with and after it, since publishing waits for every tool.
  Nothing broke for customers; the pages simply kept the old bundles. Fixed by
  re-indenting the block, with no change to its logic. After a push, check the
  run went green and a "Rebuild sizing bundles" commit followed.

* **The same thing, an hour later, on the General page.** The `failall` push
  pasted the 046's `gen_match046()` over All Models' `gen_match496()`, which
  the selector still called, so 13 of the 20 test sizings that used to pick a
  regulator failed for about ten minutes, until `remove496` took the 496 out
  properly. Again nothing blocked it. When removing a function, remove or
  change every call to it.
* **A wrong function name took the RPC tool down for every customer.** On 21
  December 2026 the RPC algorithm called `failopen_143()` - copied from the
  143 - where its own function is `failopen_rpc()`. Every selection raised an
  error, so every sizing that should have picked a regulator told the customer
  to contact Holland, for about an hour. Nothing stopped it: the translation
  check passed (the JavaScript failed exactly as the Python did), and the
  expected-results step only *reported* that 20 of 26 RPC cases had stopped
  selecting (section 3). After any algorithm push, read "Update expected
  results" in the Actions log; a tool whose selections suddenly drop to zero
  is broken. When copying a function between tools, rename every call to it.

* **Pinned blocks froze the site.** From October to December 2026 each block
  loaded a commit hash, so a pushed change did nothing until the hash was
  edited and the block re-pasted, and purging could not help. On 9 November two
  purges "worked" and the page still ran October's bundle. The blocks load
  `@main` now; a hash in a script address freezes that page (section 3).
* **Picking the wrong commit to pin** was the other half of that: a commit made
  from a stale local copy carried the old `dist/`. Pull before committing.
* When opening purge links, open them **one at a time**. Pasting two together
  makes one long address; jsDelivr reports `finished` for a path that does not
  exist, and neither file is purged.
* **Releasing a block before its bundle.** The IRV field started sending 0
  before the bundle that understands 0 was live, and every IRV request fell
  back to a monitor. Push first, confirm the bundle is live, paste second.
* **Changing a data table without regenerating fixtures** used to fail CI at
  "Check fixtures are current" (the 046 data change on 2 December 2026 did).
  CI now regenerates them itself — but the diff it prints is the only place an
  unintended change shows up, so read it.
* **Files with the same name overwrite each other** when attached together.
  Every tool's algorithm used to be named `algorithm.py`, so one silently went
  missing. Since 14 December 2026 each file carries its model in its name
  (section 4), which fixed it.
* `.github/` is a dot-folder: drag-and-drop upload skips it. Type the path in
  **Add file → Create new file** instead.
* Actions needs **Read and write** workflow permissions, or the build passes but
  never commits the rebuilt `dist/`.
* Editing `wrapper_<model>.js` without `reference_<model>.py` (or vice versa) fails the
  differential test — by design.
* Bulk find-and-replace across a block leaks the wrong tool's name into user
  copy. Check the PDF subtitle after any rename.
* The form maps assert there are no (i) tooltips (since 22 December 2026).
* jsPDF cannot initialise under jsdom, so the browser tests verify the PDF's
  *data* but not its rendered layout. Download a real PDF after changing PDF
  layout.
* **A gap in a capacity table is not the same as a rule.** The 143 does not
  answer above a 2 psi outlet with an inlet below 10 psi, and that is enforced
  by the 6 psi outlet section of `data143` starting at a 10 psi inlet rather
  than by any code. It is deliberate, but it is invisible: the 143 tool reports
  "inlet pressure is out of range" (naming the inlet, which is fine), and
  all-models silently drops the family and lets the next one take the job, so a
  400 CFH load at 6 psi inlet / 2.5 psi outlet is answered with a 243 rather
  than a 143. The two outlet sections are otherwise identical, which is what
  makes capacity read flat from 2 to 6 psi; the 5 psi inlet row exists in the
  2 psi section as an interpolation endpoint and not as a sizing case, since
  validation already requires the outlet to be strictly below the inlet.
* **A flag threaded through a call that does not want it.** The 121's
  `result122` was interpolated with the same `vp` flag as the 121 maps. That was
  harmless while `vp` always started `False`, and became a 20% cut to every 122
  capacity the moment a V-Port-first pass existed — on the *standard* pass that
  follows a failed V-Port one. It is pinned to `False` now. When a variable
  stops being a constant, check every call it was passed to.
* Neither `difftest.py` nor `fault_sweep.py` would catch that change: the first
  compares JavaScript to Python, not new to old, and the second only looks for
  inputs that crash. A tool that politely declines looks healthy to both. When
  a data table changes, compare old and new answers over the affected pressure
  window directly.
