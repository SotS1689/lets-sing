// One fermata per staff, placed as hymnals print it: above the treble staff and
// below the bass staff. The scores mark a fermata on every part's note, and
// abcjs draws each one, so a staff holding two parts showed two marks stacked on
// each other. Here the top part of a treble staff keeps its mark, drawn above,
// and the bottom part of a bass staff keeps its mark, drawn below; the other
// parts on those staves lose theirs.

const NAMES = new Set(["fermata", "ferm", "invertedfermata"]);

/** Which staff each voice is on, from %%score / %%staves: "(S A) | (T B)". */
function staffLayout(spec) {
    const staves = [];
    for (const m of spec.matchAll(/\(([^)]*)\)|([^\s()|{}\[\]]+)/g)) {
        const ids = (m[1] ?? m[2]).trim().split(/\s+/).filter(Boolean);
        if (ids.length) staves.push(ids);
    }
    return staves;
}

/** Rewrites the fermata marks in one line of notes for the voice it belongs to:
 *  `mark` is the decoration to use, or "" to drop them. */
function rewriteMusic(line, mark) {
    let out = "";
    for (let i = 0; i < line.length; ) {
        const c = line[i];
        if (c === '"') { // chord symbol or annotation: as is
            const j = line.indexOf('"', i + 1);
            const end = j < 0 ? line.length : j + 1;
            out += line.slice(i, end); i = end; continue;
        }
        if (c === "[" && /^\[[A-Za-z]:/.test(line.slice(i, i + 3))) { // inline field
            const j = line.indexOf("]", i);
            const end = j < 0 ? line.length : j + 1;
            out += line.slice(i, end); i = end; continue;
        }
        if (c === "!") {
            const j = line.indexOf("!", i + 1);
            const end = j < 0 ? line.length : j + 1;
            const deco = line.slice(i, end);
            out += NAMES.has(deco.slice(1, -1)) ? mark : deco;
            i = end; continue;
        }
        if (c === "H") { out += mark; i++; continue; } // abc's shorthand for a fermata
        out += c; i++;
    }
    return out;
}

/** The score with at most one fermata mark per staff at each note. */
export function oneFermataPerStaff(abc) {
    const lines = abc.split("\n");
    const spec = lines.find((l) => /^%%(score|staves)\b/.test(l));
    const clefs = new Map(); // voice id -> "bass" | "treble"
    const order = [];
    for (const l of lines) {
        const m = l.match(/^V\s*:\s*(\S+)(.*)$/);
        if (!m) continue;
        if (!clefs.has(m[1])) order.push(m[1]);
        if (/clef\s*=\s*bass|\bbass\b/.test(m[2])) clefs.set(m[1], "bass");
        else if (!clefs.has(m[1])) clefs.set(m[1], "treble");
    }
    const staves = spec ? staffLayout(spec.replace(/^%%\w+/, "")) : order.map((v) => [v]);
    const mark = new Map(); // voice id -> what its fermatas become
    for (const ids of staves) {
        const bass = clefs.get(ids[0]) === "bass";
        ids.forEach((id, k) => {
            const keep = bass ? k === ids.length - 1 : k === 0;
            mark.set(id, keep ? (bass ? "!invertedfermata!" : "!fermata!") : "");
        });
    }
    let voice = null, inBody = false;
    return lines
        .map((l) => {
            if (!inBody) {
                if (/^K\s*:/.test(l)) inBody = true;
                return l;
            }
            const v = l.match(/^V\s*:\s*(\S+)/);
            if (v) { voice = v[1]; return l; }
            if (/^[A-Za-z]\s*:/.test(l) || /^%/.test(l)) return l; // words, fields, comments
            // "[V: S1V1] notes…": the voice may change within the line
            return l.split(/(?=\[V:)/).map((part) => {
                const iv = part.match(/^\[V:\s*([^\]\s]+)\s*\]/);
                if (iv) voice = iv[1];
                return mark.has(voice) ? rewriteMusic(part, mark.get(voice)) : part;
            }).join("");
        })
        .join("\n");
}
