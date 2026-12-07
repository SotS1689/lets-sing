// Words for another version of a tune (Missing Hymns/add_version.py): each verse
// set under the new version's melody the way the app's first version sets it.
// The two melodies are lined up note by note; a note both have takes the same
// syllable (or carries the one before on, as there), a note only the new
// version has carries the syllable before it on, and a syllable whose note the
// new version leaves out goes to the next note that has none. So a verse that
// splits a word differently from the others (a note split for one stanza) keeps
// its own setting. A verse whose syllables don't all find a note is left for the
// build to set from the syllable table (web/scripts/underlay.mjs).
//
//   node "Sheet Music/transfer_words.mjs" <new version's id> [<v. 1's id>]
//
// Writes the rows of words (w: lines) into the new version's score.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ABC = join(ROOT, "Sheet Music/abc");
const U = await import(pathToFileURL(join(ROOT, "web/scripts/underlay.mjs")));
const { screenAbc } = await import(pathToFileURL(join(ROOT, "web/scripts/build-scores.mjs")));
const ABCJS = createRequire(join(ROOT, "web/package.json"))("abcjs");

const hymns = JSON.parse(readFileSync(join(ROOT, "hymns_data.json"), "utf8"));
const byId = new Map(hymns.map((h) => [h.id, h]));
const stem = (h) => decodeURIComponent((h.midi_url || "").split("/").pop()).replace(/\.mid$/, "");
const tuneKey = (h) => `${h.title}|${h.tune}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

const [newId, oldArg] = process.argv.slice(2).map(Number);
const h2 = byId.get(newId);
const h1 = oldArg ? byId.get(oldArg) : hymns.find((h) => h.id !== newId && !(h.version > 1) && tuneKey(h) === tuneKey(h2));
if (!h2 || !h1) {
    console.log(`${newId}: no such hymn, or no first version of it`);
    process.exit(1);
}

/** Each voice's sung notes: start (offset in the ABC) and pitch (a step of the scale; the top note of a chord). */
function pitchesOf(abc) {
    const [tune] = ABCJS.parseOnly(abc);
    const out = {};
    for (const line of tune.lines)
        (line.staff || []).forEach((staff, s) =>
            (staff?.voices || []).forEach((els, v) => {
                const list = (out[`${s}.${v}`] ??= []);
                for (const el of els)
                    if (el.el_type === "note" && !el.rest && el.pitches?.length)
                        list.push({ start: el.startChar, end: el.endChar, pitch: Math.max(...el.pitches.map((p) => p.pitch)), tied: el.pitches.some((p) => p.endTie) });
            })
        );
    return out;
}
const melodyOf = (voices) => {
    const most = Object.entries(voices).sort(([, a], [, b]) => U.rowsOf(b) - U.rowsOf(a))[0];
    return most && U.rowsOf(most[1]) ? most[0] : "0.0";
};

// v. 1 as the app shows it: its score with every verse it can set
const abcs = readdirSync(ABC).filter((f) => f.endsWith(".abc")).map((f) => readFileSync(join(ABC, f), "utf8"));
const dict = U.syllableDictionary(abcs, join(ROOT, "Sheet Music/syllables.tsv"));
const abc1 = U.fillVerses(screenAbc(readFileSync(join(ABC, `${stem(h1)}.abc`), "utf8")), h1.verses, dict).abc;
const v1 = U.lyricNotes(abc1);
const m1 = melodyOf(v1);
const notes1 = v1[m1];
const p1 = pitchesOf(abc1)[m1];
const rows = Math.min(U.rowsOf(notes1), h2.verses.length);

const path2 = join(ABC, `${stem(h2)}.abc`);
const raw2 = readFileSync(path2, "utf8");
const abc2orig = raw2.replace(/\r\n/g, "\n").split("\n").filter((l) => !/^w\s*:/.test(l)).join("\n");
// The melody without the transcription's slurs (they're set again below, from the words)
const abc2 = abc2orig.split("\n").map((l) => (l.startsWith("[V:S]") ? l.replace(/[()]/g, "") : l)).join("\n");
const notes2 = U.lyricNotes(abc2)["0.0"];
const p2 = pitchesOf(abc2)["0.0"];

// Line the melodies up (the best of every key shift): +2 the same step, -1 another step or a gap
function align(a, b) {
    const n = a.length, m = b.length;
    const S = Array.from({ length: n + 1 }, (_, i) => new Float64Array(m + 1).fill(0).map((_, j) => -(i + j)));
    for (let i = 1; i <= n; i++)
        for (let j = 1; j <= m; j++)
            S[i][j] = Math.max(S[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 2 : -1), S[i - 1][j] - 1, S[i][j - 1] - 1);
    const pairs = [];
    let i = n, j = m;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && S[i][j] === S[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 2 : -1)) pairs.push([--i, --j]);
        else if (i > 0 && S[i][j] === S[i - 1][j] - 1) pairs.push([--i, null]);
        else pairs.push([null, --j]);
    }
    return { score: S[n][m], pairs: pairs.reverse() };
}
// (A note tied on from the one before is the same note held: it takes no syllable
// and isn't lined up)
// (v. 1's score may still give such a note a syllable in some verse: then it's lined up)
const own1 = p1.map((n, i) => i).filter((i) => !p1[i].tied || notes1[i].lyric.some((l) => l?.syllable));
const own2 = p2.map((n, j) => j).filter((j) => !p2[j].tied);
let best = null;
for (let d = -7; d <= 7; d++) {
    const r = align(own1.map((i) => p1[i].pitch + d), own2.map((j) => p2[j].pitch));
    if (!best || r.score > best.score) best = r;
}
best.pairs = best.pairs.map(([i, j]) => [i === null ? null : own1[i], j === null ? null : own2[j]]);
const same = best.pairs.filter(([i, j]) => i !== null && j !== null).length;

const newRows = [];
const kept = [], dropped = [];
/** `sung` with syllable `l` put in after note `after`, the syllables after it each a note on, up to a free note. */
function forward(sung, after, l, most = 8) {
    const out = [...sung];
    let carry = l, moved = 0;
    for (let j = after + 1; j < out.length && moved < most; j++) {
        if (p2[j].tied) continue;
        [out[j], carry] = [carry, out[j]];
        moved++;
        if (!carry) return out;
    }
    return null;
}
/** The same, the syllables up to note `after` each a note back to a free note before them. */
function backward(sung, after, l) {
    const out = [...sung];
    const own = [];
    for (let j = after; j >= 0 && own.length < 9; j--) if (!p2[j].tied) own.push(j);
    const f = own.findIndex((j, n) => n > 0 && !out[j]);
    if (f < 0) return null;
    // own[f] is free: each of own[f-1] .. own[0] moves to the note before it
    for (let n = f; n > 0; n--) out[own[n]] = out[own[n - 1]];
    out[own[0]] = l;
    return out;
}

for (let r = 0; r < rows; r++) {
    const want = notes1.filter((n) => n.lyric[r]?.syllable).length;
    // Each note both melodies have takes v. 1's syllable; syllables whose notes
    // the new version leaves out wait for the free notes (not tied on) between
    // the syllables on either side of them
    const sung = Array(notes2.length).fill(null);
    const waiting = []; // [syllables, the note sung before them]
    let last = -1;
    for (const [i, j] of best.pairs) {
        const l = i !== null ? notes1[i].lyric[r] : null;
        if (j === null) {
            if (!l?.syllable) continue;
            if (waiting.at(-1)?.[1] === last) waiting.at(-1)[0].push(l);
            else waiting.push([[l], last]);
        } else if (l?.syllable) {
            sung[j] = l;
            last = j;
        }
    }
    let fits = true;
    for (const [syls, after] of waiting) {
        let next = sung.findIndex((s, j) => j > after && s);
        if (next < 0) next = notes2.length;
        const free = [];
        for (let j = after + 1; j < next; j++) if (!p2[j].tied) free.push(j);
        if (free.length >= syls.length) {
            syls.forEach((l, k) => (sung[free[k]] = l));
            continue;
        }
        // No room there: each syllable left over takes a note by moving its
        // neighbours a note along, toward the nearest note (at most 8 notes away)
        // that v. 1 holds a syllable on through (a slur), after it or else before it
        free.forEach((j, k) => (sung[j] = syls[k]));
        let at = free.length ? free.at(-1) : after;
        for (const l of syls.slice(free.length)) {
            // (Before the first note: a stray note in v. 1's score, so they all move up)
            const fwd = forward(sung, at, l, at < 0 ? notes2.length : 8);
            const done = fwd ?? backward(sung, at, l);
            if (!done) {
                fits = false;
                break;
            }
            sung.splice(0, sung.length, ...done);
            at = done.indexOf(l);
        }
    }
    const count = sung.filter(Boolean).length;
    let first = true;
    const tokens = sung.map((l) => {
        if (!l) return "_";
        const t = U.escapeWord(l.syllable).replace(/^(\d+)\.\s*/, "$1.~");
        const out = (first && !/^\d+\./.test(l.syllable) ? `${r + 1}.~` : "") + t + (l.divider === "-" ? "-" : "");
        first = false;
        return out;
    });
    if (process.env.DEBUG) console.log(r + 1, "count", count, "want", want, tokens.join(" "));
    if (fits && count === want) {
        newRows.push({ tokens, count });
        kept.push(r + 1);
    } else {
        newRows.push(null);
        dropped.push(r + 1);
    }
}
// Rows after the last that fits would only be blank
while (newRows.length && !newRows.at(-1)) newRows.pop();
// The melody's slurs as the words have them: over a syllable's notes where every
// verse set holds it on (the transcription's own slurs only guessed at that)
const set = newRows.filter(Boolean);
let abc3 = abc2orig;
if (set.length) {
    const held = (j) => !p2[j].tied && set.every((row) => row.tokens[j] === "_");
    const groups = [];
    for (let j = 0; j < p2.length; j++) {
        if (!held(j)) continue;
        let a = j - 1;
        while (a >= 0 && p2[a].tied) a--;
        if (a < 0) continue;
        if (groups.at(-1)?.[1] === a || (groups.at(-1) && groups.at(-1)[1] >= a)) groups.at(-1)[1] = j;
        else groups.push([a, j]);
    }
    // Write them into the melody's line
    const lines = abc2.split("\n");
    const li = lines.findIndex((l) => l.startsWith("[V:S]"));
    const lineStart = lines.slice(0, li).reduce((n, l) => n + l.length + 1, 0);
    let line = lines[li];
    const edits = [];
    // (abcjs counts the space around a note as its own: the marks go on the note itself)
    for (const [a, b] of groups) {
        let from = p2[a].start - lineStart, to = p2[b].end - lineStart;
        while (/\s/.test(line[from] ?? "")) from++;
        while (to > 0 && /\s/.test(line[to - 1])) to--;
        edits.push([from, "("], [to, ")"]);
    }
    const chars = [...line].map((c, k) => ({ c, k }));
    let outLine = "";
    for (const { c, k } of chars) {
        for (const [at, t] of edits) if (at === k && t === ")") outLine += t;
        for (const [at, t] of edits) if (at === k && t === "(") outLine += t;
        outLine += c;
    }
    for (const [at, t] of edits) if (at >= line.length) outLine += t;
    lines[li] = outLine;
    abc3 = lines.join("\n");
}
const notes3 = U.lyricNotes(abc3)["0.0"];
if (notes3.length !== notes2.length) {
    console.log(`${newId}: rewriting the slurs lost a note; score left as it was`);
    process.exit(1);
}
const out = U.writeRows(abc3, notes3, newRows.map((row) => row ?? null));
// Read back: each verse's syllables on the notes meant for them
const check = U.lyricNotes(out)["0.0"];
const bad = newRows.map((row, r) => row && check.filter((n) => n.lyric[r]?.syllable).length !== row.count ? r + 1 : 0).filter(Boolean);
if (bad.length) {
    console.log(`${newId}: words written don't read back for verse(s) ${bad.join(", ")}; score left without words`);
    process.exit(1);
}
writeFileSync(path2, raw2.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out);
console.log(`${newId}: words from ${h1.id} (melodies ${same} of ${p2.length} notes lined up): verses set ${kept.join(", ") || "none"}` +
    (dropped.length ? `; left for the syllable table: ${dropped.join(", ")}` : ""));
