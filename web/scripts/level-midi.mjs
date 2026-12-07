// Evens out loudness between tunes. The MIDI files come from many sources,
// each striking its notes at its own strength (Trinity files at 80, most
// others at 110-127), and the player plays them as they are. So every copy
// the app serves is scaled to one average note strength, keeping any
// louder or softer notes within a tune in proportion. The files in ../midi
// stay as they came.
export const TARGET_VELOCITY = 124;

/** Returns a copy of a MIDI file (Buffer/Uint8Array) with its note-on
 *  velocities scaled so they average TARGET_VELOCITY (each kept within 1-127). */
export function levelMidi(bytes) {
    const out = Uint8Array.from(bytes);
    const at = noteOnVelocityOffsets(out);
    if (!at.length) return out;
    const mean = at.reduce((sum, i) => sum + out[i], 0) / at.length;
    const scale = TARGET_VELOCITY / mean;
    for (const i of at) out[i] = Math.max(1, Math.min(127, Math.round(out[i] * scale)));
    return out;
}

// Byte offsets of the velocity of every sounding note-on (velocity > 0)
function noteOnVelocityOffsets(b) {
    const found = [];
    const u32 = (p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
    const id = (p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
    let p = 0;
    while (p + 8 <= b.length) {
        const kind = id(p), len = u32(p + 4);
        const start = p + 8, end = Math.min(start + len, b.length);
        if (kind === "MTrk") {
            let q = start, status = 0;
            const varlen = () => {
                let v = 0, c;
                do { c = b[q++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80 && q < end);
                return v;
            };
            while (q < end) {
                varlen(); // delta time
                let s = b[q];
                if (s & 0x80) q++;
                else s = status; // running status: the data starts here
                if (s === 0xff) { q++; const n = varlen(); q += n; continue; } // meta event
                if (s === 0xf0 || s === 0xf7) { const n = varlen(); q += n; continue; } // sysex
                if (s < 0x80) break; // corrupt: stop reading this track
                status = s;
                const type = s & 0xf0;
                if (type === 0xc0 || type === 0xd0) { q += 1; continue; }
                if (type === 0x90 && b[q + 1] > 0) found.push(q + 1);
                q += 2;
            }
        }
        p = start + len;
    }
    return found;
}
