// Settings use the SHELLPHONE_ prefix. The original ASK_SEAN_ names still work
// so existing installs keep ringing.
const LEGACY = 'ASK_SEAN_';
const PREFIX = 'SHELLPHONE_';

export function setting(env, key) {
  return env[PREFIX + key] || env[LEGACY + key] || undefined;
}

export function agentSlug(env) {
  const usesLegacy = Object.keys(env).some(k => k.startsWith(LEGACY) && env[k]);
  const raw = env[PREFIX + 'AGENT'] || (usesLegacy ? 'sean' : 'agent');
  const slug = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!slug || slug.length > 32) throw new Error('SHELLPHONE_AGENT must be 1-32 letters, numbers or underscores');
  return slug;
}

export function toolNames(slug) {
  return { ask: `ask_${slug}`, get: `get_${slug}_task` };
}

export function agentLabel(slug) {
  return slug.split('_').map(part => part[0].toUpperCase() + part.slice(1)).join(' ');
}
