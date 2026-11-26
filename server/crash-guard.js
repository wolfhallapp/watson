// The Oracle's crash guard (night shift 2026-11-26).
// The free voices (kokoro-js) load the phonemizer package, an Emscripten build that adds its own
// process handlers: every uncaught exception and every unhandled promise rejection anywhere in the
// Oracle is re-thrown from inside phonemizer.js. Node then prints one 65 KB minified line, loses the
// real error, and exits with code 7. That hid three crashes on 11/24-11/25.
// installCrashGuard() logs the real error with its stack instead. A stray rejected promise (a poller's
// fetch) is logged and the Oracle keeps running; an uncaught exception is logged and the process exits 1
// so run.sh restarts it cleanly. withoutForeignCrashHandlers() runs an import and removes any
// uncaughtException/unhandledRejection handler it added (only those; ours and anyone else's stay).
import fs from 'node:fs';

const EVENTS = ['uncaughtException', 'unhandledRejection'];

/** One readable description of whatever was thrown (an Error's stack, or the value itself). */
export function describeError(err) {
  if (err instanceof Error) return err.stack || `${err.name}: ${err.message}`;
  try { return typeof err === 'string' ? err : (JSON.stringify(err) ?? String(err)); } catch { return String(err); }
}

// Written straight to stderr: if the crash is an EPIPE on stdout, console.log would just throw again.
function defaultLog(line) {
  try { fs.writeSync(2, line + '\n'); } catch { /* nowhere left to write */ }
}

let installed = null;

/**
 * Adds the Oracle's own handlers once. Returns them (for tests).
 * @param {{ log?: (line: string) => void, exit?: (code: number) => void, now?: () => Date }} [opts]
 */
export function installCrashGuard({ log = defaultLog, exit = (code) => process.exit(code), now = () => new Date() } = {}) {
  if (installed) return installed;
  const stamp = () => now().toISOString();
  const onException = (err) => {
    log(`  [crash] ${stamp()} uncaught exception, the Oracle will restart:\n${describeError(err)}`);
    exit(1);
  };
  const onRejection = (reason) => {
    log(`  [crash] ${stamp()} unhandled promise rejection (kept running):\n${describeError(reason)}`);
  };
  process.on('uncaughtException', onException);
  process.on('unhandledRejection', onRejection);
  installed = { onException, onRejection };
  return installed;
}

/** For tests: take the guard's handlers off again. */
export function uninstallCrashGuard() {
  if (!installed) return;
  process.off('uncaughtException', installed.onException);
  process.off('unhandledRejection', installed.onRejection);
  installed = null;
}

/** Runs fn (an import) and removes any crash handler it added to the process. Returns fn's result. */
export async function withoutForeignCrashHandlers(fn) {
  const before = Object.fromEntries(EVENTS.map((e) => [e, new Set(process.listeners(e))]));
  try {
    return await fn();
  } finally {
    for (const e of EVENTS) {
      for (const l of process.listeners(e)) if (!before[e].has(l)) process.off(e, l);
    }
  }
}
