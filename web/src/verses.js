// Choosing which verses are sung: the hymn's MIDI file cut down to the
// introduction and the times through the tune that were picked, so the player,
// its seek bar and its length all go by what will actually be sung. The sheet
// music follows with the same cut (loadScore's `passes`, src/score.js).
//
// A time through the tune ("pass") is one verse, or two where the score sets two
// stanzas each time through (`versesPerPass`). Pass k starts at `starts[k-1]`
// seconds into the MIDI (the score's note map, `verses`); before `starts[0]` is the
// introduction, which is always kept.

/** Pass numbers (1-based) that hold any of `verses` (verse numbers), sorted. */
export function passesFor(verses, perPass, passCount) {
    const out = new Set();
    for (const v of verses) {
        const p = Math.ceil(v / perPass);
        if (p >= 1 && p <= passCount) out.add(p);
    }
    return [...out].sort((a, b) => a - b);
}

// ---- Standard MIDI files --------------------------------------------------------

function readVarLen(bytes, i) {
    let value = 0, b;
    do {
        b = bytes[i++];
        value = (value << 7) | (b & 0x7f);
    } while (b & 0x80);
    return [value, i];
}

function varLen(value) {
    const out = [value & 0x7f];
    while ((value >>= 7)) out.unshift((value & 0x7f) | 0x80);
    return out;
}

