# Making a release

For the maintainer. Everybody else can build the packages as [CONTRIBUTING.md](../CONTRIBUTING.md) describes.

## Once, before the first release: the signing key

Android installs an update only when it is signed with the same key as the version before it. The first official release
therefore decides the key for good.

```
npm run package:android
npm run sign:android
```

The first time, the second command makes the key in `Documents\OpenStand signing key\openstand.p12` and asks you to choose
a password.

- Keep the key file and the password for good, with a copy of each in another place. Nobody can replace them. Without
  them you can't publish an update that installs over the old version.
- Never put either of them in the repository, and never share them.

## Every release

1. **Choose the version.** `npm version 1.0.1 --no-git-tag-version` sets it for both apps. Use 1.0.1 for fixes and
   1.1.0 for something new.
2. **Test.** `npm test`, then `npm run e2e`.
3. **Make the packages.**

   ```
   npm run package:windows
   npm run package:android
   npm run sign:android
   ```

4. **Try them.** Unzip `release\OpenStand-Windows.zip` somewhere else and start `OpenStand.exe`. Install
   `release\OpenStand-Android.apk` on a phone or tablet that has the version before, and look whether your scores are
   still there. Play a score, open the tuner, and open a YouTube video on both.
5. **Commit** the new version and push it to `main`.
6. **Publish.** On GitHub, open **Releases**, then **Draft a new release**. Make the tag `v1.0.1`, write what changed for
   the people who use the app, and add these two files from the `release` folder:

   - `OpenStand-Windows.zip`
   - `OpenStand-Android.apk`

   Keep those names exactly, because the download links in the README point to them. Don't upload
   `OpenStand-Android-debug-key.apk`.

## If the Windows app gets a code-signing certificate

Sign `OpenStand.exe` after `npm run package:windows` and make the zip again afterwards. The packaging script changes the
program file, so a signature made earlier wouldn't be valid. Then take the note about the Windows warning out of the
README.
