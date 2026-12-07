# Psalm database workflow

> Only the ongoing intake tool (`compile_psalms.py`, `Psalms_To_Add.xlsx`) and
> `full_1912_psalter_index.json` live here now. The other scripts and data
> this README mentions (MIDI sourcing, research output, backups) were moved
> (2026-10-21) to `C:\Users\11tdr\Documents\Programming\Let's Sing App - Archive\Psalms\`,
> same file names. They are not in git.

Adds all 150 metrical Psalms into the same `hymns_data.json` the app already
seeds from, using the same spreadsheet-intake pattern as
[`Missing Hymns/compile_hymns.py`](../Missing%20Hymns/compile_hymns.py).

## Status

- **All 150 Psalms have a setting** in `hymns_data.json` (an entry with
  `psalm_number`), all with real, verbatim public-domain text (never
  AI-recalled, never copied from a Trinity Psalter Hymnal page). 148 are
  dedicated psalm entries; Psalms 100 and 146 are two hymns already in the
  library that are true paraphrases, given `psalm_number` on 2026-11-23.
  Psalms 72, 90 and 98 were added from the svrbc psalter that day (see
  below): the hymns once counted for them (Jesus Shall Reign, Our God Our
  Help, Joy to the World) are hymns based on the psalm, not paraphrases of
  it. The app's Settings > Psalms only shows just the entries with
  `psalm_number`. Psalm 23 *was* kept as a
  genuine second setting, since its researched text (Rous/Crimond) actually
  differs from the existing hymn's (Bain/Brother James' Air alt.).
- **All 145 entries now have MIDI** — see "MIDI" below for how.
- 30 psalms were switched to svrbc psalter words and tunes on 2026-10-26 (see below).

## The copyright situation (read this first)

You love the **Trinity Psalter** (Crown & Covenant Publications, 1994), but
its exact wording is under active copyright and **cannot** be reproduced in
a distributed app without permission. The workaround: Trinity Psalter draws
heavily from **The Psalter, 1912** (a joint Presbyterian psalter that *is*
public domain — it predates 1928), so its wording is usually very close to
what you actually want, with zero copyright risk.

**Text source priority for every Psalm, in order:**
1. **The Psalter, 1912** — closest in spirit/wording to Trinity Psalter.
2. **The Scottish Psalter, 1650** — public domain, more archaic English.
3. **Isaac Watts, "The Psalms of David Imitated," 1719** — public domain,
   freer Christianized paraphrase (e.g. "Joy to the World" = Psalm 98).

**Tunes are not the copyright problem** — the tunes Trinity Psalter pairs
with each psalm are almost all centuries-old public-domain melodies (the
same pool your 338 existing hymns already draw from). It's fine to pick the
same tune Trinity Psalter uses for a given psalm (that pairing is a fact,
not their copyrighted expression) — just don't copy their verse text.

`compile_psalms.py` actively **blocks** (won't merge) any row whose
`text_source` mentions Trinity Psalter, Book of Psalms for Worship/Singing,
or later copyrighted Psalter Hymnal editions — a safety net, not a
substitute for checking the actual wording yourself. It also blocks (not
just warns on) any row whose `psalm_number` already has a dedicated entry
in `hymns_data.json`, so re-running `populate_from_master.py` after a merge
can never silently create a duplicate.

## Files

- **`Psalms_To_Add.xlsx`** — intake spreadsheet, sheet **"To Add"**, one row
  pre-numbered for each Psalm 1-150. Fill in the yellow-equivalent columns;
  row 3 is a worked example (Psalm 23 / Crimond / The Psalter, 1912).
- **`compile_psalms.py`** — merges finished rows into `../hymns_data.json`,
  adding a `psalm_number` field to each new entry (everything else uses the
  same schema as the existing hymns: `title`, `tune`, `composer_arranger`,
  `midi_url`, `mp3_url`, `verses`, `credits`, plus new `meter` and
  `text_source` fields).
- **`full_1912_psalter_index.json`** — a complete, parsed copy of *The Psalter,
  1912*'s table of contents (from `hymnary.org/hymnal/PS1912`) — every setting
  of every psalm in the book, with full verbatim text. Used to finish the last
  17 psalms; also the place to look if you ever want a *second* setting for a
  psalm that already has one.
- Older research and MIDI-sourcing scripts and their data (`generate_psalms_template.py`,
  `build_master_list.py`, `populate_from_master.py`, `parse_full_index.py`,
  `source_midi.py` and others) were moved on 2026-10-21 to the archive folder named
  at the top; they are not in git.
- **`psalm_from_svrbc.py`** — sets a psalm to the svrbc psalter's words (the
  1650 Scottish Psalter as kept at gitlab.com/svrbc/psalter.svrbc.org, used
  with its developer's permission) and one of its four-part tunes, which
  becomes both the sheet music and the MIDI. Needs a clone of that repo:
  `python Psalms/psalm_from_svrbc.py <clone> <psalm> <tune> [--second]`.

## svrbc psalter settings (2026-10-26)

30 psalms whose 1912 Psalter (or other) words never fitted under their notes
were switched to the svrbc psalter's text and tunes: 4 Evan, 12 York, 17
Stracathro, 24 Arlington, 36 Crimond, 38 St. Flavian, 41 St. Agnes, 48 St.
Anne, 50 Southwell (SM), 56 Martyrdom, 58 York, 63 St. Agnes, 68 Azmon, 70
Aylesbury (SM), 74 Dundee, 77 Martyrdom, 80 York, 81 Detroit, 85 Evan, 91
Stracathro, 95 Azmon, 102 St. Flavian, 105 Arlington, 106 St. Anne, 111 St.
Anne, 114 Azmon, 125 St. Agnes, 134 Evan, 140 Dundee, 148 Darwall's 148th
(second setting, 6.6.6.6.4.4.4.4). Added new on 2026-11-23 (`--new`), with
words added to `Sheet Music/syllables.tsv` so every stanza fits. Tunes are
the ones The Scottish Psalter (Edinburgh, 1883; archive.org
scottishpsalter00assegoog, pp. 80, 104, 112) names for each psalm, where one
was to be had: 72 Dunfermline (named for vv. 17-19; St. Ethelreda and
Haydn's Cowper, named for vv. 1-16, aren't available), 90 St. Ann (named with
Day for vv. 1-12), 98 Crediton (named with St. Gregory). Dunfermline and
Crediton are the Cyber Hymnal's MIDI, checked against the 1883 melodies,
with the score written out from it (`Sheet Music/transcribe_midi.py`). svrbc's Belmont and Irish slur fewer notes
than common metre needs, and its New Britain doesn't match the MIDI abcjs
writes from it, so those three aren't used. A stanza with a feminine ending
("the poor man's case consider") still can't go under a common-metre tune.

## Adding Psalms

1. Open `Psalms_To_Add.xlsx`, sheet "To Add". `psalm_number` is already
   filled in for all 150 rows.
2. For each row, fill in:
   - **title** — the first line/title of the public-domain text you're using.
   - **tune** — a real, public-domain hymn tune matching the meter.
   - **meter** — e.g. `CM`, `LM`, `8.7.8.7`.
   - **text_source** — e.g. `The Psalter, 1912`. Never `Trinity Psalter`.
   - **verses** — each verse its own paragraph (Alt+Enter for a line break
     within a verse, blank line between verses). Refrains start their own
     paragraph with the word "Refrain".
   - **composer_arranger**, **midi_url**, **mp3_url**, **credits** — same
     conventions as the hymn workflow.
   - A row is only picked up once it has `psalm_number` + `title` + `verses`
     — you don't have to finish every column in one sitting.
3. Run:
   ```
   py compile_psalms.py
   ```
   (or `python3 compile_psalms.py` if that's on your PATH). Use
   `--dry-run` to preview without writing anything.

## Hymns retitled with a Psalm number

These hymns were retitled with "(Psalm N)" instead of getting a dedicated
psalm entry. Only the two marked paraphrases are true psalm settings; they
carry `psalm_number`, so they count as their psalm (and `compile_psalms.py`
will block a second entry for 100 or 146 like any other covered psalm).
The other three are hymns based on the psalm; Psalms 72, 90 and 98 have
their own svrbc settings instead (Psalm 23 also has a hymn version beside
its own Rous/Crimond entry):

| Psalm | Existing hymn | Counts as the psalm's setting? |
|---|---|---|
| 23 | "The Lord's My Shepherd" (Scottish Psalter/Bain, 1650/1915) | No — "The Lord's My Shepherd, I'll Not Want" (Rous/Crimond) is the setting |
| 72 | "Jesus Shall Reign (Psalm 72)" | No — "O Lord, Thy Judgments Give the King" (Dunfermline) is the setting |
| 90 | "Our God, Our Help In Ages Past (Psalm 90)" | No — "Lord, Thou Hast Been Our Dwelling-place" (St. Anne) is the setting |
| 98 | "Joy to the World (Psalm 98)" | No — "O Sing a New Song to the Lord" (Crediton) is the setting |
| 100 | "All People That On Earth Do Dwell (Psalm 100)" | Yes (paraphrase, `psalm_number` 100) |
| 146 | "Hallelujah, Praise Jehovah, O My Soul (Psalm 146)" | Yes (paraphrase, `psalm_number` 146) |

## Psalm 119

It's unusually long (176 verses, 22 acrostic sections). For this
one-setting-per-psalm pass, only the opening ALEPH stanza (vv. 1-8) was
set, matching the 1912 Psalter's own first section for this psalm.

## MIDI (145 of 145 psalms done)

`source_midi.py` sources a MIDI file for every psalm's tune, two ways:

1. **Reuse** — if the tune's already used by an existing hymn in
   `hymns_data.json` (matched by normalized tune name), the psalm just
   points at that hymn's existing `midi_url`/file in `midi/` (project root) — the
   MIDI content is the tune's music, independent of whose words it's
   paired with, so this is legitimate reuse, not a hack. **11 tunes**
   resolved this way, no download needed.
2. **Download from the Cyber Hymnal** (hymntime.com/tch) — a long-established,
   explicitly public-domain hymn-tune archive (see its `misc/copyrite.htm`)
   that predictably URLs each tune at `mid/<l1>/<l2>/<l3>/<l4>/<slug>.mid`.
   **129 tunes** resolved this way across two passes: 103 by directly
   guessing/verifying the slug (`source_midi.py`), and another 36 whose
   slug is disambiguated by composer (e.g. `richmond_haweis.mid`, not
   `richmond.mid`) — found by cross-referencing Cyber Hymnal's own tune
   index and hymnary.org (`psalm_midi_remaining.json` has the full
   reasoning per tune, including composer/meter confirmation).

Every downloaded file is verified before being trusted — not just an HTTP
200, the actual bytes must start with the real MIDI header `MThd` — then
staged in `psalm_midi/` and copied into
`../midi/`.

3. **User-supplied files, converted to true SATB.** The last 5 tunes
   (CULROSS, ST. LEONARD, Jude/Galilee, Ulster, Amelia) came back
   genuinely not-found from two research passes (see git/session history
   for why) — you found and supplied a public-domain MIDI for each
   yourself. Every one of those files turned out to be a standard
   NoteWorthy-Composer **2-voice-per-staff** export (channel 0 = Soprano+Alto
   stacked as two simultaneous notes, channel 1 = Tenor+Bass the same way)
   rather than 4 independent channels, which would have silently broken the
   per-voice volume sliders (S and A would move together, T and B would
   move together). `convert_2voice_to_satb.py` splits each pair into two
   true monophonic channels — at each moment two notes sound together, the
   higher one becomes the upper voice and the lower one the lower voice; a
   lone note (a unison moment) is duplicated into both, since that's what's
   actually happening in the score. Verified by checking each output's
   average pitch per channel comes out cleanly descending
   (Soprano > Alto > Tenor > Bass), the same sanity check the main app
   README uses to confirm channel mapping.

   Cross-checking these 5 tunes against their psalm's actual verse text
   caught **3 wrong meter tags** left over from the very first, least-verified
   research pass (Psalms 101-150 batch, which warned most of its meters were
   "assumed CM, not independently verified"):
   - **Psalm 128**: tagged CM, actually **8.7.8.7** — the tune name "Jude"
     was also wrong (that's the *composer*, William H. Jude; the tune is
     **Galilee**). Both fixed.
   - **Psalm 132**: tagged CM, actually **8.7.8.7** — matches "Ulster"
     (a.k.a. "All the Way," Robert Lowry) correctly once fixed.
   - **Psalm 148**: tagged CM, actually **66.66.88** — "Amelia" was a
     wrong-meter tune with no real PD MIDI; **Millennium** (Plymouth
     Collection, 1855), the tune you supplied, is a correct 66.66.88 match
     and is now used instead.

   ST. LEONARD (Psalm 96) and CULROSS (Psalm 93) needed no meter/tune
   correction — those were already right, just missing a file.

A handful of the tunes downloaded automatically are still flagged "medium
confidence" in `psalm_midi_remaining.json` (Petition, SOUTHPORT, CHRISTINE,
Sacred Morn, Rose Hill) — meter or title matched but not both independently
confirmed; worth a quick listen before trusting them fully.
