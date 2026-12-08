# Scanner — what's left

What's built and how it works: `SCANNER_DEV.md`. The Scanner is done and released, at `dashboard.html#/collection/scanner`; its menu entry (*Collection → Scanner*) is hidden for now, by the user's choice (one line in `src/entrypoints/dashboard/Layout.tsx` puts it back). This file lists the improvements left, most useful first; none is urgent.

**Starting a fresh session:**
1. Read `SCANNER_DEV.md` section 1 (where it stands), then "Remaining work" below.
2. In the trainer repo (`tithies-scanner-trainer`, cloned next to this one), `git pull`. Its README has every command; `models/README.md` lists the model versions and their scores.
3. **Working rules:**
   - Commits on master, with the neutral identity, only the files you changed (other sessions work in this repo). Push only when the user asks: a push of this repo is a release (the version counts the commits touching `src/`).
   - No machine paths, logins or personal details in any file, commit or log.
   - Training runs on the user's Windows PC (RTX 4070): I prepare the code and the commands, they run them and push.
   - The name, print, marks, finish and language rules live in two places that must agree: the page (`name-check.ts`, `print-check.ts`, `language.ts`, `scan-export.ts`) and the trainer (`trainer/verify.py`). Change both, regenerate the shared cases, `npm test`, then measure (`SCANNER_DEV.md` section 5).
   - Changes to which print, name or finish is picked are measured in the trainer first, and built with the user's go; what shows as sure (green) is measured too: none may be wrong.
   - **No technical words in the page** (the user's rule): no model, AI, GPU, index or Hugging Face in what the user reads; errors say what to do, details go to the console. The developer page is the exception.
   - The user's Chrome is live: the scan session and the label drafts there are theirs. Read stored data before changing any of it, test with your own photos, and remove only those.
4. **Plan mode first** for any big step, with its open decisions asked before building.

---

## Done

The milestones, with the decisions that still hold (details and numbers in `SCANNER_DEV.md`):
- **Every print** (2026-11-23 to 26): the index of every paper print on Hugging Face (`tithies/card-scanner`), refreshed daily by the trainer's GitHub Actions job. *Decided:* cards only (no tokens, emblems, art series); every print, no tie-breaker ("Only my prints" is a developer-page filter); the refresh stops when names drop or more than 2,000 rows change.
- **Same-art reprints and the language** (2026-11-25 to 27): the bottom line read, a picture check, the language from the card's own words (the user's idea). *Decided:* English when nothing is read.
- **The Scanner page** (2026-11-27 to 12-01): photos in, rows first and the checks after, corrections, the export through the existing dialog, the scan kept until "Clear scan", the work going on behind other pages, a second tab watching, a card's panel on the photo, a margin for corners outside the photo. *Decided:* the table is the export list; pending cards violet with a ring; deleting a card deletes it, no undo; the second tab only watches.
- **Speed** (2026-11-30): the same results, about 1.9 times faster. *Decided:* exact speed-ups only (options that change results wait: section 1).
- **The name read on the card** (2026-11-30, the user's idea): another of the 20 closest names when the bottom line shows its set code and number, or the name line reads it. *Decided:* only on names not sure; green from the set code and number, orange from the name line alone.
- **Green only when it can be trusted** (2026-11-30, the user's choice): the picture alone makes a print sure only from a 0.40 lead; twins the bottom line leaves, and a number read under 400 px, stay orange.
- **The marks** (2026-12-01 to 02, part 2's first step): a trained model reads promo pack stamps, date stamps, serial numbers, The List's icon, the bottom line's ★ or • and the shooting star; each print's marks are a column of the prints file. Prints right 93.9 % (test, with 14 photos of promo, List and foil cards), 95.5 % (train); green same-art cards 86 → 128 of 158 (test), none wrong; the finish 39 of 47 right, none misread.
  - *Decided with the user:* read the ★ (cards since 2014) and the shooting star (the user's point), no shine detector; the whole card, since stamps move (the user's point); their own test photos (`photos/test-marks`, with a Finish label); a scan's uncorrected cards read again once; a ★ or • that can't be read makes the card orange ("Unsure: check the finish"); the marks skipped when they can't change anything (the user's idea).
  - *Decided while measuring:* a mark counts only when a print left carries it; The List's icon absent, and the ★ or •, only when the bottom line itself was read (covered corners read as "no icon", a finger as a ★); the shooting star only when seen.
  - *Fixed after release* (2026-12-02): the page read the corner wrong (an OpenCV.js trap, `SCANNER_DEV.md` section 6); the cards read with it are read again once.
- **PRM** (2026-12-02, the user's question): the code Wizards prints on many promos counts as a promo set's printed code (47 promo sets print it, from a survey of Scryfall's scans). No labelled card's decision changed; it breaks ties between look-alikes with the same number.
- **Close-ups** (2026-12-02 to 04, the user's Ranger Class filling the frame): v2 drew odd shapes on cards filling the photo.
  - *Tried and dropped:* a zoomed-out second look (it worked, but the user preferred the model learning it); v3, trained on generated close-ups only, drew their outlines 8 % too big and wasn't published.
  - *v4:* 31 real close-ups of the user's (`photos/closeups`, labelled with their collection), and the checkpoint chosen on corner precision too. On unseen close-ups, corners 8.0 → 3.9 % off; extra shapes 32 → 7; prints right test 239 → 242, train 320 → 321; sure and wrong 1 → 0.
- **The year on the bottom line** (2026-12-03 to 04, the user's Fog in M12, M13, M14): the year a card prints tells same-art reprints apart.
  - Each print's year comes from a survey of Scryfall's scans (the trainer's `years.json`); it counts only with each digit read surely (0.8: the copyright's last digit is misread on 3 % of cards).
  - Suffer the Past and Caves of Koilos fixed, a few more sure, none wrong. Fog itself is read only where the reader gets "2012" surely.
- **The search's own lead** (2026-12-04, the user's idea): same-art prints with really different frames score far apart in the search (the CMM old-frame Forests, DMR's retro Wild Growth), so a lead of 0.15 on a card of 400 px or more makes the print sure. 11 cards turn sure, none wrong.
- **Bigger text models** (2026-12-04, part B1): PaddlePaddle's larger PP-OCRv5 models read the bottom line no better than the small ones (243–246 numbers against 251 of 359) and 2–3 times slower: not used.
- **Found again, read again** (2026-12-07, the user's "smaller options"): photos found with an older detector are found again once, by themselves (a corrected or sent card keeps its outline; moving corners now counts as a correction); the bottom line is read a second time, enlarged, when no number is read on it (finishes right +3 and +4, none wrong).
- **Marks v2 and detector v5** (2026-12-07 to 08):
  - *Marks v2:* the training photos' own cards (finishes from the user's collection), covered corners with a new "seen" output, outline errors, dull shooting stars, borderless and extended frames. Test cards: ★/• right 223 → 237, wrong 7 → 3; shooting stars 7/7; Codsworth's and Slaying Mantis's false ★ gone. *Decided while measuring:* the ★/• counts when v2 sees the corner; The List's icon's absence still needs a set code read (v2 alone made 2 List cards sure and wrong).
  - *Detector v5 (the user's pasted Abundant Harvest, a picture that is only the card):* such pictures found 68 → 120 of 151, close-up corners 3.8 → 3.4 %, photos as before. A number read glued to a letter ("40S") is never one digit off (it made Geistlight Snare sure and wrong).

---

## Remaining work

### 1. Prints and finishes the check still misses

Each changes results: measured in the trainer (`verify prints`) with the user's go. On every labelled photo, 80 same-art cards of 337 are still to review (test 30, train 50), 59 of them right; the misses are listed in `SCANNER_DEV.md` section 1.
- **The marks, after v2** (2026-12-08):
  - **pale borderless cards:** the user's Abundant Harvest (STA #111 JA) reads • 0.70 on its ★ with v2 (v1 ★ 0.96), and v5 still outlines it 5.8 % off (its art meets the picture's edge with no border); Vandalblast CMM #646's clear ★ reads • with both models;
  - **other stamps** (store, event, "Love your LGS": Ranger Class's in-store PAFR #202a) and foil treatments (halo, surge, galaxy) of the same collector line.
- **Old-frame cards** (no ★ or •): their finish shows only by the shooting star on foils; until the model reads it surely, they stay orange when it isn't seen (the user's choice, 2026-12-03).
- **The finish's orange:** 13–18 % of cards turn orange because their ★ or • isn't read (fingers, overlaps, small cards). The user kept it; if it's too many in practice, they may prefer them not orange.
- **Better bottom-line reading:** the pretrained text models can't read the tiniest lines (Fog's "172/249" on the 2003 frame's pebbled border). Measured options:
  - a second, enlarged read of the bottom band where the first found no number: done 2026-12-07 (`readAgain`; same-art cards sure +1 on each split, none wrong; finishes right +3 and +4);
  - B2, a reader trained on collector lines (Scryfall's bands "photographed", labels from the clean scans): its own plan, if wanted.
- **A print read beyond the 20 closest:** Path of Ancestry's print (CMM #423) isn't among them (lands have dozens of same-art prints); a set code and number read could take any print of that name.
- **Small cards** (under about 450 px): their bottom line is misread or unreadable and the pictures are too close; they show orange.

### 2. Speed of the check

About 1.1 s a card in all, several at once: the GPU's text reading (finding 0.33–0.38 s, reading 0.6–1 s), the marks 0.2 s; the picture check beside it on 4 workers. The options left all change the results slightly, so each needs measuring and the user's go:
- **B.** The candidates' pictures aligned onto one of them instead of pair by pair (11 alignments instead of 21 with 6 pictures).
- **C.** At most 4 pictures instead of 6 (the right print could be 5th or 6th).
- **E.** Each line read at its own width (a batch is padded to its widest line today).
- **F.** Half-precision OCR models (the GPU has `shader-f16`): likely the biggest gain, but new published files and new numbers.
- The marks model on WASM instead of WebGPU, or batched over several cards: not measured.

### 3. The Scanner page

1. **One row per print with a quantity:** today one row per card, tied to its outline (the export merges the same print, finish and language).
2. **Several scan sessions,** named (one per binder): today there's one, until "Clear scan".
3. **The Scanner's files in Settings** (version, date, size, "Check for update"): today on the Scanner page, the size in Settings → Stored data.
4. **A Selling run from a scanned list** (F2F buy prices).
5. **"Clear scan" asks nothing:** one click empties the session; a confirmation would guard it.
6. **The website** (`site/`) doesn't mention the Scanner yet; the user updates it.
7. **The developer page's "Method shown"** defaults to the search alone, so its top 5 hides the check's pick (the scores table shows both). One line.

### 4. Measurements and models

- **Real foreign photos:** the languages were measured on Scryfall's foreign pictures "photographed" in generated scenes; photos of the user's foreign cards (8 French, 4 Japanese, 1 German), labelled as usual, would check them on real ones.
- **The detector, next:** close-ups are still looser than ordinary photos (3.9 % against 1.6 %): more real close-ups would help; covered cards remain the main weak spot. `--from v4` fine-tunes it.

### 5. Ideas, not planned

- A Claude vision second opinion on low-confidence cards, with the user's own API key: photos would leave the browser, and it costs per photo.

---

## Open decisions

1. **Part 2's next steps** (section 1), and their order: the user's call.
2. **Speed:** whether any of options B, C, E, F (section 2) is worth measuring.
3. **The finish's orange:** kept as chosen until the user sees how many cards it concerns in practice.

**Prices** for token estimates: Opus 5.5 list prices, $20 per million output tokens, $5 per million cache writes, $0.20 per million cache reads. Actual billing depends on the plan.
