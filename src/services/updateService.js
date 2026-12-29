import { registerPlugin } from '@capacitor/core';
import { SITE_URL } from '../config.js';
import { isNative } from './platform.js';

// Android app only: gets newer screens and questions from the website without a new APK.
// The phone side is android-src/AppUpdatePlugin.java.
const AppUpdate = isNative ? registerPlugin('AppUpdate') : null;
const BUILD = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : '0';

// Tells the phone that this copy of the app opened properly. Without this it goes back to the last good copy.
// Returns true when that has just happened.
export async function confirmCopyWorks() {
  try {
    return !!(await AppUpdate?.ready())?.wentBack;
  } catch {
    return false;
  }
}

// 'current', 'ready', 'needs-apk', 'skipped', or 'offline' when the website can't be reached
export async function checkForAppUpdate() {
  try {
    return (await AppUpdate.check({ site: SITE_URL, running: BUILD })).status;
  } catch {
    return 'offline';
  }
}

export const openAppUpdate = () => AppUpdate.restart();
