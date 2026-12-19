# Android release (Google Play)

- Application ID: `com.moatazhelwa.creativityworld`. It is permanent; never change it after the first Play upload.
- Version: from `package.json` `version`.
  - `versionName` = the version string.
  - `versionCode` = `major*10000 + minor*100 + patch`. For example, `1.0.0` gives `10000` and `1.0.1` gives `10001`.
  - Bump the version before every upload.
- Signing: Play App Signing. Google keeps the app signing key, and we keep only the **upload key**.

## 1. Create the upload key (once)

Keep the key **outside the repository** and back it up, for example in a password manager plus an offline copy. If it is lost, Play support can reset the upload key, but that takes time.

```powershell
mkdir C:\keys\creativityworld
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v `
  -keystore C:\keys\creativityworld\upload-key.jks `
  -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

`keytool` asks for the passwords and the certificate name interactively, so they never end up in shell history.

## 2. `android/keystore.properties` (git-ignored)

```properties
storeFile=C:/keys/creativityworld/upload-key.jks
storePassword=<keystore password>
keyAlias=upload
keyPassword=<key password>
```

You can also put this file somewhere else and point to it with `KEYSTORE_PROPERTIES=<path>`.

Without this file, `bundleRelease` and `assembleRelease` fail on purpose, so an unsigned release can't be produced by accident. Debug builds don't need it.

## 3. Build the AAB

```powershell
npm run release:aab
```

This runs `ng build --configuration production`, then `npx cap sync android`, then `gradlew bundleRelease`. It prints the path, size and SHA-256 of `android/app/build/outputs/bundle/release/app-release.aab`.

## 4. Checks before uploading

- Merged manifest permissions are `INTERNET` and `VIBRATE` only. Check `android/app/build/intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml`.
- The bundle contains no `googleapis` or `firebase` strings: `www/` has no third-party hosts other than the production API.
- Camera and gallery are tested on a real device, on Android 14+ and on Android 9 or 10:
  - "Take photo" opens the system camera.
  - "Gallery" opens the Photo Picker.
  - No storage or camera permission prompt appears.
