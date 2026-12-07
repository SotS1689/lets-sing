// Sheet music that follows the playback: the web counterpart of the #doreancon
// hymnal's HymnNotation.tsx (gitlab.com/svrbc/doreancon.org, used with its
// developer's permission). abcjs draws the score; scripts/build-scores.mjs has
// already worked out when every notehead sounds in the hymn's MIDI file, so
// all this does is light the notes whose time has come, each part in its own
// colour, and only for the parts that are switched on.
//
// Two views:
// - "page": the score as a hymnal prints it, a line of music for each line of
//   the words (two short ones sharing a line), sized to the screen.
// - "scroll": the whole tune on one long line at a readable size, sliding past
//   so the note being sung stays near the left edge with what comes next in
//   view, and the words of just the verse being sung under it.
import abcjs from "abcjs";
import { centerDashes } from "./dashes.js";
import { applyShapes } from "./shapes.js";

/** Where the note being sung sits in the scrolling view: this share of the way
 *  across the space right of the pinned clefs. Just short of the middle, so the
 *  notes just sung stay in sight on the left instead of vanishing mid-breath. */
const SCROLL_ANCHOR = 0.4;

/** Learn mode: within this many cents of the note is on pitch; within the
 *  second, close; further off, off. */
const LEARN_GOOD = 40, LEARN_CLOSE = 90;
/** Learn mode: moving between notes isn't graded. The start of each note is let
 *  off until the voice first finds it (for up to ONSET_GRACE seconds, or half a
 *  short note, and longer while the voice is still on the note before), so a
 *  consonant ("Do", "Re", "Mi") or the slide into the note isn't counted wrong;
 *  so is the end of a note once the voice has moved on to the next one. */
const ONSET_GRACE = 0.3, ONSET_SHARE = 0.5, LATE_GRACE = 0.45, EARLY_GRACE = 0.2;
/** How far `sung` is from `pitch` in semitones, in whichever octave is nearest. */
const offBy = (sung, pitch) => {
    const d = sung - pitch;
    return d - 12 * Math.round(d / 12);
};
/** "learn-good", "learn-close" or "learn-off" for a voice `cents` from its note. */
export const learnGrade = (cents) =>
    Math.abs(cents) <= LEARN_GOOD ? "learn-good" : Math.abs(cents) <= LEARN_CLOSE ? "learn-close" : "learn-off";

/**
 * Draws a hymn's score into `host` and returns its controller; rejects when the
 * score can't be loaded (the player works the same without it).
 * A score belongs to the tune, so for a hymn sharing it: `words` false leaves
 * out the words under the notes (they're another hymn's), and `verses` false
 * means the MIDI doesn't play this hymn's verses one per time through, so no
 * line of those words is lit as the verse being sung. `shapes` "4" or "7" draws
 * shape notes (src/shapes.js); "off" the usual round ones. `passes`, when
 * given, lists the times through the tune (1-based) the MIDI was cut down to
 * (src/verses.js): the score then follows that shorter MIDI, each time through
 * with its own verse's words, and verseAt() still answers with the original number.
 */