/** { format, division, tracks: [[{ tick, data: Uint8Array (status byte included) }]] }, or null. */
export function parseMidi(buffer) {
    const bytes = new Uint8Array(buffer);
    const text = (i) => String.fromCharCode(...bytes.subarray(i, i + 4));
    const u32 = (i) => ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    const u16 = (i) => (bytes[i] << 8) | bytes[i + 1];
    if (text(0) !== "MThd") return null;
    const headerLength = u32(4);
    const format = u16(8), division = u16(12);
    if (division & 0x8000) return null; // SMPTE time: not used by any hymn
    const tracks = [];
    let i = 8 + headerLength;
    while (i + 8 <= bytes.length) {
        const id = text(i), length = u32(i + 4);
        const end = Math.min(bytes.length, i + 8 + length);
        i += 8;
        if (id !== "MTrk") {
            i = end;
            continue;
        }
        const events = [];
        let tick = 0, running = 0;
        while (i < end) {
            let delta;
            [delta, i] = readVarLen(bytes, i);
            tick += delta;
            let status = bytes[i];
            if (status & 0x80) i++;
            else status = running; // running status: the byte is data
            const from = i;
            if (status === 0xff) {
                let len;
                [len, i] = readVarLen(bytes, i + 1);
                i += len;
            } else if (status === 0xf0 || status === 0xf7) {
                let len;
                [len, i] = readVarLen(bytes, i);
                i += len;
            } else {
                running = status;
                i += (status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0 ? 1 : 2;
            }
            const data = new Uint8Array(1 + i - from);
            data[0] = status;
            data.set(bytes.subarray(from, i), 1);
            events.push({ tick, data });
        }
        tracks.push(events);
        i = end;
    }
    return { format, division, tracks };
}

export function writeMidi({ format, division, tracks }) {
    const out = [];
    const push32 = (n) => out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
    out.push(..."MThd".split("").map((c) => c.charCodeAt(0)));
    push32(6);
    out.push(0, format, (tracks.length >> 8) & 255, tracks.length & 255, (division >> 8) & 255, division & 255);
    for (const events of tracks) {
        const body = [];
        let last = 0;
        for (const { tick, data } of events) {
            body.push(...varLen(tick - last), ...data);
            last = tick;
        }
        out.push(..."MTrk".split("").map((c) => c.charCodeAt(0)));
        push32(body.length);
        for (const b of body) out.push(b);
    }
    return new Uint8Array(out).buffer;
}

const isMeta = (d, type) => d[0] === 0xff && d[1] === type;
const isNoteOn = (d) => (d[0] & 0xf0) === 0x90 && d[2] > 0;
const isNoteOff = (d) => (d[0] & 0xf0) === 0x80 || ((d[0] & 0xf0) === 0x90 && d[2] === 0);

/** Seconds <-> ticks by the file's tempo changes (120 bpm until the first). */
export function tempoMap(midi) {
    const changes = midi.tracks.flat()
        .filter((e) => isMeta(e.data, 0x51))
        .map((e) => {
            const d = e.data, at = d.length - 3; // FF 51 03 tt tt tt (length as a varlen)
            return { tick: e.tick, us: (d[at] << 16) | (d[at + 1] << 8) | d[at + 2] };
        })
        .sort((a, b) => a.tick - b.tick);
    const segs = [{ tick: 0, sec: 0, us: 500000 }];
    for (const c of changes) {
        const s = segs[segs.length - 1];
        const sec = s.sec + ((c.tick - s.tick) * s.us) / 1e6 / midi.division;
        if (c.tick === s.tick) s.us = c.us;
        else segs.push({ tick: c.tick, sec, us: c.us });
    }
    return {
        seconds(tick) {
            let s = segs[0];
            for (const x of segs) if (x.tick <= tick) s = x;
            return s.sec + ((tick - s.tick) * s.us) / 1e6 / midi.division;
        },
        ticks(sec) {
            let s = segs[0];
            for (const x of segs) if (x.sec <= sec) s = x;
            return s.tick + ((sec - s.sec) * 1e6 * midi.division) / s.us;
        },
    };
}

/**
 * The MIDI file `buffer` with only its introduction (whatever comes before
 * `starts[0]`) and the passes numbered in `keep`, end to end. Notes held over a
 * cut are let go at it; tempo, instrument and other settings from the parts cut
 * out still take effect where the music picks up again. Returns null when the
 * file can't be read (it is then played whole).
 */
export function cutMidi(buffer, starts, keep) {
    const midi = parseMidi(buffer);
    if (!midi || !starts.length) return null;
    const time = tempoMap(midi);
    // Each pass's first tick: the note-on nearest the score's time for it
    const onsets = [...new Set(midi.tracks.flat().filter((e) => isNoteOn(e.data)).map((e) => e.tick))].sort((a, b) => a - b);
    const startTick = starts.map((sec) => {
        const guess = time.ticks(sec);
        let best = null;
        for (const t of onsets) if (Math.abs(time.seconds(t) - sec) < 0.06 && (best === null || Math.abs(t - guess) < Math.abs(best - guess))) best = t;
        return best ?? Math.round(guess);
    });
    // The spans kept, in ticks: [from, to), and where each lands in the new file
    const spans = [];
    if (startTick[0] > 0) spans.push({ from: 0, to: startTick[0] });
    for (const p of keep) spans.push({ from: startTick[p - 1], to: startTick[p] ?? Infinity });
    // Passes next to each other join up
    for (let i = spans.length - 1; i > 0; i--) {
        if (spans[i].from === spans[i - 1].to) {
            spans[i - 1].to = spans[i].to;
            spans.splice(i, 1);
        }
    }
    let at = 0;
    for (const s of spans) {
        s.at = at;
        at += s.to - s.from;
    }
    const spanOf = (tick) => spans.findIndex((s) => tick >= s.from && tick < s.to);
    // Where an event cut out goes: the start of the next span kept
    const nextAt = (tick) => (spans.find((s) => s.from > tick) ?? { at }).at;

    const tracks = midi.tracks.map((events) => {
        const held = new Map(); // channel*128+key -> list of the spans its notes started in (-1: cut)
        const out = [];
        events.forEach((e, order) => {
            const d = e.data;
            if (isMeta(d, 0x2f)) return; // end of track: written again below
            const i = spanOf(e.tick);
            let tick, rank = 1;
            if (isNoteOn(d) || isNoteOff(d)) {
                const key = (d[0] & 0x0f) * 128 + d[1];
                if (isNoteOn(d)) {
                    (held.get(key) ?? held.set(key, []).get(key)).push(i);
                    if (i < 0) return;
                    tick = spans[i].at + e.tick - spans[i].from;
                    rank = 2;
                } else {
                    const started = held.get(key)?.shift();
                    if (started === undefined || started < 0) return; // its note was cut
                    const s = spans[started];
                    // Let go where its span ends, if it was held past it
                    tick = s.at + Math.min(e.tick, s.to) - s.from;
                    rank = 0;
                }
            } else {
                tick = i < 0 ? nextAt(e.tick) : spans[i].at + e.tick - spans[i].from;
            }
            out.push({ tick, rank, order, data: d });
        });
        // At one moment: notes let go first, then settings, then new notes
        out.sort((a, b) => a.tick - b.tick || a.rank - b.rank || a.order - b.order);
        const end = Math.max(0, ...out.map((e) => e.tick));
        out.push({ tick: end, data: new Uint8Array([0xff, 0x2f, 0x00]) });
        return out;
    });
    return writeMidi({ ...midi, tracks });
}
