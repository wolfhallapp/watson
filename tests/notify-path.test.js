// server/notify.js (12/15 Night Shift): the Oracle's PATH has no Windows folders when the watchdog starts her, so a
// bare 'powershell.exe' failed with ENOENT on every Windows notification. It now uses the full path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { powershellPath } from '../server/notify.js';

test('the full PowerShell path is used when it exists', () => {
  assert.equal(powershellPath({}, () => true), '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe');
});

test('falls back to PATH lookup when the full path is missing, and WATSON_POWERSHELL wins', () => {
  assert.equal(powershellPath({}, () => false), 'powershell.exe');
  assert.equal(powershellPath({ WATSON_POWERSHELL: '/x/pwsh.exe' }, () => true), '/x/pwsh.exe');
});
