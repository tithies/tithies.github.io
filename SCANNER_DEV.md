# Scanner — development notes

**Feature:** you add photos, and Tithies finds every Magic card in them: each card's outline (its 4 corners), the card, its print and its language. You correct the list, then add it to a Moxfield binder or collection.
**Foil:** read from the card's marks when the marks model is installed (section 2: the bottom line's ★ or •, the shooting star of some older foils), else the print's own finish (non-foil when it exists so); you change it per row. Telling foil by its shine is out of scope.
**What's left:** `SCANNER_PLAN.md`, "Remaining work" (improvements only).

---

## 1. Where it stands (2026-12-01)

**Built** (on master):
- **The Scanner page** (`dashboard.html#/collection/scanner`; hidden from the menu for now, by the user's choice):
  - photos in, one row per card (name, print, language, finish);
  - the user's corrections, in the table or in a card's panel beside it on the photo;
  - the cards exported to a Moxfield binder or collection;
  - the scan kept in IndexedDB until cleared;
  - the scan goes on behind the dashboard's other pages, shown in the menu's "Running" list;
  - a second tab shows the same scan as it goes, without changing it.
- **The developer page** (`#/collection/scanner/dev`, not in the menu):
  - dropped model and index files;
  - "Only my prints": the every-print index limited to the current account's prints;
  - the labelling mode;
  - the scores table, "Copy results JSON".
- **Engines:** OpenCV.js 4.12 and onnxruntime-web 1.31.1 on WebGPU (WASM otherwise), in a sandboxed iframe.
- **Detection:** a trained detector (`card-detector.onnx`); the first classic passes and the pHash baseline were deleted on 2026-11-27, beaten by far.
- **Recognition:** a fine-tuned DINOv2-small (`card-recognizer.onnx`).
- **Matching:** against every print, from an index made by the trainer, published with the models on Hugging Face and refreshed daily. The developer page's "Only my prints" is a filter on it; the Scanner page always searches every print.
- **Name, print and language check:** when the picture's name isn't sure, another of the closest names that the card's own text names (the bottom line's set code and number, or the name line); the print among same-art reprints, from the bottom line's text, the card's marks or a comparison with the candidates' pictures, shown as sure only when it can be trusted; and the card's language from its own text. It uses PaddlePaddle's OCR models, published with the index.
- **The marks** (2026-12-02): a small trained model (`card-marks.onnx`) reads the promo pack's stamp, a date stamp, a serial number, The List's icon, the bottom line's ★ or • and the shooting star. They tell promo-stamped and The List's prints from their regular twins, and give the finish. Published as the manifest's optional `marks` file, downloaded on first use; without it the check works as before.
- **Training kit:** the private repo `tithies-scanner-trainer`, cloned next to this one. It holds the code, the labelled photos and the model versions (`models/vN`); the training runs on the user's PC.

**On the 33 test photos** (199 scored cards), against every print (the v2 index: 104,897 pictures, int8-384):

| | Search alone | With the check | With the marks (2026-12-02) |
|---|---|---|---|
| Found | 99.5 % (198) | 99.5 % (198) | 99.5 % (198) |
| Name right | 98.0 % (195) | 98.5 % (196) | 98.5 % (196) |
| Print right | 76.4 % (152) | 91.5 % (182) | **95.0 % (189)** |

