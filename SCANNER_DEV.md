# Scanner — development notes

**Feature:** you add photos, and Tithies finds every Magic card in them: each card's outline (its 4 corners), the card, its print, its language and its finish. You correct the list, then add it to a Moxfield binder or collection.
**Foil:** read from the card's marks (the bottom line's ★ or •, the shooting star of some older foils); a print sold in one finish has it; otherwise the user sets it per row. Telling foil by its shine is out of scope.
**What's left:** `SCANNER_PLAN.md` (decisions, what was tried, improvements). **Training kit:** the private repo `tithies-scanner-trainer`, cloned next to this one (its README has every command).

---

## 1. Where it stands (2026-12-09)

**Built** (on master, released):
- **The Scanner page** (`dashboard.html#/collection/scanner`, *Collection → Scanner* in the menu since 2026-12-10; hidden from it before, by the user's choice):
  - photos in, one row per card (name, print, language, finish);
  - the user's corrections, in the table or in a card's panel beside it on the photo;
  - the cards added to a Moxfield binder or collection.
  - The scan is kept in IndexedDB until "Clear scan" (asked first), goes on behind the dashboard's other pages (the menu's "Running" list), and a second tab watches it. Photos found with an older detector are found again once, and cards checked before a new ability of the check are read again once.
- **The developer page** (`#/collection/scanner/dev`, not in the menu): dropped model and index files, "Only my prints", the labelling mode, the scores table, "Copy results JSON". "Method shown" starts on the check's pick (`resultFor`: the search's where the check didn't run).
  - **Development builds only** (the user's choice, 2026-12-10): `__DEV_TOOLS__` (`wxt.config.ts`) is true under `npm run dev` and `npm run build:win` (`TITHIES_DEV_TOOLS=1`), false in the release (`npm run site`, `wxt zip`). Its route in `dashboard/main.tsx` and the engine's benchmarks (`bench`, `benchText`, `benchShapes`, `benchMarks`) are behind it, so a released build carries neither. A plain `npm run build` leaves them out too.
- **Settings → Scanner** (`ui/ScannerSettings.tsx`): the cards it knows up to which date, the version (`scannerVersion`: recognizer.detector.marks, "2.5.3"; the manifest's own `version` follows the recognizer only), its size here, the last check and "Check for update" (`updateKind`: nothing newer, newer cards, a new version). Newer cards download by themselves; a new version is updated on the Scanner page ("Open the Scanner to update"), the one update path. A Scanner already open sees a check made there (`useScanner` watches the stored `publishedCheck`). Settings → Stored data's two Scanner rows (its download, its photos) can't be cleared while a Scanner is open (`scannerTabOpen`, its lock, looked at every 3 s): it holds the scan and the files in memory and would go on showing what was cleared.
- **Engines:** OpenCV.js 4.12 and onnxruntime-web 1.31.1 (JSEP) on WebGPU (WASM otherwise), in a sandboxed iframe.
- **Models** (section 3), published on Hugging Face (`sushies/magiczvision`; `tithies/card-scanner` until 2026-12) with the every-print index, which the trainer's daily job keeps current:
  - **the detector** (`card-detector.onnx`, v5) finds the cards' corners;
  - **the recognizer** (`card-recognizer.onnx`, v2, a fine-tuned DINOv2-small) names them against every print (about 105,000 pictures);
  - **PaddlePaddle's PP-OCRv5 models** read the card's text;
  - **the marks model** (`card-marks.onnx`, v3, published 2026-12-10) reads promo stamps, date stamps, serial numbers, The List's icon, the ★ or •, the shooting star, and whether the bottom corner is in view.
- **The check** (section 2):
  - the name read on the card when the picture isn't sure;
  - the print among same-art reprints (bottom line, year, marks, picture), shown as sure only when it can be trusted;
  - the finish from the marks;
  - the language from the card's own text.

**Measured on every labelled photo** (`python -m trainer verify prints`, detector v5 and marks v3, the ★/• bar at 0.95, 2026-12-09). The test split holds 56 photos: 14 of promo, List and foil cards (`test-marks`) and 8 close-ups among them. The train split's cards were in the marks model's training.

| | Test (255 cards) | Train (336 cards) |
|---|---|---|
| Prints right: search alone → full check | 190 → **243** (95.3 %) | 272 → **324** (96.4 %) |
| Names right | 250 → 251 | 330 → 331 |
| Cards with same-art prints shown sure (green) | 148 of 168, none wrong (141 before the thresholds of 2026-12-10) | 164 of 188, none wrong (161 before) |
| Finish, against the labelled ones | 239 right, 14 unread, 1 wrong (of 254) | 327 right, 6 unread, 2 wrong (of 335) |

- **Pictures that are only the card** (`evaluate pictures`: 150 Scryfall pictures, and the user's pasted Abundant Harvest):
  - edge to edge, 120 of 151 found within IoU 0.9, corners 2.9 % off;
  - with a thin margin, 130 of 151 found, corners 2.2 % off.
- **Close-ups:** the 8 test close-ups' corners are 3.4 % off (ordinary photos 2.3 %).
- **The page gives the trainer's numbers:**
  - the search as `python -m trainer evaluate --index`, photo for photo;
  - the check's rules through the shared test cases (`tests/fixtures/scanner-check`);
  - in the user's Chrome (2026-12-07), 182 of the 183 re-read cards the trainer also has came out with the trainer's print, "how" and finish. The last one read a number the trainer missed.
- **What's still wrong:**
  - **same-art cards, all orange:**
    - covered bottom corners (Odric, Bond of Discipline, Kindred Dominance, The List's Eddytrail Hawk);
    - small cards (Artisan of Kozilek, Sakura-Tribe Elder, Giant Adephage, 340–436 px);
    - pictures too alike (Suffer the Past C21 against M3C);
    - a special foil (Codsworth's surge foil, PIP #894);
  - **another artwork's print:** on small or mostly covered cards, the search can take another artwork of the same name (Static Snare at 410 px, Geistlight Snare at 375 px). That print has no twins, so only the name's certainty colours it;
  - **finish:** no ★ or • read wrong; the wrong finishes come from the print (Codsworth's surge foil, Green Sun's Twilight, Autarch Mammoth at 333 px).
- **Index formats:** int8-384 gives exactly the f32 numbers (int8-256 loses 4 prints).

**Languages:**
- **Labelled photos:** none of the 509 English cards reads as another language; the 2 Japanese read as Japanese.
- **Foreign Scryfall pictures** (`verify languages`, 30 per language, clean and "photographed" in generated scenes):

  | Read right, of 30 | clean | 950 px | 700 px | 450 px |
  |---|---|---|---|---|
  | fr | 30 | 29 | 30 | 25 |
  | de | 30 | 29 | 30 | 24 |
  | it | 30 | 30 | 29 | 25 |
  | es | 29 | 30 | 29 | 27 |
  | pt | 30 | 29 | 28 | 28 |
  | ja | 30 | 29 | 28 | 26 |
  | ko | 30 | 30 | 29 | 24 |
  | ru | 30 | 30 | 30 | 23 |
  | zhs | 30 | 28 | 30 | 29 |
  | zht | 30 | 28 | 24 | 17 |

  Of the 60 misses, 53 come out English (nothing read at 450 px), 7 a wrong language. The bottom line's language code, when read, was right every time. Real foreign photos aren't measured yet.

**Time, in the user's Chrome** (a laptop's Radeon 680M, integrated):
- **Opening:** ready about 8 s after a reload. The first download (models, index, OCR: about 195 MB) took about 10 s; the marks model (6 MB) downloads on first use.
- **The speed round (2026-12-09),** measured on 8 labelled photos (85 cards), the Scanner's tab in front. Every card came out the same, bit for bit (outlines, top-20 scores, each line's text and confidences, the marks, the picture check, every decision); the one difference is a stored `lineSeen` no finish reads (a card whose marks weren't read):

  | Engine time | Before | After |
  |---|---|---|
  | Scanner page, the whole run | 250 s | 161 s |
  | naming the 8 photos | 87 s (each named twice: a bug, fixed) | 36 s |
  | checking the 85 cards | 162 s | 124 s (just after a reload: shaders compiled on the way) |
  | Developer page, the whole run (cards checked photo by photo) | 235 s | 138 s |

  While cards are read, the page draws at 26–39 fps, its longest frame 0.35 s (34 fps before).

  Then the recognizer's runs capped at 10,240 columns (the same results, bit for bit, on the 85 cards): the check 124 → 109 s on the Scanner page, the developer page's run about 138 → 120 s.
- **Finding and naming:** about 4.5 s per photo of 11 cards (the rows show then).
- **The check:** about 1.5 s per card in all, several at once, set by the GPU's text reading (finding about 0.4 s, reading 0.6–1 s a card), the second read of the bottom line (on 1 card in 8 now) and the marks (0.2 s, skipped when they can't change anything). The picture check runs beside it on 4 workers.
- **In a background tab,** Chrome slows the page 5–10 times (12 s a card): time measurements need the Scanner's tab in front.

---

## 2. How it works

**The engine's scheduling** (`scanner.sandbox/main.ts`, `engine/ort.ts`): requests run side by side; only onnxruntime's WebAssembly calls go one at a time, under one lock (Asyncify isn't reentrant). A run leaves its outputs on the GPU and starts their downloads before letting go of the lock (`runOrt`), so the next request's run is queued on the GPU while this one's results come back, and each request's OpenCV and JavaScript work runs in between. Model loads, warm-up and benches run alone (`EXCLUSIVE`); a photo or cut-out released while a request uses it is freed when that request ends; the other scripts' recognizers read one card at a time (outputs of hundreds of MB on the GPU).

**Per photo** (`pipeline.ts`; the heavy work runs in the sandboxed engine, `engine/`; the picture check on its workers):
1. **Find the cards** (`engine/detector.ts`, `detector-decode.ts`): the photo (orientation applied) shrunk to fit 768 px at the top-left of a grey (114) square; a heat map of card centres on 4-pixel cells with each cell's 4 corners; local maxima ≥ 0.2, convex shapes of area ≥ 16, overlaps merged (IoU > 0.5); the corners scaled back to the full photo.
2. **Flatten** each card from the **full-resolution** photo (`warpCard`: warped at up to 2×, then shrunk with area averaging), both ways up.
3. **Name it** (`models.ts`, `engine/features.ts`, `match.ts`):
   - the cut-out goes in at 224 × 224, the card padded to 161 px wide on grey (the ImageNet mean);
   - the model's `pooler_output` is compared by cosine with the every-print index (a worker, on WebGPU), brute force, the better side up winning;
   - a photo's cards go in one search (`Namer`), which keeps the top 20 (the check's pool).
4. **Cleanup** (`cleanup.ts`): a shape covering two or more better-named shapes (coverage ≥ 0.8) goes; of two outlines named the same (IoU ≥ 0.25, or the smaller ≥ 0.6 inside the other), the better stays.
5. **Confidence** (`NAME_LIMITS` in `name-check.ts`): "sure" from 0.6 with a lead of 0.08 over the first other name of the top 20, "review" from 0.4, else "not recognized".

**The check** (`scanner-check.ts`, `name-check.ts`, `print-check.ts`, `language.ts`; in the engine `engine/text.ts`, `engine/marks.ts`, `engine/print-visual.ts`). The same rules as the trainer's `trainer/verify.py`, kept equal by the shared test cases.
- **When:** after naming, for each card, once the index and the OCR files are installed. Up to 4 cards reading at a time (`checkPhotos`), 8 in all with those checking their pictures (a card leaves its place as it starts on them), those with other prints first; the order changes no result. The next photo loads as the one before starts its last card.
- **The cut-out:** 672 × 936 from the full photo, the size of Scryfall's `large` pictures.
- **The text** (PP-OCRv5 mobile, Apache-2.0): the detector finds the boxes, placed by their height on the card. The Latin recognizer reads them in stages:
  - first the bottom band (from 86 %) and 45–72 % (type line, first rules lines);
  - then 45–90 % only while the language is unclear;
  - then the name line (above 12 %) only for the name read on the card or the printed-name lookup.

  Lines are 48 px tall, read 16 at a time, padded to fixed widths (`WIDTHS`: each new width compiles shaders on WebGPU), each batch in runs of at most 10,240 columns (lines × width, `RUN_COLUMNS`) at the batch's width: past about 10,500 a run gets 3–5 times slower here, and a line reads the same whatever the other lines of its run. Each character's confidence is kept (the year needs it). The Chinese–Japanese and Korean recognizers (18,385 and 11,947 characters) are decoded on the GPU (`engine/ctc-head.ts`: each step's best character and its probability, a few KB read back instead of up to 165 MB); the Latin and Cyrillic ones in JavaScript, the same way.
- **The bottom line read a second time** (`readAgain`, the engine's `readBottomAgain` in `engine/text.ts`):
  - **when:** no number was read on it, and it can change a decision (`againMatters`): not with a single same-art print when the marks give "seen" or weren't read;
  - **how:** the cut-out's band from y 0.86, enlarged twice (cubic), its lines found again (up to 2,000 px) and read with the Latin recognizer;
  - **used for:** the print and the finish (`check.again`, not stored). A small card's number boxes are often missed or merged at the card's size.
- **The way up from the text** (`otherWay`, since 2026-12-10): the search keeps the way up whose best hit scores higher, and a glare can leave a card scoring low both ways (Guided Passage in `test-marks`, taken upside down: nothing read that way).
  - **when:** the name isn't sure, and the name line read (it's read then) fits none of the top 20's names (0.8 alike);
  - **how:** the card is cut out and read the other way up too, and taken that way when its name line fits a name of that way's top 20. The search keeps that way's top 20 (`other`) when the name isn't sure; an older scan's cards have none, so they aren't read again for it;
  - **then:** the card's result is the search's that way (`checkCard`'s `way`, stored in its place: the cut-out turns), and the name and print are read on that cut-out. The marks are read after this step, on the cut-out kept.
- **The name read on the card** (only when the search's name isn't sure):
  - the bottom line showing another name's print set code *and* number (not the number alone: "8/281" on an Island is ARC #8);
  - else the name line read at least 0.8 alike and 0.15 ahead of the top name;
  - that print must score within 0.1 of the top.
- **The print**, only when the best match's artwork has other prints (same name, artwork and face) among the top 20:
  1. **The bottom line** (`readBottom`, `ocrAgrees`):
     - **its number:** a rarity letter split off, a 0 read as O, Q or D put back, years ignored.
     - **its set code:** a candidate's printed line is The List's original set and number, a promo set's main set. A promo set's print (a code of 4 letters or more starting with P) may also show **PRM**, the code Wizards prints on many promos (`printedCodes`; 47 promo sets print it on Scryfall's scans: Wizards Play Network, Love your LGS, Store Championships, MagicFest…).
     - **agreement:** one candidate agreeing gives the print ("read"); several leave only those. With no number read exactly, one candidate whose set code was read and whose number is one digit off gives it, but never from a number read glued to a letter (`cut`: "40S" may be "405" cut short). A candidate's printed set code read (`codeRead`) means the modern bottom-left line was seen.
     - **the year** (`printedYear`): the year printed anywhere on the band (the last of "1993–2012"), 1993 never counting, each of its four digits read at 0.8 or more. It keeps the prints showing that year (and those whose year isn't known); one left gives "year" or "read + year". Each print's year is the prints file's `year` column (the trainer's `scryfall.year_of`, from a survey of Scryfall's scans: 18 sets print another year than their release, 32 are unknown).
  2. **The marks** (`byMarks`), on a front face:
     - **the reading** (once the way up is settled, `readMarks`): the whole card shrunk to 448 × 624 and its bottom-left corner (x 0–336, y 730–936) at full size, in one small model. It gives probabilities for the stamp, the date, the serial, the List icon, the shooting star and "seen" (the bottom corner in view, marks v2 on), and the line as dot / star / none;
     - **each print's marks:** the prints file's `marks` column (the trainer's `scryfall.marks_of`): 1 promo pack stamp, 2 date stamp, 4 The List's icon, 8 serial number, 16 a promo whose mark isn't known, 32 the ★/• line (the 2015 frame), 64 the shooting star on its foils (the 1997 frame from Seventh Edition on), 128 a foil treatment (halo, surge…: a sheen, no mark);
     - **the rules:**
       - a mark counts only when a print left carries it;
       - seen (≥ 0.9) keeps the prints carrying it (and promos whose mark isn't known); absent (≤ 0.1) drops them;
       - The List's icon counts as absent only when a set code was read (a covered corner reads as "no icon", and v2 misses some icons outright);
       - the ★ or • counts at 0.95 or more (`LINE_SURE`; 0.9 until marks v3, whose two wrong reads were at 0.917 and 0.925), only between prints that all have the modern line, when the corner is seen: with marks v2 by its own "seen" (≥ 0.9, `cornerSeen`), with v1 when the line's number or set code was read (a finger once read as a ★ at 0.97);
       - the shooting star counts only when seen;
     - **the outcome:** one print left gives "marked" or "read + marked" (sure); several go to the picture check among them; a mark that would drop every print is ignored and the card is orange ("marks");
     - **skipped** when it can't matter (`marksMatter`): a sure name, the only print with its artwork, and that print sold in one finish or showing no foil mark (the check says `marksSkipped`).
  3. **The picture check** (`engine/print-visual.ts`, on 4 workers: `visual-pool.ts`, `visual.worker.ts`), against up to 4 candidates' Scryfall `large` pictures (6 until 2026-12-10):
     - **the comparison:** the cut-out aligned onto each (ECC homography at 1/4, then 1/2 size); for each pair, only where the two pictures differ (blurred difference above 0.08), the photo's windowed correlation (15 × 15) with each; the winner leads every other, and its margin is its smallest lead;
     - **the outcome:** it overrides the search only above 0.04 ("checked"); "checked: kept" when it agrees; "unsure" when it can't decide;
     - **sure only from a 0.30 lead** (`printDoubt`, `ALONE_LEAD`; 0.40 until 2026-12-10, the user's choice): twins' scans differ all over (colour, sharpness, text placement), so a small lead says little; frames that really differ lead by 0.35–0.84, the biggest wrong lead on the labelled photos is 0.11;
     - **or the search's own lead** (`searchLead`, `SEARCH_LEAD` 0.10, 0.15 until 2026-12-10): when the picture check keeps the search's pick, it's sure if the search leads the closest other print left by 0.10 or more on a card of 350 px or more ("Clearly this print"). Same-art prints with really different frames score far apart (CMM's old-frame Forests against Commander's modern ones); same-frame twins within a few hundredths. On every labelled photo the biggest wrong lead was 0.149, on a 333 px card.
     - **Orange otherwise:** below these, between twins (same collector line) the bottom line and the marks left, and for a number read under 350 px (`MIN_READ_PX`, 400 until 2026-12-10). The row says what to check (`ui/card-words.ts`):
       - "Bottom line unreadable" or "unclear" (the picture alone);
       - "Small in the photo: check the number";
       - "The List version? Check its icon" / "Promo version? Check for a stamp" (a twin whose mark wasn't seen);
       - "Special foil? Check the foil" (a special promo with the same bottom line: Ranger Class's in-store PAFR #202a);
       - "Marks don't match", "Not compared".

       Its tooltip names the print taken, what was read, the other same-art prints with what sets each apart (`setsApart`: The List, promo or date stamp, special foil, foil only, another set's name), and where to look on the card.
- **The finish** (`finishOf`), worked out again for whichever print is chosen:
  - a print sold in one finish has it;
  - otherwise the ★ (foil; etched when the print has no foil), the • (non-foil) or a shooting star seen (foil);
  - no shooting star (≤ 0.1) on a print whose foils show one, with marks v2 seeing the corner: non-foil ("no shooting star", the user's go 2026-12-08; on the labelled photos it decided 16 old-frame finishes, all right; v1, which missed half the real stars, never decides it);
  - a print sold in several finishes whose foil mark wasn't read is to review: "Foil or not? Pick the finish", or "Corner covered: pick the finish" when marks v2 saw the corner covered (`cornerCovered`);
  - one without a foil mark (an older frame) takes its usual finish.
- **The language** (`languages.json`, the trainer's word lists):
  1. Latin words between 45 % and 90 % of the height: type words (Creature, Créature, Kreatur…) 3 points, common words 1, shared words split; the copyright and artist lines don't count; 2 points decide, and the bottom line's code wins a close call;
  2. else the other scripts' recognizers (Chinese–Japanese, Korean, Cyrillic, downloaded on first need): kana → Japanese, hangul → Korean, Cyrillic → Russian, Han only → simplified or traditional Chinese; 8 characters of a script needed;
  3. else the bottom line's code (EN, FR, DE…, JP, KR, CS, CT) right after the print's set code (it must start a word);
  4. else the name as read, against the card's printed names (a Scryfall search, cached);
  5. else English.
- **Shared test cases** (`tests/fixtures/scanner-check`): the page's rules must read the same boxes and decide the same.
  - `cases.json` comes from `python -m trainer verify fixture`: 83 cards, with the boxes, the readings by stage, the second read's lines, the marks at full precision, the hits' finishes, marks and years, the picture check's result, and the decisions;
  - `names.json` comes from `verify names`.

**The Scanner page** (`ui/ScanPage.tsx`, `useScanner.ts`, `ScanTable.tsx`, `ScanCardPanel.tsx`, `ScanCardParts.tsx`, `ScanWatch.tsx`, `PhotoStrip.tsx`, `photo-drop.ts`, `ScanHeader.tsx`, `ScanPrintPicker.tsx`; `scan-session.ts`, `scan-queue.ts`, `scan-export.ts`, `scan-progress.ts`, `lang-prints.ts`):
- **No technical words** (the user's rule): the page, the menu's "Running" entry and Settings never say model, AI, GPU, index or Hugging Face; errors say what to do, details go to the console.
- **Until it's ready** (`ScannerSetup`), the Scanner takes the whole page: "Getting the Scanner ready…" (6–8 s a visit), the one-time download ("Get the Scanner"), or what went wrong. Then "Ready · knows every card up to <date>".
- **Files** (`useScanner`): a new index alone downloads by itself ("adding the newest cards…"); new models wait for "Update".
- **The session** (`tithies-scanner` → `scanPhotos`), one row per photo:
  - the detector it was found with (`detector`, its SHA-256);
  - its cards: quad in full-resolution pixels, the search's top 20, the check without its text lines, the user's corrections (`edit`: print, language, finish, `outline` for moved corners), when sent;
  - `lastN` (a deleted card's number isn't given again).

  Its pictures are apart (`scanPictures`, `scan-pictures.ts`, since version 7 of the database): the photo file under the photo's id, each cut-out (WebP) under `cutKey` (photo, number and corners), the `photo` index finding a photo's. A card's change then writes only its row: with the pictures in the row, each checked card wrote its photo's file again (3.5 MB, 15–33 ms; 2026-12-09). Every change reads the stored row and changes only its own fields and pictures; `prunePictures` deletes strays once as the page opens. The page reads a picture when it's first shown (`ui/pictures.ts`, `usePicture`). Settings → Stored data lists it all as "Scanner photos".
- **Adding photos** (`photo-drop.ts`): the photos panel is a drop place at all times; photos dropped anywhere on the page are taken; Ctrl+V pastes them ("Pasted at 21:04:33.png"). Neither works while a dialog is open.
- **Deleting a card** (its trash button) removes it at once, no undo (the user's choice); the others keep their numbers.
- **Job order** (`scan-queue.ts`, `nextJob`), one engine job at a time:
  1. every queued photo found and named (the next one loaded and its cards found while one is searched and saved);
  2. then the photos found with an older detector, found again;
  3. then one check job over every photo with cards left, oldest first.

  It stops between two cards when a new photo waits.
- **Found again once** (`needsRefind`, `refindSessionPhoto`): after a newer detector, each photo is found again once, by itself ("Improving the outlines with the newer version · photo X of Y").
  - A card takes the new outline when the user didn't correct it (print, language, finish or corners) and didn't send it, the new outline overlaps the old one (IoU ≥ 0.5), and it names the same card, its match at most 0.05 lower (`takesNewOutline`: requiring it at least as high kept most older outlines, the score moving about 0.01 with any small change of outline). Its check is then dropped, so it's read again.
  - New shapes and lost cards are ignored; corrected or sent cards are never touched.
- **Read again once** (`needsCheck`, `setMarksRecheck`, `checkVersion`): a card is read again when its check is older than what the install allows, unless the user corrected it (print, language or finish) or it was sent. The versions: with the prints' years, 3 + the marks model's version (v1 4, v2 5, v3 6), so each new marks model reads the cards again once; 3 without the years. A check that tried the marks writes its version even when the model failed, so nothing is read twice.
- **Pictures missed, read again** (`missedPictures`, `retrySessionPictures`, `PICTURES_RETRY_MS`): a card whose candidates' pictures couldn't be fetched ("no pictures") and that the user didn't correct or send is marked `check.retry`, and `needsCheck` takes it again (it shows violet meanwhile; its next check replaces the mark). The page marks them once its work is done: 30 s, then 2 min, then 10 min after (counted from the page's opening), and at once when the connection comes back (`online`); a hidden tab waits to be shown.
- **Stopping:** a generation counter is bumped when the page goes and on "Clear scan" (any time). The running job stops at its next card and its results are dropped; calls to a closed engine or worker fail at once (`ClosedError`); the same install keeps its object, so the open index isn't reopened under a running search.
- **One tab runs it** (Web Lock `tithies-scanner-page`); another tab watches (`ScanWatch`): the same scan live from IndexedDB, read-only; it takes over when the first closes.
- **Behind the other pages** (`Layout.tsx`): once visited, the page stays mounted (hidden): its work, engine and lock go on; a minute after its work is done away from it (`onIdleAway`), it closes and frees the GPU.
- **Progress** (`scan-progress.ts`, `scan-activity.ts`):
  - one bar for the run, in two steps: finding, photo by photo (a photo weighing `FIND_WEIGHT` = 2.5 cards), then reading, card by card;
  - a line while photos are found again;
  - each photo's state on its thumbnail: waiting, finding or reading, to read, failed, no card, N to review, all sure, all added.

  The menu's "Running" list shows it from `scanActivity` in `tithies-scanner` → `meta`.
- **What a card says** (`scan-export.ts`):
  - **print:** the user's pick, else the check's (`result.more[check.print.pick]`: the stored `candidates` stay the search's order), else the search's best;
  - **language:** the user's, else the one read, else English;
  - **finish:** the user's (when the print has it), else the one its marks give (`readFinish`, from the stored `lineSeen`), else the print's default (non-foil, or its only finish).

  The print's text says how on hover ("Told apart by its marks", "Read on its bottom line: ECL #121.", "On the card: no promo stamp"; the words are in `ui/card-words.ts`); an orange finish's text, above its field, says why. Only those texts have tooltips (dotted underline): not the buttons nor the Language and Finish fields, where a tooltip covered the open list.
- **Colours:**
  - violet with a spinning ring: to read, or being named again;
  - **green** when the name is sure (or its set code and number were read), the print decided (only print, read, year, told apart by its marks, the picture with a 0.30 lead, or the search's clear lead) and the finish not in doubt;
  - **orange** to review ("Next to review", N): the row and the number's tooltip say why ("Not sure it's this card", "Name read on the card: check it", the print's reason, "Foil or not? Pick the finish", "Corner covered: pick the finish"); a text with more on hover has a dotted underline;
  - red: not recognized; blue: corrected.
- **"Known limitations"** (`KnownLimits` in `ScanHeader.tsx`): the README's limits, two lists (without the marks model, and with it). Keep them and the README the same.
- **Corrections are final:** a check or a re-naming saves the card with its current corrections (transactions).
- **The photo** (`ui/LabelEditor.tsx`, `ui/photo-view.ts`, both pages) works like a map:
  - Fit fills the frame (also as it opens);
  - Ctrl and the wheel (or a pinch) zoom around the pointer, the wheel alone scrolls the page (with a hint);
  - dragging moves it; − and + zoom ×1.5; O or the eye button hides the outlines.
  - A margin around the photo (5 % of its longer side, grown to any corner outside) shows and takes the corners of cards cut by its edge.
- **Outlines:** a dragged corner, or a missed card's 4 corners (A), names and checks the card again. A moved outline stays where it was dropped, with the ring, until saved; moved again meanwhile, only the last outline is named and saved.
- **A card's panel** (`ScanCardPanel`): pointing at a card shows its panel beside it (above the page, bordered in its colour): the print it's taken for, large, "In the photo" on hover, then the row's controls. A press pins it; Esc, a click on the photo or anywhere outside closes it. A row under the pointer tints its card on the photo.
- **Pick print** (`pickerPrints`, `print-search.ts`, `ScanPrintPicker.tsx`):
  - **the print large on the left:** the one pointed at (else the chosen one), kept in view while the prints scroll, in the finish it would get. A print sold in foil or etched has a button per finish, non-foil included, to pick it in that one; its picture picks it in the finish read on the card;
  - **the order:** the same-art candidates first, then every print of that name, then any card. Search by words of the name, set code, set name, number, language or face, in any order.
  - **The button on an orange or red card** says the next step ("Pick the right card", "Pick the right print (N with this art)"). It doesn't when only the finish is in doubt (`reviewWhy`): the Finish field is the next step then, ringed and tinted orange with a hand icon, and picking the finish it shows confirms it.
- **Scryfall links** (`lib/ui/ScryfallLink.tsx`): the set line, each print in Pick print, the developer page's labels and candidates.
- **The print in the card's language** (`lang-prints.ts`): Scryfall's `/cards/{set}/{cn}/{lang}` gives that print (the row then shows it; a 404 says "No German print of it"); at export, Moxfield's `api2…/v1/cards/{scryfallId}` gives its own card for it ("Not on Moxfield in German" when absent).
- **Export:**
  - one item per card not sent, with the row's language and the note "Scanned"; the export merges the same print, finish and language;
  - a print in the card's language found on Moxfield goes as that card on its own (`addsOneByOne`), the others through the CSV import by set and number;
  - the dialog is the existing `ExportDialog` (source "Scanner (N photos)"); exported cards are marked sent.

**Every-print index** (`index-file.ts`, `print-index.ts`, `search-*.ts`, `gpu-search.ts`):
- **Made** by `python -m trainer index vN` (on the PC, for a new recognizer), with that version's recognizer and the page's exact preparation; used only with its own recognizer (SHA-256 in its manifest).
- **Kept current** by the trainer's daily GitHub Actions job (`python -m trainer refresh`, 13:17 UTC): new prints, new scans and removed prints, only those embedded; every other row kept as published (a refreshed index equals a full rebuild). It scores the test photos, and stops when names drop or more than 2,000 rows would change.
- **Files:**
  - `index-<date>.bin`: int8 with a scale per row, 384 dimensions;
  - `prints-<date>.json.gz`: Scryfall id, face, name, set, number, language, artwork group, finishes, picture timestamp, marks, year;
  - `manifest.json`.
- **What's in it:** the paper cards of Scryfall's `default_cards`, without tokens, emblems, art series or placeholder pictures, both faces of double-faced cards.
- **Search:** on WebGPU, one dispatch for up to 32 queries (105,000 rows: 34 ms for 4 cards); CPU otherwise (about 1.3 s for 4). The developer page's "Only my prints" masks the rows. Tested against the trainer's results (`tests/fixtures/scanner-index`).

**Published files** (`published.ts`):
- **Where:** `sushies/magiczvision` on Hugging Face (`SCANNER_REPO`): `vN/` (models, index, prints), `ocr/` (text models and `dicts.json`), `marks/` (the marks model, `card-marks-vN.onnx`), the root `manifest.json`, and `LICENSE` (CC BY-NC 4.0), `LICENSE-APACHE-2.0`, `NOTICE`. No README: nothing there names or links Tithies.
- **The move from `tithies/card-scanner` (2026-12):** the same files copied there in one commit (the trainer's `publish --copy-from`). An install keeps its repository with its commit (`repo`; none: the old one), so an older install's lazy files still come from where it was installed; the same files at another commit count as `moved` (`updateKind`): the install is pinned there by itself, nothing downloaded or shown. A check saved before the move is ignored (`lastCheck`). The old repository was deleted on the day of the move, right after the release (1.0.14, the user's choice): a copy of the extension older than that can't download the Scanner's files; an install made before the move is pinned to the new repository at its first check (made as the Scanner opens, an older check being ignored).
- **How they get there:** the index is refreshed by the daily job. A new detector alone (`refresh --detector vN`) and a new marks model (`refresh`) are published by `python -m trainer refresh` run on the PC, where Git LFS pulled them.
- **Which marks model:** `marksVersion` reads its version from the manifest's path (v2 on tells a covered corner). v2 keeps v1's first 5 outputs in the same order, so an older page reads it and ignores "seen".
- **Checks:** the manifest at most once a day ("Check for update" in Settings → Scanner, or on the developer page, forces it); files at the manifest's commit (`X-Repo-Commit`).
- **Storage:** Cache Storage (`tithies-scanner-models`) under each file's SHA-256 (checked); files the installed manifest no longer lists are removed.
- **Download:**
  - with "Get the Scanner": the models, index, prints, the text detector, the Latin recognizer and the dictionaries;
  - on first use: the other scripts' recognizers and the marks model (`MARKS_ROLE`, not an eager role, so an install listing it isn't incomplete before).
- **Developer path:** `manifest.json` with its files dropped on the developer page installs them (no commit: not updated by itself; "Update" goes back to the published one). Dropped models: any `.onnx` is the detector, a name with "recognizer" the recognizer (with its own index).

**Other files:**

| File | What it does |
|---|---|
| `protocol.ts`, `engine-client.ts` | The messages to the engine and their types |
| `geometry.ts` | Quads: IoU, coverage, area, ordering |
| `labels.ts`, `score.ts` | `labels.json` and the scoring of scans against it |
| `store.ts` | The Dexie database: metadata (the installed manifest, the last check), label drafts, the scan session |
| `scanner-check.ts` | The check per card: the cut-out, the marks, the staged reading, the second read, the print, finish and language decisions, the text and marks models loaded on first use |
| `name-check.ts`, `print-check.ts`, `language.ts`, `languages.json` | The name read on the card; the bottom line, year, print, marks, corner and finish rules; the language rules (the trainer's) |
| `scan-session.ts`, `scan-queue.ts`, `scan-export.ts`, `scan-progress.ts` | The stored scan and its refind, the job order and what's read or found again, what each card says and how sure (`cardStatus`, `printDoubt`, `finishDoubt`, `nameDoubt`), the export items, the progress |
| `lang-prints.ts`, `print-search.ts`, `scan-activity.ts` | The print in the card's language; the pickers' search; the "Running" entry |
| `engine/text.ts`, `engine/marks.ts`, `engine/print-visual.ts`, `engine/visual-pool.ts`, `engine/visual.worker.ts`, `engine/ort.ts` | In the engine: text detection and reading (and the second read), the marks model, the picture check and its workers, the onnxruntime build |
| `ui/` | The Scanner page, the watching tab, the developer page (`ScannerPage`, `PhotoView`, `CardsTable`, `ResultsTable`, `LabelsTable`, `PrintPicker`); `LabelEditor` (the photo, outlines, corners, a card's panel) serves both; `card-words.ts` holds the page's texts |

---

## 3. The models

All trained in the trainer repo, on the user's PC, versioned there (`models/vN`, `models/marks-vN`; `models/README.md` lists them with their scores).

**Detector** (v5, 2026-12-08): a ResNet-18 (torchvision, BSD) with a small feature pyramid, CenterNet-style: card centres on 4-pixel cells and each card's 4 corners. The corner order follows the card up to a half turn (the loss takes the better order). Input 768 × 768, 46 MB.
- **Training data:**
  - **generated scenes** (`scenes.py`): table spreads, tight rows, binder pages, fanned hands, offset stacks, piles, single cards; close-ups of one card filling the frame (1 scene in 11); pictures that are only the card, edge to edge or with a thin plain margin (1 in 12);
  - **what's in them:** sleeves, toploaders, magnetic holders; foil, glare, shadows, fingers, bags, tilt, blur, noise, JPEG; the user's empty surfaces, Scryfall artwork as playmats, generated wood, stone, fabric;
  - **the labelled training photos** (23 of them real close-ups): 25 % of each batch, 15 % of those as crops around one card (30 % of the crops cut at the card's box).
- **The checkpoint** is chosen on generated scenes: F1 less 0.01 per pixel of corner error.
- **Versions:**
  - v2 is fine-tuned from v1;
  - v4 adds the real close-ups (on unseen close-ups, corners 8.0 → 3.9 %);
  - v5 adds the pictures that are only the card (68 → 120 of 151 found), with ordinary photos as before.

**Recognizer** (v2): DINOv2-small (Apache-2.0) plus a linear head (starting as the identity), with the interface of Xenova's DINOv2 file (`pixel_values` → `pooler_output`). v4 and v5 kept it (`--keep-recognizer`), so the index stays valid.
- **Pairs:** a card's clean picture against the same card "photographed" in a small scene (holder, neighbours, a covering card or finger, glare, blur, noise, JPEG), cut out with its corners off by 0.5–3 %; plus 20 % of each batch from the labelled training photos.
- **Loss:** symmetric InfoNCE (temperature 0.05), 64 pairs a batch, no artwork twice, 30 % same-name cards with other artworks. Validation: 1 artwork in 20 never trained on.
- DINOv2's CLS output has a few very large channels that make all cards look alike; tuning shrinks them first.

**Text (OCR):** not trained here: PaddlePaddle's PP-OCRv5 mobile models (Apache-2.0), pinned with their SHA-256 in the trainer's `trainer/ocr.py`. The text detector (4.8 MB) and the Latin recognizer (8.0 MB) come with the Scanner; the Chinese–Japanese (16.5 MB), Korean (13.4 MB) and Cyrillic (8.0 MB) recognizers come on first need, with their character lists.

**Marks model** (v3, 2026-12-09; the trainer's `trainer/marks.py`, README section 10): MobileNetV3-Small (torchvision, ImageNet weights, BSD) over the whole card (448 × 624) and its bottom-left corner at full size (336 × 206), pooled by mean and max. It outputs 6 flags (stamp, date, serial, list, shoot, seen) and the line (dot, star, none); 6.1 MB.
- **Why a model, and the whole card:** marks aren't always in one place (older prerelease dates on the right, sagas, classes, serial numbers: the user's point), and twins' scans differ all over, so comparing them doesn't find the mark (on 6 twin pairs the stamp was one patch of difference among 57–89).
- **Training data:**
  - **Scryfall's `large` pictures,** about 18,000: each marked kind, every layout and era; a regular twin of each, the hard negatives; other cards; about 1,500 borderless, inverted and extended-art prints sold in one finish. They're "photographed" at 250–1,000 px with strong colour and sharpness changes, at outlines off like the detector's (corners up to 3.5 %, scale ±3 %);
  - **the training photos' own cards,** their finishes from the user's Moxfield collection;
  - **covered corners:** a finger or another card over the collector line on 15 % of examples ("seen" 0, the line unknown);
  - **dull shooting stars:** the star area greyed on half the shooting-star examples;
  - **v3:** soft bottom-left corners (a photo's focus falling off), pictures that are only the card, borderless and showcase prints sold in several finishes, and labels from each picture read clean (`marks relabel`: the ★/• character read by the text reader, the shooting star by the previous model), so old-frame prints sold in both finishes are taught "no star";
  - **`marks clean`** left out 65 pictures the model judged wrong in the data (renders without their stamp, foil-only scans showing a •).
- **Measured on the test photos' 250 cards** (`verify marks`, v3):
  - ★/• right 232, wrong 1, unsure 17 (v2: 237, 3, 10); on the detector's outlines, with the 0.95 bar, no ★/• read wrong on any labelled photo;
  - shooting stars 7 of 7, none false;
  - stamps 5 of 5;
  - List icons 15 of 19 (the misses covered);
  - "seen" under 0.9 on 8 cards, the covered ones (0.98 on a picture that is only the card, where v2 said 0.85);
  - the CMM Forests' sky streak reads 0.09 at most as a shooting star (v2: 0.23).
  - **Versions:** v1 (2026-12-01) learned from Scryfall pictures only; v2 (2026-12-08) added the real cards, covered corners and "seen"; v3 (2026-12-09) the soft corners, pictures and clean-picture labels.

---

## 4. Labelling mode and `labels.json`

The developer page's **View: Labels** makes labels from a scan, for a person to fix:
- **corners:** drag the 4 handles (the filled one is the card's top-left);
- **cards:** add a missed card (A, its 4 corners), remove a junk shape (Del), turn a card 180°;
- **the print:** from the top 5, any print, or a card not in the index;
- **Finish** (F toggles foil), "Checked", "Mostly hidden", "Next photo to check" (N).

How the labels are kept:
- **Drafts** are saved in the browser as you go (`labels` table of `tithies-scanner`) and win over a `labels.json` dropped later. **Download labels.json** writes the photos with drafts.
- **The reference** is the trainer repo's `photos/labels.json` (116 photos: `batch1`, `batch2`, `test-marks`, `closeups`). Merge a download into it by its new photos only, and diff the rest; a correction made in one copy is made in the other.
- **Finish labels** for cards without one can come from the user's Moxfield collection (the extension's synced collection): a print owned in one finish takes it; prints owned in both go to the user as a short list.
- **Scoring** (the page's table and the trainer) uses only cards a person checked; labels pair with found shapes by overlap (IoU ≥ 0.5), or by name without corners.
- **Face-down and unreadable cards:** `Card back` or `Unknown card`, "Mostly hidden": the detector learns them, recognition skips them.

Format 2:
```json
{ "IMG_0001.jpg": { "width": 4000, "height": 3000, "checked": true, "cards": [
  { "name": "Sol Ring", "set": "cmm", "cn": "410", "scryfallId": "…", "quad": [[x, y], [x, y], [x, y], [x, y]], "checked": true, "manual": true, "finish": "foil" },
  { "name": "Danitha Capashen, Paragon", "quad": [[x, y], …], "hidden": true, "checked": true } ] } }
```
- **Corners:** in the photo's full-resolution pixels, orientation applied, clockwise from the card's own top-left; a covered card is outlined whole.
- **`hidden`:** mostly covered (neither a miss nor an extra).
- **`checked`:** a person looked at it.
- **`manual`:** a person gave the print.
- **`finish`:** nonfoil, foil or etched, as a person saw it (or the collection gave it); absent means not labelled for finish.
- **Labels can be wrong:** the check reading a print against its label is worth a look on the real card (found so far: Path to Redemption, 4 Steel Seraphs, a Taster of Wares, a Grand Abolisher). Where both marks models firmly disagree with a finish label (Smelted Chargebug MH3 #139, the TDM Forest #285, both owned in both finishes), the label may be the wrong one.
- **Split** (`split.json`): the first 19 photos and 1 in 4 of the others by a hash of the file name are test photos; a folder named `test…` (`photos/test-marks`) holds test-only photos. 56 test photos, 60 training ones.

---

## 5. Working method

- **Commits** on master with the neutral identity, only the files you changed (other sessions work in this repo); push only when the user asks (a push of this repo is a release, and releases other sessions' commits on master too).
- **Training** happens on the user's Windows PC (RTX 4070) from the trainer repo: I change the code and commit; the user pulls, runs the commands, releases (`python -m trainer release vN`, `marks release vN`) and pushes; I pull.
- **A new model version:**
  - **a new recognizer:** `index vN` and `publish vN` on the PC (the page then offers "Update"); index updates after that come from the daily job;
  - **a new detector alone** (`release vN --keep-recognizer`): `refresh --detector vN --dry-run`, then without `--dry-run`;
  - **a new marks model:** `marks release vN`, push, then `refresh` on the PC (one refresh can publish both).

  A new detector makes the page find the photos again once; a new marks model makes it read the cards again once (`checkVersion`).
- **Changing the name, print, marks, finish or language rules:**
  1. Change both the page (`name-check.ts`, `print-check.ts`, `language.ts`, `scan-export.ts`'s colours) and the trainer (`trainer/verify.py`).
  2. Regenerate the shared cases (`python -m trainer verify fixture --out ../tithies/tests/fixtures/scanner-check`, and `verify names --index work/hub/index-<commit> --split all --out …` for the name read), then run `npm test`.
  3. Measure with `verify prints --index work/hub/index-<commit> --split test` and `--split train`: each card without and with the marks, the colours, the finish. That's 30–60 minutes each on the CPU, two at once at most (about 2.5 GB each). Options: `--version vN` (the detector), `--marks vN`, `--seen` (the corner rule), `--again` (the second read), `--no-year`.
  4. Also: `verify marks --marks vN` (the model alone on every labelled card), `evaluate pictures vN` (pictures that are only the card), `verify labelled-languages`, `verify languages`.

  Changes to what's picked need the user's go; what shows as sure is measured too (green and wrong).
- **Photos:** stripped of metadata (`python -m trainer photos strip`), labelled on the developer page (with their finish), committed in the trainer's `photos/`.
- **Running the pages:** `npm run build:win` copies the build to the Windows folder the user's Chrome loads (the user runs that local build, not the release). It includes the working tree, other sessions' changes too. Then reload the extension. The Scanner page shows only "Getting the Scanner ready…" until "Ready ·".
- **Testing in the user's Chrome:**
  - The scan session and the label drafts there are the user's. Test with your own photos and remove only those (each thumbnail's "Remove photo"); never "Clear scan" theirs, never drag a corner of their cards.
  - Reload the extension only while no scan or export runs: it closes extension tabs, and cuts Tithies' panel in open Moxfield tabs.
  - Run page code only in the extension's tab (find it among the browser's pages), never in the current tab: the user's own page may be the current one.
  - A browser-tool call can hang while a page is busy: stop it and call again.
- **Comparing the page with the trainer:**
  - `verify prints` writes each card's decision to `work/marks/prints-<split>…json`;
  - serve such a file to the extension's page (the browser tool's request routing, a fake https address answered with the local file), and compare it there with the stored scan's checks, returning only the differences;
  - the trainer's detector gives exactly the page's outlines (0.1 px), so a stored outline that differs from the detector's was moved by hand.
- **Talking to the engine directly** (parity, speed): post `{ channel: 'tithies-scanner', id, request }` to the iframe titled "Scanner engine" and wait for the reply with that id. `{ type: 'stats' }` gives each request type's time; an exact image goes in as a photo (`loadPhoto`, a hidden file input and the tool's file upload) with a full-frame quad (`cardDetail`: an identity warp), then e.g. `readMarks`.
- **Replaying the engine's code in Node:** `@techstark/opencv-js` (delete its Module's `then` once resolved, as `engine/opencv.ts` does) and `onnxruntime-web/dist/ort.wasm.min.mjs` both run in Node 24; compare their tensors with the trainer's.
- **Local checks:** a CPU Python environment runs the trainer's measures and short trainings; data loaders use `spawn` workers. A wait loop on `pgrep -f "<words>"` matches its own command line and never ends: match a pattern the loop's own text doesn't contain.

---

## 6. Technical findings

- **Both engines need a sandboxed page:** OpenCV.js (embind) and onnxruntime-web with WebGPU call `new Function`, which MV3 extension pages forbid. They run in `scanner.html`, a manifest `sandbox` page in a hidden iframe (opaque origin, no storage, no extension APIs). The page sends it the photos, the model bytes and onnxruntime's WebAssembly.
- **Workers in the sandbox** start from blob: URLs once the sandbox CSP allows them (`worker-src 'self' blob:`, `wxt.config.ts`); Vite's `?worker&inline` bundles them, so OpenCV.js ships twice (about +10 MB).
- **OpenCV.js traps:**
  - Emscripten's Module has a `then` that resolves with itself, so awaiting it loops forever: `engine/opencv.ts` deletes `then`.
  - A cloned `roi()` keeps its parent's row stride and isn't continuous, and its `data` covers only part of the rows: read windows from the whole continuous Mat by offsets (`engine/marks.ts`). The first release read the marks' corner wrong that way.
- **DINOv2-small's ONNX export has fixed position embeddings:** 224 × 224 only, so the card is padded to keep its proportions.
- **The GPU is what's slow, not a fixed cost** (Radeon 680M integrated):
  - the OCR kernels' GPU time adds up to the runs' time, and the recognizer's time grows with lines × width;
  - runs are batched (16 pictures), but bigger OCR batches gain nothing;
  - each new input width compiles shaders (0.2–3 s), hence the fixed widths, the common ones compiled when the page opens.
- **onnxruntime's native WebGPU build** gave the same results and was no faster (slower on wide lines). The JSEP build stays (`engine/ort.ts`), single-threaded: threads would need cross-origin isolation, which breaks the card thumbnails elsewhere.
- **The picture check is CPU work** (OpenCV.js): 65 % of it is the ECC alignments (21 with 6 pictures, 10 with the 4 used since 2026-12-10). On 4 workers, 6 pictures take 4.0 s instead of 10.9 s. A pair's alignment (picture B onto picture A) depends on the two pictures only: the pool keeps it by both files' SHA-256 (a third of the pairs repeat in a real scan), and the page keeps the pictures for the session by URL.
- **Read-backs** (2026-12-09): with CPU outputs, onnxruntime reads each output back inside its run, one after the other, and the engine waited for each before the next request; with GPU outputs (`preferredOutputLocation`) a download starts by submitting its copy at once (`downloadGpuData`), so it can be started under the lock and awaited after it. The JSEP backend submits its work every 16 dispatches and on a download, not at a run's end.
- **onnxruntime-web 1.31's ArgMax and ReduceMax** write the reduced axis's size into their shader but key the shader cache on the input's rank and their attributes only: two of them on different alphabet sizes with the same attributes would share one shader. The decoding heads differ by `keepdims` for that.
- **The text recognizer's runs slow down past about 10,500 columns** (lines × padded width) on the Radeon 680M (2026-12-09, `benchShapes`): 10 lines at 960 px 0.4 s, 12 lines 1.05 s, 16 lines 2.8 s; 8 at 1280 px 0.75 s, 10 at 1280 px 2.5 s; 16 at 640 px 0.4–0.6 s, 16 at 800 px 1.8–2.4 s. Hence `RUN_COLUMNS`.
- **What didn't pay** (measured 2026-12-09):
  - **warming shapes up:** a new input shape's first run costs about as much as the next (30 ms more at most): the shaders compile fast, or Chrome keeps them;
  - **the recognizer in one run per photo:** bit for bit the same vectors as groups of 16 pictures, but slower (4.3–5.5 s against 2.9–3.3 s for 14 cards' groups asked at once);
  - **more picture-check workers:** the picture checks end before the reading does (13 s before on 85 cards), so they don't set the pace.
- **The marks model on the CPU** (`benchMarks`): 140–220 ms a card against 90–150 ms on WebGPU, outputs within 9e-8 of WebGPU's. In a worker of its own it would free the GPU of about 5 % of the check (not built).
- **React 19 renders each transition lane on its own** (`getHighestPriorityLanes`: lowest lane first), not all pending transitions together: a job's end (urgent) was committed before its results (a transition), and the next job read photos still to name. The page's jobs now decide from the stored scan.
- **The text detector's post-processing** scores each contour on its bounding box (13 times faster than a full-size mask, the same means).
- **A terminated Web Worker never answers:** the clients refuse calls once closed (`ClosedError`).
- **Background tabs:** Chrome slows a hidden Scanner tab 5–10 times, and a picture fetch can then fail ("no pictures"): the card is read again later, the tab in view.
- **Playwright and file pickers:** while the browser tool is attached to the user's Chrome, it intercepts native file dialogs, so "Add photos" looks dead to the user; drag and drop, Ctrl+V and the tool's file upload work.
- **Size:** the unpacked extension is about 51 MB (OpenCV.js 10.9 MB twice, onnxruntime's WebAssembly 29.5 MB); the models aren't bundled.

---

## 7. Constraints and limits

**Extension (Manifest V3):** no code from the internet, so the engines ship inside it; model weights and the index are data, downloaded on first use; WebGPU when the browser offers it, WASM otherwise (slower).

**Scryfall** (their API docs, read 2026-11-23):
- **Polite use:** one bulk file, pictures at about 8 a second, a generic client name.
- **Allowed:** their data and images are free for Magic software, with no paywall and no implied endorsement.
- **No repackaging:** "you may not simply repackage, republish, or proxy Scryfall data". The published index is part of a free scanner, and its model card says where everything comes from.
- **Images** are shown uncropped and unaltered.

**Recognition limits:**
- **Same-art reprints:** only the set symbol, the bottom line, the copyright year and stamps differ. Other stamps (store, event promos) and foil treatments of one card (halo, surge, galaxy) aren't told apart. A few promo sets print a code the Scanner doesn't expect (San Diego Comic-Con "SDCC" and the original set's, Duels of the Planeswalkers "D15", Heroes of the Realm "HTR"): their number alone decides when it's unique among the look-alikes.
- **Old cards:** cards from 2003–2014 carry a collector number only, cards before 1998 none.
- **Small cards:** below about 700 px the bottom line is often unreadable (some read down to 350 px), and below 350 px a number read isn't trusted; names hold to much smaller sizes.
- **Covered cards:** fans and overlaps match on their visible part only; a mostly covered card may be missed or misnamed. A covered bottom line hides the ★ and The List's icon (the card then says so).
- **Pictures that are only the card:** found, but a pale borderless card meets the picture's edge with no border to find, so its outline can be a few percent off.
- **Glare** through sleeves, toploaders or pockets can hide details.
- **Duplicates:** one card photographed twice is two rows (delete one).
- **Language:** a card too small or blurred to read is English, and the user changes it.
- **Foil:** read from the ★ or • of the modern bottom line (cards since 2014) and from the shooting star of some older foils when seen. A modern card whose ★ can't be read asks for a check. Older frames and foil treatments aren't told by their look.

**Privacy:** photos never leave the browser. Only Scryfall pictures and the Scanner's files are downloaded; a card whose text says little is looked up on Scryfall by its name (its printed names), and an exported card in another language by its print on Moxfield.

---

## 8. References

- **Scryfall bulk files** (2026-11-19): `oracle_cards` 26 MB, `unique_artwork` 39 MB, `default_cards` 81 MB (the index's source; most non-English prints left out), `all_cards` 408 MB.
- **Scryfall card fields used:** `illustration_id`, `finishes`, `games`, `image_uris` / `card_faces[].image_uris`, `image_status`, `lang`, `collector_number`, `set`, `promo_types`, `promo`, `frame`, `released_at`.
