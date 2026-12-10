# HSE 10K

HSE study app: 3,058 verified multiple-choice questions from 9 source documents, plus the HSE Manager Master Series (1,599 questions with model answers, 11 volumes) in reading mode. Works in the browser, installs on a desktop, and builds as an Android APK. Not affiliated with Saudi Aramco.

## What is inside
- `public/data/questions.json`: the verified question bank (22 study topics, each question with source, section, page and quote).
- `public/data/master_series.json`: the Master Series for reading mode.
- `src/App.jsx`: the app screens.
- `src/services/storageService.js`: progress saving and backup.

Progress (answers, saved questions, session history) is stored on the device. Use Settings > Export to make a backup and Settings > Restore to load it on another device.

## Update the question bank
Replace `public/data/questions.json` with a new verified file and push to GitHub. The app picks up the new file on the next online start.

## Publish on GitHub Pages
The workflow in `.github/workflows/deploy.yml` builds and publishes the app on every push to `main`. In the repository go to Settings > Pages > Source and choose GitHub Actions.

## Android APK
App ID: `com.wmdispatch.hse10k`. Built with Capacitor from the `dist` folder.
