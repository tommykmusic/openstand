# Sibelius files in OpenStand

OpenStand opens ordinary desktop `.sib` files on Windows and Android. It reads a copy of the file in memory, on your
device, and draws practice notation from it. Your file is not changed and not uploaded.

The reader covers what you need to practice from a score. It is not a full Sibelius replacement, so if a score looks
wrong or won't open, export it from Sibelius as MusicXML (`.musicxml` or `.mxl`) and open that instead.

## Which files open

| File | Support |
| --- | --- |
| Revisions `0036.0001`, `0039.0015`, `003e.0000`, `003e.0001` | Yes, with repeats and endings |
| Revisions `0045.0001`, `0045.0013` | Yes. `0045.0013` also shows verse text. Measures play in written order |
| MusicXML saved with a `.sib` name | Yes |
| Other revisions | No. Export the score as MusicXML |
| Protected Scorch files and Acorn scores | No |

The revision is a number inside the file, not the Sibelius version you see on screen. `0039.0015` is written by
Sibelius 7.1, for example.

## What is read

- Staff names, measures, voices, chords, written pitch and accidentals, rests, dots, ties and ordinary tuplets
- The clef at the start, key signatures, time signatures and metronome marks given as numbers
- A shorter first measure (a pickup) with its own length
- Grace notes, which borrow a little time from the note beside them
- Repeat barlines, 1st, 2nd and later endings, and double, final and dashed barlines, in the revisions named above.
  Playback follows the repeats and endings
- Verse text with its numbers in `0045.0013`, without hyphens between syllables or extender lines

## What is not read

- Dynamics, most articulations, original page breaks and playback effects
- D.C., D.S., segno, coda and Fine
- How often a repeat plays: one marked "x3" plays twice, or as often as its endings say
- Clef changes in the middle of a staff

Transposing instruments, unusual percussion maps and tuplets inside tuplets have had little testing. Check those by ear.

If a score numbers its endings inconsistently, such as a second "1." after the bracket with the repeat, the brackets
play in the order they stand, so that every measure is heard.

Sibelius is a trademark of Avid Technology, Inc. OpenStand is an independent project. It is not made, endorsed or
supported by Avid.
