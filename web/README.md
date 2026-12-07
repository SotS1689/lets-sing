# Let's Sing — web app (PWA)

Let's Sing as a web app: the hymn list and four-part player, installable from
the browser ("Add to Home Screen") and usable offline.

## Everyday commands (run inside `web/`)

| Command | What it does |
|---|---|
| `npm install` | One-time setup (downloads the libraries into `node_modules/`). |
| `npm run dev` | Runs the app at http://localhost:5173 and reloads as you edit. |
| `npm run build` | Makes the finished site in `dist/`, ready to upload to any static host. |
| `npm run preview` | Serves `dist/` at http://localhost:4173 to try the real build, including offline mode. |

Both `dev` and `build` first run `scripts/prepare-content.mjs`, which copies
the **root `hymns_data.json`** (the one master copy) and the root `midi/`
files into `public/`. So the content workflow is: edit the root JSON / add
MIDI files, then build.

## How it works

- `src/main.js` — the screens (list `#/`, favorites `#/favorites`, paste a list
  `#/favorites/paste`, player `#/hymn/<id>`), search, settings. Favorites are hymn
  ids kept in localStorage on each device; the star on a list row or a hymn's
  page adds or removes one. The singer's own named lists (`#/lists/<id>`, paste
  into one at `#/lists/<id>/paste`) sit beside Favorites under "My lists"; the
  list button beside a hymn's title adds it to any of them or makes a new one.
  Signed in, lists sync like favorites (the `lists` field in Firestore).
