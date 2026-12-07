"""Add another version of a hymn the app already has: same title, same tune,
the music as another hymnal prints it (notes, rhythm or harmony differ).

    python "Missing Hymns/add_version.py" <four-part MIDI file> <app hymn id> [--source TEXT] [--dry-run]

The MIDI must be one part per channel (0-3 = S/A/T/B) and play the tune one
or more times through, as the Trinity Hymnal files in
Documents/.../Trinity Hymnal (Revised)/Midi Files SATB do. The script

  - cuts out one time through the tune (one verse),
  - writes midi/<stem>-v<N>.mid: the melody of the tune's last line as an
    introduction (the same notes the app's own copy opens with, as this
    version sings them), then one verse per stanza of the hymn's words,
  - adds a copy of the hymn to hymns_data.json with the same title, tune,
    words and credits for the words, "version": N, and its own midi_url,
  - writes its score from that MIDI (Sheet Music/transcribe_midi.py) and
    shows whether every verse's words fit under the notes
    (Sheet Music/check_words.mjs).

The app shows copies of a hymn with the same title and tune as versions
(v. 1, v. 2, ...; web/README.md, "More than one tune"). The hymn the app had
first stays v. 1, untouched. Nothing is committed; to undo a run,
`git checkout -- hymns_data.json` and delete the two new files it names.
"""
import argparse, difflib, json, re, subprocess, sys
from pathlib import Path

import mido

ROOT = Path(__file__).resolve().parent.parent
HYMNS_JSON = ROOT / "hymns_data.json"
MIDI_DIR = ROOT / "midi"
ABC_DIR = ROOT / "Sheet Music/abc"


def parts_of(path):
    """(ticks per beat, notes per channel 0-3 as (start, end, pitch, velocity), track-0 metas)."""
    mid = mido.MidiFile(path)
    parts = {c: [] for c in range(4)}
    metas = []
    for track in mid.tracks:
        t, held = 0, {}
        for msg in track:
            t += msg.time
            if msg.is_meta and msg.type in ("set_tempo", "key_signature", "time_signature"):
                metas.append((t, msg))
            if msg.type == "note_on" and msg.velocity > 0 and msg.channel < 4:
                k = (msg.channel, msg.note)
                if k in held:
                    s, v = held.pop(k)
                    parts[msg.channel].append((s, t, msg.note, v))
                held[k] = (t, msg.velocity)
            elif msg.type in ("note_on", "note_off") and getattr(msg, "channel", 9) < 4 and (msg.channel, msg.note) in held:
                s, v = held.pop((msg.channel, msg.note))
                parts[msg.channel].append((s, t, msg.note, v))
    for c in parts:
        parts[c].sort()
    return mid.ticks_per_beat, [parts[c] for c in range(4)], sorted(metas, key=lambda m: m[0])


