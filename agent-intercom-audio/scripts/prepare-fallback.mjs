import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HELPER_ROOT } from './third-party.mjs';

// Prepares the package without a target: no binaries, models, or third-party notices, and the
// marker that makes the protocol version command report voice as unsupported (src/protocol.ts).
for (const name of ['bin', 'models', 'ThirdPartyNotices.md']) {
  rmSync(join(HELPER_ROOT, name), { recursive: true, force: true });
}
writeFileSync(
  join(HELPER_ROOT, 'FALLBACK_BUILD'),
  'This build has no binaries. It reports through the protocol version command that voice is not supported.\n',
);
