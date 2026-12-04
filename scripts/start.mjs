import { spawn } from 'node:child_process';

const development = process.argv.includes('--dev');
const args = development ? ['--import', 'tsx', 'server.ts'] : ['server.ts'];
// Managed Cloud secrets are supplied through its authenticated HTTP proxy.
// Preserve the configured proxy/CA settings and let supported Node versions use them.
if ((process.env.HTTPS_PROXY || process.env.HTTP_PROXY) && process.allowedNodeEnvironmentFlags.has('--use-env-proxy')) {
  args.unshift('--use-env-proxy');
}
const child = spawn(process.execPath, args, {
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: development ? 'development' : (process.env.NODE_ENV || 'production') },
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', (error) => { console.error(error.code || 'SERVER_START_FAILED'); process.exitCode = 1; });
child.on('exit', (code) => { process.exitCode = code ?? 1; });