def one_verse(parts, tpb):
    """(start, length) in ticks of one time through the tune: the time through
    with the most melody notes. A hymnal prints a note split in two where one
    stanza has a syllable more there, and the MIDI plays each stanza as printed;
    the score shows the split notes (slurred for the stanzas that don't need
    them), as hymnals do."""
    sop = parts[0]
    P = [n[2] for n in sop]
    k = min(6, len(P) // 4)
    first = min(n[0] for ns in parts for n in ns)
    end = max(n[1] for ns in parts for n in ns)
    # Where the tune might start again: its first few notes again
    cands = [sop[i][0] for i in range(8, len(P) - k + 1) if P[i:i + k] == P[:k]]
    # The time through: the shortest whose every repeat starts at such a place
    # (within a beat; scanned MIDI drifts a little) and that fills the file
    starts = [sop[0][0]]
    for T in (c - sop[0][0] for c in cands):
        # each time through starts about one time-through after the last
        # (within a beat: scanned MIDI drifts a little), up to the end
        found, gap = [], T
        while True:
            at = (found[-1] if found else sop[0][0]) + gap
            near = min(cands, key=lambda c: abs(c - at))
            if abs(near - at) > tpb or (found and near <= found[-1]):
                break
            gap = near - (found[-1] if found else sop[0][0])
            found.append(near)
        if not found or not (0.75 * gap <= end - found[-1] <= 1.25 * gap):
            continue
        # and the second time through is the first again (give or take a split
        # note), not the second half of a doubled tune that starts as the first does
        pitches = lambda a, b: [x[2] for x in sop if a - 5 <= x[0] < b - 5]
        bounds = [sop[0][0]] + found + [end]
        if difflib.SequenceMatcher(None, pitches(bounds[0], bounds[1]), pitches(bounds[1], bounds[2]), autojunk=False).ratio() < 0.93:
            continue
        starts = [sop[0][0]] + found
        break
    bounds = starts + [end]
    count = lambda a, b: sum(a - 5 <= x[0] < b - 5 for x in sop)
    a, b = max(zip(bounds, bounds[1:]), key=lambda ab: (count(*ab), -ab[0]))
    # A verse begins with the earliest note of any part there
    a = min([a] + [n[0] for ns in parts for n in ns if a - 5 <= n[0] <= a])
    if b < end:
        b = min([b] + [n[0] for ns in parts for n in ns if b - 5 <= n[0] <= b])
    if a == sop[0][0]:
        a = min(a, first)
    return a, b - a


def regrid(parts, start, length, tpb):
    """One verse's notes, timed afresh on the beat. Scanned hymnal MIDI holds a
    fermata or a line's last note a little long (an eighth of a beat or so), which
    pushes every later note off the beat; each gap between one chord and the next
    is rounded to the nearest half beat (a quarter beat under one beat)."""
    end_at = start + length
    raw = sorted({s for ns in parts for s, e, p, v in ns if start - tpb // 8 <= s < end_at + tpb // 8})
    clusters = []
    for t in raw:
        if clusters and t - clusters[-1][-1] <= tpb // 8:
            clusters[-1].append(t)
        else:
            clusters.append([t])
    firsts = [c[0] for c in clusters]
    if firsts[-1] < end_at - tpb // 8:
        firsts.append(end_at)  # the next verse begins here
    def snap(gap):
        b = gap / tpb
        b = round(b * 4) / 4 if b < 1 else int(b * 2 + 0.45) / 2
        return max(b, 0.25) * tpb
    new = [0]
    for a, b in zip(firsts, firsts[1:]):
        new.append(new[-1] + snap(b - a))
    at = {}
    for c, t in zip(clusters, new):
        for x in c:
            at[x] = t
    def new_end(s, e):
        for a, t in zip(firsts, new):
            if a >= e - tpb // 8:
                return int(t)
        return int(at[s] + snap(e - s))
    verse = [[(int(at[s]), max(new_end(s, e), int(at[s]) + tpb // 4), p, v) for s, e, p, v in ns if s in at and s < end_at - tpb // 8]
             for ns in parts]
    return verse, -(-int(new[-1]) // tpb) * tpb  # a whole number of beats


def intervals(ps):
    return [b - a for a, b in zip(ps, ps[1:])]


def v1_intro(path, verses):
    """Soprano pitches the app's own MIDI plays before verse 1."""
    tpb, parts, _ = parts_of(path)
    sop = parts[0]
    pitches = [n[2] for n in sop]
    best = None
    # verse 1 starts where the rest of the file repeats `verses` times
    for i0 in range(0, min(40, len(sop))):
        rest = pitches[i0:]
        if not rest or len(rest) % verses:
            continue
        L = len(rest) // verses
        if L < 8:
            continue
        same = sum(rest[i] == rest[i + L] for i in range(len(rest) - L)) if verses > 1 else 0
        if verses == 1 or same >= 0.9 * (len(rest) - L):
            best = i0
            break
    return pitches[:best] if best else []


def stem_of(s):
    s = re.sub(r"\(.*?\)", "", s)
    return "_".join(re.sub(r"[^A-Za-z0-9 ]", "", s.replace("-", " ")).split())


def write_midi(midi_out, tpb, metas, start, intro, verse, verses, length, lead):
    out = mido.MidiFile(type=1, ticks_per_beat=tpb)
    t0 = mido.MidiTrack()
    seen = set()
    for t, m in metas:
        if t <= start and m.type not in seen:
            seen.add(m.type)
            t0.append(m.copy(time=0))
    t0.append(mido.MetaMessage("end_of_track", time=0))
    out.tracks.append(t0)
    for ch in range(4):
        played = list(intro) if ch == 0 else []
        for k in range(verses):
            off = lead + k * length
            played += [(s + off, e + off, p, v) for s, e, p, v in verse[ch]]
        timed = [(0, 0, mido.Message("program_change", channel=ch, program=0))]
        for s, e, p, v in played:
            timed += [(s, 2, mido.Message("note_on", channel=ch, note=p, velocity=v)),
                      (e, 1, mido.Message("note_off", channel=ch, note=p, velocity=0))]
        tr, last = mido.MidiTrack(), 0
        tr.append(mido.MetaMessage("track_name", name="SATB"[ch], time=0))
        for t, _, m in sorted(timed, key=lambda e: (e[0], e[1])):
            tr.append(m.copy(time=t - last))
            last = t
        tr.append(mido.MetaMessage("end_of_track", time=0))
        out.tracks.append(tr)
    out.save(midi_out)

    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("midi")
    ap.add_argument("hymn_id", type=int)
    ap.add_argument("--source", default="", help='where the music comes from, e.g. "Trinity Hymnal (1990), no. 98"')
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    hymns = json.loads(HYMNS_JSON.read_text(encoding="utf-8"))
    v1 = next(h for h in hymns if h["id"] == args.hymn_id)
    norm = lambda s: re.sub(r"[^a-z0-9]", "", (s or "").lower())
    family = [h for h in hymns if norm(h["title"]) == norm(v1["title"]) and norm(h["tune"]) == norm(v1["tune"])]
    n = max(h.get("version", 1) for h in family) + 1
    verses = len(v1["verses"])

    tpb, parts, metas = parts_of(args.midi)
    start, length = one_verse(parts, tpb)
    verse, length = regrid(parts, start, length, tpb)

    # Introduction: the melody of the tune's last line, as long as the app's own copy has it
    v1_file = MIDI_DIR / v1["midi_url"].split("/")[-1]
    intro_p = v1_intro(v1_file, verses) if v1_file.exists() else []
    intro = []
    if intro_p:
        sop = verse[0]
        best = (-1, 0)
        for k in range(max(2, len(intro_p) - 3), min(len(sop), len(intro_p) + 3) + 1):
            r = difflib.SequenceMatcher(None, intervals(intro_p), intervals([x[2] for x in sop[-k:]])).ratio()
            if r > best[0] + 1e-9:
                best = (r, k)
        tail = sop[-best[1]:]
        t0 = tail[0][0]
        pad = -(length - t0) % tpb  # verse 1 on a beat
        intro = [(s - t0 + pad, e - t0 + pad, p, v) for s, e, p, v in tail]
    # The introduction is the end of the verse, played where it would fall before
    # verse 1 if this were the verse before it: the same rest follows it, and the
    # bars line up
    lead = length - t0 + pad if intro else 0

    stem = stem_of(v1["title"]) + "-" + stem_of(v1["tune"]) + f"-v{n}"
    midi_out = MIDI_DIR / f"{stem}.mid"
    new_id = max(h["id"] for h in hymns) + 1
    entry = {k: v1[k] for k in ("title", "tune", "composer_arranger", "Author", "Composer", "meter", "text_source", "psalm_number") if k in v1}
    words_credit = re.split(r"(?i)\bmusic\b", v1.get("credits", ""))[0].strip().rstrip(".") if v1.get("credits") else ""
    entry = {"id": new_id, **entry, "version": n, "midi_url": midi_out.name, "mp3_url": "",
             "verses": v1["verses"],
             "credits": ". ".join(x for x in [words_credit, f"Music: {v1['tune']}, as printed in {args.source}" if args.source else ""] if x) + "."}
    if args.source:
        entry["music_source"] = args.source  # shown on the version's button (web/src/main.js)
    order = ["id", "title", "tune", "composer_arranger", "midi_url", "mp3_url", "verses", "credits", "Author", "Composer", "meter", "text_source", "psalm_number", "version", "music_source"]
    entry = {k: entry[k] for k in order if k in entry}

    print(f"{v1['title']} ({v1['tune']}): v. {n} as hymn {new_id}")
    print(f"  one verse = {len(verse[0])} melody notes, {length / tpb:g} beats; introduction {len(intro)} notes; {verses} verses")
    if args.dry_run:
        return

    # The score is written from the verses alone (an introduction that repeats the
    # tune's last line would look like the start of the tune to transcribe_midi.py),
    # then the introduction goes in front
    write_midi(midi_out, tpb, metas, start, [], verse, verses, length, 0)
    out = None
    at = max(i for i, h in enumerate(hymns) if h in family) + 1
    hymns.insert(at, entry)
    HYMNS_JSON.write_text(json.dumps(hymns, indent=2, ensure_ascii=False), encoding="utf-8", newline="\n")
    if not entry.get("meter"):
        # syllables per line, which the score slurs the melody to
        sys.path.insert(0, str(ROOT / "Missing Hymns"))
        from add_from_cyber_hymnal import set_meter
        set_meter(new_id, entry["verses"])
    r = subprocess.run([sys.executable, str(ROOT / "Sheet Music/transcribe_midi.py"), str(new_id), "--force"],
                       cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    print("  " + (r.stdout + r.stderr).strip())
    # Each verse's words under the notes as v. 1 sets them (Sheet Music/transfer_words.mjs)
    r = subprocess.run(["node", str(ROOT / "Sheet Music/transfer_words.mjs"), str(new_id), str(v1["id"])],
                       cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    print("  " + (r.stdout + r.stderr).strip())
    out = write_midi(midi_out, tpb, metas, start, intro, verse, verses, length, lead)
    print(f"  wrote midi/{midi_out.name} ({out.length:.0f} s) and added hymn {new_id}")
    r = subprocess.run(["node", str(ROOT / "Sheet Music/check_words.mjs"), str(new_id)],
                       cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    print("  " + (r.stdout + r.stderr).strip().replace("\n", "\n  "))


if __name__ == "__main__":
    main()
