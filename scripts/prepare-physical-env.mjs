#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Prepara o ambiente físico isolado da Fase 2.3:
 * - D1 local próprio em /tmp/opencode/d2p3-physical-env (não reutiliza o browser-env);
 * - HTTPS com CA local para um hostname acessível no computador e no celular pela
 *   mesma rede (IP da LAN via <ip-com-hifens>.nip.io);
 * - RP_ID/Origin coerentes com o hostname, sem qualquer alteração de produção.
 */
const ROOT = resolve(import.meta.dirname, '..');
const ENV_DIR = '/tmp/opencode/d2p3-physical-env';
const PORT = 8790;
const PORTAL_PORT = 8791;
const WRANGLER = resolve(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const CONFIG_PATH = join(ENV_DIR, 'wrangler.physical.toml');
const SETUP_TOKEN = 'physical-local-setup-token';
const RP_NAME = 'Personal OS (validação física local)';

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: 'inherit' });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} falhou (${String(result.status)}).`);
  }
}

function capture(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) return '';
  return result.stdout.trim();
}

function captureBuffer(command, args) {
  const result = spawnSync(command, args);
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} falhou.`);
  return result.stdout;
}

function detectLanIp() {
  const route = capture('ip', ['-4', 'route', 'get', '1.1.1.1']);
  const fromRoute = /src\s+(\d+\.\d+\.\d+\.\d+)/u.exec(route)?.[1];
  if (fromRoute !== undefined && !fromRoute.startsWith('127.')) return fromRoute;
  const fromHost = capture('hostname', ['-I'])
    .split(/\s+/u)
    .find((value) => /^\d+\.\d+\.\d+\.\d+$/u.test(value) && !value.startsWith('127.'));
  if (fromHost !== undefined) return fromHost;
  throw new Error('Não foi possível detectar o IPv4 da rede local.');
}

function ensureSymlink(link, target) {
  if (existsSync(link)) {
    const stat = lstatSync(link);
    if (stat.isSymbolicLink() && readlinkSync(link) !== target) {
      rmSync(link, { force: true });
      symlinkSync(target, link);
      return;
    }
    if (stat.isSymbolicLink()) return;
    throw new Error(`${link} existe e não é um symlink; não será sobrescrito automaticamente.`);
  }
  symlinkSync(target, link);
}

function openssl(args) {
  run('openssl', args, ENV_DIR);
}

function ensureCerts(certDir, hostname, ip) {
  const caKey = join(certDir, 'ca.key');
  const caCert = join(certDir, 'ca.crt');
  const serverKey = join(certDir, 'server.key');
  const serverCert = join(certDir, 'server.crt');
  const extPath = join(certDir, 'server.ext');
  const csrPath = join(certDir, 'server.csr');

  if (!existsSync(caKey) || !existsSync(caCert)) {
    openssl([
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '30',
      '-keyout',
      caKey,
      '-out',
      caCert,
      '-subj',
      '/CN=Personal OS Local Test CA',
      '-addext',
      'basicConstraints=critical,CA:TRUE',
      '-addext',
      'keyUsage=critical,keyCertSign,cRLSign',
    ]);
  }

  // Regera o certificado do servidor se o IP/hostname mudou ou o certificado
  // não for mais válido para o CA local. O CA permanece estável entre reinícios.
  let needsServerCert = !existsSync(serverKey) || !existsSync(serverCert);
  if (!needsServerCert) {
    const verification = spawnSync('openssl', ['verify', '-CAfile', caCert, serverCert]);
    needsServerCert = verification.status !== 0;
  }
  if (!needsServerCert) {
    const san = capture('openssl', ['x509', '-in', serverCert, '-noout', '-ext', 'subjectAltName']);
    needsServerCert = !san.includes(`DNS:${hostname}`) || !san.includes(`IP Address:${ip}`);
  }

  if (needsServerCert) {
    writeFileSync(
      extPath,
      [
        'basicConstraints=CA:FALSE',
        'keyUsage=digitalSignature,keyEncipherment',
        'extendedKeyUsage=serverAuth',
        `subjectAltName=DNS:${hostname},IP:${ip}`,
        '',
      ].join('\n'),
    );
    openssl([
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      serverKey,
      '-out',
      csrPath,
      '-subj',
      `/CN=${hostname}`,
    ]);
    openssl([
      'x509',
      '-req',
      '-in',
      csrPath,
      '-CA',
      caCert,
      '-CAkey',
      caKey,
      '-CAcreateserial',
      '-out',
      serverCert,
      '-days',
      '30',
      '-sha256',
      '-extfile',
      extPath,
    ]);
  }

  run('openssl', ['verify', '-CAfile', caCert, serverCert], ENV_DIR);
  return { caKey, caCert, serverKey, serverCert };
}

