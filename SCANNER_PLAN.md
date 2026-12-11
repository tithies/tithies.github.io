# Scanner — what's left

What's built and how it works: `SCANNER_DEV.md`. The Scanner is released, at `dashboard.html#/collection/scanner`, in the menu as *Collection → Scanner* (again since 2026-12-10, the user's choice). This file lists the decisions that hold, what was tried and dropped, and the improvements left (none urgent).

**Starting a fresh session:**
1. Read `SCANNER_DEV.md` section 1 (where it stands), then "Remaining work" below.
2. In the trainer repo (`tithies-scanner-trainer`, cloned next to this one), `git pull`. Its README has every command; `models/README.md` lists the model versions and their scores.
3. **Working rules:**
   - **Commits:** on master, with the neutral identity, only the files you changed (other sessions work in this repo). Push only when the user says so: a push of this repo is a release (the version counts the commits touching `src/`), and it releases other sessions' commits waiting on master too.
   - **No machine paths,** logins or personal details in any file, commit or log.
   - **Training** runs on the user's Windows PC (RTX 4070): I prepare the code and the commands, they run them and push.
   - **The rules live in two places that must agree:** the page (`name-check.ts`, `print-check.ts`, `language.ts`, `scan-export.ts`) and the trainer (`trainer/verify.py`) hold the name, print, marks, finish and language rules. Change both, regenerate the shared cases, `npm test`, then measure (`SCANNER_DEV.md` section 5).
   - **Measure before building:** a change to which print, name or finish is picked is measured in the trainer first, and built with the user's go. What shows as sure (green) is measured too: none may be wrong.
   - **The models do the work** (the user's preference): a weakness is fixed by training rather than by a rule patched on after, where training can fix it.
   - **No technical words in the page** (the user's rule): no model, AI, GPU, index or Hugging Face in what the user reads. Errors say what to do; details go to the console. The developer page is the exception.
   - **The user's Chrome is live:** it loads a local build (`npm run build:win`), not the release, and the scan session and the label drafts there are theirs. Read stored data before changing any of it, test with your own photos, and remove only those.
4. **Plan mode first** for any big step, with its open decisions asked before building.

---

## Decisions that hold

- **What's in the index:** cards only (no tokens, emblems, art series); every print, no tie-breaker ("Only my prints" is a developer-page filter). The daily refresh stops when names drop or more than 2,000 rows change.
- **The page:**
  - the table is the export list; pending cards are violet with a ring;
  - deleting a card deletes it, no undo;
  - a second tab only watches;
  - the scan is kept until "Clear scan".
- **Speed:** exact speed-ups, or the same decisions with tiny score differences (measured; the user's choice, 2026-12-09). Options that change results wait (section 2 below).
- **The name read on the card:** only on names not sure. Green from the set code and number, orange from the name line alone.
- **Green only when it can be trusted:**
  - the picture alone makes a print sure only from a 0.30 lead, or when the search leads the other same-art prints by 0.10 on a card of 350 px or more (frames that really differ); 0.40, 0.15 and 400 px until 2026-12-10;
  - twins the bottom line leaves, and a number read under 350 px, stay orange.
- **Language:** English when nothing is read.
- **The marks:**
  - read the ★ (cards since 2014) and the shooting star; no shine detector;
  - the whole card, since stamps move;
  - a mark counts only when a print left carries it;
  - the ★ or • counts when marks v2 sees the corner (its own "seen"); The List's icon's absence only when a set code was read;
  - the marks are skipped when they can't change anything;
  - a ★ or • that can't be read makes the card orange ("Foil or not? Pick the finish", or "Corner covered: pick the finish").
- **Old-frame cards** (no ★ or •): a shooting star seen means foil, none seen (marks v2, the corner in view) means non-foil (the user's go, 2026-12-08; before, they stayed orange).
- **Read again, found again:**
  - a scan's uncorrected, unsent cards are read again once when the check gets a new ability (`CHECK_VERSION`);
  - photos are found again once with a newer detector;
  - moving a card's corners counts as a correction, so it keeps its outline.
- **The test photos stay unseen:** each model's checkpoint is chosen on generated data, and the test split is never trained on.

## Tried and dropped (don't retry without a new idea)

- **A zoomed-out second look for close-ups** (2026-12-03): it worked, but the user preferred the detector learning close-ups (v4).
- **Detector v3**, trained on generated close-ups only: outlines 8 % too big, not published.
- **Larger PP-OCRv5 text models** (server detector and recognizers) on the bottom line: no better (243–246 numbers against 251 of 359), 2–3 times slower.
- **Averaging the marks over nudged outlines:** 18 → 17 unread of 214 cards. Marks v2's outline noise did it instead.
- **Relaxing the "line read" rule for the ★** (Abundant Harvest's 0.994 ★): undone for marks v2's "seen".
- **Marks v2's "seen" alone for The List's icon's absence:** it made Guided Passage and Funeral Charm sure and wrong (their icons missed).
- **Reading "S" after digits as 5** (Geistlight Snare's "40S"): right on 4 of 13 such reads only. Instead, a number glued to a letter is never one digit off.
- **The text reader as a second witness for the ★/•** (2026-12-08):
  - where it reads the character between the set code and the language, it agrees with marks v2 194 times and contradicts it once (wrongly);
  - it rescues 1 of 10 unread finishes;
  - it read nothing on Vandalblast.

  It's used instead to label training pictures (`marks relabel`), where its ★ is never wrong, but it rarely reads a ★ on clean pictures (37 of 696).
- **Marks v3 at the 0.9 bar:** two wrong reads at 0.917 and 0.925; the bar became 0.95 (v2 would have needed 0.98).
- **Half-precision text models** (option F, measured 2026-12-10 in the user's Chrome; the GPU has `shader-f16`; converted with onnxruntime's `float16` tool, inputs and outputs kept in float32):
  - **the text finder** fails in half precision (WebGPU's `Resize` takes no float16 here); with `Resize` kept in float32 it's slower, about 245 ms a card against 150;
  - **the Latin reader** alone, 16 blank lines, alternated: 20–40 % faster (960 px wide: 1.6 → 0.97 s);
  - **the real check** on the 8 photos (85 cards, the tab in front, fresh developer tabs): no gain. The work took 155 s with float32 and 165 s with the half-precision reader; the reading step summed over cards 164 → 163 s. The GPU's queue and fixed costs per run set the pace, not the reader's arithmetic;
  - **what's read:** 151 of 673 lines differ a little (a space, a dash, "TM" read "T"), so the page would no longer read exactly as the trainer; the decisions were the same but one language's "how".
- **A Claude vision second opinion on unsure cards** (an idea, never built): dropped by the user (2026-12-10). It would cost money per photo with no cap, and not everyone has Claude.

---

## Remaining work

### 0. Marks v3: published (2026-12-10)
- **Published** with `refresh`. A new marks model alone installs by itself on the page, like a new index; there's no "Update" button for it.
- **In the user's Chrome:** all 456 cards of the test scan were read again once with it (check version 6). 402 of the 403 the trainer also has came out exactly as the trainer decides; the last one has the same print and finish, decided another way.

### 1. Prints and finishes the check still misses

Each changes results, so each is measured in the trainer (`verify prints`) and built with the user's go.

**Where it stands:** with detector v5, marks v3 and the thresholds of 2026-12-10, 20 of 168 same-art cards are still to review on the test photos (11 of them right), and 24 of 188 on the train photos (17 right).

**Thresholds loosened, 2026-12-10** (the user's go, after the rules review of 2026-12-09 found them stricter than the results need): the picture alone sure from a 0.30 lead (was 0.40; the biggest wrong lead 0.11), the search's own lead 0.10 (was 0.15; wrong leads 0.001), a number read trusted from 350 px (was 400). Measured together (`verify prints`, v5 + marks v3): same-art cards sure 141 → 148 on the test photos and 161 → 164 on the train photos, none wrong, no print or finish changed. The page shows the new colours on a stored scan at once (no reading again). A watch point: Path of Ancestry was once wrong with a 0.33 picture lead, its bottom line's "423" fitting none of the prints found; it's read right today, but a card like it would now show green. Keeping such a card orange (a number read that fits none of the prints) would be a new rule, to measure: it would also keep the train photos' Archpriest of Shadows ("0009" read for #89, right) orange.

- **The marks, after v3** (2026-12-09):
  - **pale borderless cards:** the user's pasted Abundant Harvest (STA #111 JA) reads ★ 0.87 with v3 (v2: • 0.70), under the bar: unread. The text reader rarely reads a ★ on clean pictures (37 of 696), so few such pictures get a ★ label in training;
  - **borderline ★/•:** Vandalblast's soft ★ (• 0.925 on v5's outline) and Xantcha's • on a macro photo (★ 0.917) are unread under the 0.95 bar, not wrong; a model sure of them would read them;
  - **other stamps** (store, event, "Love your LGS": Ranger Class's in-store PAFR #202a) and foil treatments (halo, surge, galaxy) of the same collector line: **their own round** (the user's choice, 2026-12-08). It starts with a survey of what Scryfall's data (`promo_types`) and scans can teach, then new outputs on the marks model, and new rules and texts in the page.
- **The finish's orange:** with marks v3, the 0.95 bar and "no shooting star", 14 of 254 test cards (6 %) have an unread finish, down from 13–18 %: covered corners, small cards, and ★/• reads between 0.9 and 0.95.
- **The bottom line's tiniest text** (Fog's "172/249" on the 2003 frame's pebbled border): B2, a reader trained on collector lines (Scryfall's bands "photographed", labels from the clean scans), if wanted. Its own plan.
- **A print read beyond the 20 closest:** Path of Ancestry's print (CMM #423) isn't among them (lands have dozens of same-art prints). A set code and number read could take any print of that name.
- **Small cards** (under about 450 px): their bottom line is misread or unreadable and the pictures are too close; they show orange.
- **Another card's name, or another artwork's print:** on small or mostly covered cards the search can take another card (Static Snare at 410 px for Ink-Eyes, Servant of Oni; Gonti, Autarch Mammoth, Ajani Fells the Godsire, Geistlight Snare at 333–447 px in `verify prints`) or another artwork of the same name. Guided Passage (The List) at 1301 px in `test-marks/PXL_20261202_121525963.jpg` was taken for Long List of the Ents. Looked at 2026-12-10: a glare over the whole card leaves the picture search at about 0.5 for every card (0.8–0.9 usually), so it took the card upside down (Long List 0.575 against 0.529 the right way up), even on the hand-drawn outline. Upside down, the text reader reads nothing, so the name check has nothing to go on; the right way up, it reads the name line "Guided Passage", 17th of the 20 closest, and the name check picks it. The detector's outline is a little off (overlap 0.89, the cards touching), which isn't the cause. **Fixed the same day** (the user's go): when the name isn't sure and its name line fits none of the names found, the card is read the other way up too, and taken that way when its name line fits a name found that way (`otherWay`, `SCANNER_DEV.md` section 2). Measured with v5 and marks v3: test photos, 23 cards read the other way up, Guided Passage taken that way and right, nothing else changed (148 same-art cards sure, none wrong); train photos, 23 read, none taken, nothing changed (164 sure, none wrong); every photo with the mostly hidden cards and the outlines without a label (`verify names`), 46 read, 1 taken (Guided Passage), none broken. Checked on the developer page: 85 ms more for that card. An older scan's cards weren't kept the other way's names, so they stay as they were until named again. Such a pick has no same-art twins, so only the name's certainty colours it: orange on the page for Static Snare and Guided Passage (the user, 2026-12-10).

### 2. Speed

**Done 2026-12-09 (exact, bit for bit; numbers in `SCANNER_DEV.md` section 1):** the engine's requests side by side (one lock for onnxruntime only, outputs downloaded while the next run is queued); every photo was named twice (fixed: a job decides from the stored scan); the next photo found while one is saved; the CLS vector only; the big alphabets decoded on the GPU; the second bottom read skipped where it can't change anything; cards checking their pictures leave their place; pictures and pairs' alignments kept; normalization tables. Scanner page, 8 photos: 250 → 161 s of engine time.

Then (2026-12-09, exact): the text recognizer's runs capped at 10,240 columns (past that a run gets 3–5 times slower here): the check 124 → 109 s.

Then (2026-12-10, the user's go): **at most 4 pictures in the picture check instead of 6** (option C, `MAX_PICTURES` in the page and the trainer). Measured: only cards with 5 or more prints at the picture check can change, 22 of the 590 labelled cards; no right or wrong changed (test 244, train 324), sure same-art cards 148 and 164, none wrong; the one change is Odric, Lunarch Marshal, wrong either way. In the user's Chrome, each such card's picture check alone: 2.9–6.1 s with up to 6 pictures, 1.7–3.9 s with 4 (Wild Growth 6.0 → 2.7 s), the same winner every time, and two Scryfall downloads fewer. Those checks run beside the reading, so a scan gains where such a card is a photo's last. A stored scan keeps its decisions (not read again for it).

The check is now set by the GPU's work itself: on 85 cards the engine held the lock about 13 s in all and waited on the GPU the rest. Measured and dropped: shape warm-up (a new shape costs at most 30 ms), the recognizer in one run per photo (slower), more picture-check workers (they don't set the pace). Left:
- **The marks model in its own worker on the CPU** (outputs within 9e-8 of WebGPU's, slower per card, about 5 % of the check's GPU time freed at best): not worth it (the user's choice, 2026-12-09).
- **Options that change results** (each needs measuring in the trainer and the user's go):
  - **B.** The candidates' pictures aligned onto one of them instead of pair by pair (7 alignments instead of 10 with 4 pictures).
  - **E.** Each line read at its own width (a batch is padded to its widest line today).

### 3. The Scanner page

**Smoothness, done 2026-12-09** (measured on the user's 51 photos / 456 cards, the tab in front; the plan was `~/.claude/plans/we-have-few-tihngs-curious-karp.md`):

| | Before | After |
|---|---|---|
| Hover a table row (worst) | 192 ms, 1.3 s blocked in 10 s | 48 ms, none |
| Click a card (worst) | 200 ms | 80 ms |
| Change photo (worst) | 3.5 s, frames frozen 3.3 s | 0.3 s |
| Scroll | hovers up to 1.2 s | 60 fps |
| While cards are read: the page's thread blocked | 21 s in 70 s | 17 ms in 37 s |
| Written per card read | 3.5 MB | 31 KB |

What it took (commits `c52da04`..`0fc2faa`): the menu art at 20 frames a second (it took 13 % of the page, 28 % while reading; the user's choice); statuses cached per stored object; the shown photo, rows, panel and thumbnails memoized, the page's unchanged cards kept (`keepUnchanged`); rings spun by CSS; pictures in their own table (database version 7: a card's change rewrote its photo's 3.5 MB file); a small thumbnail per photo (the strip decoded the full photos); the work's results as transitions.

Left, measured, not started (each the user's call):
- **While cards are read, frames still reach the screen late** (34 fps, a hover up to 2.4 s): the engine's WebGPU commands hold Chrome's GPU thread up to 0.7 s at a time (`HandleDawnCommands`, 3.3 s in the 12 longest of 15 s), and that thread draws every page. The page's own thread is free. Likely shader compiles for new shapes (the text reader's batches are padded to their widest line), or plain big submissions: smaller GPU submissions, fixed width buckets warmed up ahead, or the text reader on the CPU would fix it, each changing speed and maybe results (measure in the trainer).
- **For ~10 s after the page opens**, it draws at 3–13 fps: the engine's warm-up on the GPU, same cause.
- **Changing photo:** done 2026-12-10. The Language and Finish fields are plain fields until pressed or reached with the keyboard (`ui/LazySelect.tsx`). A photo change's script, 32 changes on the user's 52 photos: 152–224 → 83–95 ms (median), 220–288 → 108–117 ms on photos of 13 cards or more. Checked in Chrome with real clicks and the keyboard: a press opens the list with its option marked, Tab focuses it (Language opens, as before), and the plain field looks the same. What's left (about 8 ms a row) may be the rows' other pop-ups (tooltips and hover pictures, about 6 a row): not measured.
- **The first zoom** on a photo decodes it larger (up to 160 ms a step, then 48 ms).

Done 2026-12-09: "Clear scan…" asks first (what goes, and how many cards weren't added yet); a "no pictures" card (its candidates' pictures couldn't be fetched: a passing network failure, a slowed background tab) is read again by itself (`SCANNER_DEV.md` section 2, "Pictures missed, read again").

Done 2026-12-10 (the user's go): the Scanner back in the menu; **Settings → Scanner** (the cards it knows, the version, its size, "Check for update"; a new version is updated on the Scanner page); the developer page's "Method shown" starts on the check's pick; **the developer page and the engine's benchmarks only in development builds** (`__DEV_TOOLS__`: `npm run dev`, `npm run build:win`; not in the release). A photo not named yet (waiting, being read, or failed) shows in the same frame to zoom in, without outlines, instead of the whole picture (the user's wish).

1. **A Selling run from a scanned list** (F2F buy prices).
2. **The website** (`site/`) doesn't mention the Scanner yet; the user updates it.

Dropped (the user's choice, 2026-12-09): one row per print with a quantity (a row stays a card, tied to its outline; the export merges the same print, finish and language); several named scan sessions (one scan until "Clear scan").

### 4. Measurements and models

- **Real foreign photos:** the languages were measured on Scryfall's foreign pictures "photographed" in generated scenes. Photos of the user's foreign cards (8 French, 4 Japanese, 1 German), labelled as usual, would check them on real ones.
- **The detector, next:**
  - close-ups are still looser than ordinary photos (3.4 % against 2.3 % on the test photos);
  - pale borderless cards in pictures without a background (the user's Abundant Harvest, 5.8 % off);
  - covered cards remain the main weak spot.

  `--from v5` fine-tunes it.
- **Hugging Face repo: moved to `sushies/magiczvision`, finished 2026-12-11** (the user's go). Done: the trainer's `publish` sends `LICENSE` (CC BY-NC 4.0, the user's choice: no commercial use), `LICENSE-APACHE-2.0` and `NOTICE` (`trainer/hub-files/`) instead of a model card, and removes a `README.md`; `publish --copy-from tithies/card-scanner` copies the current files (dry run checked: 11 files, about 238 MB); the page change is committed (`SCANNER_DEV.md` section 7, "The move"). **Left, in order:**
  1. ~~the copy~~ done by the user (2026-12-11): the new repository has the old one's manifest and 11 files, byte for byte, the licence files, no README;
  2. ~~`HF_TOKEN`~~ replaced by the user (2026-12-11);
  3. the page: checked in the user's Chrome (the install moved to `sushies/magiczvision` by itself, only the manifest fetched, the same 11 stored files, no Update shown), released as 1.0.14;
  4. the old repository deleted by the user right after the release (their choice, not a month later): a copy of the extension older than 1.0.14 can no longer download the Scanner's files.
  - Known: the organization's member list is public and shows the `tithies` account (a separate user owning the organization would hide it); the versions published before under Apache-2.0 stay Apache-2.0 for whoever has them.

---

## Open decisions

1. **Part 1's next steps,** and their order: the user's call.
2. **Speed:** whether option B or E (section 2) is worth measuring (C done and F dropped, 2026-12-10).
3. **The finish's orange:** kept as chosen; with marks v2 it's 6 % of cards.

**Prices** for token estimates: Opus 5.5 list prices, $20 per million output tokens, $5 per million cache writes, $0.20 per million cache reads. Actual billing depends on the plan.
