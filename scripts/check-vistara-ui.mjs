import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const root=process.cwd();
const manifest=JSON.parse(fs.readFileSync('docs/vistara-ui/manifest.json','utf8'));
for(const [name,sha] of Object.entries(manifest.assets)) {
  if(hash(path.join(root,'public/assets/identity',name))!==sha)throw Error(`Identity asset changed: ${name}`);
}
for(const [name,sha] of Object.entries(manifest.uiFiles)) {
  if(hash(path.join(root,'src/vistara-ui',name))!==sha)throw Error(`Shared UI drift: ${name}`);
}
for(const other of process.argv.slice(2)) {
 for(const name of Object.keys(manifest.uiFiles)) {
  if(hash(path.join(other,'src/vistara-ui',name))!==manifest.uiFiles[name])throw Error(`Consumer drift: ${other}/${name}`);
 }
}
console.log('PASS original identity assets and pinned WABOTI-derived family UI');
