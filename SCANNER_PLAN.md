# Scanner — what's left

What's built and how it works: `SCANNER_DEV.md`. The Scanner is released, at `dashboard.html#/collection/scanner`. Its menu entry (*Collection → Scanner*) is hidden for now, by the user's choice: one line in `src/entrypoints/dashboard/Layout.tsx` puts it back. This file lists the decisions that hold, what was tried and dropped, and the improvements left (none urgent).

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
- **Speed:** exact speed-ups only. Options that change results wait (section 2 below).
- **The name read on the card:** only on names not sure. Green from the set code and number, orange from the name line alone.
- **Green only when it can be trusted:**
  - the picture alone makes a print sure only from a 0.40 lead, or when the search leads the other same-art prints by 0.15 on a card of 400 px or more (frames that really differ);
  - twins the bottom line leaves, and a number read under 400 px, stay orange.
- **Language:** English when nothing is read.
- **The marks:**
  - read the ★ (cards since 2014) and the shooting star; no shine detector;
  - the whole card, since stamps move;
  - a mark counts only when a print left carries it;
  - the ★ or • counts when marks v2 sees the corner (its own "seen"); The List's icon's absence only when a set code was read;
  - the marks are skipped when they can't change anything;
  - a ★ or • that can't be read makes the card orange ("Foil or not? Pick the finish", or "Corner covered: pick the finish").
- **Old-frame cards** (no ★ or •) without a seen shooting star stay orange for their finish (the user's choice, 2026-12-03).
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

---

## Remaining work

### 1. Prints and finishes the check still misses

Each changes results, so each is measured in the trainer (`verify prints`) and built with the user's go.

**Where it stands:** with detector v5 and marks v2, 25 of 168 same-art cards are still to review on the test photos (16 of them right), and 27 of 188 on the train photos.

- **The marks, after v2:**
  - **pale borderless cards:** the user's pasted Abundant Harvest (STA #111 JA) reads • 0.70 on its ★ (v1: ★ 0.96). It stays unread, not wrong;
  - **small, soft ★s:** Vandalblast CMM #646 at 1,125 px reads • 0.97 on v5's outline, ★ on most nudged ones. It's the one finish shown wrong among the test photos;
  - **other stamps** (store, event, "Love your LGS": Ranger Class's in-store PAFR #202a) and foil treatments (halo, surge, galaxy) of the same collector line.
- **Old-frame cards:** v2 saw all 7 real shooting stars of the test photos and none on non-foils. If "no shooting star seen" proves safe on more foils, it could mean non-foil (today they stay orange: the user's choice).
- **The finish's orange:** with marks v2, 15 of 254 test cards (6 %) have an unread finish, down from 13–18 %. Most of them are covered corners and small cards.
- **The bottom line's tiniest text** (Fog's "172/249" on the 2003 frame's pebbled border): B2, a reader trained on collector lines (Scryfall's bands "photographed", labels from the clean scans), if wanted. Its own plan.
- **A print read beyond the 20 closest:** Path of Ancestry's print (CMM #423) isn't among them (lands have dozens of same-art prints). A set code and number read could take any print of that name.
- **Small cards** (under about 450 px): their bottom line is misread or unreadable and the pictures are too close; they show orange.
- **Another artwork's print:** on small or mostly covered cards (Static Snare at 410 px, Geistlight Snare at 375 px), the search can pick another artwork of the same name. That print has no same-art twins, so only the name's certainty colours it.

### 2. Speed of the check

About 1.1 s a card in all, several at once:
- **The GPU's text reading:** finding 0.33–0.38 s, reading 0.6–1 s.
- **The second read of the bottom line:** about as long as finding, on 1 card in 4.
- **The marks:** 0.2 s.
- **The picture check:** beside the rest, on 4 workers.

The options left all change the results slightly, so each needs measuring and the user's go:
- **B.** The candidates' pictures aligned onto one of them instead of pair by pair (11 alignments instead of 21 with 6 pictures).
- **C.** At most 4 pictures instead of 6 (the right print could be 5th or 6th).
- **E.** Each line read at its own width (a batch is padded to its widest line today).
- **F.** Half-precision OCR models (the GPU has `shader-f16`): likely the biggest gain, but new published files and new numbers.
- **The marks model** on WASM instead of WebGPU, or batched over several cards: not measured.

### 3. The Scanner page

1. **One row per print with a quantity:** today one row per card, tied to its outline (the export merges the same print, finish and language).
2. **Several scan sessions,** named (one per binder): today there's one, until "Clear scan".
3. **The Scanner's files in Settings** (version, date, size, "Check for update"): today on the Scanner page, the size in Settings → Stored data.
4. **A Selling run from a scanned list** (F2F buy prices).
5. **"Clear scan" asks nothing:** one click empties the session; a confirmation would guard it.
6. **"No pictures":** a card whose candidates' pictures couldn't be fetched (a passing network failure, a slowed background tab) keeps "no pictures" and stays orange. It could be read again later by itself.
7. **The website** (`site/`) doesn't mention the Scanner yet; the user updates it.
8. **The developer page's "Method shown"** defaults to the search alone, so its top 5 hides the check's pick (the scores table shows both). One line.
9. **The developer page in release builds:** the user wants it only in development builds, not shipped (their todo list).

### 4. Measurements and models

- **Real foreign photos:** the languages were measured on Scryfall's foreign pictures "photographed" in generated scenes. Photos of the user's foreign cards (8 French, 4 Japanese, 1 German), labelled as usual, would check them on real ones.
- **The detector, next:**
  - close-ups are still looser than ordinary photos (3.4 % against 2.3 % on the test photos);
  - pale borderless cards in pictures without a background (the user's Abundant Harvest, 5.8 % off);
  - covered cards remain the main weak spot.

  `--from v5` fine-tunes it.
- **Hugging Face repo:** the user wants no readme or link pointing to Tithies there, and another repository name (their todo list). A rename changes the page's download address, so it needs a release that knows the new name first.

### 5. Ideas, not planned

- A Claude vision second opinion on low-confidence cards, with the user's own API key: photos would leave the browser, and it costs per photo.

---

## Open decisions

1. **Part 1's next steps,** and their order: the user's call.
2. **Speed:** whether any of options B, C, E, F (section 2) is worth measuring.
3. **The finish's orange:** kept as chosen; with marks v2 it's 6 % of cards.

**Prices** for token estimates: Opus 5.5 list prices, $20 per million output tokens, $5 per million cache writes, $0.20 per million cache reads. Actual billing depends on the plan.
