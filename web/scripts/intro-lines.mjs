// Where the tune's last line of words starts, in the score: the shared helper for
// checking and fixing introductions (scripts/fix-intros.mjs). An introduction is
// the melody alone playing the tune's last line, then verse 1 (web/README.md,
// "Introductions"); "the last line" is the last line of the hymn's first verse,
// found by following that verse's words through the syllables under the melody.
import { createRequire } from "node:module";
import { isNotehead } from "./build-scores.mjs";

const ABCJS = createRequire(import.meta.url)("abcjs");

/** Letters only, lower case, accents dropped (as src/score.js matches words). */
const letters = (text) => text.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");

/** The noteheads of score voice `key` ("0.0" = top line of the top staff), in the
 *  numbering the note maps use, each with its syllable for verse 1 (or null). */
function voiceNotes(abc, key) {
    const [tune] = ABCJS.parseOnly(abc);
    const [s, v] = key.split(".").map(Number);
    const out = [];
    let measure = 0;
    for (const line of tune.lines) {
        for (const el of line.staff?.[s]?.voices?.[v] ?? []) {
            if (el.el_type === "bar") measure++;
            if (!isNotehead(el)) continue;
            const l = el.lyric?.[0];
            out.push({ measure, syllable: l && letters(l.syllable ?? "") ? l : null });
        }
    }
    return out;
}

/**
 * The notehead (in voice `key`) on which the last line of `verse1` starts, and
 * how it was found: "words" when verse 1's words were followed to it, "stops"
 * when they ran out first (a refrain the score sets differently) and the last
 * line was taken to start after the last stop or comma most verses share.
 * null when the score has no words under that voice.
 */
export function lastLineStart(abc, key, verse1) {
    const notes = voiceNotes(abc, key);
    const sung = notes.map((n, i) => ({ ...n, i })).filter((n) => n.syllable);
    const lines = verse1
        .replace(/^\s*\d+\.?\s*/, "")
        .split("\n")
        .map(letters)
        .filter(Boolean);
    const target = lines.join("");
    // The last line of words, an Amen after it left out
    let last = lines.length - 1;
    while (last > 0 && /^(amen)+$/.test(lines[last])) last--;
    let heard = "", line = 0, upTo = lines[0]?.length ?? 0, startOfLine = sung[0]?.i, lastStart = null;
    for (const n of sung) {
        if (line === last) lastStart = startOfLine;
        heard += letters(n.syllable.syllable);
        if (!target.startsWith(heard)) break;
        if (heard.length >= upTo && n.syllable.divider !== "-") {
            line++;
            upTo += lines[line]?.length ?? 0;
            if (line === last + 1) return { at: lastStart ?? sung[0].i, how: "words" };
            const next = sung.find((m) => m.i > n.i);
            if (!next) break;
            startOfLine = next.i;
        }
    }
    if (lastStart !== null) return { at: lastStart, how: "words" };
    // Fallback: after the last word (but the final one) with a stop or comma
    const [tune] = ABCJS.parseOnly(abc);
    const [s, v] = key.split(".").map(Number);
    const all = [];
    for (const l of tune.lines) for (const el of l.staff?.[s]?.voices?.[v] ?? []) if (isNotehead(el)) all.push(el);
    let at = null;
    all.forEach((el, i) => {
        const ly = (el.lyric ?? []).filter((x) => letters(x.syllable ?? ""));
        const stops = ly.filter((x) => x.divider !== "-" && /[,;:.!?]\W*$/.test(x.syllable));
        if (ly.length && stops.length / ly.length > 0.6 && i < all.length - 2) at = i + 1;
    });
    // to the next note with words
    while (at !== null && at < all.length && !(all[at].lyric ?? []).some((x) => letters(x.syllable ?? ""))) at++;
    return at === null ? null : { at, how: "stops" };
}
