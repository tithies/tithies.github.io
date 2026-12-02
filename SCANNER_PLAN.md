# Scanner — what's left

What's built and how it works: `SCANNER_DEV.md`. The Scanner is done, at `dashboard.html#/collection/scanner`; its menu entry (*Collection → Scanner*) is hidden for now, by the user's choice: putting it back is one line in `src/entrypoints/dashboard/Layout.tsx`. This file lists the improvements left, most useful first; none is urgent.

**Starting a fresh session:**
1. Read `SCANNER_DEV.md` section 1 (where it stands), then "Remaining work" below.
2. In the trainer repo (`tithies-scanner-trainer`, cloned next to this one), run `git pull`. `models/README.md` lists the model versions and their scores; its README has every command.
3. **Working rules:**
   - Commits go on master, with the neutral identity. Push only when the user asks: a push of this repo is a release (the version counts the commits touching `src/`).
   - Another session may be working in this repo: commit only the files you changed.
   - No machine paths, logins or personal details in any file, commit or log.
   - Training runs on the user's Windows PC: I prepare the code and the commands, they run them and push `models/vN` (`python -m trainer release vN`).
   - The name, print and language rules live in two places that must agree: the page (`name-check.ts`, `print-check.ts`, `language.ts`) and the trainer (`trainer/verify.py`). Change both, run `python -m trainer verify fixture --out ../tithies/tests/fixtures/scanner-check` and `verify names … --out` (the same folder), and `npm test`, then measure (`SCANNER_DEV.md` section 5).
   - The user's Chrome is live: the scan session and the label drafts there are theirs. Read stored data before changing any of it, test with your own photos, and remove only those.
   - **No technical words in the page** (the user's rule): no model, AI, GPU, graphics card, index or Hugging Face in what the user reads; errors say what to do, their details go to the console. The developer page is the exception.
   - Changes that alter which print or name is picked are measured in the trainer first, and built with the user's go; colours (what shows as sure) are measured too.
4. **Plan mode first** for any big step below, with its open decisions asked before building.

---

## Done

- **Phase 1 — every print** (2026-11-23 to 26): the every-print index on Hugging Face (`tithies/card-scanner`), refreshed daily by the trainer's GitHub Actions job. The page downloads index-only updates by itself.
  - **Decided with the user:**
    - Hugging Face hosts the files (a `tithies` account, neutral e-mail);
    - the index carries the print list;
    - every print, no tie-breaker ("only my prints" stays a filter on the developer page only);
    - cards only: no tokens, emblems or art series;
    - the daily refresh stops when names drop or more than 2,000 rows change.
- **Phase 3 — same-art reprints and the language** (2026-11-25 to 27): prints **76.4 % → 91.0 %** on the test photos (91.5 % since the name read on the card), names unchanged; the language read from the card's own text.
  - **Decided with the user:**
    - the print from both the bottom line's text and a visual check;
    - the language from the card's own words (name, type line, rules text, not only the bottom line's code: the user's idea), plus the printed-name lookup.
  - **Decided while measuring:** the bottom line's code doesn't decide before the words. Deciding it first would save about 0.15 s a card, but then a misread code would decide alone.
- **Phase 2 — the Scanner page** (2026-11-27):
  - photos in, rows first and checks after, the user's corrections;
  - the export through the existing dialog, checked with a real export to a private test binder;
  - the scan kept until "Clear scan";
  - the prototype became the developer page.
  - **Decided with the user:**
    - English when nothing is read;
    - the classic detection passes and pHash deleted;
    - the table is the export list;
    - pending cards in violet with a spinning ring;
    - "Clear scan" stops everything at any time.
- **Simpler** (2026-11-30, the user's choice): every card is read (the "All in <language>" selector is gone), the Scanner page always names against every print (no "Only my prints" switch). The developer page keeps "Only my prints" over the published index, the one source of truth; its reference set built from the collection ("Built here") and DINOv2 are gone, and so is the trainer's small collection index (`index --gallery owned`). The trainer keeps its `owned` gallery (cheap, for releases) and `mine`.
- **Speed** (2026-11-30): the same results on every test card, the work about 1.9 times faster (24 test photos in about 208 s of work against 399 s, both in the foreground after a restart; naming 3.4 → 2.2 s a photo, the check about 1.8 → 0.9 s a card; 1.45 times with the machine busy), and the scan goes on behind the dashboard's other pages, shown in the menu's "Running" list.
  - **How:** the padded run only when naming; the text boxes scored on their bounding box; the visual check on 4 workers; 4 cards checked at once, those with other prints first; one check job over every photo; the text models warmed on open.
  - **Decided with the user:** exact speed-ups only (B and C below wait for the new numbers); the scan keeps running behind other pages (option D) and shows under "Running", like exports and Selling checks.
  - **Measured:** the GPU itself is what's slow (no fixed cost, no CPU fallback), and onnxruntime's native WebGPU build was no faster than JSEP (SCANNER_DEV §6).
- **The name read on the card** (2026-11-30, the user's idea): when the picture's name isn't sure, another of its 20 closest names replaces it if the bottom line shows one of its prints' set code and number, else if the name line reads it; that print must score within 0.1 of the top. On every labelled photo: test names 195 → 196 (a foil in a toploader), the mostly hidden cards 24 → 28 of 51, none broken (SCANNER_DEV §2).
  - **Decided with the user:** both rules, only on names not sure; sure ("green") from the set code and number, to review from the name line alone.
  - **Decided while measuring:** the number alone isn't enough (it broke 3 right names); the read print stays among the top 20 rather than any print of the index, so a misread can't name a random card.
- **Part 1 — green only when it can be trusted** (2026-11-30, the user's choice; part 2 in section 2 makes the picks themselves right): a print is sure from its bottom line, or from the picture alone only with a 0.40 lead (frames that really differ); never between twins showing the same collector line (promo-stamped and The List's prints) left by the bottom line; never from a number read on a card under 400 px. The pick doesn't change, only its colour: else "Unsure: check the print", the tooltip saying why. On every labelled photo (302 cards with same-art prints): 233 sure with 15 wrong → 129 sure, none wrong; 104 more to check, 89 of them right (SCANNER_DEV §2).
  - **Decided with the user:** the picture alone from a 0.40 lead (not never: The List's reprints of old cards win by 0.35 to 0.84, all right; not 0.20: Path of Ancestry, wrong at 0.33).
  - **Measured** with one-off scripts in the trainer's ignored `work/odric/` (`sure.py` runs the check on every labelled card with its rivals, `sure_rules.py` tries the rules): not in the repo, so a fresh clone measures again from `trainer/verify.py`'s functions.
  - **Found while measuring:** a label was wrong. Path to Redemption is TLA #31, its bottom line reads "C 0031 TLA" (trainer `7bb9522`, checked on the real card by the user).
- **The page, polished with the user** (2026-11-30, SCANNER_DEV §2):
  - "Pick print" always shows the chosen print, and its card search takes words of the name, set code, set name or number in any order (`sol ring mkc`);
  - until it's ready the Scanner takes the whole page, in plain words; the menu says *Market → Selling to F2F*;
  - an orange card says why ("Not sure it's this card" with the other cards it may be, "Unsure: check the print" with the reason);
  - each photo's state on its thumbnail (colour and icon), one progress bar in two steps with the photo count, a warning before adding cards still being read or to review;
  - the photo zooms like a map (Ctrl and the wheel, dragging, Fit, − and +), O hides the outlines, a moved corner stays where it's dropped;
  - "Known limitations" in red by the title (promo and List prints, foil, small or covered cards).
- **The page, second round** (2026-12-01, SCANNER_DEV §2):
  - deleting a card deletes it (its row and outline go, its number isn't given again);
  - pointing at a card on the photo shows its panel beside it, bordered in its colour: the print it's taken for, large (the card as photographed on hover), with what its row changes; a click pins it, a click elsewhere closes it;
  - cut-outs are upright, and the zoom no longer resets when a card finishes;
  - a second tab shows the same scan as it goes (it takes over when the first closes);
  - a margin around the photo shows the corners of cards cut by its edge, and corners can be moved or placed there (the user chose a margin on every photo; Fit fills the frame with the photo, zooming out past it shows the margin).
  - **Decided with the user:** delete at once, with no undo and no confirmation; the cards once marked "Not a card" deleted too (the database's version 6); the second tab only watches.
- **Part 2, first step — the marks: promo stamps, The List's icon and the foil marks** (2026-12-01 to 02, plan `let-s-do-the-promo-tender-panda`): a small trained model (`card-marks.onnx`, trainer `marks.py`, trained on the user's PC) reads the promo pack's stamp, a date stamp, a serial number, The List's icon, the bottom line's ★ or • and the shooting star; each print's marks are a new column of the prints file. On every labelled photo: prints right test 93.9 % (231/246, with 14 new photos of promo, List and foil cards), train 95.5 %; same-art cards shown sure test 86 → 128 of 158, train 64 → 129 of 179, none wrong; the finish on 47 labelled cards 39 right, 7 to review, none misread (SCANNER_DEV §1–3).
  - **Decided with the user:** read the ★ (on cards since 2014) and the shooting star (the user's point: 7th Edition and retro-frame foils), no shine detector; the whole card, since stamps move (the user's point: older prerelease dates, sagas, classes, serial numbers); their own test photos (`photos/test-marks`, labelled with a new Finish choice); the scan's uncorrected cards read again once; a ★ or • that can't be read makes the card orange ("Unsure: check the finish").
  - **Decided while measuring:** a mark counts only when a print left carries it; The List's icon absent, and the ★ or •, only when the bottom line itself was read (covered corners read as "no icon", a finger as a ★); the shooting star only when seen.
  - **Published** by `python -m trainer refresh` on the PC (the user, when they choose): until then the page works as before.

---

## Remaining work

### 1. Speed of the check

**Today** (SCANNER_DEV §1): about 0.9 s a card in all, several at once. What's left is the GPU's text reading, compute-bound on the test machine's integrated GPU: per card, the text detection about 0.33 s and the first Latin reading 0.6–1 s; the visual check runs beside it on 4 workers.

**The options left all change the results slightly**, so each needs measuring again in the trainer (`verify prints`, `verify labelled-languages`, `verify languages`) and the user's go:
- **B. The candidates' pictures aligned onto one of them,** instead of pair by pair: 11 alignments instead of 21 with 6 pictures. The visual check is beside the GPU's work now, so it matters mostly at the end of a scan.
- **C. At most 4 pictures instead of 6:** about twice as fast on the slowest visual checks. The right print could be 5th or 6th and get missed.
- **E. Each line read at its own width:** a batch is padded to its widest line's width today (a bottom-line number padded to a rules line's 1280 px), and the recognizer's time grows with the width. Reading lines grouped by width would cut that work, but padding changes the model's output a little.
- **F. Half-precision OCR models** (the GPU has `shader-f16`): likely the biggest gain on the reading, but new model files (published, pinned by SHA-256) and different numbers.

### 2. Prints the check still misses

A print chosen from the picture alone shows in orange below a 0.40 lead (SCANNER_DEV §2). **Part 2, the user's plan: make those picks right, so they can be green again.** Its first step, the marks, is done (see above): 80 of the 337 labelled same-art cards are still to review (test 30, train 50), 59 of them right. Each step changes results, so each is measured in the trainer (`verify prints`) with the user's go:
- **The marks, next:**
  - **covered corners:** train with fingers and other cards over the corner (`pairs.photo_of` has them), so the model says "can't see" there instead of "no icon";
  - **the shooting star** read 6 of 12 on real foils (Funeral Charm missed with the star clearly there): photos of real retro foils in the training, or more of their scans;
  - **other stamps** (store, event, "Love your LGS") and foil treatments (halo, surge, galaxy) of the same collector line aren't told apart;
  - **the finish:** 13–18 % of cards turn orange because their ★ or • isn't read (fingers, overlaps, small cards). If that's too many, the user may prefer them not orange.
- **The copyright year:** "© 2024" on the bottom line's right part (not read today: the reader keeps its left part) tells M3C from C21 (Suffer the Past). Needs each set's release year on the page and in the trainer.
- **Better bottom-line reading:** read the bottom band from the full-resolution photo, and try a slightly larger outline when nothing is read (Path of Ancestry reads "C 0423" from its labelled corners, nothing from the detector's).
- **A print read beyond the 20 closest:** Path of Ancestry's print (CMM #423) isn't among them (lands have dozens of same-art prints); a set code and number read on the bottom line could take any print of that name.
- **Small cards:** under about 400 px tall, the number can be misread (Artisan of Kozilek at 318 px); they show orange now.

### 3. The Scanner page

1. **One row per print with a quantity:** today it's one row per card, each tied to its outline, and the export merges the same print, finish and language. A grouped view would help with big scans of duplicates.
2. **Several scan sessions,** named (say, one per binder): today there's one, until "Clear scan".
3. **The index status in Settings** (version, date, size, "Check for update"): today it's on the Scanner page, and the files' size in Settings → Stored data.
4. **A Selling run from a scanned list** (F2F buy prices).
5. **The website** (`site/`) doesn't mention the Scanner yet; the user updates it.
6. **"Clear scan" asks nothing:** one click empties the whole session. A confirmation would guard it.

### 4. Measurements and models

- **Real foreign photos:** the languages were measured on Scryfall's foreign pictures "photographed" in generated scenes. Photos of some of the user's 13 foreign cards (8 French, 4 Japanese, 1 German), labelled as usual, would check them on real ones.
- **v3 models,** only if new labelled photos show weak spots worth training on. Today's misses are cards mostly covered by others (1 missed, 2 wrong names on the test photos). v2's PyTorch weights are in `models/v2`, so `--from v2` works.
- **The developer page's "Method shown"** still defaults to the search alone, so its top 5 hides the check's pick (the scores table shows both). One line.

### 5. Ideas, not planned

- A Claude vision second opinion on low-confidence cards, with the user's own API key. Photos would leave the browser, and it costs per photo.

---

## Open decisions

1. **Speed:** whether any of options B, C, E, F (section 1) is worth measuring.
2. **Part 2 (section 2):** its first step (the marks) is done; the next steps, and their order, are the user's call.
3. **The finish's orange:** kept as chosen until the user sees how many cards it concerns in practice.

**Prices** for token estimates: Opus 5.5 list prices, $20 per million output tokens, $5 per million cache writes, $0.20 per million cache reads. Actual billing depends on the plan.