function writeMobileConfig(caCertPem, outputPath, hostname) {
  const base64Der = caCertPem
    .replace(/-----BEGIN CERTIFICATE-----/gu, '')
    .replace(/-----END CERTIFICATE-----/gu, '')
    .replace(/\s+/gu, '');
  const uuid = '7f4f0b7e-2f0d-4b8e-9d7a-3a4b5c6d7e8f';
  const payload = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadCertificateFileName</key>
      <string>personal-os-local-ca.crt</string>
      <key>PayloadDescription</key>
      <string>CA local de teste do Personal OS (${hostname})</string>
      <key>PayloadDisplayName</key>
      <string>Personal OS Local Test CA</string>
      <key>PayloadIdentifier</key>
      <string>local.personal-os.test.ca.${uuid}</string>
      <key>PayloadType</key>
      <string>com.apple.security.root</string>
      <key>PayloadUUID</key>
      <string>${uuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadContent</key>
      <data>${base64Der}</data>
    </dict>
  </array>
  <key>PayloadDisplayName</key>
  <string>Personal OS — CA local de teste</string>
  <key>PayloadDescription</key>
  <string>Confia na CA local deste computador apenas para a validação física em rede local.</string>
  <key>PayloadIdentifier</key>
  <string>local.personal-os.test.profile</string>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>8a5e1c2d-3b4f-4c6a-9e8d-5f6a7b8c9d0e</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
  <key>PayloadRemovalDisallowed</key>
  <false/>
</dict>
</plist>
`;
  writeFileSync(outputPath, payload);
}

function prepareConfig(hostname) {
  let config = readFileSync(resolve(ROOT, 'apps/api/wrangler.local.example.toml'), 'utf8');
  const replacements = [
    [/RP_ID = "[^"]+"/, `RP_ID = "${hostname}"`],
    [/RP_NAME = "[^"]+"/, `RP_NAME = "${RP_NAME}"`],
    [/ORIGIN = "[^"]+"/, `ORIGIN = "https://${hostname}:${PORT}"`],
    [/SETUP_TOKEN = "[^"]+"/, `SETUP_TOKEN = "${SETUP_TOKEN}"`],
    [/CSRF_SECRET = "[^"]+"/, 'CSRF_SECRET = "physical-csrf-secret-not-for-production"'],
    [/IP_HASH_SALT = "[^"]+"/, 'IP_HASH_SALT = "physical-ip-salt-not-for-production"'],
    // Assets ficam numa cópia estável dentro do ambiente isolado; o teste de
    // atualização da PWA troca essa cópia entre versões locais.
    [/directory = "\.\.\/web\/dist"/, 'directory = "./assets"'],
  ];
  for (const [pattern, value] of replacements) {
    if (!pattern.test(config)) throw new Error(`Padrão não encontrado na config local: ${pattern}`);
    config = config.replace(pattern, value);
  }
  writeFileSync(CONFIG_PATH, config);
}

const args = process.argv.slice(2);
const reset = args.includes('--reset');
const skipBuild = args.includes('--skip-build');

mkdirSync(ENV_DIR, { recursive: true });
const ip = detectLanIp();
const hostname = `${ip.replaceAll('.', '-')}.nip.io`;

if (reset) {
  const stateDir = join(ENV_DIR, '.wrangler');
  if (existsSync(stateDir)) rmSync(stateDir, { recursive: true, force: true });
  console.log('Estado D1 local físico descartado (ambiente isolado).');
}

const certDir = join(ENV_DIR, 'certs');
mkdirSync(certDir, { recursive: true });
const certs = ensureCerts(certDir, hostname, ip);

ensureSymlink(join(ENV_DIR, 'src'), resolve(ROOT, 'apps/api/src'));
ensureSymlink(join(ENV_DIR, 'migrations'), resolve(ROOT, 'apps/api/migrations'));
ensureSymlink(join(ENV_DIR, 'web'), resolve(ROOT, 'apps/web'));

prepareConfig(hostname);

if (!skipBuild) {
  run('npm', ['run', 'build', '-w', '@personal-os/web'], ROOT);
}

const sourceDist = resolve(ROOT, 'apps/web/dist');
if (!existsSync(sourceDist)) throw new Error('Build web ausente em apps/web/dist.');
const assetsDir = join(ENV_DIR, 'assets');
rmSync(assetsDir, { recursive: true, force: true });
cpSync(sourceDist, assetsDir, { recursive: true });

run(
  process.execPath,
  [WRANGLER, 'd1', 'migrations', 'apply', 'DB', '--local', '--force', '--config', CONFIG_PATH],
  ENV_DIR,
);
run(
  process.execPath,
  [
    WRANGLER,
    'd1',
    'execute',
    'DB',
    '--local',
    '--yes',
    '--config',
    CONFIG_PATH,
    '--file',
    resolve(ROOT, 'packages/db/src/seed.sql'),
  ],
  ENV_DIR,
);

const caCertPem = readFileSync(certs.caCert, 'utf8');
writeMobileConfig(caCertPem, join(ENV_DIR, 'personal-os-local-ca.mobileconfig'), hostname);

// Chromium/Edge no Linux aceitam pinning do SPKI do certificado do servidor
// via --ignore-certificate-errors-spki-list, sem alterar o armazenamento de
// confiança do navegador pessoal. O perfil dedicado fica dentro do ambiente.
const publicKeyPem = captureBuffer('openssl', [
  'x509',
  '-in',
  certs.serverCert,
  '-pubkey',
  '-noout',
]);
const spkiDer = spawnSync('openssl', ['pkey', '-pubin', '-outform', 'der'], {
  input: publicKeyPem,
});
if (spkiDer.status !== 0) throw new Error('Não foi possível calcular o SPKI do certificado.');
const spkiHash = createHash('sha256').update(spkiDer.stdout).digest('base64');

const metadata = {
  phase: 'delivery-2-phase-3',
  createdAt: new Date().toISOString(),
  envDir: ENV_DIR,
  configPath: CONFIG_PATH,
  hostname,
  lanIp: ip,
  port: PORT,
  portalPort: PORTAL_PORT,
  appUrl: `https://${hostname}:${PORT}`,
  portalUrl: `http://${ip}:${PORTAL_PORT}`,
  rpId: hostname,
  origin: `https://${hostname}:${PORT}`,
  setupToken: SETUP_TOKEN,
  caCertPath: certs.caCert,
  caKeyPath: certs.caKey,
  serverCertPath: certs.serverCert,
  serverKeyPath: certs.serverKey,
  mobileConfigPath: join(ENV_DIR, 'personal-os-local-ca.mobileconfig'),
  spkiHash,
  browserProfileDir: join(ENV_DIR, 'edge-profile'),
  dataDir: join(ENV_DIR, '.wrangler/state'),
  version: '0.1.0',
};
writeFileSync(join(ENV_DIR, 'environment.json'), `${JSON.stringify(metadata, null, 2)}\n`);

console.log(`\nAmbiente físico isolado preparado em ${ENV_DIR}`);
console.log(`URL no computador e no celular (mesma rede): ${metadata.appUrl}`);
console.log(`Portal do certificado local: ${metadata.portalUrl}`);
console.log(`RP_ID: ${metadata.rpId}`);
console.log(`Origin: ${metadata.origin}`);
console.log(`Token de setup local: ${SETUP_TOKEN}`);
console.log(`SPKI pin para navegador dedicado: ${spkiHash}`);
console.log('Inicie com: node scripts/start-physical-env.mjs');
