const fs = require('fs');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '../..');

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};

  const values = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;

    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

function configureGoogleMaps() {
  const env = {
    ...readEnvFile(path.join(repoDir, '.env')),
    ...readEnvFile(path.join(appDir, '.env')),
    ...process.env,
  };

  const browserKey = (
    env.GOOGLE_MAPS_BROWSER_API_KEY ||
    env.GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
  const androidKey = (
    env.GOOGLE_MAPS_ANDROID_API_KEY ||
    env.GOOGLE_MAPS_API_KEY ||
    env.GOOGLE_MAPS_BROWSER_API_KEY ||
    ''
  ).trim();
  const iosKey = (
    env.GOOGLE_MAPS_IOS_API_KEY ||
    env.GOOGLE_MAPS_API_KEY ||
    env.GOOGLE_MAPS_ANDROID_API_KEY ||
    env.GOOGLE_MAPS_BROWSER_API_KEY ||
    ''
  ).trim();

  if (!browserKey && !androidKey && !iosKey) {
    throw new Error(
      'Google Maps API key is missing. Set GOOGLE_MAPS_API_KEY (or platform keys) in .env or environment.',
    );
  }

  // 1. Android local.properties placeholder
  const androidPropertiesPath = path.join(appDir, 'android', 'local.properties');
  if (androidKey) {
    const existing = fs.existsSync(androidPropertiesPath)
      ? fs.readFileSync(androidPropertiesPath, 'utf8')
      : '';
    const lines = existing
      .split(/\r?\n/)
      .filter((line) => line.length > 0 && !/^\s*googleMapsApiKey\s*=/.test(line));
    lines.push(`googleMapsApiKey=${androidKey}`);
    fs.writeFileSync(androidPropertiesPath, lines.join('\n') + '\n', { encoding: 'utf8', mode: 0o600 });
  }

  // 2. iOS Flutter Maps.xcconfig (included via Debug.xcconfig / Release.xcconfig -> Info.plist GMSApiKey)
  if (iosKey) {
    const iosConfigPath = path.join(appDir, 'ios', 'Flutter', 'Maps.xcconfig');
    fs.writeFileSync(iosConfigPath, `GOOGLE_MAPS_API_KEY=${iosKey}\n`, { encoding: 'utf8', mode: 0o600 });
  }

  // 3. Flutter Web runtime script loader (maps-config.js)
  if (browserKey) {
    const configPath = path.join(appDir, 'web', 'maps-config.js');
    const config = `(() => {
  const mapsScript = document.createElement('script');
  mapsScript.src = 'https://maps.googleapis.com/maps/api/js?key=' +
    encodeURIComponent(${JSON.stringify(browserKey)}) +
    '&libraries=places';
  mapsScript.async = true;
  mapsScript.defer = true;
  document.head.appendChild(mapsScript);
})();
`;
    fs.writeFileSync(configPath, config, { encoding: 'utf8', mode: 0o600 });
  }
}

if (require.main === module) {
  try {
    configureGoogleMaps();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = configureGoogleMaps;
