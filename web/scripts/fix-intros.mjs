// Checks every tune's introduction and gives the ones without a whole one the
// standard intro: the melody alone playing the tune's last line (the last line of
// verse 1's words), then verse 1 (web/README.md, "Introductions").
//
//   node scripts/fix-intros.mjs          list what each tune's intro is
//   node scripts/fix-intros.mjs --fix    rewrite ../midi/<file>.mid where it is
//                                        missing or starts partway into the line
//
// Works from the last build (public/hymns.json and public/scores/), so run
// `npm run prepare-content` first, and again after --fix. The intro is taken from
// verse 1's own last line in the MIDI, tempo changes (a slowing at the end)
// included, and placed so verse 1 comes in just as each later verse does after
// the one before it. An intro already as long as the last line, or longer, or in
// harmony, is left alone.
import { readFileSync, writeFileSync } from "node:fs";
import { parseMidi, writeMidi, tempoMap } from "../src/verses.js";
import { lastLineStart } from "./intro-lines.mjs";

const MIDI_DIR = "../midi";
const fix = process.argv.includes("--fix");

/** Tunes whose intro is right as it is although it looks short:
 *  Dies Irae sings two stanzas each time through (verse 1's last line is
 *  halfway), the Strife Is O'er's verse 1 is its opening Alleluias, and See the
 *  Lord Ascends's verses aren't followed (its MIDI plays the tune differently).
 *  Come, Thou Almighty King (Trinity) has no intro yet: its score opens on the
 *  tune's last note, so the last line can't be taken from it this way. */
const LEAVE = new Set([
    "Come_Thou_Almighty_King-ITALIAN_HYMN_TRINITY",
    "Day_of_Wrath_O_Day_of_Mourning-Dies_Irae_Dykes",
    "The_Strife_Is_Oer_The_Battle_Done-Victory-Palestrina",
    "See_The_Lord_Ascends_In_Triumph-Rex_Gloriae",
]);

