<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/openstand-logo-dark.svg">
    <img alt="OpenStand" src="docs/images/openstand-logo.svg" width="320">
  </picture>
</h1>

A free, open-source practice app for Windows and Android. It shows and plays your sheet music, slows it down, loops the hard
measures and changes the key. It also plays along with your recordings and with YouTube, writes bouzouki tablature
under the notes, and has a strobe tuner.

It was made for bouzouki players, and it works just as well for guitar, violin, voice or anything else with a melody.

![OpenStand on Windows: a demo song with bouzouki tablature under the notes, playing measures 2 to 5 in a loop, with the practice controls below](docs/images/score-and-tab.png)

## Download

| | |
| --- | --- |
| **Windows 10 or 11** (64-bit) | [OpenStand-Windows.zip](https://github.com/tommykmusic/openstand/releases/latest/download/OpenStand-Windows.zip) |
| **Android 8 or newer** | [OpenStand-Android.apk](https://github.com/tommykmusic/openstand/releases/latest/download/OpenStand-Android.apk) |

**Windows:** unzip the whole folder and start `OpenStand.exe`. Windows may warn that it doesn't recognize the app,
because the app isn't code-signed yet. Choose **More info**, then **Run anyway**.

**Android:** open the downloaded file on your phone or tablet. Android asks you to allow installs from the browser or
file manager you opened it with.

OpenStand has no ads, no account and no tracking of its own. [PRIVACY.md](PRIVACY.md) says what stays on your device
(nearly everything) and what doesn't.

## What it does

**Scores**
- Opens MusicXML (`.musicxml`, `.xml`, `.mxl`) and many Sibelius (`.sib`) files, and keeps them in a library on your
  device. [Which Sibelius files work](native-import/COMPATIBILITY.md)
- Plays them with sampled bouzouki, guitar, violin, piano, accordion, bass, drums and voice, through repeats and 1st
  and 2nd endings. You choose the sound of every part
- Prints, or saves a PDF, in any key

**Practice**
- Any tempo, any key, a metronome and a count-in
- Double-tap a measure to loop it and drag the handles to make the loop longer
- A speed trainer that starts slowly and gets a little faster as the loop goes round
- A bouzouki neck, a guitar neck or a piano that shows the notes as they play

**Bouzouki tablature**
- For 4-course (C F A D) and 3-course (D A D) bouzouki, worked out from the notes with playable positions
- The bouzouki neck shows the same strings and frets, also with the tablature off

**Recordings**
- Practice with your own audio file (MP3, M4A, WAV, FLAC or OGG) or with a YouTube video, with or without a score
- Slow it down without changing its pitch, change its key without changing its speed, and fine-tune it in cents
- Tap along once, and the score follows the recording

**Tuner**
- A needle and a strobe display, for bouzouki, baglamas, guitar, violin and bass, or any note
- Listens as soon as you open it. Historic temperaments and a concert pitch of your choice

The app is dark or light, the way your device is set or the way you choose in its settings.

| | |
| --- | --- |
| ![The strobe tuner hears a D4, two cents sharp](docs/images/tuner.png) | ![A demo song on a phone, in the light look, with the bouzouki neck showing the note that plays](docs/images/phone.png) |

## The demo songs

OpenStand comes with eight short pieces to try it on, among them a zeibekiko, a hasapiko, a kalamatianos in 7/8 and a
karsilamas in 9/8. AI tools wrote them for this app: OpenAI's Codex wrote *Aegean Morning*, the one that opens first,
and Anthropic's Claude the other seven. They are under the same MIT license as the code, so you may play them, change
them and pass them on.

Please don't send us scores of songs that belong to someone else. We can't include them.

## About the YouTube features

OpenStand plays YouTube videos in YouTube's own player. It also finds videos from inside the app and can change a
video's key and tone.

YouTube has not approved this. Its [terms](https://www.youtube.com/static?template=terms) and
[developer policies](https://developers.google.com/youtube/terms/developer-policies) don't allow an app to change a
video's sound, or to read its search page automatically, without permission, and OpenStand has no such permission. The
features may stop working at any time, and it's your choice whether to use them. OpenStand doesn't download videos.
Everything else in the app works without YouTube.

## Build it yourself

You need [Node.js](https://nodejs.org) 24.

```
git clone https://github.com/tommykmusic/openstand.git
cd openstand
npm install
npm run build
npm run desktop
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the tests, a map of the code, and the Windows and Android packages.

## Help out

Bug reports are welcome, and so are fixes, translations and new demo songs that you wrote yourself. Reports from
Android are especially useful, because the app has been tried on very few Android devices. Start with
[the open issues](https://github.com/tommykmusic/openstand/issues) or with [CONTRIBUTING.md](CONTRIBUTING.md).

The code was written with AI tools (OpenAI's Codex and Anthropic's Claude), directed and tried out by Tommy
Kavounidis. If something looks odd to you, it may well be a mistake. Please say so.

## License

[MIT](LICENSE). The libraries, the font and the instrument recordings have their own licenses, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Sibelius is a trademark of Avid Technology, Inc. YouTube is a trademark of Google LLC. OpenStand is an independent
project and isn't connected with either company. It isn't connected either with the two other music apps called
OpenStand, [a sheet-music reader](https://github.com/rodrigohpalmeirim/openstand) and
[a play-along band](https://github.com/canbmaj7/openstand).