export async function loadScore(host, url, { words = true, verses = true, view = "page", shapes = "off", verse1 = "", passes = null } = {}) {
    // `url` may instead be { abc, map } already in hand (a Learn exercise the app wrote)
    let [abc, map] = typeof url === "object" ? [url.abc, url.map] : await Promise.all([
        fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status)))),
        fetch(url.replace(/\.abc(\?|$)/, ".json$1")).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))),
    ]);
    const passCount = map.verses.length;
    // The k-th time through in what's played is the original's passOf(k) (0: the introduction)
    const passOf = (k) => (k > 0 && passes ? passes[k - 1] ?? k : k);
    if (passes) map = cutMap(map, passes);
    // Where the lines of words end, read before another hymn's words are taken out
    const phrases = phraseEnds(abc, words ? verse1 : "");
    if (!words) abc = abc.split("\n").filter((line) => !/^w\s*:/.test(line)).join("\n");

    const followVerses = words && verses;
    // In the scrolling view `verse` is the time through the tune drawn first
    // (0 = the introduction); `passes` how many times through the line holds
    const state = { view, shapes, verse: 1, passes: 1, heads: {}, timeline: null, strip: null, passWidth: 0 };
    const lastVerse = map.verses.length;
    // Words under time through the tune k: that verse's, none for the introduction
    // (or for another hymn's words), verse 1's when the MIDI's verses aren't this hymn's
    const wordsFor = (k) => (k === 0 || !words ? 0 : followVerses ? passOf(k) : 1);
    let drawnWidth = 0;
    const draw = () => {
        drawnWidth = host.clientWidth;
        painter.clear();
        if (state.view === "scroll") {
            // This time through the tune and then the next, end to end, so the line
            // runs on into what's coming instead of jumping back to its start. One row
            // of words per time through. No tempo mark: the Tempo control sets the pace
            const passes = state.verse < lastVerse ? [state.verse, state.verse + 1] : [state.verse];
            const shown = stripAbc(abc, passes.map(wordsFor)).replace(/\[Q:[^\]]*\]/g, "").replace(/^Q:.*(\r?\n|$)/gm, ""); // the whole line: a blank line would end the tune
            const previousWidth = state.passWidth;
            Object.assign(state, drawStrip(host, shown, state.shapes), { passes: passes.length });
            // A single time through (the last verse) can't measure itself, but the
            // line drawn before it had the same notes
            state.passWidth = passWidth(state) || previousWidth;
        } else {
            Object.assign(state, { heads: drawPage(host, pageAbc, state.shapes, phrases), passes: 1, timeline: null, strip: null, pinWidth: 0 });
        }
    };
    // The page shows only the verses sung: their rows of words, in order
    const pageAbc = passes && followVerses ? someVerses(abc, passes) : abc;
    const painter = makePainter(state, map, followVerses, host);
    draw();
    // Reflowed whenever the space changes enough to matter (a phone turned on its side);
    // the scrolling line only needs its anchor, which is read from the width each frame
    new ResizeObserver(() => {
        if (host.isConnected && state.view === "page" && Math.abs(host.clientWidth - drawnWidth) > 40) draw();
    }).observe(host);

    return {
        verseAt: (now) => passOf(painter.verseAt(now)),
        verseCount: passCount,
        /** When each time through the tune played starts (seconds into the MIDI). */
        verseStarts: map.verses,
        /** Part `ch`'s notes as [notehead, start, length, pitch]; [] when the hymn hasn't that part. */
        partNotes: (ch) => map.parts.find((p) => p.ch === ch)?.notes ?? [],
        paint(now, on, follow = false) {
            if (state.view === "scroll") {
                const verse = painter.verseAt(now);
                const shown = verse === state.verse || (verse === state.verse + 1 && state.passes > 1);
                // Singing on into the second copy, the line is redrawn to start from
                // it (with the verse after it behind) only once the verse before has
                // slid out of sight, so the swap doesn't show. A jump elsewhere (a
                // seek) redraws at once. The last verse needs nothing after it.
                const movingOn = verse === state.verse + 1 && verse < lastVerse && painter.pastPreviousVerse(now);
                if (!shown || movingOn) {
                    state.verse = verse;
                    draw();
                }
            }
            painter.paint(now, on, follow);
        },
        /** Learn mode (scrolling view only): marks part `ch`'s note at `now` by how
         *  close `sung` (a MIDI pitch with fraction, null for silence) is to it, the
         *  playback being `shift` semitones from the written key, and draws the voice
         *  as a line over the staff. Returns how far off it is in cents (any octave),
         *  or null when there's nothing to compare. */
        trace: (now, ch, sung, shift) => painter.trace(now, ch, sung, shift),
        /** True when the last trace() fell in a note's let-off start (see ONSET_GRACE):
         *  its cents are shown on the line but neither graded nor counted. */
        get settling() { return painter.settling; },
        clearTrace: () => painter.clearTrace(),
        grade: learnGrade,
        clear() {
            painter.clear();
            painter.clearTrace();
            if (state.view === "scroll" && state.verse !== 1) {
                state.verse = 1;
                draw();
            }
        },
        /** "page" or "scroll". */
        setView(next) {
            if (next === state.view) return;
            state.view = next;
            state.verse = 1;
            draw();
        },
        /** "off", "4" or "7" (see src/shapes.js). */
        setShapes(next) {
            if (next === state.shapes) return;
            state.shapes = next;
            painter.clear();
            draw();
        },
    };
}

/** Numbered exactly as scoreVoices() in scripts/build-scores.mjs numbers them. */
const isNotehead = (el) => el.el_type === "note" && !el.rest && el.pitches?.length > 0;

/** Each voice's noteheads ("<staff>.<voice>" -> list of each note's SVG elements). */
function noteheads(tune) {
    const heads = {};
    for (const line of tune.lines) {
        (line.staff || []).forEach((staff, s) =>
            (staff?.voices || []).forEach((elements, v) => {
                const list = (heads[`${s}.${v}`] ??= []);
                for (const el of elements) if (isNotehead(el)) list.push(el.abselem?.elemset ?? []);
            })
        );
    }
    return heads;
}

/** Letters only, lower case, accents dropped: for matching the score's syllables
 *  against the hymn's words whatever the spelling marks. */
const letters = (text) => text.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");

/** The tune as one line (abcjs parsed, before any layout): its music voices, and
 *  null when the score has more than one section (a line break can't be placed). */
function oneLine(abc) {
    const [tune] = abcjs.parseOnly(abc);
    const lines = tune?.deline({ lineBreaks: false }).filter((line) => line.staff) ?? [];
    return lines.length === 1 ? lines[0].staff.flatMap((staff) => staff.voices) : null;
}

/**
 * The measures (counted from 0, as abcjs's lineBreaks counts them) in which a
 * line of the words ends, the last measure left out: where a hymnal ends its
 * lines of music. Found by following `verse1` (the hymn's first verse, a line of
 * text per line) through the syllables under the notes; past where that runs
 * out or stops matching (a refrain it hasn't, other words), where most verses
 * have a stop or comma. [] when the score has no words to go by.
 */
