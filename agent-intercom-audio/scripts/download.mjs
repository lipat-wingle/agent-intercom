import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function sha256Of(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

// Downloads `url` to `destination` and fails unless the content has the pinned SHA-256. A file that
// is already in place with the pinned hash is reused.
export async function downloadVerified(url, sha256, destination) {
  if (existsSync(destination) && sha256Of(readFileSync(destination)) === sha256) {
    return;
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download of ${url} failed with HTTP ${response.status}`);
  }
  const content = Buffer.from(await response.arrayBuffer());
  const actual = sha256Of(content);
  if (actual !== sha256) {
    throw new Error(`SHA-256 of ${url} is ${actual}, expected ${sha256}`);
  }
  mkdirSync(dirname(destination), { recursive: true });
  const partial = `${destination}.part`;
  writeFileSync(partial, content);
  renameSync(partial, destination);
}
