// Copies the hymn content into the web app:
//   ../Sheet Music/abc/<file>.abc             -> public/scores/ (see build-scores.mjs)
//   ../hymns_data.json (root working master)  -> public/hymns.json (slimmed)
//   ../midi/<file>.mid                        -> public/midi/<file>.mid (loudness evened, see level-midi.mjs)
// Runs automatically before `npm run dev` and `npm run build`, so the root
// hymns_data.json stays the one master copy.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildScores, plainWords } from "./build-scores.mjs";
import { levelMidi } from "./level-midi.mjs";

const MASTER = "../hymns_data.json";
const MIDI_SRC = "../midi";
const OUT = "public";

const hymns = JSON.parse(readFileSync(MASTER, "utf8"));

// The file name is the midi_url's last path segment
const midiFile = (h) => decodeURIComponent((h.midi_url || "").split("/").pop() || "");
const MIDI_FILES = new Set(readdirSync(MIDI_SRC));
const MIDI_FILES_LOWER = new Map([...MIDI_FILES].map((f) => [f.toLowerCase(), f]));

rmSync(`${OUT}/midi`, { recursive: true, force: true });
mkdirSync(`${OUT}/midi`, { recursive: true });

// Sheet music, for the hymns that have a score (see build-scores.mjs)
const versesOf = {};
for (const h of hymns) (versesOf[midiFile(h)] ??= []).push(h.verses || []);
const scores = buildScores(versesOf, MIDI_SRC);

// A score is the tune's: hymns sharing a tune share its MIDI file and score.
// The words set under its notes are shown only when they are this hymn's own,
// and the verse being sung is followed only when the MIDI plays this hymn's verses.
function scoreFields(h, score) {
    if (!score) return { score: null };
    const twoPerPass = score.verses > 1 && score.verses * 2 === (h.verses || []).length;
    return {
        score: score.abc,
        scoreVersion: score.version,
        scoreWords: sameWords(score.words, plainWords((h.verses || [])[0] || "")),
        scoreVerses: score.verses === (h.verses || []).length || twoPerPass,
        // A tune that carries two stanzas each time through (Dies Irae: 18 stanzas,
        // sung through the tune 9 times), as its score sets them
        ...(twoPerPass ? { versesPerPass: 2 } : {}),
    };
}

// The opening of verse 1, compared letter by letter: syllable breaks ("si- lent")
// and old spellings ("bless'd") differ by a letter or two, another hymn's words
// or another translation by most of them.
const WORDS_COMPARED = 40; // letters
function sameWords(scoreWords, hymnWords) {
    const a = scoreWords.join("").slice(0, WORDS_COMPARED), b = hymnWords.join("").slice(0, WORDS_COMPARED);
    // Too short to compare loosely ("Amen, amen."): the same letters exactly, or not the same words
    if (a.length < WORDS_COMPARED / 2 || b.length < WORDS_COMPARED / 2) return a.length > 0 && a === b;
    // Edit distance between the two openings
    let row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++) {
            next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        row = next;
    }
    return row[b.length] <= WORDS_COMPARED * 0.15;
}

const missing = [];
const slim = [];
for (const h of hymns) {
    const file = midiFile(h);
    // Exact match only: Windows finds a file whose name differs in capitals,
    // but the Linux build that publishes the site doesn't.
    const hasMidi = file.endsWith(".mid") && MIDI_FILES.has(file);
    if (!hasMidi && MIDI_FILES_LOWER.has(file.toLowerCase())) {
        console.warn(`  ${h.id} ${h.title}: midi_url says ${file} but the file is ${MIDI_FILES_LOWER.get(file.toLowerCase())} (capitals differ)`);
    }
    let midiVersion = null;
    if (hasMidi) {
        const leveled = levelMidi(readFileSync(`${MIDI_SRC}/${file}`));
        writeFileSync(`${OUT}/midi/${file}`, leveled);
        // Changes only when the served file's content changes; the app requests
        // midi/<file>?v=<version>, so offline copies of unchanged hymns
        // survive app updates and changed ones are fetched fresh.
        midiVersion = createHash("sha1").update(leveled).digest("hex").slice(0, 10);
    } else missing.push(`${h.id} ${h.title} (${file || "no midi_url"})`);
    slim.push({
        id: h.id,
        title: h.title,
        tune: h.tune || "",
        // HymnJsonLoader.kt falls back to composer_arranger when Composer is blank
        composer: h.Composer || h.composer_arranger || "",
        verses: h.verses || [],
        credits: h.credits || "",
        midi: hasMidi ? file : null,
        midiVersion,
        ...scoreFields(h, hasMidi && scores[file]),
        // The psalm it sings (psalm_number: the psalm settings, and the two hymns
        // that are true paraphrases, Psalms 100 and 146). For Settings > Psalms only
        ...(h.psalm_number ? { psalm: h.psalm_number } : {}),
        // Where this copy's music comes from ("music_source"), for a tune with versions
        ...(h.music_source ? { source: h.music_source } : {}),
    });
}
// A hymn sung to more than one tune is in the master once per tune, under the same
// title. Each copy gets `tunes`: every copy's id, oldest first, so the app can show
// the hymn once with a choice of tune (src/main.js, "Tunes").
const titleKey = (title) => title.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const byTitle = new Map();
const versionOf = new Map(hymns.filter((h) => h.version).map((h) => [h.id, +h.version]));
for (const h of slim) {
    const k = titleKey(h.title);
    byTitle.set(k, [...(byTitle.get(k) ?? []), h]);
}
for (const same of byTitle.values()) {
    if (same.length < 2) continue;
    const tunes = same.map((h) => h.id).sort((a, b) => a - b);
    same.forEach((h) => (h.tunes = tunes));
    // One tune as printed in more than one hymnal (the same title and tune name;
    // "version" in the master, 1 when missing): `versions` holds their ids, v. 1
    // first, so the app can offer "v. 1", "v. 2" for that tune (src/main.js, "Tunes")
    const byTune = new Map();
    for (const h of same) byTune.set(titleKey(h.tune), [...(byTune.get(titleKey(h.tune)) ?? []), h]);
    for (const vs of byTune.values()) {
        if (vs.length < 2) continue;
        const n = (h) => versionOf.get(h.id) ?? 1;
        const versions = vs.sort((a, b) => n(a) - n(b) || a.id - b.id).map((h) => h.id);
        vs.forEach((h) => (h.versions = versions));
    }
}
// Leading punctuation (the apostrophe in "'Tis So Sweet") is skipped, as
// HymnJsonLoader.kt's sortKey does, so those hymns file under T, not first.
const sortKey = (title) => title.trim().replace(/^[^\p{L}\p{N}]+/u, "");
slim.sort((a, b) => sortKey(a.title).localeCompare(sortKey(b.title), "en", { sensitivity: "base" }));
writeFileSync(`${OUT}/hymns.json`, JSON.stringify(slim));

console.log(`prepare-content: ${slim.length} hymns (${[...byTitle.values()].filter((s) => s.length > 1).length} with more than one tune, ${slim.filter((h) => h.versions?.[0] === h.id).length} with versions), ${readdirSync(`${OUT}/midi`).length} MIDI files, ${Object.keys(scores).length} with sheet music`);
if (missing.length) console.warn(`  ${missing.length} without a MIDI file:\n  ` + missing.join("\n  "));