**With the marks, on every labelled photo** (`python -m trainer verify prints`, 2026-12-02; the test split now holds the 14 `test-marks` photos of promo, List and foil cards):
- **prints right:** test 231 of 246 (93.9 %), train 298 of 312 (95.5 %);
- **cards with same-art prints shown sure** (green): test 86 → 128 of 158, train 64 → 129 of 179, **none wrong** (one Grand Abolisher was, from a wrong label: fixed);
- **the finish,** against the 47 cards labelled with theirs: 39 right, 7 unread (orange), none misread. Unread on all cards: 13 % (test), 18 % (train), mostly bottom lines hidden by fingers or other cards, and small cards;
- the marks fixed most promo-stamped and List twins (Split Up, Trostani, Clarion Conqueror ×4, Supply Runners, Eddytrail Hawk…) and broke nothing; they also found 6 wrong labels (Steel Seraph ×4 is BRO 38, one Taster of Wares the promo pack's, one Grand Abolisher BIG 2).

- **The page gives the trainer's numbers:**
  - the search: `python -m trainer evaluate --index`, photo for photo;
  - the check: `python -m trainer verify prints`, the same cards fixed and broken. The shared test cases (`tests/fixtures/scanner-check`) keep the rules equal.
- **Against the owned collection only** (the trainer's `owned` gallery, 3,910 pictures): names 98.5 %, prints 96.5 %. Fewer prints share an artwork there.
- **Index formats:** int8-384 gives exactly the f32 numbers; int8-256 loses 4 prints, f16 nothing.
- **What the check fixes and misses:**
  - **fixed (33):** 26 by reading the bottom line's set code and number; 6 by the visual check alone (The List's icon, a promo stamp, a reprint's set symbol); 1 by the name read on the card (a foil Y'shtola in a toploader, the picture taken for Varragoth: name and print from "M 0215 … FIC").
  - **broken (3):** Trostani's promo-stamped print lost to the regular one (margin 0.045); Suffer the Past (0.051); Artisan of Kozilek at 318 px tall, its number misread.
  - **still wrong (11):** promo-stamped prints kept as the regular one (Steel Seraph twice, Split Up, Clarion Conqueror, The Necrobloom); The List's prints (Eddytrail Hawk twice, Supply Runners); bottom lines too blurred, covered or small to read, with the pictures too close to decide (Kindred Dominance, Odric, Caves of Koilos at 420 px).
- **Other misses:** 1 card missed (Marchesa in a fanned hand) and 2 wrong names, all cards mostly covered by others (their right name isn't among the 20 closest, and nothing on them reads). The weak spots (fans, offset stacks, binder pages from further away, piles, sleeves at an angle) are mostly training photos now, so the test set measures them little.

**Languages:**
- **Test photos:** the 196 English cards read as English, and the 2 Japanese cards as Japanese.
- **Every labelled card** (all splits), from its labelled corners: none of the 509 English cards reads as another language.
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

  - Of the 60 misses, 53 come out English, mostly by reading nothing at 450 px. 7 give a wrong language (Portuguese as French 3 times, traditional as simplified Chinese twice, Spanish as French and Japanese as Chinese once each).
  - The bottom line's code, when read after the set code, was right every time: 460 foreign pictures, 312 labelled cards.

**Time, in the user's Chrome** (a laptop's Radeon 680M, integrated; measured 2026-11-30 after a restart, in the foreground, the old and new builds on the same 24 test photos, 175 cards; the same morning, with the machine busy, everything took longer and the gain was 1.45 times):
- **Opening:** ready about 8 s after a reload, with the files installed. The first download of the models and index (181 MB) took 9.5 s; the OCR files add about 13 MB. The text models are warmed then, once no photo waits.
- **Finding and naming:** 2.2 s per photo (3.4 s before the speed work): the rows show then.
- **The check:** about 0.9 s per card in all, several cards at once (1.8 s per card one at a time before).
  - What's left is the GPU's text reading: per card, the text detection about 0.33 s and the first Latin reading 0.6–1 s, compute-bound (the GPU kernels' own time adds up to it).
  - The visual check (on the 58 of 175 cards that need it) runs on 4 workers beside it: 6 pictures in 4.0 s instead of 10.9 s.
- **The whole run:** 24 photos in about 208 s of work against about 399 s before (1.9 times faster; 251–256 s and 441 s with Playwright's upload of the photos, about 10 s per 6).
- **On the Scanner page:** 6 photos (24 cards) read 74 s after they were added. With the dashboard tab in the background it's no slower (the page doesn't draw).
- **Export:** a real one to a private test binder was checked by the export itself: all 18 copies in the binder, a French one included, nothing else changed.

**How it got here** (names right at the first try): classic detection with DINOv2 41 % (19 photos) → trained detector 78 % → fine-tuned recognizer 98 % → v2, both models also trained on labelled photos, 98.5 % (33 test photos, owned collection).

---

## 2. How it works

**Per photo** (`pipeline.ts`; the heavy work runs in the sandboxed engine, `engine/`, one request at a time except the visual check, which runs on its workers):
1. **Find the cards** (`engine/detector.ts`, `detector-decode.ts`):
   - the photo (phone orientation applied) is shrunk to fit 768 px, at the top-left of a grey (114) square;
   - the detector gives a heat map of card centres on 4-pixel cells, and at each cell the card's 4 corners;
   - decoding keeps the local maxima ≥ 0.2, orders the corners, keeps convex shapes of area ≥ 16, and merges overlaps (IoU > 0.5, best first);
   - the corners are scaled back to the full photo.
2. **Flatten** each card from the **full-resolution** photo to 488 × 680 (`warpCard`: warped at up to 2×, then shrunk with area averaging), both ways up.
3. **Name it** (`models.ts`, `engine/features.ts`, `match.ts`):
   - each cut-out goes to 224 × 224, the card padded to 161 px wide on grey (the ImageNet mean); only this padded run is made for the every-print index (8 cards, both ways up, per model run of 16 pictures);
   - the model's `pooler_output` gives the vector ("padded · CLS", the method kept);
   - the vector is compared by cosine with the every-print index (in a worker, on WebGPU), brute force; the better side up wins;
   - all the cards of a photo are named in one search (`Namer` in `pipeline.ts`), which keeps the top 20 (the check's pool) and the lead over the first other name.
4. **Cleanup** (`cleanup.ts`):
   - a shape covering two or more better-named shapes (coverage ≥ 0.8) goes;
   - of two outlines named the same (IoU ≥ 0.25, or the smaller one ≥ 0.6 inside the other), the better stays.
5. **Confidence** (`confidence` in `pipeline.ts`, its limits `NAME_LIMITS` in `name-check.ts`): "sure" from 0.6 with a lead of 0.08 over the first other name, "review" from 0.4, else "not recognized".

**Name, print and language check** (`scanner-check.ts`, `name-check.ts`, `print-check.ts`, `language.ts`, and in the engine `engine/text.ts`, `engine/print-visual.ts`):
- **When:** after naming, for each card, when the every-print index and the OCR files are installed. Up to 4 cards at a time (`checkPhotos`), those whose artwork has other prints first (they may need the visual check, the longest step); the order changes no result.
- **The cut-out:** 672 × 936 from the full photo, the size of Scryfall's `large` pictures.
- **The text:**
  - PaddlePaddle's PP-OCRv5 mobile models (Apache-2.0) through onnxruntime, on WebGPU (else WASM);
  - the detector finds the text boxes; each box is placed by its height on the card;
  - the Latin recognizer (it has accents) reads them **in stages**:
    - first the bottom band (from 86 % of the height) and 45–72 % (type line, first rules lines);
    - then the rest of the rules text (45–90 %), only while the language is unclear;
    - then the name line (above 12 %), only for the name read on the card (below) or the printed-name lookup.
  - Lines are 48 px tall, read 16 at a time, padded to a fixed set of widths (`WIDTHS`): on WebGPU each new input width compiles new shaders.
- **The name read on the card** (`name-check.ts`; the user's idea, 2026-11-30), only when the search's name isn't sure (below 0.6, or less than 0.08 ahead of the first other name of the top 20):
  1. **The bottom line** (already read): another name's print whose set code *and* number it shows, when it shows none of the top name's prints and names only one other name. The number alone isn't enough: "8/281" on an Island is Arcane Denial's ARC #8 (3 right names broke that way when measured).
  2. **Otherwise the name line**, read only then: another name at least 0.8 alike (`similarity`), 0.15 more than the top name.
  - Either way, that name's best print must score within 0.1 of the top. It then comes first, and the print is chosen among its prints (`check.name`, its `pick` an index into the top 20 like the print's).
  - **Measured** (`python -m trainer verify names`, every labelled photo): test names 195 → 196 of 198 (a foil Y'shtola in a toploader, taken for Varragoth, named from "M 0215 … FIC"), train 307 unchanged, the mostly hidden cards 24 → 28 of 51 (Garruk's Uprising, Elvish Mystic, Funeral Charm twice, from the name line); none broken. Every change was on a name already "to review", about 10 % of the cards.
  - The name step costs nothing when the bottom line decides, and one line's reading otherwise.
- **The print**, only when the best match's artwork has other prints (same name, same artwork, same face) among the search's top 20:
  1. **The bottom line:**
     - its number is read: a rarity letter split off, a leading 0 read as O, Q or D put back, years ignored;
     - a candidate's printed set and number are those on the card: The List's original set and number, a promo set's main set;
     - exactly one candidate agreeing gives the print ("read"); several leave only those.
  2. **Then the marks** (`byMarks` in `print-check.ts`, the trainer's `by_marks`), on a front face, when the marks model is installed:
     - **the reading** (`engine/marks.ts`, right after the cut-out): the whole card shrunk to 448 × 624 (stamps sit anywhere: older prerelease dates on the right, sagas and classes elsewhere) and its bottom-left corner at full size (the ★ is about 8 px), in one MobileNetV3-Small; probabilities for the stamp, date, serial, list and shoot, and the line as dot / star / none;
     - **each print's marks:** the prints file's `marks` column (the trainer's `scryfall.marks_of`): 1 promo stamp, 2 date stamp, 4 The List's icon, 8 serial number, 16 a promo whose mark isn't known, 32 the ★/• line (the 2015 frame), 64 the shooting star on its foils (the 1997 frame from Seventh Edition on), 128 a foil treatment (halo, surge: a sheen, no mark);
     - **the rules:** a mark counts only when a print left carries it (a foil Forest's sheen once read as a date stamp); seen (≥ 0.9) keeps the prints carrying it, and promos whose mark isn't known; absent (≤ 0.1) drops them. The List's icon counts as absent only when a set code was read on the bottom line (`codeRead`: on old frames the number is at the bottom right, and a covered corner reads as "no icon"); the ★ or • only between prints that all have the modern line, when its number or set code was read (a finger over it once read as a ★ at 0.97); the shooting star only when seen (the model missed it on a real Funeral Charm);
     - one print left: "marked" or "read + marked" (sure); several: the picture check among them; a mark that would drop every print is ignored and the card is orange ("marks").
     - Old scans' cards get their prints' marks from the open index (`marksOf`), and are read again once (section "The Scanner page").
     - **Skipped when they can't matter** (`marksMatter`, the user's idea, 2026-12-02): a sure name, the only print with its artwork among the top 20, and its print sold in one finish or showing no foil mark. The decisions are the same without them (checked on the shared cases: 6 of 55 skip, every one decided alike); it saves the reading's 0.2 s on those cards. The check says `marksSkipped`.
  3. **Otherwise the visual check**, against up to 6 candidates' Scryfall `large` pictures:
     - on 4 workers in the sandbox (`engine/visual-pool.ts`, `visual.worker.ts`), each with its own OpenCV.js, as separate steps (`cardOnto` per picture, `comparePair` per pair, `decide`): the same numbers as on one thread, which is the fallback;
     - the cut-out is aligned onto each picture (ECC homography at 1/4, then 1/2 size);
     - for each pair of pictures, only where they differ (blurred difference above 0.08, inside the card, not where the photo is near white), the photo's windowed correlation (15 × 15) with each;
     - the winner leads every other picture; its margin is its smallest lead.
     - It overrides the search only above 0.04 (the best on the train split): "checked". "checked: kept" when it agrees, "unsure" when it can't decide (the page then asks the user to pick).
     - **The picture alone makes a print sure only from a 0.40 lead** (`printDoubt`, `ALONE_LEAD`, `scan-export.ts`; the user's choice, 2026-11-30; the pick stays, only the colour changes). Below it, the picture check alone ("checked", "checked: kept") leaves the card orange, "Unsure: check the print"; so does a read narrowed to twins (prints showing the same collector line: a set's promo-stamped print, The List's of the original) decided by the picture, and a number read on a card under 400 px (`MIN_READ_PX`).
       - **Why:** the check compares the Scryfall pictures where they differ, and that's mostly the scans (colour, sharpness, the text's exact place), not what tells prints apart (set symbol, collector line, stamp). Suffer the Past (C21 #155 against M3C #205) differed by 145,567 pixels, 85,559 of them in the text box; the photo's text looked a little more like C21's scan, a 0.05 lead, wrong in 3 photos. When the frames really differ (The List's reprint of an old card, a borderless print), the leads run 0.35 to 0.84, all right.
       - **Measured** on every labelled photo, before the marks (302 cards with same-art prints): before, 233 sure, 15 wrong; now 129 sure, none wrong; 104 more to check, 89 of them right (picture alone never: 110 sure; from a 0.20 lead: 162, one wrong). The wrong picture-alone choices had leads up to 0.164 (Clarion Conqueror's promo stamp), and Path of Ancestry 0.33 (its print, CMM #423, isn't among the 20 closest). The overrides under 0.10 were 6 right and 7 wrong; raising the override's threshold wouldn't help the picks, since the 6 right ones all corrected a wrong closest match. Before this, "kept" needed a 0.02 lead (Odric: a corner moved a few pixels, the check agreed with The List's print by 0.002, and it showed as sure).
- **The finish** (`finishOf`, the trainer's `finish_of`), worked out again for whichever print is chosen: a print sold in one finish has it; otherwise the ★ (foil, etched when the print has no foil), the • (non-foil) or a shooting star seen (foil). A print sold in several finishes whose foil mark wasn't read is to review (the user's choice, 2026-12-01: "Unsure: check the finish"); one without a foil mark (an older frame) takes its usual finish.
- **The language** (`languages.json`, the trainer's word lists):
  1. **Latin words** between 45 % and 90 % of the height:
     - type words (Creature, Créature, Kreatur…) count 3 points, common words (you, vous, Sie…) 1, a word shared by languages is split between them;
     - the copyright and artist lines, English on every card, don't count;
     - 2 points decide, and the bottom line's code wins a close call.
  2. **Otherwise the other scripts:** the Chinese–Japanese, Korean and Cyrillic recognizers (downloaded on first need) read the name, type line and rules text again.
     - kana → Japanese, hangul → Korean, Cyrillic → Russian;
     - Han only → simplified or traditional Chinese (the code, else characters only one of them uses, else the name);
     - a script needs 8 of its characters (noise on a small English card gives 1–3).
  3. **Otherwise the bottom line's code** (EN, FR, DE…, JP, KR, CS, CT), read right after the print's set code. The set code may be misread by one character, but it must start a word: on a frame without a code, "ERIC DESCHAMPS" once gave "MIC, DE".
  4. **Otherwise the name** as read, against the card's printed name in each language (a Scryfall search, cached).
  5. **Otherwise English.**
- **On the developer page:** the check's result is its own method (`dino-pad-cls+check`), so the scores table shows before and after; "Copy results JSON" has how each card was decided and the time of each step.
- **The same rules as the trainer** (`trainer/verify.py`): `tests/fixtures/scanner-check` holds real cards read and decided there (`cases.json` from `python -m trainer verify fixture`, `names.json` from `verify names`). The page's rules must read the same boxes and decide the same.

**The Scanner page** (`ui/ScanPage.tsx`, `ui/useScanner.ts`, `ui/ScanTable.tsx`, `ui/ScanCardPanel.tsx`, `ui/ScanCardParts.tsx`, `ui/ScanWatch.tsx`, `ui/PhotoStrip.tsx`, `ui/photo-drop.ts`, `ui/ScanHeader.tsx`, `ui/ScanPrintPicker.tsx`, `scan-session.ts`, `scan-queue.ts`, `scan-export.ts`, `scan-progress.ts`):
- **Until it's ready** (`ScannerSetup`), the Scanner takes the whole page, centred: "Getting the Scanner ready…" (about 6–8 s on each visit), the one-time download ("Get the Scanner", then its progress), or what went wrong with "Reload". The ready line says "Ready · knows every card up to 28 November 2026" (the time it took in its tooltip).
- **No technical words** (the user's rule): the page, the menu's "Running" entry and Settings never say model, AI, GPU, index or Hugging Face; errors say what to do, and their details go to the console (`useScanner`).
- **Files** (`useScanner`, the published files only):
  - "Get the Scanner" downloads them, with their size shown;
  - a new index alone downloads by itself ("adding the newest cards…") and is swapped in between jobs; new models wait for "Update";
- **The session** (`tithies-scanner` → `scanPhotos`, since the database's version 4), one row per photo:
  - the photo file itself;
  - its cards: quad in full-resolution pixels, cut-out as WebP (an ImageBitmap can't be stored), the search's top 20, the check (without its text lines), the user's corrections (`edit`), when sent;
  - `lastN`, the highest number its cards have had: a deleted card's number isn't given again (a missed card added after deleting card 4 of 4 is 5).
  - It stays until "Clear scan". Settings → Stored data lists it as "Scanner photos" (its own group); Remove all data clears it too.
- **Adding photos** (`photo-drop.ts`): the photos panel has a dashed border, a drop place at all times. Empty, it's large (`EMPTY_PANEL_HEIGHT`), with "Add photos" in its middle; with photos, "Add photos" sits with the panel's buttons, bottom right, and "Drop more photos here…" follows the thumbnails. Photos dropped anywhere on the page are taken (so a drop beside the panel doesn't open the file in the tab); the panel lights up while they're dragged over the page. Ctrl+V pastes them: a screenshot or copied picture comes as "image.png", named "Pasted at 21:04:33.png". Neither works while a dialog is open; a drag started in the page (a thumbnail) isn't photos.
  - **Deleting a card** (the trash button of its row or its panel, "Delete: not a card, or found twice") removes it from the photo and the list at once, with no undo (the user's choice, 2026-12-01). The other cards keep their numbers. A card deleted while it's named again stays deleted (`putSessionCard` gives null), and one not checked yet is passed over (`checkPhotos`' `skip` per card). Until then the button only marked it "Not a card" (`edit.removed`, greyed, "Put back"): the database's version 6 deleted those cards (none were in the user's scan).
- **Every card is read** (print and language), when the OCR files are installed. A card whose language can't be read is English; the user changes it per row.
- **Job order** (`scan-queue.ts`), one engine job at a time:
  - every queued photo is found and named first, so its rows show at once;
  - then the cards are checked, in one job over every photo with cards left, oldest first (`checkPhotos` loads each photo again for its first card and releases it after its last), so a photo's last visual checks run while the next photo's cards are read;
  - a check job stops between two cards when a new photo waits; a removed photo's cards not started yet are passed over.
- **Stopping:** a generation counter is bumped when the page goes and when "Clear scan" is clicked (it works at any time).
  - The running job stops at its next card group or card (`scanPhoto`'s and `checkPhotos`' `stop`), and its results are dropped.
  - The photo stays queued, or its cards still to check, for when the page comes back.
  - A call to the engine or the search worker after it was closed fails at once (`ClosedError`): a terminated worker would never answer.
  - The install read again from storage keeps its object when it's the same install, so the open index isn't reopened under a running search. That reopening was the stall after coming back to the page.
- **One tab runs it:** a Web Lock (`tithies-scanner-page`), so two tabs never scan the same session. Another tab watches (`ScanWatch`, the user's choice, 2026-12-01): the same scan read live from IndexedDB (Dexie's live queries see the other tab's writes), its progress from `scanActivity` (whose `photoIds` say which photos are being worked on), the cards' colours from the stored install (`hasOcr`). It starts no engine and changes nothing: no adding, no edits, no Clear scan or export, no corners; the panel and the table are read-only, with a note saying the Scanner runs in another tab. It takes over when the other tab closes (about 8 s to get ready).
- **Behind the other pages** (`Layout.tsx`): once visited, the page stays mounted (hidden) while another dashboard page is shown, through an account switch too; its route itself renders nothing.
  - Its work, engine and lock go on; its dialogs close and its keys stop while hidden.
  - A minute after its work is done with another page shown (`onIdleAway`), it closes and frees the GPU; coming back starts it again (about 8 s).
  - Two pages' export dialogs are then mounted together: their read-progress listener is shared (`lib/export/client.ts`), as the messaging library takes one listener per message in a page.
- **Progress** (`scan-progress.ts`): one bar for the run (since the work last started), `JobProgress` as the dashboard's other jobs, in two steps: finding the cards (photo by photo, a photo weighing `FIND_WEIGHT` = 2.5 cards' reading) then reading them (card by card); a photo not scanned yet counts the scan's average cards (6 before any). The line above says the step and where it is ("Reading prints and languages · photo 3 of 5 · card 12 of 40").
- **Photo states** (`photoSummary`), the thumbnail's border colour and the icon in its middle: waiting (gray hourglass), finding or reading now (violet spinner), cards found but still to read (violet hourglass), failed (red), no card (gray), to review (orange, "N to review"), all sure (green; corrected cards count), all added (teal). The tooltip says it in words.
- **"Add N cards to …"** asks first while cards are still being read ("Wait" / "Add anyway") or need a look ("Review first" jumps to the next one).
- **The menu's "Running" list** (`scan-activity.ts`, `lib/activity.ts`): the page writes what it's doing to `tithies-scanner` → `meta` (`scanActivity`) as it goes, and clears it when idle. Every dashboard tab shows the Scanner there ("Finding the cards · photo 2 of 5", "Reading prints and languages · photo 3 of 5 · card 12 of 40", with the run's bar) while some tab holds the lock; it opens the Scanner page.
- **What a card says** (`scan-export.ts`):
  - **print:** the user's pick, else the check's (its print, among the prints of the name it read when it read one), else the search's best;
  - **language:** the user's, else the one read, else English;
  - **finish:** the user's when the print exists in it, else the one its marks give (`readFinish`), else the print's default (the index's `finishes` bitmask): non-foil, or foil or etched for a print that exists only so. The finish's tooltip says how ("★ read on the card: foil", "Unsure: check the finish").
- **Colours** (outlines on the photo, numbers in the table):
  - **violet with a spinning ring:** still to be read, or being named again;
  - **green:** the name is sure (or its set code and number were read on the card), the print decided (the only print with that artwork, read on the bottom line, told apart by its marks, or chosen by the picture with a lead of 0.40 or more), and the finish (`finishDoubt`). The name's lead is taken over the first other name among the top 20, since a card with many reprints fills the top 5 with its own name. A name read from the name line alone stays orange; the row says "Name read on the card" either way;
  - **orange:** to review ("Next to review", N). The row says why (`nameDoubt` in `scan-export.ts`): "Not sure it's this card" when the name itself is unsure (its tooltip names the next close cards, and the picker offers them under "Other cards it may be", the button then saying "Pick card or print"), "Name read on the card" from the name line, or the print column's "Unsure: check the print" (its tooltip says why: the picture only, a promo or List twin, a small card) or "Unsure: pick the print"; the number's tooltip says it too;
  - **red:** not recognized;
  - **blue:** corrected by the user.
- **"Known limitations"** (`KnownLimits` in `ScanHeader.tsx`), in red by the title: on hover, the README's limits in plain words. Two lists: without the marks model (promo-stamped and The List's prints, foil, small or covered cards), and with it (other stamps and foil treatments, foil read from the ★ or the shooting star, small or covered cards). Keep them and the README the same.
- **Read again once** (`needsCheck`, `setMarksRecheck`; the user's choice, 2026-12-01): once the marks model is installed, a card checked before the current version (`CHECK_VERSION`, 3: its check has no `v`, or 2, read when the corner was read wrong, below) is read again, unless the user corrected it (print, language or finish) or it was sent. A check that tried the model writes the version, even when the model failed, so nothing is read twice. Those cards show violet meanwhile, and the progress counts them as read once read again.
- **Corrections are final:** a check or a re-naming saves a card with its current corrections (`updateSessionCard`, `putSessionCard`, in transactions).
- **The photo** (`ui/LabelEditor.tsx`, `ui/photo-view.ts`, both pages) works like a map: a frame as tall as the photo at the page's width, at most 70 % of the window; "Fit" (also as a photo opens) fills the frame with the photo, edge to edge, and zooming out past it (− or Ctrl and the wheel) shows its margin, down to the whole canvas; Ctrl (⌘ on a Mac) and the mouse wheel zoom around the pointer, a trackpad's pinch too (the browser's own zoom is held back); the wheel alone scrolls the page and shows "Hold Ctrl and use the mouse wheel to zoom" on the photo for 1.5 s; dragging moves it (a press that moves under 4 px stays a click); − and + zoom ×1.5 around the middle, up to 8 times the fit. A card selected off screen (from the table) comes to the middle. O, or the eye button by the zoom buttons, hides the outlines, numbers and corners to see the cards themselves ("Outlines hidden · O shows them"; adding a missed card shows them again; only while the photo is on screen).
- **The margin around the photo** (`photoArea`, the user's choice, 2026-12-01): 5 % of its longer side on every side, grown to any corner further out (plus 2 %, for its handle), and only growing while the photo is shown (a far corner moved back in doesn't re-fit it). The detector places a card cut by the photo's edge where the card would be, so its corners can lie outside the photo (4 of the user's 16 cards, up to 6.9 % out): they show there (zoom out past Fit) and can be grabbed, dragged corners and a missed card's clicks can go there, and the cut-outs repeat the photo's edge beyond it (`BORDER_REPLICATE`). Before, the drawing stopped at the photo's edge and a grabbed corner jumped onto it.
- **Outlines:** a dragged corner, or a missed card's 4 corners (A), load the photo at full resolution, then `nameQuads` and `checkCard`. A moved outline is drawn where it was dropped at once (`moved`), with the spinning ring, until the card is saved again.
- **A card's panel** (`ScanCardPanel`, LabelEditor's `panel`): pointing at a card for 200 ms shows its panel beside it (to its right, else its left, else against the column's side with more room: `panelPlace` in `photo-view.ts`). It floats above the page (fixed, in a portal), so neither the photo's frame nor the window cuts it: inside the window from top to bottom and the photo's column from side to side, scrolling when taller than the window, placed again as the page scrolls, the window changes or it grows (its picture loading), following the zoom and pan; hidden when its card is out of the frame or the window, or the page is behind another one. It's bordered in the card's colour, and floats like the dashboard's dialogs (their glass level and blur). It shows the print the card is taken for, large (280 px), "In the photo" showing the card as photographed (upright, 300 px) on hover, then what its row says: the print line with "Pick print", the language, the finish, Delete. Moving onto it keeps it (it closes 300 ms after the pointer left both); while a card is selected, pointing at others doesn't replace its panel; a press in it selects the card, which pins it until a click on the photo, Esc, or a press anywhere outside the photo (the page, the table: it closes the panel and lets go of the card before that press does its own thing, so a row's click then selects its card; overlays such as the panel's menus and the print picker don't count). It hides while a corner or the photo is dragged, while adding a card, and with the outlines hidden. The polygons' own tooltip is off there. A row under the pointer in the table tints its card on the photo (`highlighted`); the row and the panel share `ScanCardParts.tsx`.
- **Scryfall links** (`lib/ui/ScryfallLink.tsx`): the set and number line under a card's name (row, panel, the watching tab), each print in Pick print, and on the developer page the labels' and candidates' set and number open the print's Scryfall page in a new tab. The address carries the print's own language when it isn't English (`/card/ps11/143/es`), never the one chosen for the card: Scryfall answers 404 for a print missing in a language. A link's click doesn't also select the row or pick the print.
- **Cut-outs upright:** the stored cut-out follows its corners' order (the short side on top), so a card the search matched turned (`result.turned`, upside down in the photo) is drawn turned back (CSS, `Cutout`); the table's cut-out shows large on hover. 44 of the 145 cards of the user's scan were turned.
- **Picture addresses** (`ui/blob-urls.ts`): one object URL per photo id, and per cut-out by its photo, number and corners (`cutKey`), freed when they're gone. Keyed by Blob before, a photo read back from storage (each card's save) got a new address: the photo reset its zoom, and each address held a copy until the page went.
- **Pick print:** on an orange or red card, its button is filled in the card's colour, larger, with a hand icon: "Pick the right card" when the card itself is in doubt (`nameDoubt`, or its name read from the name line), else "Pick the right print (N with this art)"; on other cards it stays the small "Pick print". The picker: the same-art candidates first (from the top 20, a group only from two up), then every other print of that name in the index with the chosen one first, then any card (`pickerPrints` in `scan-export.ts`). The chosen print is always shown. Each print's ↗ (beside its caption, outside its button) opens its Scryfall page. The card search (`print-search.ts`, also the labels table's) takes words of the name, set code, set name, number, language or face in any order, each starting a word; names starting with the first word first, then shorter names.
- **The print in the card's language** (`lang-prints.ts`, `LangPrint` on the card, `langPrintOf`/`shownPrint` in `scan-export.ts`): the index has the English prints (but for those printed only in another language), so a card read as German and taken for M19 #251 is looked up as M19 #251 in German:
  - **Scryfall**, as soon as the card's language is known (or changed): `GET /cards/{set}/{cn}/{lang}` gives that print's id, so the row, the panel and the Scryfall link show the German print, and the set line says "· German". A 404 means it wasn't printed in that language (`scryfallId: null`): the English print stays, and the row says "No German print of it" (orange: the language may be misread). A failure is asked again on the next visit.
  - **Moxfield**, when "Add N cards to Moxfield…" is clicked, for the cards not sent yet: `GET api2…/v1/cards/{scryfallId}` (Moxfield's app's SEARCH_BY_ID takes a Moxfield or Scryfall id; public, asked from the dashboard directly, one at a time 150 ms apart) gives Moxfield's own card for that print in that language (German M19 #251 is `LDnBp`, verified 2026-12-01). A 404 (`moxfieldId: null`) says "Not on Moxfield in German". If Moxfield can't be reached, the export doesn't open (an error says to try again).
  - Kept on the card for what it was looked up for (print and language): another print or language is looked up again.
- **Export:**
  - **items:** one per listed card not sent yet, the row's language, note "Scanned"; the export merges the same print, finish and language. A card with its print in its language found on Moxfield goes as that print: `cardId` Moxfield's card, its Scryfall id, `printLang` its language, so the exporter adds it on its own (`addsOneByOne`, Moxfield's `addCard`, as the comparator's foreign prints), since Moxfield's CSV import takes the English print whatever the Language column says. The others: `cardId` empty (the CSV import finds the print by set and number), `printLang` the print's own (English for almost all);
  - **dialog:** the existing `ExportDialog`, with `sourceAccountKey` null and source "Scanner (N photos)"; recent exports are found by that source prefix (`useRecentExports`);
  - **after it starts:** the cards are marked sent and aren't sent again.

**Every-print index** (`index-file.ts`, `print-index.ts`, `search-*.ts`, `gpu-search.ts`):
- **Made** by `python -m trainer index vN` in the trainer repo, with version N's recognizer and the page's exact preparation. It only goes with its own recognizer: the page uses it only when the running recognizer's SHA-256 is the one in its manifest.
- **Kept current** by the trainer repo's daily GitHub Actions job (`python -m trainer refresh`, 13:17 UTC):
  - it finds new prints, new scans (a picture URL's timestamp changed) and removed prints, then embeds only those on the CPU; the other rows are kept exactly as published;
  - it scores the 33 test photos against the new index, and stops when fewer names come out right or more than 2,000 rows would change. A stopped run opens an issue;
  - a refreshed index equals a full rebuild byte for byte (checked on a local stand-in for the hub).
  - Only a new model version's first index is made on the PC.
- **Files:**
  - `index-<date>.bin`: every print's vector (int8 with a scale per row, or f16 / f32; 384 dimensions, or fewer by PCA);
  - `prints-<date>.json.gz`: the print of each vector (Scryfall id, face, name, set, number, language, artwork group, finishes);
  - `manifest.json`: the version, dates, and every file's SHA-256 and size.
- **What's in it:** the paper cards of Scryfall's `default_cards`, without tokens, emblems, art series, or prints with only a placeholder picture: about 105,000 pictures with the backs of double-faced cards.
- **Search:** the page keeps the prints; a worker keeps the vectors.
  - It runs on WebGPU (one dispatch for up to 32 queries), checked against the CPU path when the index opens: 105,000 rows take 34 ms for 4 cards, 124 ms for 16.
  - Otherwise it runs on the CPU, about 1.3 s for 4 cards in Chrome.
  - The developer page's "Only my prints" masks the same rows: the collection's prints by id, else by set, number and face.
- **The tests** check the TypeScript search against the trainer's own results (`tests/fixtures/scanner-index`, written by `python -m trainer index --fixture`).

**Published files** (`published.ts`):
- **Where:** the public Hugging Face model repo `tithies/card-scanner`, written by `python -m trainer publish vN`. It holds both models and the index under `vN/`, the OCR files under `ocr/`, plus the root `manifest.json`.
- **Checks:** the page reads the manifest at most once a day ("Check for update" forces it). Files are downloaded at the manifest's commit (its `X-Repo-Commit` header).
- **Storage:** each file goes into Cache Storage (`tithies-scanner-models`) under its SHA-256 (checked), so a new index alone doesn't download the models again. Files the installed manifest no longer lists are removed.
- **OCR files:** the text detector, the Latin recognizer and the dictionaries (`dicts.json`) download with the rest. The Chinese–Japanese, Korean and Cyrillic recognizers download on first need. Without them nothing is read.
- **Developer path:** dropping `manifest.json` with its index and prints files (and the models, if wanted) on the developer page installs them the same way. Such an install has no commit, so it isn't updated by itself; "Update" goes back to the published one.

**Models on the developer page** (`model-cache.ts`, `published.ts`): the published ones (started on open), or files dropped on the photos box (any `.onnx` is the detector; a name with "recognizer" is the recognizer). A dropped recognizer names cards only with its own index, dropped too (`manifest.json`, `index-*.bin`, `prints-*.json.gz`). The reference set the page once built from the collection ("Built here") and DINOv2 as downloaded were removed on 2026-11-30: the database's version 5 drops the stored rows, and the DINOv2 file is deleted from Cache Storage.

**Other files:**

| File | What it does |
|---|---|
| `protocol.ts`, `engine-client.ts` | The messages to the engine and their types |
| `geometry.ts` | Quads: IoU, coverage, area, ordering |
| `labels.ts`, `score.ts` | `labels.json` and the scoring of scans against it |
| `store.ts` | The Dexie database: metadata (the installed manifest, the last check), label drafts, the scan session |
| `scan-session.ts`, `scan-queue.ts`, `scan-export.ts` | The Scanner page's stored scan, its job order, and what each card says, how sure it is (`cardStatus`, `printDoubt`, `nameDoubt`) and exports |
| `scan-progress.ts` | Each photo's state, and the run's progress in two steps |
| `print-search.ts` | The card search of the print pickers (words of the name, set, number, in any order) |
| `scanner-check.ts` | The check per card: the cut-out, the staged reading, the print and language decisions, the OCR models loaded on first use |
| `name-check.ts`, `print-check.ts`, `language.ts`, `languages.json` | The name read on the card, the print and language rules (the trainer's) |
| `engine/text.ts`, `engine/print-visual.ts` | In the engine: PP-OCRv5 text detection and reading, the visual print check |
| `engine/marks.ts` | In the engine: the marks model (its two inputs from the cut-out, the trainer's way) |
| `engine/visual-pool.ts`, `engine/visual.worker.ts` | The visual check's workers (blob: workers of the sandbox, each with its own OpenCV.js) |
| `engine/ort.ts` | The onnxruntime-web build the engine uses (JSEP WebGPU) |
| `scan-activity.ts` | The Scanner's entry in the menu's "Running" list |
| `ui/` | The Scanner page (`ScanPage`, `useScanner`, `ScanTable`, `ScanCardPanel` and `ScanCardParts`, `PhotoStrip`, `photo-drop`, `ScanHeader`, `ScanPrintPicker`, `blob-urls`; `ScanWatch` in a second tab); the developer page (`ScannerPage`, `PhotoView`, `CardsTable`, `ResultsTable`, `LabelsTable`, `PrintPicker`); `LabelEditor` (the photo with its outlines, corners and a card's panel, zoomed by `photo-view.ts`) serves both |

---

## 3. The models

The detector and the recognizer are trained in the trainer repo (its README has the commands) and versioned there in `models/vN`.

**Detector:**
- **Model:**
  - a ResNet-18 (torchvision, BSD, ImageNet weights) with a small feature pyramid, CenterNet-style;
  - a heat map of card centres on 4-pixel cells, and at each cell the card's 4 corners as offsets;
  - the corner order follows the card up to a half turn, and the loss takes the better of the two orders;
  - input 768 × 768; the ONNX file is about 46 MB.
- **Training data:** generated scenes (`scenes.py`):
  - **layouts:** table spreads, tight rows, binder pages (near and far), fanned hands, offset stacks, piles, single cards;
  - **holders:** sleeves, toploaders, magnetic holders;
  - **extras:** foil, glare, shadows, fingers, wrappers and bags, camera tilt, blur, noise, JPEG;
  - **surfaces:** the user's photos of empty surfaces, Scryfall artwork as playmats, and generated wood, stone, fabric;
  - plus 25 % of each batch from the labelled training photos.
- **Selection:** the best checkpoint is chosen on generated validation scenes. The test photos are measured each epoch, for information only.

**Recognizer:**
- **Model:** DINOv2-small (Apache-2.0) plus a linear head, which starts as the identity.
- **Pairs:** a card's clean picture against the same card "photographed":
  - drawn in a small generated scene (holder, neighbours, a covering card or finger, glare, blur, noise, JPEG);
  - cut out again with its corners off by 0.5–3 % of its height, as the detector gives them;
  - plus 20 % of each batch cut out of the labelled training photos.
- **Loss:** symmetric InfoNCE (temperature 0.05) on batches of 64 pairs. No artwork appears twice in a batch; 30 % of each batch is same-name cards with other artworks (basic lands, reprints with new art).
- **Validation:** 1 artwork in 20 is never trained on, searched among about 3,000 clean pictures.
- **Export:** the same interface as Xenova's DINOv2 file (`pixel_values` → `last_hidden_state`, `pooler_output`), so the page runs either.
- **Why tuned vectors differ so much from DINOv2's:** DINOv2-small's CLS output has a few very large channels, which make all cards look alike (wrong matches at 0.7–0.9). Tuning shrinks them first.

**Text (OCR):** not trained here. PaddlePaddle's PP-OCRv5 mobile models (Apache-2.0) are pinned in the trainer's `trainer/ocr.py` with their SHA-256, and published under `ocr/`:
- the text detector (DB, 4.8 MB);
- the Latin recognizer (8.0 MB) and, on first need, the Chinese–Japanese (16.5 MB), Korean (13.4 MB) and Cyrillic (8.0 MB) recognizers;
- their character lists, from each model's `inference.yml`.

**Marks model** (`card-marks.onnx`, the trainer's `trainer/marks.py`, its README section 11; trained on the user's PC):
- **Model:** MobileNetV3-Small (torchvision, ImageNet weights, BSD) over the whole card (448 × 624) and its bottom-left corner (336 × 206 at full size), pooled by mean and max, one head: 5 flags (stamp, date, serial, list, shoot) and the line (dot, star, none). 6.1 MB.
- **Why a model, and the whole card:** marks aren't always in one place (the user's point: older prerelease dates on the right, sagas, classes, serial numbers), and twins' Scryfall scans differ all over (art texture, text placement, colour): on 6 twin pairs the stamp was one patch of difference among 57–89.
- **Training data:** about 18,000 Scryfall `large` pictures (2,000 of each marked kind, every layout and era; a regular twin of each, the hard negatives; 2,000 other cards), "photographed" in generated scenes (`verify.photographed`, 250–1,000 px, colour and sharpness changed so the scan tells nothing). `marks clean` left out 65 pictures whose data the model disagreed with (renders without their stamp, foil-only scans showing a •).
- **Validation** (artworks never trained on): 98–100 % right on every mark. On real photos (`verify marks`, all labelled cards): stamps 14 of 15 seen, List icons 52 of 59 (the misses covered by fingers or cards), shooting stars 6 of 12 (weak: absence isn't used), no false stamp.
- **v1** (2026-12-01), published by `python -m trainer refresh` on the PC (the daily job only carries it on: its checkout has Git LFS pointers).

**Versions** (`models/README.md` in the trainer repo):
- **v1:** the detector from ImageNet weights on generated scenes; the recognizer from DINOv2-small.
- **v2** (published): both fine-tuned from v1 with the labelled photos. Its PyTorch weights are in `models/v2`, so a v3 can start `--from v2`.

---

## 4. Labelling mode and `labels.json`

Real photos only help the models once each card has its corners and its print. The developer page's **View: Labels** makes them from a scan, for a person to fix.

- **Drafts:**
  - opening a photo makes one: every card found, with its corners (turned to the card's own top-left) and its best print, unchecked;
  - older name-only labels get the corners of the card found with their name (exact print first, then the better score).
- **Fixing:**
  - **Corners:** drag the 4 handles of the selected card (the filled one is its top-left). The card is named again on release; a print given by a person stays.
  - **Add a card** (A): click its 4 corners, in any order.
  - **Remove a junk shape** (Del), or **turn a card 180°**.
  - **Print:** from the top 5, from any print of the index (search), or a card not there (name, set, number).
  - **Helpers:** "Checked", "Mostly hidden", "Mark all checked", "Next photo to check" (N); the photo zooms like the Scanner page's (section 2, "The photo").
- **Colours:** checked = blue; otherwise the confidence colour; mostly hidden = dashed.
- **Saving:**
  - drafts are saved in the browser as you go (`labels` table of `tithies-scanner`);
  - they win over a `labels.json` dropped later;
  - **Download labels.json** writes every photo.
- **Scoring** (the page's table and the trainer's `evaluate`) uses only cards a person checked:
  - **with checked corners,** labels pair with the shapes found by overlap (IoU ≥ 0.5), so "found" measures the detector;
  - **without corners,** pairing is by name, exact print first.
- **Face-down and unreadable cards:** they're named `Card back` or `Unknown card` and ticked "Mostly hidden"; the detector still learns them as cards, recognition skips them.

Format 2:
```json
{ "IMG_0001.jpg": { "width": 4000, "height": 3000, "checked": true, "cards": [
  { "name": "Sol Ring", "set": "cmm", "cn": "410", "scryfallId": "…", "quad": [[x, y], [x, y], [x, y], [x, y]], "checked": true, "manual": true },
  { "name": "Danitha Capashen, Paragon", "quad": [[x, y], …], "hidden": true, "checked": true } ] } }
```
- **Corners:** in the photo's full-resolution pixels with the phone's orientation applied (OpenCV's `imread` applies it too), clockwise from the card's own top-left. A covered card is outlined whole, where it lies.
- **`hidden`:** mostly covered. It's neither a miss nor an extra shape, and not a recognition pair.
- **`checked`:** a person looked at the card, corners and print.
- **`manual`:** a person gave the print (or it came from an older name-only file).
- **Two copies:** the browser's drafts (what the page scores against) and the trainer repo's `photos/labels.json` (what the trainer measures with, the reference). A correction made in one must be made in the other, or exported again. On 2026-11-30 the browser's drafts were empty (cleared), so the Path to Redemption fix (TLA #31) went into `labels.json` only: drop it on the developer page before labelling there again.
- **Labels can be wrong:** a print the check reads against its label is worth a look on the real card (Path to Redemption, read "C 0031 TLA", labelled TLE #271 from a wrong print in the collection).

**Split:** `split.json` fixes the test photos, which are never trained on:
- the first 19 photos and 1 in 4 of the others, by a hash of the file name;
- later photos follow the hash rule;
- a folder named `test…` holds test-only photos.

---

## 5. Working method

- **Training** happens on the user's Windows PC (RTX 4070, 12 GB), from the trainer repo:
  - I change the code there and commit (neutral identity); pushes only when the user asks; the user pulls on the PC and trains;
  - `python -m trainer release vN` makes `models/vN` (both `.onnx` files and their PyTorch weights in Git LFS, logs, evaluation), which the user commits and pushes; `--from vN` fine-tunes from those weights.
- **A new version on the page:**
  - **Published:** after `python -m trainer index vN` and `publish vN` on the PC, the page offers "Update" (or "Check for update" first). Index updates after that come from the daily job by themselves.
  - **Before publishing** (developer page): `git pull` the trainer repo, then drop `work/index/vN/manifest.json`, `index-*.bin` and `prints-*.json.gz` (written by `python -m trainer index vN` on the PC) and the two models on the photos box. Files over 50 MB go through the browser tool in parts.
  - A new recognizer always needs its index first (`python -m trainer index vN` on the PC): the page names cards against nothing else.
- **Changing the name, print or language rules:**
  - the page's `name-check.ts`, `print-check.ts` and `language.ts` and the trainer's `trainer/verify.py` hold the same rules; change both;
  - `python -m trainer verify fixture --out ../tithies/tests/fixtures/scanner-check` (prints and languages) and `verify names --index work/hub/index-<commit> --split all --out ../tithies/tests/fixtures/scanner-check` (the name read; about 10 minutes), then `npm test`: the page must read the same boxes and decide the same;
  - measure with `verify prints --index work/hub/index-<commit> --split test` (about 15 minutes on the CPU; also `--split train`), `verify names --index … --split all` (about 10 minutes), `verify labelled-languages` and `verify languages --per-lang 30` (about 2 hours). Names move only by the name read on the card. The published index under `work/hub/` is the one `refresh --check` downloads.
  - **What shows as sure** (`printDoubt`, `nameDoubt`, `cardStatus` in `scan-export.ts`) only colours the cards, so it needs no trainer change, but it's measured too: on every labelled card, how many are green and how many of those are wrong.
  - On the developer page: the 33 test photos in batches of 6 (`input[type=file]`), then the scores table's "Print, first try" rows, summed over the batches. About 18 minutes.
- **Photos:** a new batch is stripped of its metadata (`python -m trainer photos strip`: GPS, motion-photo video; pixels unchanged), labelled on the developer page, and committed in the trainer repo's `photos/`. `photos/owned-prints.json` is the collection's prints, one row per face (the trainer's `owned` and `mine` galleries).
- **Running the pages:**
  1. build (`npm run build:win` copies it to the Windows folder Chrome loads) and reload the extension;
  2. the Scanner page is `#/collection/scanner`; the developer page `#/collection/scanner/dev` (the published models start by themselves, dropped ones with "Start the model");
  3. on the developer page, drop photos (full camera resolution) with `labels.json` to get the scores table; "Copy results JSON" copies every result without pixels; "Rejected shapes" shows the outlines the cleanup dropped.
- **Measuring speed** (console of the developer page or the Scanner page, `scannerEngine`):
  - `call({ type: 'stats', reset: true, timeline: true })`, then `call({ type: 'stats' })`: the time spent on each request type, and each request's start and end. The GPU queue's idle gaps show what sets the pace;
  - `call({ type: 'bench', ep: 'webgpu', opt: 'all', runs: 5, batch: 16 })` (the recognizer), `call({ type: 'benchText', runs: 3, widths: [480, 960], lines: 10, profile: true })` (the OCR models; `profile` gives each kernel type's GPU time on JSEP);
  - `call({ type: 'visualWorkers', count: 2 })` starts the visual check's workers again with another count (0: on the engine thread);
  - compare runs in the same tab state: a background tab ran the old build 1.5 times slower.
- **Testing in the user's Chrome:** the scan session there is the user's. Test with your own photos, under names of your own, and remove only those (each thumbnail's own "Remove photo"); never "Clear scan" theirs, and never drag a corner of their cards (it names the card again).
  - Reload the extension only while no scan runs (a running photo starts over). The reload also cuts Tithies' panel in open Moxfield tabs: tell the user to reload them.
  - The Scanner page shows only "Getting the Scanner ready…" until it's ready: wait for "Ready ·".
  - A browser-tool call can hang while the page is busy; stop it, and the next call reconnects.
- **Local checks:**
  - a CPU Python environment runs the trainer's short runs and `evaluate` (about 12 minutes for a new recognizer's gallery, 1.5 minutes when cached);
  - data loaders start their workers with `spawn`, because forked ones hang on Linux;
  - the OCR runs take about 2.5 GB each: 6 at once ran the dev machine out of memory, 3 were fine.

---

## 6. Technical findings

- **OpenCV.js: a cloned `roi()` keeps its parent's row stride** (2026-12-02): `rgb.roi(rect).clone()` is not continuous (`step` 2016 bytes for 336 RGB pixels), and its `data` covers only `rows × cols × channels` bytes from its start, so reading it as packed rows reads wrong pixels from the second row on. The marks' corner was read that way in the first release (the ★ mostly unread; the stamps and The List's icon, also seen on the whole card, still right): `engine/marks.ts` now reads the window from the whole continuous cut-out by offsets. Found by feeding the trainer's own cut-out to the page's engine (same pixels, other answer), then replaying the engine's steps with OpenCV.js in Node: the whole-card input equal to the trainer's, the corner not. After the fix, 29 cards of the test photos: the same prints, "how" and finishes as the trainer, the marks within 0.002 (the ★/• within 0.014).
- **The marks' time** (the user's Chrome, the Radeon 680M, 30 cards): `readMarks` 195 ms a card on WebGPU, the model's loading 0.14 s once its file is stored (4.5 s the first time, with the download); beside the text reading (finding 0.38 s, reading about 1 s a card).
- **Both engines need a sandboxed page:**
  - OpenCV.js (embind) and every onnxruntime-web build with WebGPU call `new Function`, which MV3 extension pages forbid;
  - they run in `scanner.html`, a manifest `sandbox` page in a hidden iframe: an opaque origin, no storage, no extension APIs;
  - the page sends it the photos, the model bytes and onnxruntime's WebAssembly, and keeps every result itself. Closing the Scanner (idle, away from its page) closes it.
- **Workers in the sandbox:** its opaque origin can start workers from blob: URLs once the manifest's sandbox CSP allows them (`worker-src 'self' blob:`, `wxt.config.ts`; Chrome's default sandbox policy has only `child-src 'self'`). Vite's `?worker&inline` bundles them, so OpenCV.js ships twice (about +10 MB).
- **OpenCV.js trap:** Emscripten's Module has a `then` that resolves with itself, so awaiting it loops forever. `engine/opencv.ts` wraps it and deletes `then`. In Node it must be loaded with `require`.
- **DINOv2-small's ONNX export has fixed position embeddings:** 224 × 224 input only, so the card's proportions are kept by padding.
- **The GPU is what's slow, not a fixed cost** (measured 2026-11-30, Radeon 680M integrated, the machine's only GPU):
  - a trivial read-back takes 3–10 ms in the engine's frame, hidden or not; a DINOv2 run returns in 35–45 ms with its outputs left on the GPU, and its result arrives 170–400 ms later: that's the GPU computing;
  - the OCR kernels' GPU time adds up to the run's time (Conv the most), and the recognizer's time grows with lines × width (1 line at width 960 about 0.16 s, 10 lines 0.85 s);
  - so runs are still batched (16 pictures), but merging the cards' OCR into bigger batches wouldn't gain anything.
- **onnxruntime's native WebGPU build** (`onnxruntime-web/webgpu`, asyncify) gave exactly the same results, the card recognizer about as fast (naming 4.5 s a photo either way), the OCR recognizer slower on wide lines (10 lines at 960: 1.1–1.4 s against 0.85 s), and the whole run slower (583 s against 544 s): the JSEP build stays (`engine/ort.ts`).
- **onnxruntime build:** the JSEP build (29.5 MB of WebAssembly), single-threaded. Several threads would need cross-origin isolation, which would break the card thumbnails on other pages. Its sessions log only errors: its notice that shape ops run on the CPU showed as console errors.
- **Size:** the unpacked extension went from about 2.5 MB to about 51 MB (OpenCV.js 10.9 MB, twice with the workers' copy; onnxruntime's WebAssembly 29.5 MB). The models aren't bundled.
- **Text reading on WebGPU:**
  - the first run at each new input width compiles shaders (0.2–3 s), so the line widths are padded to a fixed list and the common ones compiled when the page opens;
  - padding every batch to 16 lines as well made it slower, not faster;
  - the recognizer is costly per wide line: 10 lines at width 960 take 0.9 s on the test machine's GPU, 2.5 s on one CPU thread.
- **The visual check is CPU work** (OpenCV.js, single-threaded): 65 % of it is the ECC alignments (21 of them with 6 pictures: the cut-out onto each picture, and each pair of pictures). On 4 workers, 6 pictures take 4.0 s instead of 10.9 s; with 2 workers a 6-photo batch took 104 s against 97 s (more than 4 weren't tried).
- **The text detector's post-processing** made a full-size mask for each contour to take its mean: on its bounding box, the same pixels and mean (checked on 19,614 contours), 13 times faster; 6–11 ms a card now.
- **A terminated Web Worker never answers:** a call after `terminate()` hangs forever, so the clients refuse calls once closed (`ClosedError`).
- **Playwright and file pickers:** while the browser tool is attached to the user's Chrome, it intercepts native file dialogs, so "Add photos" looks dead to the user. Drag and drop, Ctrl+V and the tool's file upload work. A test can drop or paste by dispatching `DragEvent('drop')` / `ClipboardEvent('paste')` with a `DataTransfer` holding a `File`.

---

## 7. Constraints and limits

**Extension (Manifest V3):**
- no code from the internet, so the engines ship inside the extension;
- the model weights and an index are data, so they can be downloaded on first use;
- WebGPU when the browser offers it; WASM otherwise, slower.

**Scryfall** (their API docs, read 2026-11-23):
- polite use: one bulk file, pictures at about 8–10 a second, a generic client name (`User-Agent` and `Accept` on API calls);
- their data and images are free "for the primary purpose of creating additional Magic software";
- no paywall, no implied endorsement, no new games;
- "You may not simply repackage, republish, or proxy Scryfall data. Your software must create additional value": the published index is part of a free scanner, and its model card says where everything comes from;
- images: no cropping of the copyright or artist line, no distortion or colour changes when shown.

**Recognition limits:**
- **Same-art reprints:** only the set symbol, the bottom line, the copyright year and stamps differ. The check reads the bottom line and the marks (promo pack stamp, date stamp, serial number, The List's icon) and compares the pictures. Other stamps (store, event promos) and foil treatments of one card (halo, surge, galaxy) aren't told apart. Such picks show orange unless the bottom line, the marks, or a clearly different frame decided (section 2); the user checks them.
- **Old cards:** cards from 2003–2014 carry a collector number only, and cards before 1998 none.
- **Small cards:** below about 700 px of card height the bottom line is often unreadable (some read down to 350 px); names hold to much smaller sizes.
- **Covered cards:** fanned or overlapping cards match only on their visible part; a mostly covered card may be missed or misnamed (orange).
- **Glare** through sleeves, toploaders or pockets can hide details.
- **Duplicates:** one card photographed twice is two rows; "Not a card" leaves one out.
- **Language:** a card too small or blurred to read comes out English, and the user changes it.
- **Foil:** read from the ★ or • of the modern bottom line (cards since 2014) when it's readable, and from the shooting star of some older foils when seen; a card whose ★ can't be read asks for a check. Older frames and foil treatments aren't told by their look.

**Privacy:** photos never leave the browser. Only Scryfall pictures and the models are downloaded. For the language, a card whose text says little is looked up on Scryfall by its name (its printed names).

---

## 8. References

- **Scryfall bulk files** on 2026-11-19: `oracle_cards` 26 MB, `unique_artwork` 39 MB, `default_cards` 81 MB, `all_cards` 408 MB (`api.scryfall.com/bulk-data`). `default_cards` leaves out most non-English prints.
- **Scryfall card fields used:** `illustration_id`, `finishes`, `games`, `image_uris` / `card_faces[].image_uris`, `image_status`, `lang`, `collector_number`, `set`.
- **magic_card_detector** (contours + pHash, MIT): https://github.com/tmikonen/magic_card_detector. It was the starting point for the first classic pass and the pHash baseline, both deleted since; image vectors beat it by far.
