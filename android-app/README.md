# Bogotá Bici for Android

A small Android app (built with [Capacitor](https://capacitorjs.com), free and open source) that opens the live
web app at https://sergiofrfo-google.github.io/bogota-bici/ and adds what a browser can't do:

| | Web page | Android app |
|---|---|---|
| Location permission | browser prompt; if blocked, the rider must find the browser setting | Android system pop-up; if denied, a banner with an **Open settings** button |
| Navigation with the screen locked or the app in the background | GPS stops | keeps going (foreground service with a "Navegando" notification) |
| Spoken directions | browser voice | Android text-to-speech |
| Share a route | browser share | Android share sheet |
| Screen stays on while navigating | wake lock (if the browser supports it) | always |
| Back button during a ride | leaves the page | sends the app to the background, the ride continues |
| Home screen icon | "Add to home screen" | normal app icon |

Because the app loads the website, every change to `app.js`, `style.css`, etc. reaches the app as soon as it is
on GitHub Pages: no new APK needed. A new APK is only needed when something in `android-app/` changes.
The native parts are switched on by `../native.js`, which does nothing in a normal browser.

## Getting the APK

- `.github/workflows/android.yml` builds it on every push that touches `android-app/`.
- On `main` it is published on the **Android app** release:
  https://github.com/sergiofrfo-google/bogota-bici/releases/latest/download/bogota-bici.apk
- On other branches, the APK is on the workflow run page under *Artifacts* (zipped).

To install: open that link on the phone, open the downloaded file, and allow "install unknown apps" for the browser
when Android asks. Updates install over the old app.

## Signing

Release APKs are signed with `test-signing.keystore` (password `android`). It is public, which is fine while the app
is shared with friends, but anyone could sign a look-alike update with it. Before a wide release or Google Play,
create a private key and add these repository secrets (Settings → Secrets and variables → Actions):
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
The workflow uses them automatically. Phones with the test-key app must uninstall it once before installing the
private-key one.

## Building locally

Needs Node 20+, JDK 21 and the Android SDK (Android Studio).

```sh
cd android-app
npm ci
npx cap sync android
cd android && ./gradlew assembleDebug    # app/build/outputs/apk/debug/app-debug.apk
```

Icons and splash screens in `android/app/src/main/res/` were made from `../icon-maskable-512.png`.
