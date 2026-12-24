import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Why everything must stop, or null. A switch that cannot be read counts as on, and so does one whose folder is missing: its path is likely mistyped. */
export function stopped(file) {
  try { return readFileSync(file, 'utf8').trim() || 'no reason given'; } catch (e) {
    if (e.code !== 'ENOENT') return `the switch cannot be read (${e.code})`;
    return existsSync(dirname(file)) ? null : `the folder of the switch does not exist: ${dirname(file)}`;
  }
}
