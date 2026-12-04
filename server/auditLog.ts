import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface AuditEntry {
  at: string;
  actor: string;
  action: string;
  version: string;
  details: Record<string, string | number | boolean>;
}
const directory = () => path.resolve(process.env.HAGATI_DATA_DIR || 'data');
const file = () => path.join(directory(), 'audit.ndjson');
export const auditActor = (accountId: string) => crypto.createHash('sha256').update(accountId).digest('hex');

export function recordAudit(accountId: string, action: string, details: AuditEntry['details']): void {
  fs.mkdirSync(directory(), { recursive: true });
  const entry: AuditEntry = { at: new Date().toISOString(), actor: auditActor(accountId), action, version: 'NASIH-JUDGE-V2-2026-12-04', details };
  fs.appendFileSync(file(), JSON.stringify(entry) + '\n', { mode: 0o600 });
  // No prompt, medical text, credential, email or request body is written to console.
  console.info(JSON.stringify({ event: 'nasih_audit', ...entry }));
}

export function readOwnAudit(accountId: string): AuditEntry[] {
  if (!fs.existsSync(file())) return [];
  const actor = auditActor(accountId);
  return fs.readFileSync(file(), 'utf8').split('\n').filter(Boolean).flatMap(line => {
    try { const entry = JSON.parse(line) as AuditEntry; return entry.actor === actor ? [entry] : []; }
    catch { return []; }
  }).slice(-100);
}
