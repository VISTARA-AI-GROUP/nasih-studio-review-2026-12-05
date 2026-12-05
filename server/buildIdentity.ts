import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SOURCE_PATHS = [
  'server.ts', 'server', 'shared', 'src', 'scripts', 'index.html',
  'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json',
];

function fingerprint(root: string, roots: string[]): string | null {
  const files: string[] = [];
  const visit = (relative: string) => {
    const name = path.basename(relative);
    if ((relative !== '.' && name.startsWith('.')) || name === 'node_modules') return;
    const absolute = path.join(root, relative);
    if (!fs.existsSync(absolute)) return;
    const stat = fs.lstatSync(absolute);
    // Never follow a source symlink into credentials or unrelated workspace data.
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(absolute).sort()) visit(path.join(relative, child));
    } else if (stat.isFile()) files.push(relative);
  };
  for (const entry of roots) visit(entry);
  if (files.length === 0) return null;
  const hash = crypto.createHash('sha256');
  for (const relative of files.sort()) {
    const bytes = fs.readFileSync(path.join(root, relative));
    hash.update(relative.split(path.sep).join('/')).update('\0');
    hash.update(String(bytes.length)).update('\0').update(bytes).update('\0');
  }
  return hash.digest('hex');
}

/** Snapshot once at startup: identifies the actual runtime and actual served files. */
export function getBuildIdentity({ root, production }: { root: string; production: boolean }) {
  const sourceSha256 = fingerprint(root, SOURCE_PATHS);
  const clientSha256 = production ? fingerprint(path.join(root, 'dist'), ['.']) : null;
  let gitCommit: string | null = null;
  let gitDirty: boolean | null = null;
  try {
    const options = { cwd: root, encoding: 'utf8' as const, timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'] };
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], options).trim();
    if (/^[a-f0-9]{40,64}$/.test(sha)) {
      gitCommit = sha;
      gitDirty = Boolean(execFileSync('git', ['status', '--porcelain', '--untracked-files=normal', '--', ...SOURCE_PATHS], options).trim());
    }
  } catch { /* Imported Studio apps may have no .git; content fingerprints still work. */ }
  return {
    id: `NASIH-${sourceSha256?.slice(0, 12) || 'unknown'}-${production ? clientSha256?.slice(0, 12) || 'no-client' : 'dev'}`,
    sourceSha256, clientSha256, gitCommit, gitDirty,
    mode: production ? 'production' : 'development',
  };
}
