// Runs after `cap add android`: adds the print plugin, camera permission, icons and version.
import fs from 'node:fs';
import path from 'node:path';

const { appId } = JSON.parse(fs.readFileSync('capacitor.config.json', 'utf8'));
const main = 'android/app/src/main';
const javaDir = path.join(main, 'java', ...appId.split('.'));
fs.mkdirSync(javaDir, { recursive: true });
for (const file of fs.readdirSync('native-android/java')) {
  const source = fs.readFileSync(path.join('native-android/java', file), 'utf8');
  fs.writeFileSync(path.join(javaDir, file), source.replaceAll('__PACKAGE__', appId));
}

fs.cpSync('native-android/res', path.join(main, 'res'), { recursive: true, force: true });

const manifestPath = path.join(main, 'AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android.permission.CAMERA')) {
  manifest = manifest.replace(
    '</manifest>',
    '    <uses-permission android:name="android.permission.CAMERA" />\n' +
      '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>'
  );
  fs.writeFileSync(manifestPath, manifest);
}

const gradlePath = 'android/app/build.gradle';
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const code = Number(process.env.GITHUB_RUN_NUMBER || 1);
const gradle = fs
  .readFileSync(gradlePath, 'utf8')
  .replace(/versionCode \d+/, `versionCode ${code}`)
  .replace(/versionName "[^"]*"/, `versionName "${version}"`);
fs.writeFileSync(gradlePath, gradle);
console.log(`Android ready: ${appId} ${version} (${code})`);
