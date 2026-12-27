# Contributing to OpenStand

Thank you for having a look. You don't have to write code to help: a clear bug report, or a line that says "it works on
my old tablet", is just as useful.

## Before you start

- **Found a bug?** [Open an issue](https://github.com/tommykmusic/openstand/issues/new/choose). Say what you did, what
  happened and what you expected, and on which device.
- **Small fix?** Send a pull request.
- **Something bigger?** Open an issue first, so that nobody works on it twice and we can agree on how it should behave.

### What we can't accept

- **Sheet music or recordings that belong to someone else**, in the code, the tests or an issue. This includes your own
  transcription of a song that is under copyright. If a score of yours doesn't open, describe it, or make a small file
  that shows the same problem with notes you made up.
- Anything that downloads videos or audio from YouTube or from streaming services.
- Code under a license that doesn't fit with MIT.

Your contribution comes under the project's [MIT license](LICENSE).

## Set up

You need [Node.js](https://nodejs.org) 24. Versions from 22.12 on should work too, but the tests are only run with 24.

```
npm install
npm run build
npm run desktop
```

`npm run desktop` starts the app in Electron from what `npm run build` made. The first time, it downloads Electron
(about 160 MB). For work on the page itself, `npm run dev` is quicker: it serves the app at a local address and reloads
it as you save. In an ordinary browser, a YouTube video's key and tone can't change and links to audio files don't open.
Those need the desktop or the Android app.

OpenStand is made for Windows and Android. `npm run desktop` may well work on a Mac or on Linux. Nobody has tried, so
please tell us.

## Test

```
npm test
```

This runs about 1,100 tests in under a minute, without a browser. Two of them check the Android app's Java code and are
skipped when there is no JDK on your computer.

```
npm run e2e
```

This builds the app and drives it with [Playwright](https://playwright.dev), at the sizes of a desktop window and a
phone. It takes a while. Its windows stay hidden and silent, and it uses a made-up microphone, so you can go on working.
You will usually want only the suites near your change:

```
npm run e2e -- keys sync:mobile
```

The suites that look at YouTube need the network. If one of them fails, run it again on its own first: YouTube is
sometimes slow, or limits how often it can be asked.

A fix should come with a test that fails without it. If the test needs a score, write one for it.
`tests/helpers/practice-scores.mjs` and `tests/helpers/sib-container.mjs` make small MusicXML and Sibelius files.

## Find your way around

Both apps show the same page, which is plain JavaScript with no framework.

| Folder | What is in it |
| --- | --- |
| `src/main.js` | Holds the app together: its state, and what every control does. It is long, and splitting it up is welcome |
| `src/layout.js`, `src/style.css`, `src/styles/` | The page's markup and its styles. The app's colors are variables at the top of `src/style.css` |
| `src/look.js` | Which look shows, dark or light. A color that differs between the two is written `light-dark(light, dark)` in the styles |
| `src/score/` | Reads MusicXML, draws the score, works out the bouzouki tablature, transposes, prints, and finds the order in which repeats play |
| `src/audio/` | The sampled instruments, the player for recordings, the tuner and its strobe |
| `src/practice/` | Loops, speed, the speed trainer, syncing a score with a recording, saved sessions. Mostly functions without a page, so they are easy to test |
| `src/practice/ui/` | The panels and controls that go with them |
| `src/youtube.js`, `src/youtube-pitch.js`, `src/youtube-pitch/` | The YouTube search and player, and the change of a video's key |
| `native-import/` | Reads Sibelius files |
| `desktop/` | The Windows app (Electron) |
| `android/` | The Android app: a WebView and a little Java |
| `public/songs/` | The demo songs |
| `public/sounds/` | The recorded notes of each instrument |
| `public/worklets/`, `public/yt-pitch/` | Audio code that runs outside the page |
| `tests/`, `tests/e2e/` | The unit tests and the tests in the running app |

Two sets of files are built and also kept in the repository. If you change their sources, build them again, or a test
will tell you to:

| You changed | Run |
| --- | --- |
| `src/audio/worklet/` | `npm run build:worklet` |
| `src/youtube-pitch/frame/` | `npm run build:yt-pitch` |

## Conventions

- Match the code around you: two spaces, double quotes, semicolons in most files.
- Comments say what the code can't: why something is done, or what goes wrong without it.
- Words on the screen are short, plain and in American English.
- Everything has to work with the keyboard, on a phone 340 pixels wide, and with a screen reader. Every control needs a
  name.
- The app has a dark and a light look (**Settings**, the gear at the top). Check what you change in both. The tests in
  the running app use the dark one, or the light one when the variable `LOOK` is set to `light`.
- Think twice before you add a package. If the page uses a new one, its license notice has to ship with the app, so the
  build stops until you add the package to the list at the top of `vite.config.mjs`. Add it to
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) as well.

## Add a demo song

Demo songs are pieces that everybody may play, change and pass on. You need to have written the piece yourself, or it
has to be traditional or otherwise in the public domain, in an arrangement of your own.

1. Save the score as uncompressed MusicXML in `public/songs/`, for example `public/songs/my-song.musicxml`. Use
   lowercase words with hyphens.
2. Say in the file who wrote it, inside `<identification>`:

   ```xml
   <miscellaneous>
     <miscellaneous-field name="source">Written for OpenStand by Your Name</miscellaneous-field>
   </miscellaneous>
   ```

3. Add a line for it to `public/songs/songs.json`. The `id` is the file's name without its ending. It must never change
   later, because people's loops are kept under it.
4. Run `npm test`. It checks that every measure is full and that the list matches the file.

## Make the packages

**Windows** (on Windows):

```
npm run package:windows
```

This makes `release\OpenStand-Windows` and a zip of it.

**Android** (on Windows, with JDK 17 or newer and the Android SDK with Platform 35 and Build Tools 35.0.0):

```
npm run package:android
```

This makes `release\OpenStand-Android-debug-key.apk`, signed with your own computer's debug key. On a Mac or on Linux,
run `npm run build` and then `./gradlew assembleRelease` in `android/`.

Android treats your package and the official one as strangers, because they are signed with different keys. To install
one over the other you have to uninstall first, which deletes the scores and settings saved in the app.

Official releases are made by the maintainer. The steps are in [docs/RELEASING.md](docs/RELEASING.md).
