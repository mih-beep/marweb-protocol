// Adjusts the Android project that `npx cap add android` generates (it is not
// versioned). Running it twice changes nothing more.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

function edit(path, change) {
  const before = readFileSync(at(path), 'utf8');
  const after = change(before);
  if (after !== before) writeFileSync(at(path), after);
  return after;
}

mkdirSync(at('android/app/src/main/res/xml'), { recursive: true });
copyFileSync(at('overlay/network_security_config.xml'), at('android/app/src/main/res/xml/network_security_config.xml'));

const manifest = edit('android/app/src/main/AndroidManifest.xml', (xml) => {
  let next = xml;
  if (!next.includes('android:networkSecurityConfig')) {
    next = next.replace('<application', '<application\n        android:networkSecurityConfig="@xml/network_security_config"');
  }
  // Copies and private keys stay out of Android's cloud backup.
  return next.replace('android:allowBackup="true"', 'android:allowBackup="false"');
});
for (const expected of ['android:networkSecurityConfig', 'android:allowBackup="false"', 'android.permission.INTERNET']) {
  if (!manifest.includes(expected)) throw new Error(`AndroidManifest.xml: ${expected} is missing`);
}

const variables = edit('android/variables.gradle', (gradle) => gradle.replace(/minSdkVersion = \d+/, 'minSdkVersion = 26'));
if (!variables.includes('minSdkVersion = 26')) throw new Error('variables.gradle: minSdkVersion was not set');
