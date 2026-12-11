const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Resolves Firebase's google-services.json without storing API keys in Git:
 *  1. EAS Build file environment variable (`GOOGLE_SERVICES_JSON` = path to uploaded file)
 *  2. Raw JSON string in `GOOGLE_SERVICES_JSON` (written to a private temp file)
 *  3. Untracked local `./google-services.json` for local native builds
 */
function resolveGoogleServicesFile() {
  const envValue = process.env.GOOGLE_SERVICES_JSON?.trim();
  if (envValue) {
    if (fs.existsSync(envValue)) {
      return envValue;
    }
    if (envValue.startsWith('{')) {
      try {
        JSON.parse(envValue);
        const tmpPath = path.join(os.tmpdir(), 'school-management-google-services.json');
        fs.writeFileSync(tmpPath, envValue, { encoding: 'utf8', mode: 0o600 });
        return tmpPath;
      } catch {
        // Ignore malformed JSON env value
      }
    }
  }

  const localPath = path.join(__dirname, 'google-services.json');
  if (fs.existsSync(localPath)) {
    return './google-services.json';
  }

  return undefined;
}

module.exports = ({ config }) => {
  const googleServicesFile = resolveGoogleServicesFile();
  const android = { ...(config.android || {}) };

  if (googleServicesFile) {
    android.googleServicesFile = googleServicesFile;
  } else {
    delete android.googleServicesFile;
  }

  return {
    ...config,
    android,
  };
};
