import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(currentDir, '..');

/**
 * Parses a dotenv file into a key-value map without modifying process.env.
 * Supports comments (#), optional quotes, and CRLF/LF line endings.
 */
function parseDotEnvFile(filePath) {
  if (!existsSync(filePath)) {
    return {};
  }

  const parsed = {};
  const content = readFileSync(filePath, 'utf8');

  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    parsed[key] = value;
  }

  return parsed;
}

function toSingleQuotedLiteral(value) {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function buildEnvironmentSource(production, supabaseUrl, supabasePublishableKey) {
  return [
    "import { AppEnvironment } from './environment.model';",
    '',
    'export const environment: AppEnvironment = {',
    `  production: ${production ? 'true' : 'false'},`,
    `  supabaseUrl: ${toSingleQuotedLiteral(supabaseUrl)},`,
    `  supabasePublishableKey: ${toSingleQuotedLiteral(supabasePublishableKey)},`,
    '};',
    '',
  ].join('\n');
}

const baseEnv = parseDotEnvFile(resolve(projectRoot, '.env'));
const localEnv = parseDotEnvFile(resolve(projectRoot, '.env.local'));

const supabaseUrl =
  process.env['SUPABASE_URL'] ?? localEnv['SUPABASE_URL'] ?? baseEnv['SUPABASE_URL'] ?? '';
const supabasePublishableKey =
  process.env['SUPABASE_PUBLISHABLE_KEY'] ??
  localEnv['SUPABASE_PUBLISHABLE_KEY'] ??
  baseEnv['SUPABASE_PUBLISHABLE_KEY'] ??
  '';

writeFileSync(
  resolve(projectRoot, 'src/environments/environment.ts'),
  buildEnvironmentSource(true, supabaseUrl, supabasePublishableKey),
  'utf8',
);

writeFileSync(
  resolve(projectRoot, 'src/environments/environment.development.ts'),
  buildEnvironmentSource(false, supabaseUrl, supabasePublishableKey),
  'utf8',
);