function phraseEnds(abc, verse1) {
    const voices = oneLine(abc);
    const voice = voices?.find((v) => v.some((el) => el.lyric));
    if (!voice) return [];
    // Each note and rest: its measure, and its syllables (one per verse)
    const all = [];
    let measure = 0;
    for (const el of voice) {
        if (el.el_type === "bar") measure++;
        else if (el.el_type === "note") all.push({ measure, lyric: el.lyric?.some((l) => letters(l.syllable ?? "")) ? el.lyric : null });
    }
    const notes = all.filter((note) => note.lyric);
    const ends = new Set();
    // A line of words runs on through the notes held after its last word (and any
    // rest), up to the next word: a hymnal ends the line at the bar after them
    const end = (note) => {
        let i = all.indexOf(note);
        while (all[i + 1] && !all[i + 1].lyric) i++;
        ends.add(all[i].measure);
    };
    // Verse 1's own lines, matched letter by letter
    const lineLengths = verse1
        .replace(/^\s*\d+\.\s*/, "")
        .split("\n")
        .map(letters)
        .filter(Boolean);
    const target = lineLengths.join("");
    let sung = "", line = 0, upTo = lineLengths[0]?.length ?? 0, matched = 0;
    for (const [i, note] of notes.entries()) {
        if (line >= lineLengths.length) break;
        sung += letters(note.lyric[0]?.syllable ?? "");
        if (!target.startsWith(sung)) break;
        matched = i + 1;
        if (sung.length >= upTo && note.lyric[0]?.divider !== "-") {
            end(note);
            upTo += lineLengths[++line]?.length ?? 0;
        }
    }
    // The rest: a stop, comma, colon or the like after the word in most verses
    for (const note of notes.slice(matched)) {
        const sungHere = note.lyric.filter((l) => letters(l.syllable ?? ""));
        const stops = sungHere.filter((l) => l.divider !== "-" && /[,;:.!?]\W*$/.test(l.syllable));
        if (sungHere.length && stops.length / sungHere.length > 0.6) end(note);
    }
    ends.delete(measure);
    ends.delete(measure - 1); // a closing bar line ends the last measure too
    return [...ends].sort((a, b) => a - b);
}

/** A line of music too wide for the screen is drawn smaller to fit, down to this
 *  size; one that would need to be smaller still is split in two at a bar line
 *  instead. */
const LEAST_SCALE = 0.65;
/** Narrower than this (a phone), a hymnal's lines can't be kept at a size that
 *  can be read: the music is reflowed to the width instead. */
const HYMNAL_WIDTH = 600;
/** Two short lines of words share a line of music when it fits drawn this much
 *  smaller (a hymnal sets its music a little tighter than a line to itself). */
const JOIN_SCALE = 0.85;
/** Room given each line beyond its tightest, so its notes aren't crowded. */
const ROOM = 1.05;

/**
 * The measures each line of music ends on, a hymnal's way: lines end where a line
 * of the words does, two (or more) short lines of words share a line of music
 * when they fit the screen together, and a line of words too long for the screen is
 * split in two at a bar line. Returns the last measure of every
 * line but the last, and how wide the widest line is drawn. null when there's
 * nothing to go by.
 */
function hymnalLines(host, abc, phrases, width) {
    const voices = oneLine(abc);
    if (!voices || !phrases.length) return null;
    const count = voices[0].filter((el) => el.el_type === "bar").length;
    // How wide each measure is at its tightest: drawn one to a line, less the
    // clef and key at the start of the line
    const [tune] = abcjs.renderAbc(host, abc, {
        add_classes: false,
        staffwidth: 50,
        lineBreaks: [Array.from({ length: count }, (_, m) => m)],
        paddingleft: 0,
        paddingright: 0,
    });
    const rows = tune.lines.filter((line) => line.staffGroup);
    const startOf = (row) => row.staffGroup.voices[0].children.find((c) => c.abcelem?.el_type === "note")?.x ?? 0;
    const measures = rows.map((row) => row.staffGroup.w - startOf(row));
    if (measures.length < count) return null;
    const lead = rows.slice(1).map(startOf).sort((a, b) => a - b)[rows.length >> 1] ?? startOf(rows[0]);
    const first = startOf(rows[0]);
    const span = (from, to, isFirst) => (isFirst ? first : lead) + measures.slice(from, to + 1).reduce((a, b) => a + b, 0);
    const typical = [...measures].sort((a, b) => a - b)[measures.length >> 1];
    // Lines of words as measure ranges [from, to]
    let lines = [];
    let from = 0;
    for (const end of [...phrases, count - 1]) {
        if (end < from) continue;
        lines.push([from, end]);
        from = end + 1;
    }
    // Short lines of words share a line of music, the same number (two, three or
    // four) to every line, as a hymnal sets them, where that fits throughout
    const fits = ([a, b]) => span(a, b, a === 0) * JOIN_SCALE * ROOM <= width;
    const grouped = (k) => {
        const groups = [];
        for (let i = 0; i < lines.length; i += k) groups.push([lines[i][0], lines[Math.min(i + k, lines.length) - 1][1]]);
        return groups;
    };
    const joined = [4, 3, 2].map(grouped).find((groups) => groups.length < lines.length && groups.every(fits)) ?? lines;
    // A line of words too short to fill much more than half a line of music (a
    // short line in a hymn of long ones) joins the line before or after it, the
    // shorter one, if they fit together even drawn smaller: spread across the
    // whole width on its own, its notes would stand far apart
    const fitsSmaller = ([a, b]) => span(a, b, a === 0) * ROOM * LEAST_SCALE <= width;
    for (let i = 0; i < joined.length; i++) {
        const [a, b] = joined[i];
        if (span(a, b, a === 0) >= width * 0.6) continue;
        const before = joined[i - 1], after = joined[i + 1];
        const options = [before && [i - 1, [before[0], b]], after && [i, [a, after[1]]]]
            .filter((o) => o && fitsSmaller(o[1]))
            .sort((x, y) => span(x[1][0], x[1][1], x[1][0] === 0) - span(y[1][0], y[1][1], y[1][0] === 0));
        if (!options.length) continue;
        const [at, merged] = options[0];
        joined.splice(at, 2, merged);
        i = Math.max(-1, at - 1);
    }
    // Too long to be read on this screen even drawn smaller: split in half
    const fitted = [];
    const split = ([a, b]) => {
        const wide = span(a, b, a === 0);
        if (b === a || wide * ROOM * LEAST_SCALE <= width) return fitted.push([a, b]);
        // Half the measures to each (the first half's the extra one when it's odd),
        // a short measure leading into the line (a pickup) not counted
        const pickup = measures[a] < 0.6 * typical ? 1 : 0;
        const cut = a + pickup + Math.ceil((b - a + 1 - pickup) / 2) - 1;
        split([a, cut]);
        split([cut + 1, b]);
    };
    joined.forEach(split);
    return {
        breaks: fitted.slice(0, -1).map(([, b]) => b),
        widest: Math.max(...fitted.map(([a, b]) => span(a, b, a === 0))),
    };
}

