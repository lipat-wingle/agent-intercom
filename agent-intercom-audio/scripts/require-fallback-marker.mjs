import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { HELPER_ROOT } from './third-party.mjs';

// Runs before `npm run package`, which packages the helper without a target. Without the marker, that
// package would report voice as supported on every platform, with whatever bin/ holds.
if (!existsSync(join(HELPER_ROOT, 'FALLBACK_BUILD'))) {
  console.error(
    'FALLBACK_BUILD is missing. Run `node scripts/prepare-fallback.mjs` to package the helper without a target, or `npx vsce package --target <target>` after building for a target.',
  );
  process.exit(1);
}
