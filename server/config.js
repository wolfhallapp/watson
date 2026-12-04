// The Oracle configuration. Values come from .env in the project root (created on
// first run) and can be overridden by real environment variables.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'data');
const ENV_FILE = path.join(ROOT, '.env');

fs.mkdirSync(DATA_DIR, { recursive: true });

// First run: create .env with a random access token so the Oracle is never
// reachable without one (it can run commands on this machine).
if (!fs.existsSync(ENV_FILE)) {
  const token = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(ENV_FILE, [
    '# the Oracle settings. Restart the Oracle after changing these.',
    '# Anyone with this token can control the Oracle. Keep it private.',
    `WATSON_TOKEN=${token}`,
    'WATSON_PORT=8787',
    '# The project the Oracle codes in by default (a WSL path).',
    `WATSON_PROJECT_DIR=${path.join(os.homedir(), 'projects', 'wolf-hall-app')}`,
    'WATSON_MODEL=claude-opus-5-5',
    '# low | medium | high | xhigh | max',
    'WATSON_EFFORT=high',
    '# default | acceptEdits | auto  (risky actions always need your OK either way)',
    'WATSON_PERMISSION_MODE=acceptEdits',
    '# Optional: stop a single request once it has cost this many US dollars.',
    'WATSON_MAX_BUDGET_USD=',
    '# Optional: set to use an Anthropic API key instead of your Claude Code login.',
    '# ANTHROPIC_API_KEY=',
    '',
  ].join('\n'), { mode: 0o600 });
}
process.loadEnvFile(ENV_FILE);

const env = (k, d) => (process.env[k] && process.env[k].trim()) || d;

export const config = {
  token: env('WATSON_TOKEN'),
  // Optional (12/4): a token for the kitchen TV alone. It may read /tv/* (the TV's own pictures and state) and nothing
  // else: never the TV control room, never a change. Unset: the TV uses WATSON_TOKEN as before.
  tvToken: env('WATSON_TV_TOKEN', ''),
  port: Number(env('WATSON_PORT', '8787')),
  // Bind to loopback only. Remote access goes through a tunnel, never an open port.
  host: '127.0.0.1',
  projectDir: env('WATSON_PROJECT_DIR', path.join(os.homedir(), 'projects', 'wolf-hall-app')),
  model: env('WATSON_MODEL', 'claude-opus-5-5'),
  effort: env('WATSON_EFFORT', 'high'),
  permissionMode: env('WATSON_PERMISSION_MODE', 'acceptEdits'),
  maxBudgetUsd: env('WATSON_MAX_BUDGET_USD') ? Number(env('WATSON_MAX_BUDGET_USD')) : undefined,
  // How long the Oracle waits for a yes/no before treating it as "no".
  approvalTimeoutMs: 10 * 60 * 1000,
  // Past this many tokens of conversation, the next message starts a fresh one (2026-10-30: the
  // Oracle's conversation reached 658K tokens, so every reply was slow, costly, and timed out).
  contextLimit: Number(env('WATSON_CONTEXT_LIMIT', '250000')),
  // Ride out Starlink slow spells and dropouts instead of failing (2026-10-30). Passed to Claude's engine.
  claudeMaxRetries: env('WATSON_CLAUDE_MAX_RETRIES', '15'),
  apiTimeoutMs: env('WATSON_API_TIMEOUT_MS', '900000'), // 15 min per request
  // Trust mode (default on, per Horace 2026-10-25): only sending messages to other
  // people and deleting things need a tap. Set WATSON_TRUST=off for the full gate.
  trust: env('WATSON_TRUST', 'on') !== 'off',
  // The Architect's workshop: drafts, listings and research notes for the Construct (Windows side, so Horace can open them).
  workshopDir: env('ARCHITECT_WORKSHOP', '/mnt/c/Users/Owner/Documents/construct'),
  // Financial Modeling Prep for the Keymaster (2026-11-04): FMP_API_KEY in .env, or in keyFile (`FMP_API_KEY=...`).
  fmp: { keyFile: env('FMP_KEY_FILE', path.join(os.homedir(), '.config', 'wolf-hall-secrets', 'fmp.env')) },
  // ElevenLabs voice. The key is read from ELEVENLABS_API_KEY or from keyFile
  // (shared with the Wolf Hall sound-effects work), so it isn't copied into .env.
  tts: {
    keyFile: env('ELEVENLABS_KEY_FILE', path.join(os.homedir(), '.config', 'wolf-hall-secrets', 'elevenlabs.env')),
    voiceId: env('WATSON_TTS_VOICE', 'EXAVITQu4vr4xnSDxMaL'), // Sarah: mature, warm, reassuring (the Oracle, 2026-10-25; was Brian)
    model: env('WATSON_TTS_MODEL', 'eleven_flash_v2_5'), // fast, and half the characters of the full models
  },
};

if (!config.token || config.token.length < 16) {
  throw new Error('WATSON_TOKEN in .env is missing or too short (need 16+ characters).');
}
if (!['default', 'acceptEdits', 'auto'].includes(config.permissionMode)) {
  throw new Error(`WATSON_PERMISSION_MODE must be default, acceptEdits or auto (got "${config.permissionMode}").`);
}