/** The score as a hymnal prints it: its lines of music ending where lines of the
 *  words do (see hymnalLines), sized to fit `host`. */
function drawPage(host, abc, shapes, phrases = []) {
    host.classList.remove("is-scrolling");
    host.innerHTML = "";
    const width = host.clientWidth;
    const layout = width >= HYMNAL_WIDTH ? hymnalLines(host, abc, phrases, width - 16) : null;
    // The measuring left its own size on `host`
    host.innerHTML = "";
    host.removeAttribute("style");
    if (layout) {
        const [tune] = abcjs.renderAbc(host, abc, {
            add_classes: true,
            responsive: "resize",
            // Each line spread to the width; one that needs more is drawn smaller
            staffwidth: Math.max(280, width - 16, Math.ceil(layout.widest * ROOM)),
            lineBreaks: [layout.breaks],
            paddingleft: 0,
            paddingright: 0,
            paddingtop: 0,
        });
        applyShapes(tune, shapes);
        centerDashes(host);
        return noteheads(tune);
    }
    // A phone, or no words to go by: reflowed to the width
    const [tune] = abcjs.renderAbc(host, abc, {
        add_classes: true,
        responsive: "resize",
        // Phones get fewer bars per line, at a readable size
        staffwidth: Math.max(280, width - 16),
        wrap: { minSpacing: 1.6, maxSpacing: 2.6, preferredMeasuresPerLine: width < 600 ? 3 : 5 },
        paddingleft: 0,
        paddingright: 0,
        paddingtop: 0,
    });
    applyShapes(tune, shapes);
    centerDashes(host);
    return noteheads(tune);
}

/** Only the k-th line of words under each line of music (verse k), so one row
 *  shows; none for k = 0. */
