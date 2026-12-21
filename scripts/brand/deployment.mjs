// Public service locations only. Credentials belong in server environment variables.
export const serviceNames = ['apiUrl', 'wsUrl', 'appUrl', 'assetUrl', 'collabUrl', 'githubApiUrl', 'updateUrl', 'cliDownloadUrl', 'cliInstallerUrl', 'cliWindowsInstallerUrl', 'cliReleaseApiUrl', 'cliReleaseDownloadUrl', 'themeRegistryUrl', 'telemetryUrl', 'analyticsUrl', 'cloudUrl', 'voiceModelUrl', 'skillRegistryUrl', 'toolkitLogoUrl'];
export const featureNames = ['googleLogin', 'emailLogin', 'updates', 'cliRepair', 'telemetry', 'analytics', 'themes', 'cloud', 'github', 'voiceDownloads', 'skills', 'apps'];
export function isUpstreamURL(raw) {
  const u = new URL(raw);
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'multica.ai' || host.endsWith('.multica.ai') || host === 'copilothub.ai' || host.endsWith('.copilothub.ai')) return true;
  return ['github.com', 'api.github.com', 'raw.githubusercontent.com', 'ghcr.io'].includes(host) && /(?:^|\/)multica-ai(?:\/|$)/i.test(u.pathname);
}
export function deploymentConfig(raw = {}, custom = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('deployment must be an object');
  for (const key of Object.keys(raw)) if (!['mode', 'services', 'features'].includes(key)) throw new Error(`Unknown deployment field: ${key}`);
  const mode = raw.mode ?? (custom ? 'independent' : 'upstream');
  if (!['independent', 'upstream'].includes(mode)) throw new Error('deployment.mode must be independent or upstream');
  const independent = mode === 'independent';
  const services = {};
  const features = {};
  for (const [value, allowed, label] of [[raw.services ?? {}, serviceNames, 'services'], [raw.features ?? {}, featureNames, 'features']]) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`deployment.${label} must be an object`);
    for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`Unknown deployment.${label} field: ${key}`);
  }
  for (const name of serviceNames) {
    const value = raw.services?.[name] ?? '';
    if (typeof value !== 'string') throw new Error(`deployment.services.${name} must be a URL or empty string`);
    if (value) {
      const u = new URL(value);
      if (!(name === 'wsUrl' ? ['ws:', 'wss:'] : ['http:', 'https:']).includes(u.protocol) || u.username || u.password || u.hash || u.search) throw new Error(`Invalid deployment.services.${name}`);
      if (independent && isUpstreamURL(value)) throw new Error(`Official upstream URL is not allowed for ${name}`);
    }
    services[name] = value.replace(/\/+$/, '');
  }
  for (const name of featureNames) {
    const value = raw.features?.[name] ?? !independent;
    if (typeof value !== 'boolean') throw new Error(`deployment.features.${name} must be boolean`);
    features[name] = value;
  }
  return { mode, independent, services, features };
}