- **More than one tune.** A hymn sung to several tunes is in `hymns_data.json`
  once per tune, each a full entry with the same title (its own words, MIDI and
  score, so a tune can keep its own wording). prepare-content gives each copy
  `tunes` (every copy's id), and the app shows the hymn once: one row in the list
  (on the tune the singer last picked, or the one a search names), and a "Tune"
  picker on its page. The pick is remembered per hymn (`tuneChoices` in
  localStorage; the `tunes` field in Firestore when signed in). Favorites and
  lists keep the tune a hymn was added with and count it once whichever tune it
  is; links to `#/hymn/<id>` (Family Worship's too) open that tune. To add a tune,
  add an entry with exactly the same title. The picker is shown in embed mode too.
- **Versions of one tune.** The same tune as printed in another hymnal (notes,
  rhythm or harmony a little different) is another entry with the same title and
  the same tune name, plus `"version": 2` (3, ...); `Missing Hymns/add_version.py`
  makes one from a four-part MIDI file. prepare-content gives those copies
  `versions` (their ids, v. 1 first). The page then has one button per tune and a
  "Version" row (v. 1, v. 2) for a tune that has versions; the version picked is
  remembered per tune (`tuneChoices` key `v<v. 1's id>`), so a church's version
  comes back when the singer returns to that tune. Each version is still a tune of
  the hymn (`tunes`), so favorites, lists, search and links all work as above.
- `src/sync.js`, `src/firebase.js` — optional Google sign-in (on the Learn page)
  that keeps Learn scores and lesson progress in step across devices, through
  Firebase's free plan (project `lets-sing-b6277`). Firebase loads only for
  someone who has signed in. Access rules are in `../firestore.rules`; paste
  them into Firebase console > Firestore Database > Rules after any change.
- `src/match.js` — matches a pasted list of hymns (one per line) to the app's
  hymns by letter triples over title, first line and tune, with psalm numbers
  required to agree. Close matches come ticked, with the nearest hymns to pick
  from; lines with no close match are only listed as not found.
- `src/player.js` — playback via [SpessaSynth](https://github.com/spessasus/spessasynth_lib)
  (Apache-2.0) in an AudioWorklet. Channels 0–3 = S/A/T/B; each voice slider
  sets that channel's gain, tempo is the sequencer's playback rate (no pitch
  change), pitch is a global key shift.
- `public/soundfont/instruments.sf2` — only the four instruments the player
  offers (Grand Piano, Pipe Organ, Nylon Guitar, Concert Choir) from GeneralUser
  GS (`../soundfonts/default.sf2`): 3.8 MB instead of 32 MB. The chosen one (default Piano, remembered per
  device) is locked onto every channel. Rebuild with `npm run build-soundfont`.
- Each part's name button turns it fully on/off (gain 0) without losing its
  slider setting.
- `src/verses.js` — the Verses buttons on a hymn's page (to memorize some
  verses, or sing only those a church's hymnal prints). The MIDI is cut down in
  the browser to the introduction and the times through the tune picked, using
  the score map's `verses` start times, so the seek bar and length match what is
  sung; `loadScore`'s `passes` option cuts the note map the same way and keeps
  each time through on its own verse's words. Offered when the hymn's MIDI plays
  its verses one per time through (`scoreVerses`), in embed mode too. The pick is
  remembered per hymn (every tune and version of it) as `s<first tune id>` in
  `tuneChoices`, so it syncs to the account like the tune pick.
- `sw-template.js` → `dist/sw.js` — the service worker. Caches the app shell on
  install and each MIDI on first play. The top bar's arrow opens a panel that
  saves (or removes) that hymn on a hymn's page, and every hymn on the main
  page; removing one hymn keeps files another saved hymn on the same tune
  needs. The cache name is a hash of every published file, so any content
  change replaces the whole cache — no stale MIDI files.
- Icons: `python scripts/make_icons.py` redraws them from the note artwork drawn in the script.

## Sheet music

The player shows the hymn's score and lights each note as it sounds, every part
in its own colour (the ring around its S/A/T/B button), only for parts that are
switched on. The design follows the #doreancon hymnal player
(gitlab.com/svrbc/doreancon.org), used with its developer's permission.

- **Scores** are ABC files in `../Sheet Music/abc/`, named like the hymn's MIDI
  file (`<name>.abc` beside `<name>.mid`). Most are Open Hymnal's own
  (`python "../Sheet Music/download_openhymnal_abc.py"` fetches any missing).
  The rest - most of the psalms and the hymns from other sources - come from the
  Cyber Hymnal's NoteWorthy scores (hymntime.com/tch, the `tch-nwc*.7z` archives
  on its Downloads page) and the svrbc psalter's tune library
  (gitlab.com/svrbc/psalter.svrbc.org, `tunes/`), via
  `node "../Sheet Music/import_scores.mjs" --nwc <unpacked archives> --svrbc <checkout> --index tch-idx.txt`,
  which converts them (`nwc.mjs`; moved into the MIDI's key where the Cyber
  Hymnal's MIDI is a key away from its score) and keeps one only when every part
  of our MIDI follows it note for note. Each starts with a `% Source:` line.
  Tunes none of those sources has, or whose score the build rejects, are written out from our own MIDI file by
  `python "../Sheet Music/transcribe_midi.py" <hymn ids>` (after the svrbc
  psalter's `tools/midi_to_abc.py`), slurring the melody only where it's plain
  which notes share a syllable; otherwise the score shows the notes alone.
  Where that leaves a hymn's verses without words (a syllable sung over two
  notes counted as two), `node "../Sheet Music/slurs_from_cyber_hymnal.mjs"`
  slurs the melody as the Cyber Hymnal's own score of the hymn or tune does,
  keeping the change only when more verses fit; the rest are slurred by hand
  from the Cyber Hymnal's PDF.
  To add a score from elsewhere, drop it in with the matching name.
- **Words under the notes** for every verse, not only those the score sets:
  `scripts/underlay.mjs` sets the hymn's own words under the notes, following a
  verse the score already sets where there is one (Open Hymnal sets five), or
  else one syllable per note that no slur or tie carries on. Words split as the
  scores split them elsewhere, then as `../Sheet Music/syllables.tsv` has them
  (`python "../Sheet Music/build_syllables.py" cmudict.dict` rebuilds it from the
  CMU Pronouncing Dictionary after verses change). Each line of a verse must come
  out to exactly the tune's number of notes for that line, or the verse is left
  without words; the build lists those. Where a score sets other words than the
  hymn's (another translation, an older wording), those verses are set again with
  the hymn's words in the score's rhythm for that verse, so the words under the
  notes always match the lyrics shown, or are left out. A refrain the score
  prints once, under verse 1, is set under every verse from that verse's own
  words, so the hymn's lyrics need each refrain written out in every verse
  (never "[Refrain]" or the refrain as a verse of its own).
- **`scripts/build-scores.mjs`** (run by prepare-content) works out, ahead of
  time, when every notehead sounds in *our* MIDI file: each part's MIDI notes are
  matched by pitch against the score line it follows, which handles intros,
  every verse, repeats, ties, and parts written as chords. A score whose notes
  don't line up with the MIDI is **left out**, with the reason printed during
  the build, rather than lighting the wrong notes. So are scores with organ or
  accompaniment staves. The results go to `public/scores/` (`.abc` + `.json` note map).
  A verse starts each time the tune's first note comes round again. A short last
  time through (an Amen, a closing chord, a refrain sung once more) isn't counted
  as a verse, a first verse that opens off the score's first note is found from the
  music's start, and one time through too many is an introduction. To check every
  hymn's verse timing against its words, compare each `public/scores/*.json`
  `verses` list with the hymn's verse count.
- **Introductions** are the standard Open Hymnal one: the melody alone playing the
  tune's last line, then verse 1. A MIDI file that plays the whole tune first (all
  parts) should be cut down to that; the 21 that did were, on 2026-11-23.
  "The last line" is the whole last line of verse 1's words (an Amen after it
  left out; a one-verse piece's intro runs on through its Amen). On 2026-12-07,
  324 MIDI files that had no intro (281) or played only part of that line (43)
  were given one by `node scripts/fix-intros.mjs --fix` (after
  `npm run prepare-content`; run it again after). Without `--fix` it lists what
  each tune's intro is, so run it for new hymns too. (Come, Thou Almighty King's
  score had opened on the tune's last note and its MIDI on a harmonized first
  line; both were put right by hand, then it got the standard intro.) A melody
  that opens alone is matched to the score's last line, so a refrain that repeats
  the verse's notes (Where He Leads Me) still lines up.
- A score belongs to the tune, so hymns sharing a tune share it. The words under
  its notes are shown only when they are that hymn's own verse 1 (a psalm sung to
  a hymn's tune shows the notes alone), and the verse being sung is followed only
  when the MIDI plays that hymn's verses: once through the tune per verse, or per
  two verses where the score sets two stanzas each time through (Dies Irae;
  `versesPerPass` in hymns.json). A MIDI file that plays the tune more or fewer
  times than the hymn has verses should be fixed to match (2026-11-23: ten were,
  by repeating a middle verse or dropping extra ones, keeping the last).
- **`src/score.js`** draws the score with [abcjs](https://abcjs.net) (MIT)
  and lights the notes. It loads only on a hymn's page. Two views, switched in
  the Music card's header and remembered per device:
  - **Scroll** (the default): the whole tune on one long line, at a size readable
    on a phone, sliding past so the note being sung stays just short of the middle (passing it
    halfway through each note), with the notes just sung still in sight on its
    left and the next ones on its right. The line holds the tune twice, end to
    end (this verse, then the next with its words), so the end of a verse runs
    straight on into the next one. It's redrawn a verse along once the old verse
    has slid out of sight, so the swap doesn't show. Only the current verse's words are under
    it, swapped in as each verse starts, and the clef and key are pinned at the left edge.
  - **Page**: the score as a hymnal prints it, reflowed to the screen.
- Scores are cached like MIDI files: on first view, kept across app updates
  unless they change, and saved with their hymn by the download arrow.

## Shown inside another app (embed mode)

`?embed` before the hash (`.../lets-sing/?embed&theme=dark#/hymn/12`) shows just the
hymn's page, for another app to put in a frame: Family Worship does, for each hymn on
a family's plan. The hymn's page is all there (tune, version and verse pickers,
favorite and list buttons); there's no top bar or support ask, Google Analytics
isn't loaded (`index.html`), and `theme=light|dark|system` follows the host app's
theme without saving it. Any other route shows an empty page; the host keeps one
hidden to ask which hymns are saved on the device and to save more, through
`postMessage`. The messages are listed in the embed section of `src/main.js`.

## Publishing

The live site is **https://taylordrummond.org/lets-sing/** (the GitHub Pages
address https://sots1689.github.io/lets-sing/ also works). Every push to
`main` that changes `web/`, `hymns_data.json`, `midi/` or `Sheet Music/abc/`
rebuilds and republishes it automatically (`.github/workflows/pages.yml`;
progress shows in the repo's **Actions** tab, usually done in about a minute).
Installed copies pick up the new version the next time they're opened online.

The same push also publishes a church copy at
**https://sing.gracecommunityallentown.org**: the workflow's `church` job builds
it with `npm run build:church` (no support heart, the Home button goes to gracecommunityallentown.org,
and the church's own fixed lists from `src/church-lists.json`, such as "GCC Hymns", come first
under My lists; `npm run dev:church` to try it). In that file each hymn is its id in
`hymns_data.json`, which picks the tune; the title and tune beside it are only for reading
it)
and pushes it to the `gh-pages` branch of
[SotS1689/lets-sing-church](https://github.com/SotS1689/lets-sing-church), using
the `CHURCH_DEPLOY_KEY` secret (the private half of a write deploy key on that
repo). The domain's DNS has a CNAME record `sing` pointing to `sots1689.github.io`.
Google sign-in there needs the domain listed under Firebase Authentication >
Settings > Authorized domains.

## Testing on a phone

Audio worklets and offline support only work over **HTTPS** (or on
`localhost`), so opening the dev server from a phone by its local IP address
won't play sound. Test on a phone with the live site above.