function oneVerse(lines, k) {
    let row = 0;
    return lines.filter((line) => {
        if (/^\[V:/.test(line)) row = 0;
        if (!/^w\s*:/.test(line)) return true;
        return k > 0 && ++row === k;
    });
}

/** Only the rows of words for verses (times through the tune) in `keep`, in
 *  their order: the k-th row left is the k-th time through that's sung. */
function someVerses(abc, keep) {
    let row = 0;
    return abc.split("\n").filter((line) => {
        if (/^\[V:/.test(line)) row = 0;
        if (!/^w\s*:/.test(line)) return true;
        return keep.includes(++row);
    }).join("\n");
}

/** The tune written out once per entry of `verses`, end to end, each time with
 *  that verse's words (see oneVerse). */
function stripAbc(abc, verses) {
    const lines = abc.split("\n");
    const start = lines.findIndex((line) => /^\[V:/.test(line));
    const header = lines.slice(0, start), body = lines.slice(start);
    return [...header, ...verses.flatMap((k) => oneVerse(body, k))].join("\n");
}

/** How far the line moves from one time through the tune to the next: between
 *  the first notes of the first two. 0 when it holds only one. */
function passWidth(state) {
    if (state.passes < 2) return 0;
    const list = Object.values(state.heads).find((l) => l.length >= 2);
    const first = list?.[0]?.[0], again = list?.[list.length / 2]?.[0];
    if (!first || !again) return 0;
    const centre = (el) => { const b = el.getBoundingClientRect(); return b.left + b.width / 2; };
    return centre(again) - centre(first);
}

/** The music on one line inside a strip that slides sideways; returns its noteheads. */
function drawStrip(host, abc, shapes) {
    // The page view's "resize" mode sizes `host` itself (a padding-bottom as tall
    // as the page); without clearing that, the box stays page-sized
    host.removeAttribute("style");
    host.classList.remove("abcjs-container");
    host.classList.add("is-scrolling");
    host.innerHTML = '<div class="score-strip"></div>';
    const strip = host.firstElementChild;
    const narrow = host.clientWidth < 600;
    // Wide enough that abcjs keeps it all on one line: start from the number of
    // notes in the tune, and widen if it still broke the line
    const music = abc.split("\n").filter((line) => /^\[V:/.test(line));
    const notes = (music.join(" ").replace(/\[V:[^\]]*\]/g, "").match(/[A-Ga-g]/g) || []).length / 4;
    let tune;
    // Each note keeps its own natural width rather than the line being stretched to
    // fill: a change of words in one time through the tune (on a redraw) then can't
    // shift the notes of the other
    abc = abc.replace(/^(X:.*)$/m, "$1\n%%stretchlast 0");
    for (let staffwidth = Math.max(host.clientWidth, notes * 72); ; staffwidth *= 1.6) {
        [tune] = abcjs.renderAbc(strip, abc, {
            add_classes: true,
            scale: narrow ? 1.1 : 1.35,
            staffwidth,
            wrap: { minSpacing: 1.4, maxSpacing: 2.2, preferredMeasuresPerLine: 1000 },
            paddingleft: 8,
            paddingright: 8,
            paddingtop: 0,
        });
        if (tune.lines.filter((line) => line.staff).length <= 1 || staffwidth > 60000) break;
    }
    applyShapes(tune, shapes);
    centerDashes(strip);
    const heads = noteheads(tune);
    return { heads, timeline: null, strip, pinWidth: pinClefs(host, strip) };
}

/** A copy of the line's clefs and key signature held at the left edge, so the key
 *  stays in sight while the music slides under it. Returns its width. */
function pinClefs(host, strip) {
    const svg = strip.querySelector("svg");
    if (!svg) return 0;
    const left = svg.getBoundingClientRect().left;
    // Up to the end of the key signature (or the clef, in C major)
    const signs = [...svg.querySelectorAll(".abcjs-key-signature, .abcjs-clef")];
    const end = Math.max(...signs.map((el) => el.getBoundingClientRect().right));
    if (!isFinite(end)) return 0;
    const width = end - left + 8;
    const pin = document.createElement("div");
    pin.className = "score-pin";
    pin.style.width = `${width}px`;
    const copy = svg.cloneNode(true);
    // Nothing in the copy should light up or be read twice by a screen reader
    copy.querySelectorAll(".abcjs-lyric, .abcjs-lyric-dashes, .abcjs-tempo").forEach((el) => el.remove());
    copy.setAttribute("aria-hidden", "true");
    pin.append(copy);
    host.append(pin);
    return width;
}

/** Index of the last entry starting at or before `now` (entries are [head, start, ...]). */
function lastStarted(entries, now) {
    let lo = 0, hi = entries.length - 1, found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (entries[mid][1] <= now) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return found;
}

/** The note map for the MIDI cut down to the introduction and `passes` (see
 *  src/verses.js, which cuts at the same times): the notes of the other times
 *  through left out, and the rest moved up to follow on. */
export function cutMap(map, passes) {
    const starts = map.verses;
    const passAt = (t) => lastStarted(starts.map((s) => [0, s]), t) + 1;
    const lengthOf = (p) => (p === 0 ? starts[0] : (starts[p] ?? Infinity) - starts[p - 1]);
    const kept = [0, ...passes];
    const at = new Map(); // original pass -> when it starts in the cut MIDI
    let t = 0;
    for (const p of kept) {
        at.set(p, t);
        t += lengthOf(p);
    }
    const startOf = (p) => (p === 0 ? 0 : starts[p - 1]);
    const parts = map.parts.map((part) => ({
        ...part,
        notes: part.notes.flatMap((note) => {
            const p = passAt(note[1]);
            if (!at.has(p)) return [];
            const start = at.get(p) + note[1] - startOf(p);
            // Held over a cut: let go at it, as the cut MIDI does
            const length = Math.min(note[2], startOf(p) + lengthOf(p) - note[1]);
            return [[note[0], start, length, ...note.slice(3)]];
        }),
    }));
    return { ...map, verses: passes.map((p) => at.get(p)), parts };
}

function makePainter(state, map, lightWords, host) {
    let lit = new Map(); // svg element -> part (MIDI channel: 0 S, 1 A, 2 T, 3 B)
    let lastLine = null, lastFollow = 0;

    // Where parts share a score voice, each one's place in it from the top
    // (parts come in S A T B order); null for a part with a voice to itself
    const sharing = {};
    for (const p of map.parts) (sharing[p.voice] ??= []).push(p.ch);
    const parts = map.parts.map((p) => ({
        ...p,
        rank: sharing[p.voice].length > 1 ? sharing[p.voice].indexOf(p.ch) : null,
    }));
    const verseStarts = map.verses.map((t) => [0, t]);

    /** The rank-th notehead of a chord from the top; the whole note when it has just one (a unison). */
    function noteheadOf(el, rank) {
        const heads = [...(el.querySelectorAll?.(":scope > .abcjs-notehead") ?? [])];
        if (heads.length < 2) return el;
        heads.sort((a, b) => a.getBBox().y - b.getBBox().y);
        return heads[Math.min(rank, heads.length - 1)];
    }

    const verseAt = (now) => lastStarted(verseStarts, now) + 1;

    /** The SVG elements of a part's j-th note; null when it isn't drawn (the
     *  scrolling line holds the tune twice: which copy this note is in) */
    function notesEls(voice, notes, j, scrolling) {
        const [head, start] = notes[j];
        const list = state.heads[voice] ?? [];
        const copy = scrolling ? verseAt(start) - state.verse : 0;
        if (copy < 0 || copy >= state.passes) return null;
        return list[head + (copy * list.length) / state.passes] ?? [];
    }

    // Learn mode: the voice's line, drawn in a layer inside the sliding strip so it
    // moves with the music (a new strip, after a redraw, starts a new line)
    let layer = null, layerStrip = null, layerPoints = null, lastPoint = null, marked = null;
    let onsetNote = null, found = false, settling = false;
    const SVG = "http://www.w3.org/2000/svg";
    const unmark = () => {
        marked?.classList.remove("learn-good", "learn-close", "learn-off");
        marked = null;
    };

    return {
        get settling() { return settling; },

        trace(now, ch, sung, shift) {
            settling = false;
            if (state.view !== "scroll" || !state.strip) return unmark(), null;
            if (layerStrip !== state.strip) {
                const before = layer, beforePoints = layerPoints;
                layer = document.createElementNS(SVG, "svg");
                layer.setAttribute("class", "learn-trace");
                layer.setAttribute("aria-hidden", "true");
                state.strip.append(layer);
                layerStrip = state.strip;
                // The line redrawn (moving on to the next verse): what's been sung so far
                // comes along, moved to where the same moment sits on the new line
                const points = timeline();
                if (before?.childElementCount && beforePoints?.length && points.length) {
                    const dx = positionAt(points, now) - positionAt(beforePoints, now);
                    const sung = document.createElementNS(SVG, "g");
                    sung.setAttribute("transform", `translate(${dx.toFixed(1)} 0)`);
                    sung.append(...before.childNodes);
                    layer.append(sung);
                    if (lastPoint) lastPoint = { x: lastPoint.x + dx, y: lastPoint.y };
                } else lastPoint = null;
            }
            layerPoints = timeline();
            const part = parts.find((p) => p.ch === ch);
            const i = part ? lastStarted(part.notes, now) : -1;
            const note = part?.notes[i];
            // Nothing to sing right now (a rest, before the part comes in), or a note
            // map from before notes carried their pitch
            if (!note || now >= note[1] + note[2] || note[3] === undefined) {
                unmark();
                lastPoint = null;
                return null;
            }
            const els = notesEls(part.voice, part.notes, i, true);
            const el = els?.[0];
            if (!el) return unmark(), null;
            const head = part.rank === null ? el.querySelector?.(":scope > .abcjs-notehead") ?? el : noteheadOf(el, part.rank);
            if (head !== marked) unmark();
            marked = head;
            if (note !== onsetNote) {
                onsetNote = note;
                found = false;
            }
            if (sung === null) {
                head.classList.remove("learn-good", "learn-close", "learn-off");
                lastPoint = null;
                return null;
            }
            // Any octave counts: a man singing the tune where it sits for him
            const diff = offBy(sung, note[3] + shift);
            const cents = Math.round(diff * 100);
            let grade = learnGrade(cents);
            if (grade === "learn-good") found = true;
            else {
                // On the way from one note to the next (see ONSET_GRACE)
                const into = now - note[1], left = note[1] + note[2] - now;
                const before = part.notes[i - 1], after = part.notes[i + 1];
                const near = (n) => n?.[3] !== undefined && Math.abs(offBy(sung, n[3] + shift)) * 100 <= LEARN_CLOSE;
                const joined = (a, b) => b[1] - (a[1] + a[2]) < 0.1;
                settling = (!found && into < Math.max(Math.min(ONSET_GRACE, note[2] * ONSET_SHARE), 0.12))
                    || (!found && into < LATE_GRACE && before && joined(before, note) && near(before))
                    || (left < EARLY_GRACE && after && joined(note, after) && near(after));
                if (settling) grade = "learn-settle";
            }
            if (settling) head.classList.remove("learn-good", "learn-close", "learn-off");
            else if (!head.classList.contains(grade)) {
                head.classList.remove("learn-good", "learn-close", "learn-off");
                head.classList.add(grade);
            }
            // Height on the staff: the note's own place, then a semitone is 7/12 of
            // a step and a step is half the space between two lines (a notehead's height)
            // (measured on the notehead itself: the note's group takes in its stem)
            const oval = head.classList?.contains("abcjs-notehead") ? head : head.querySelector?.(":scope > .abcjs-notehead") ?? head;
            const strip = state.strip.getBoundingClientRect(), box = oval.getBoundingClientRect();
            const y = box.top + box.height / 2 - strip.top - diff * (7 / 12) * (box.height / 2);
            const points = timeline();
            if (!points.length) return cents;
            const x = positionAt(points, now);
            let mark;
            if (lastPoint && x >= lastPoint.x && x - lastPoint.x < 40) {
                mark = document.createElementNS(SVG, "line");
                mark.setAttribute("x1", lastPoint.x.toFixed(1));
                mark.setAttribute("y1", lastPoint.y.toFixed(1));
                mark.setAttribute("x2", x.toFixed(1));
                mark.setAttribute("y2", y.toFixed(1));
            } else {
                mark = document.createElementNS(SVG, "circle");
                mark.setAttribute("cx", x.toFixed(1));
                mark.setAttribute("cy", y.toFixed(1));
                mark.setAttribute("r", "2");
            }
            mark.setAttribute("class", grade);
            layer.append(mark);
            while (layer.childElementCount > 2000) layer.firstElementChild.remove();
            lastPoint = { x, y };
            return cents;
        },

        clearTrace() {
            unmark();
            onsetNote = null;
            settling = false;
            layer?.remove();
            layer = layerStrip = layerPoints = lastPoint = null;
        },

        /** Verse being sung at `now`: 0 for the intro, then 1..n. */
        verseAt,

        /** Lights what sounds at `now` (seconds into the MIDI); `on[ch]` false skips that part. */
        paint(now, on, follow = false) {
            const verse = verseAt(now);
            const scrolling = state.view === "scroll";
            // The verse's line of words: in the scrolling view the only one there is
            const wordsRow = scrolling ? 0 : verse - 1;
            // Each part's note sounding at `now`, muted or not: the words follow the
            // melody's notes even when the melody itself is muted
            // The SVG elements of a part's j-th note; null when it isn't drawn
            // (the scrolling line holds the tune twice: which copy this note is in)
            const elsOf = (voice, notes, j) => notesEls(voice, notes, j, scrolling);
            // A note's words are one <text> inside it with a line per verse:
            // the verse being sung's (none when it isn't set under the notes)
            const wordOf = (els) => {
                for (const el of els) {
                    const line = el.querySelector?.(":scope > .abcjs-lyric")?.children[wordsRow];
                    if (line?.textContent.trim()) return line; // not the blank under a held note
                }
                return null;
            };
            const sounding = [];
            for (const { ch, voice, notes, rank } of parts) {
                const i = lastStarted(notes, now);
                if (i < 0) continue;
                const [, start, length] = notes[i];
                // A rest (not the hair's breadth the MIDI leaves between some notes)
                if (now >= start + length && !(notes[i + 1]?.[1] - (start + length) < 0.05)) continue;
                const els = elsOf(voice, notes, i);
                if (els) sounding.push({ ch, voice, notes, rank, i, els });
            }
            // The words take the colour of the highest part heard right now (or,
            // in its rests, the highest part turned on)
            const wordsPart = sounding.find((s) => on[s.ch])?.ch ?? parts.find((p) => on[p.ch])?.ch;
            const next = new Map();
            for (const { ch, voice, notes, rank, i, els } of sounding) {
                // Two parts on one stem (soprano and alto written as chords):
                // each lights only its own notehead, the upper part the higher one
                if (on[ch]) {
                    for (const el of els) {
                        const own = rank === null ? el : noteheadOf(el, rank);
                        if (!next.has(own)) next.set(own, ch);
                    }
                }
                // The word stays lit through every note it's sung to: back from a
                // note with no word of its own to the one that has it, so long as no
                // rest or new verse comes between. Muted or not, the words follow it
                if (!lightWords || verse < 1 || rank || wordsPart === undefined) continue;
                let line = wordOf(els);
                for (let j = i; !line && j > 0 && i - j < 64; j--) {
                    const [, start] = notes[j], [, before, length] = notes[j - 1];
                    if (before + length < start - 0.05 || verseAt(before) !== verseAt(start)) break;
                    const earlier = elsOf(voice, notes, j - 1);
                    if (!earlier) break;
                    line = wordOf(earlier);
                }
                if (line && !next.has(line)) next.set(line, wordsPart);
            }
            for (const [el, v] of lit) if (next.get(el) !== v) el.classList.remove("is-sounding", `part-${v}`);
            for (const [el, v] of next) if (lit.get(el) !== v) el.classList.add("is-sounding", `part-${v}`);
            lit = next;
            if (scrolling) slide(now);
            if (follow) (scrolling ? keepStripInView : keepInView)(next);
        },

        clear() {
            for (const [el, v] of lit) el.classList.remove("is-sounding", `part-${v}`);
            lit = new Map();
            lastLine = null;
            if (state.strip) state.strip.style.transform = "";
        },

        /** Whether the music at `now` is far enough into the second copy that
         *  nothing of the first is left in view (left of the anchor, past the pin). */
        pastPreviousVerse(now) {
            const points = timeline();
            if (state.nextStartX === null) return false;
            const pin = state.pinWidth || 0;
            return positionAt(points, now) - state.nextStartX > anchorX() - pin + 24;
        },
    };

    // ---- Scrolling view ----

    /** [x, time] for every note (x its centre in the strip, in pixels; time the
     *  middle of its sounding), in time order; built on first use after each drawing. */
    function timeline() {
        if (state.timeline) return state.timeline;
        const left = state.strip.getBoundingClientRect().left;
        const centres = new Map();
        const centre = (el) => {
            if (!centres.has(el)) {
                const box = el.getBoundingClientRect();
                centres.set(el, box.left + box.width / 2 - left);
            }
            return centres.get(el);
        };
        // Each note of this time through the tune at its place in the first copy,
        // the next time through's in the second, and the time before's (sung just
        // before this line was drawn) where it would sit one copy further left
        const v = state.verse;
        const startOf = (k) => (k <= 0 ? -Infinity : map.verses[k - 1] ?? Infinity);
        const points = [];
        for (const { voice, notes } of parts) {
            const list = state.heads[voice] ?? [];
            const n = list.length / state.passes;
            for (const [head, start, dur] of notes) {
                let el = null, offset = 0;
                if (start >= startOf(v) && start < startOf(v + 1)) el = list[head]?.[0];
                else if (state.passes > 1 && start >= startOf(v + 1) && start < startOf(v + 2)) el = list[head + n]?.[0];
                else if (v > 0 && state.passWidth && start >= startOf(v - 1) && start < startOf(v)) {
                    el = list[head]?.[0];
                    offset = -state.passWidth;
                }
                if (el) points.push([centre(el) + offset, start, start + (dur ?? 1)]);
            }
        }
        points.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
        // One point per moment: parts singing together share it
        const moments = points.filter((p, i) => i === 0 || p[1] - points[i - 1][1] > 0.02);
        // Each note passes the anchor halfway through its time, until the next one
        // starts: it arrives a little right of it and leaves a little left, rather
        // than starting there and drifting off while it's still being sung
        const last = moments[moments.length - 1];
        const lastEnd = last ? Math.max(...points.filter((p) => p[1] >= last[1] - 0.02).map((p) => p[2])) : 0;
        state.timeline = moments.map(([x, t], i) => [x, (t + (moments[i + 1]?.[1] ?? lastEnd)) / 2]);
        // The first note's first half and the last note's second half move too:
        // from a little left of the first note as it starts, to a little right of
        // the last as it ends (half the space to the neighbouring note)
        if (moments.length) {
            const first = moments[0];
            const lead = moments.length > 1 ? Math.max(8, (moments[1][0] - first[0]) / 2) : 20;
            const tail = moments.length > 1 ? Math.max(8, (last[0] - moments[moments.length - 2][0]) / 2) : 20;
            state.timeline.unshift([first[0] - lead, first[1]]);
            state.timeline.push([last[0] + tail, lastEnd]);
        }
        // Where the second copy's first note is, for pastPreviousVerse
        state.nextStartX = moments.find(([, t]) => t >= startOf(v + 1) && state.passes > 1)?.[0] ?? null;
        return state.timeline;
    }

    /** Where in the strip the music at `now` is, gliding between notes. */
    function positionAt(points, now) {
        const i = Math.max(0, lastStarted(points, now));
        const [x0, t0] = points[i];
        const following = points[i + 1];
        // Glide towards the next note, unless the music jumps back (a repeat)
        if (following && following[0] > x0 && now > t0) {
            return x0 + (following[0] - x0) * Math.min(1, (now - t0) / (following[1] - t0));
        }
        return x0;
    }

    /** Where on screen the note being sung sits. */
    function anchorX() {
        const pin = state.pinWidth || 0;
        return pin + (host.clientWidth - pin) * SCROLL_ANCHOR;
    }

    /** Slides the strip so the music at `now` sits at the anchor. */
    function slide(now) {
        const points = timeline();
        if (!points.length) return;
        const shift = Math.min(0, anchorX() - positionAt(points, now));
        state.strip.style.transform = `translateX(${shift.toFixed(1)}px)`;
    }

    /** Keeps the scrolling line on screen below the sticky controls (checked at most once a second). */
    function keepStripInView() {
        if (performance.now() - lastFollow < 1000) return;
        lastFollow = performance.now();
        const box = host.getBoundingClientRect();
        const controls = document.querySelector(".controls")?.getBoundingClientRect().bottom ?? 0;
        if (box.top < controls || box.bottom > innerHeight) {
            scrollBy({ top: box.top - controls - 56, behavior: "smooth" });
        }
    }

    // ---- Page view ----

    // Scrolls the line being sung into view when it has run off screen, below
    // the sticky controls. Only on a change of line, so it doesn't fight a
    // reader who is looking ahead.
    function keepInView(next) {
        const el = next.keys().next().value;
        if (!el) return;
        // abcjs marks every note with its line of music: class "abcjs-l<n>"
        const tagged = el.closest?.('[class*="abcjs-l"]');
        const line = tagged?.getAttribute("class").match(/abcjs-l(\d+)/)?.[1];
        if (line === undefined || line === lastLine) return;
        lastLine = line;
        const box = el.getBoundingClientRect();
        const controls = document.querySelector(".controls")?.getBoundingClientRect().bottom ?? 0;
        if (box.top < controls + 40 || box.bottom > innerHeight - 40) {
            scrollBy({ top: box.top - controls - 72, behavior: "smooth" });
        }
    }
}
