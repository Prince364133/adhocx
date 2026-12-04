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
  const apiKey = (
    env.GOOGLE_MAPS_BROWSER_API_KEY ||
    env.GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();

  if (!apiKey) {
    throw new Error(
      'Google Maps browser key is missing. Set GOOGLE_MAPS_BROWSER_API_KEY in the environment or repository .env file.',
    );
  }

  const androidApiKey = (
    env.GOOGLE_MAPS_ANDROID_API_KEY ||
    env.GOOGLE_MAPS_API_KEY ||
    env.GOOGLE_MAPS_BROWSER_API_KEY ||
    ''
  ).trim();
  const androidPropertiesPath = path.join(
    appDir,
    'android',
    'local.properties',
  );
  if (androidApiKey && fs.existsSync(androidPropertiesPath)) {
    const existing = fs.readFileSync(androidPropertiesPath, 'utf8');
    const lines = existing
      .split(/\r?\n/)
      .filter((line) => !/^\s*googleMapsApiKey\s*=/.test(line));
    lines.push(`googleMapsApiKey=${androidApiKey}`);
    fs.writeFileSync(androidPropertiesPath, lines.join('\n'), 'utf8');
  }

  const configPath = path.join(appDir, 'web', 'maps-config.js');
  const config = `(() => {
  window.googleMapsReady = new Promise((resolve, reject) => {
    const callbackName = '__adhocxGoogleMapsReady';
    window[callbackName] = () => {
      delete window[callbackName];
      resolve();
    };

    const mapsScript = document.createElement('script');
    mapsScript.src = 'https://maps.googleapis.com/maps/api/js?key=' +
      encodeURIComponent(${JSON.stringify(apiKey)}) +
      '&libraries=places&loading=async&callback=' + callbackName + '&v=weekly';
    mapsScript.async = true;
    mapsScript.onerror = () => {
      reject(new Error('Google Maps JavaScript API failed to load.'));
    };
    document.head.appendChild(mapsScript);
  });
})();
`;

  fs.writeFileSync(configPath, config, { encoding: 'utf8', mode: 0o600 });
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