const isNoteOn = (d) => (d[0] & 0xf0) === 0x90 && d[2] > 0;
const isNoteOff = (d) => (d[0] & 0xf0) === 0x80 || ((d[0] & 0xf0) === 0x90 && d[2] === 0);
const isNote = (d) => isNoteOn(d) || isNoteOff(d);
const isTempo = (d) => d[0] === 0xff && d[1] === 0x51;
const isSetup = (d) => (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0; // controllers, instruments

/** What a tune's intro is: { kind, ... } where kind is ok | long | harmony |
 *  none | short | unknown | leave. */
export function checkIntro(stem, verse1) {
    const map = JSON.parse(readFileSync(`public/scores/${stem}.json`, "utf8"));
    const abc = readFileSync(`public/scores/${stem}.abc`, "utf8");
    const sop = map.parts.find((p) => p.ch === 0);
    if (LEAVE.has(stem)) return { kind: "leave" };
    if (!sop || !map.verses.length) return { kind: "unknown" };
    const line = lastLineStart(abc, sop.voice, verse1);
    if (!line) return { kind: "unknown" };
    const v0 = map.verses[0];
    let v1 = map.verses[1];
    if (v1 === undefined) {
        // One verse only: the line runs on to the end, an Amen included (verse 1
        // opening on the Amen's notes would be taken for it, and its words lost)
        v1 = Math.max(...sop.notes.map(([, t, d]) => t + d));
    }
    const intro = sop.notes.filter((n) => n[1] < v0 - 0.02);
    const pass1 = sop.notes.filter((n) => n[1] >= v0 - 0.02 && n[1] < v1 - 0.02);
    // Where verse 1's last line starts sounding (its last time round, should the score repeat)
    const from = pass1.filter((n) => n[0] === line.at).at(-1);
    if (!from) return { kind: "unknown" };
    // The melody's notes as the score has them (not a passing note the score hasn't)
    const melody = pass1.filter((n) => n[1] >= from[1] - 0.02).map((n) => [n[1], n[3]]);
    const info = { line: line.at, how: line.how, from: from[1], v0, v1, melody };
    if (!intro.length) return { kind: "none", ...info };
    const harmony = map.parts.some((p) => p.ch !== 0 && p.notes.some((n) => n[1] < v0 - 0.6));
    if (harmony) return { kind: "harmony", ...info };
    const start = intro[0][0];
    if (start > line.at) return { kind: "short", start, ...info };
    return { kind: start < line.at ? "long" : "ok", start, ...info };
}

/** The MIDI file with a new intro: the melody (channel 0) of [from, v1) seconds
 *  of verse 1 placed first (only the notes `melody`, [seconds, pitch], lists:
 *  those the score lights), any old melody-only intro taken out. */
export function withIntro(buffer, { from, v0, v1, melody }) {
    const midi = parseMidi(buffer);
    const time = tempoMap(midi);
    const all = midi.tracks.flat();
    const onsets = [...new Set(all.filter((e) => isNoteOn(e.data)).map((e) => e.tick))].sort((a, b) => a - b);
    const snap = (sec) => {
        const guess = time.ticks(sec);
        let best = null;
        for (const t of onsets) if (Math.abs(time.seconds(t) - sec) < 0.06 && (best === null || Math.abs(t - guess) < Math.abs(best - guess))) best = t;
        return best ?? Math.round(guess);
    };
    const [tFrom, t0, t1] = [snap(from), snap(v0), snap(v1)];
    const isOldIntro = (e) => isNote(e.data) && (e.data[0] & 0x0f) === 0 && e.tick < t0 - 1;
    // Verse 1's melody comes in as long after the intro starts as verse 2's does after the last line starts
    const shift = t1 - tFrom - t0;
    const firstKept = Math.min(...all.filter((e) => isNoteOn(e.data) && !isOldIntro(e)).map((e) => e.tick));
    const resume = Math.max(0, firstKept + shift); // where the old file's music now starts
    const tempoAt = (tick) => {
        let us = 500000;
        for (const e of all.filter((x) => isTempo(x.data) && x.tick <= tick).sort((a, b) => a.tick - b.tick)) {
            const d = e.data;
            us = (d[d.length - 3] << 16) | (d[d.length - 2] << 8) | d[d.length - 1];
        }
        return new Uint8Array([0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255]);
    };
    const hasTempo = midi.tracks.findIndex((events) => events.some((e) => isTempo(e.data)));
    const hasMelody = midi.tracks.findIndex((events) => events.some((e) => isNoteOn(e.data) && (e.data[0] & 0x0f) === 0));

    const tracks = midi.tracks.map((events, ti) => {
        const out = [];
        const add = (tick, rank, data, order) => out.push({ tick, rank, order, data });
        let order = 0;
        // The intro
        if (ti === hasTempo || (hasTempo < 0 && ti === 0)) {
            add(0, 1, tempoAt(tFrom), order++);
            for (const e of events) if (isTempo(e.data) && e.tick > tFrom && e.tick < t1 && e.tick - tFrom < resume) add(e.tick - tFrom, 1, e.data, order++);
        }
        for (const e of events) if (isSetup(e.data) && e.tick <= t0) add(0, 1, e.data, order++);
        if (ti === hasMelody) {
            const held = new Map();
            for (const e of events) {
                const d = e.data;
                if (!isNote(d) || (d[0] & 0x0f) !== 0) continue;
                const key = d[1];
                if (isNoteOn(d)) {
                    const sec = time.seconds(e.tick);
                    const inIntro = e.tick >= tFrom && e.tick < t1 && melody.some(([t, p]) => Math.abs(t - sec) < 0.03 && p === key);
                    (held.get(key) ?? held.set(key, []).get(key)).push(inIntro);
                    if (inIntro) add(e.tick - tFrom, 2, d, order++);
                } else if (held.get(key)?.shift()) {
                    add(Math.min(e.tick, t1) - tFrom, 0, d, order++);
                }
            }
        }
        // The old file, moved along (an old intro's melody left out)
        for (const e of events) {
            const d = e.data;
            if (d[0] === 0xff && d[1] === 0x2f) continue;
            if (isOldIntro(e)) continue;
            const tick = e.tick + shift;
            if (isNote(d)) add(tick, isNoteOn(d) ? 2 : 0, d, order++);
            else add(Math.max(tick, resume), 1, d, order++);
        }
        out.sort((a, b) => a.tick - b.tick || a.rank - b.rank || a.order - b.order);
        const end = Math.max(0, ...out.map((e) => e.tick));
        return [...out.map(({ tick, data }) => ({ tick, data })), { tick: end, data: new Uint8Array([0xff, 0x2f, 0x00]) }];
    });
    return writeMidi({ ...midi, tracks });
}

// ---- Entry point -------------------------------------------------------------

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("fix-intros.mjs")) {
    const hymns = JSON.parse(readFileSync("public/hymns.json", "utf8"));
    const seen = new Set(), counts = {}, changed = [];
    for (const h of hymns) {
        if (!h.score || !h.midi || h.versesPerPass > 1) continue;
        const stem = h.score.slice(0, -4);
        if (seen.has(stem)) continue;
        seen.add(stem);
        let r;
        try {
            r = checkIntro(stem, h.verses[0] ?? "");
        } catch (e) {
            r = { kind: "unknown", error: e.message };
        }
        counts[r.kind] = (counts[r.kind] ?? 0) + 1;
        if (r.kind !== "none" && r.kind !== "short") continue;
        console.log(`${r.kind}\t${h.midi}\t${h.title}${r.kind === "short" ? `\t(from note ${r.start}, the line from ${r.line})` : ""}`);
        if (fix) {
            const file = `${MIDI_DIR}/${h.midi}`;
            writeFileSync(file, new Uint8Array(withIntro(((b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length))(readFileSync(file)), r)));
            changed.push(h.midi);
        }
    }
    console.log(Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(", "));
    if (fix) console.log(`${changed.length} MIDI files given the whole last line as intro; run npm run prepare-content`);
}
