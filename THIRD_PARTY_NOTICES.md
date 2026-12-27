# Third-party notices

OpenStand's own code is under the [MIT license](LICENSE). It includes the work of others, listed here. The full license
texts come with the app: press **?** in the top bar, then **Open-source licenses** or **Sound credits**.

## In the app

| What | License | From |
| --- | --- | --- |
| [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org) 1.9.9 | BSD-3-Clause | PhonicScore |
| [VexFlow](https://vexflow.com) 1.2.93 | MIT | Mohit Muthanna Cheppudira |
| [JSZip](https://github.com/Stuk/jszip) 3.10.1 | MIT (offered under MIT or GPL-3.0) | Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso |
| [pako](https://github.com/nodeca/pako) 1.0.11 | MIT and Zlib | Vitaly Puzrin, Andrei Tuputcyn |
| [lie](https://github.com/calvinmetcalf/lie) 3.3.0 | MIT | Calvin Metcalf, Jordan Harband |
| [immediate](https://github.com/calvinmetcalf/immediate) 3.0.6 | MIT | Barnesandnoble.com, Donavon West, Domenic Denicola, Brian Cavalier |
| [setImmediate.js](https://github.com/YuzuJS/setImmediate) 1.0.5 | MIT | Barnesandnoble.com, Donavon West, Domenic Denicola |
| [loglevel](https://github.com/pimterry/loglevel) 1.9.2 | MIT | Tim Perry |
| [typescript-collections](https://github.com/basarat/typescript-collections) 1.3.3 | MIT | Tomasz Ciborski |
| [fflate](https://101arrowz.github.io/fflate) 0.8.3 | MIT | Arjun Barrett |
| [Lucide](https://lucide.dev) 1.87.0 | ISC | Lucide Icons and contributors |
| [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) 1.3.2 | MIT | Geraint Luff |
| [Manrope](https://github.com/sharanda/manrope) (the font) | SIL Open Font License 1.1 | The Manrope Project Authors |

The Windows app is built with [Electron](https://www.electronjs.org) 45, under the MIT license. Its folder holds
Electron's license and the notices of Chromium. The Android app uses AndroidX and the Kotlin standard library, under
the Apache License 2.0.

## Instrument recordings

| Instrument | License | From |
| --- | --- | --- |
| Bouzouki | MIT, as part of OpenStand | Recorded by Tommy Kavounidis |
| Piano, violin, acoustic guitar, electric bass | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments) by Nicholaus P. Brosowsky, with recordings from Versilian Studios, the University of Iowa and Karoryfer Samples |
| Accordion, voice | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/us/) | The FluidR3_GM soundfont by Frank Wen, as rendered in [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts) by Benjamin Gleitzman |
| Drums and percussion | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums) by Versilian Studios and Karoryfer Samples |

The notes were trimmed, adjusted in level, mixed to mono and joined into one file for each instrument.
[public/sounds/CREDITS.txt](public/sounds/CREDITS.txt) has the details.

If you use these recordings elsewhere, keep the credit that their license asks for.

## Demo songs

AI tools wrote the demo songs for this app: OpenAI's Codex wrote the opening demo, *Aegean Morning*
([src/score/aegean-morning.musicxml](src/score/aegean-morning.musicxml)), and Anthropic's Claude the seven songs in
[public/songs](public/songs). They are under the MIT license, like the code.
