// abcjs writes the dash of a word split over several notes as part of the
// syllable before it ("A-" + "bide"), so the dash hugs the left syllable. Here
// each such dash is moved to the middle of the gap between the two syllables.

const SVG = "http://www.w3.org/2000/svg";

/** Centres the dash between syllables in every score drawn inside `root`. */
export function centerDashes(root) {
    // Drawn while hidden, nothing can be measured
    if (!root.clientWidth) return;
    // Lyrics of one voice on one line of music, in left-to-right order
    const groups = new Map();
    for (const text of root.querySelectorAll("text.abcjs-lyric")) {
        const cls = text.getAttribute("class") ?? "";
        const key = `${cls.match(/abcjs-l\d+/)?.[0]}|${cls.match(/abcjs-v\d+/)?.[0]}|${text.ownerSVGElement ? [...root.querySelectorAll("svg")].indexOf(text.ownerSVGElement) : 0}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(text);
    }
    for (const texts of groups.values()) {
        // Take the dashes off first, so each syllable is measured, and centred on
        // its note, by itself
        const dashed = new Set();
        for (const text of texts) {
            [...text.children].forEach((tspan, row) => {
                if (/-$/.test(tspan.textContent) && tspan.textContent.length > 1) {
                    tspan.textContent = tspan.textContent.slice(0, -1);
                    dashed.add(`${texts.indexOf(text)}:${row}`);
                }
            });
        }
        texts.forEach((text, t) => {
            [...text.children].forEach((tspan, row) => {
                if (!dashed.has(`${t}:${row}`)) return;
                let own, next, baseline;
                try {
                    own = tspan.getComputedTextLength();
                    if (!own) return;
                    baseline = tspan.getStartPositionOfChar(0).y;
                    for (let n = t + 1; n < texts.length && !next; n++) {
                        const word = texts[n].children[row];
                        if (word?.textContent.trim()) next = { tspan: word, text: texts[n] };
                    }
                    if (next) next.width = next.tspan.getComputedTextLength();
                } catch {
                    return;
                }
                const fontSize = parseFloat(text.getAttribute("font-size")) || 17;
                const x = parseFloat(tspan.getAttribute("x"));
                const dash = document.createElementNS(SVG, "text");
                dash.textContent = "-";
                for (const name of ["font-size", "font-family", "font-weight", "font-style", "stroke"]) {
                    if (text.hasAttribute(name)) dash.setAttribute(name, text.getAttribute(name));
                }
                dash.setAttribute("class", "abcjs-lyric-dash");
                dash.setAttribute("text-anchor", "middle");
                dash.setAttribute("aria-hidden", "true");
                dash.setAttribute("y", String(baseline));
                // Kept out of the note's own group, whose size says where the note is
                const svg = text.ownerSVGElement;
                let layer = svg.querySelector(":scope > .abcjs-lyric-dashes");
                if (!layer) {
                    layer = document.createElementNS(SVG, "g");
                    layer.setAttribute("class", "abcjs-lyric-dashes");
                    layer.setAttribute("fill", "currentColor");
                    svg.append(layer);
                }
                layer.append(dash);
                const ownRight = x + own / 2;
                // The following syllable may be on the next line of music: then the
                // dash just follows its syllable
                let mid = ownRight + fontSize * 0.25;
                if (next) {
                    const nextLeft = parseFloat(next.tspan.getAttribute("x")) - next.width / 2;
                    // Two syllables on separate lines have no gap to centre in
                    if (nextLeft > ownRight) mid = (ownRight + nextLeft) / 2;
                }
                dash.setAttribute("x", String(mid));
            });
        });
    }
}
