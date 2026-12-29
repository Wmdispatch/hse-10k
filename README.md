# HSE 10K

HSE study app: 6,860 verified multiple-choice questions from 245 source documents, plus the HSE Manager Master Series (1,599 questions with model answers, 11 volumes) in reading mode. Works in the browser, installs on a desktop, and builds as an Android APK. Not affiliated with Saudi Aramco.

## What is inside
- `public/data/questions.json`: the verified question bank (24 study topics, each question with source, section, page and quote).
- `public/data/master_series.json`: the Master Series for reading mode.
- `src/App.jsx`: the app screens.
- `src/services/storageService.js`: progress saving and backup.

Progress (answers, saved questions, session history) is stored on the device. Use Settings > Export to make a backup and Settings > Restore to load it on another device.

## Update the question bank
1. Run `python3 tools/build_bank.py VERSION P1.json P2.json` with the current bank index files. `VERSION` must be higher than the number in `public/data/bank_version.json`, for example `2026122902` (date plus a two-digit counter).
2. If a new source document has no study topic yet, the script stops and names it. Add it to `tools/topic_map.json`.
3. Push to `main`. The website shows the new bank, and installed Android apps download it the next time they open with internet.

## How installed Android apps update themselves
- From version 4.0.21 the app updates its screens and questions without a new APK. Every push to `main` packs the website as `app/hse10k-VERSION.zip` plus `app/update.json` (`tools/make_update.py`). When the app opens with internet it downloads a newer pack, checks its SHA-256 and opens it at the next start, or when the user taps Update now.
- `VERSION` is the time of the last change to `src`, `public`, `index.html`, the package files or `vite.config.js`. Other changes don't cause a download.
- A new pack is on trial until the page opens and shows the questions. If it doesn't within 40 seconds, the app goes back to the last good copy and doesn't offer that pack again. The copy inside the APK is always the last resort.
- Before publishing, `deploy.yml` opens the pack in Chrome (`tools/web_test.cjs`). A failure stops the website and the phones from getting it. `tools/update_test.cjs` tests the phone side on virtual phones.
- A new APK is needed only when the Android part changes: a Capacitor plugin or version, a permission, the icon, the app name, or the code in `android-src`. If the web part depends on that change, raise `NATIVE_LEVEL` in `android-src/AppUpdatePlugin.java` by 1 in the same change. Older apps then keep their working copy and show that a new app file is needed.

## Move to another website or sync account
All addresses are in `src/config.js`: `SITE_URL` (the website, also where the Android app looks for new questions), `SUPABASE_URL` and `SUPABASE_ANON_KEY` (publishable key only). Change them, publish the website, then build a new APK. `supabase/setup.sql` prepares a new Supabase project.

## Publish on GitHub Pages
The workflow in `.github/workflows/deploy.yml` builds and publishes the app on every push to `main`. In the repository go to Settings > Pages > Source and choose GitHub Actions.

## Android APK
App ID: `com.wmdispatch.hse10k.offline`. The whole app and question bank are inside the APK, so it works with no internet from the first launch. Earlier builds used the ID `com.wmdispatch.hse10k` and only opened the website; they were signed with throwaway keys, so they can't be updated and are separate from this app.

1. The workflow `.github/workflows/android-apk.yml` builds `HSE10K-unsigned.apk` and tests it on virtual phones in airplane mode, then tests updating inside the app.
2. Sign it with the app's own key: `zipalign -f 4 HSE10K-unsigned.apk HSE10K.apk`, then `apksigner sign --ks KEYFILE HSE10K.apk`. The key is kept outside this repository. Never commit it. Every new version must be signed with the same key, or phones will refuse to install it over the old one.

To build on a computer with Android Studio: `npm ci`, `tools/prepare_android.sh 100 4.0.100`, then `cd android && ./gradlew assembleRelease`.
