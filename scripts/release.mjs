#!/usr/bin/env node
/**
 * Cut a production release without opening GitHub.
 *
 *   npm run release -- 2026.12.18
 *   npm run release -- v2026.12.18 --dry-run
 *
 * The script refuses to work from a dirty tree or from a branch other than main, checks that
 * main is not behind origin/main, runs the unit tests and type check, creates an annotated
 * `v*` tag and pushes it. Pushing the tag triggers `.github/workflows/deploy.yml` (hosting,
 * Pages and the ruleset attempt); pushing main alone only runs CI.
 */
import { execFileSync } from 'node:child_process';
import process from 'node:process';

function capture(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8' }).trim();
}

function run(cmd, args) {
  execFileSync(cmd, args, { stdio: 'inherit' });
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
const flags = rawArgs.filter((arg) => arg.startsWith('--'));
const positional = rawArgs.filter((arg) => !arg.startsWith('--'));
const dryRun = flags.includes('--dry-run');
const skipChecks = flags.includes('--no-checks');

if (positional.length !== 1 || flags.some((flag) => !['--dry-run', '--no-checks'].includes(flag))) {
  console.error('Uso: npm run release -- <version> [--dry-run] [--no-checks]');
  console.error('Ejemplo: npm run release -- 2026.12.18   (la etiqueta será v2026.12.18)');
  process.exit(2);
}

let version = positional[0].trim();
if (!version.startsWith('v')) version = `v${version}`;
if (!/^v\d+(\.\d+){2,3}(-[0-9A-Za-z.-]+)?$/.test(version)) {
  fail(`versión inválida «${positional[0]}»: usa algo como 2026.12.18 o v2026.12.18`);
}

const tag = version;

try {
  capture('git', ['rev-parse', '--is-inside-work-tree']);
} catch {
  fail('esto no es un repositorio git');
}

const status = capture('git', ['status', '--porcelain']);
if (status) {
  fail('el árbol de trabajo no está limpio; commitea o guarda los cambios antes de liberar');
}

const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch !== 'main') {
  fail(`estás en «${branch}»; integra tu rama en main y vuelve a lanzar el release`);
}

try {
  capture('git', ['fetch', 'origin', 'main', '--tags', '--quiet']);
} catch {
  fail('no se pudo consultar origin; comprueba la red y la clave de despliegue');
}

const head = capture('git', ['rev-parse', 'HEAD']);
const remoteMain = capture('git', ['rev-parse', 'origin/main']);

function isAncestor(ancestor, descendant) {
  try {
    capture('git', ['merge-base', '--is-ancestor', ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
}

if (head !== remoteMain) {
  if (isAncestor(head, remoteMain)) {
    fail('main está por detrás de origin/main; haz git pull --ff-only y vuelve a lanzar el release');
  }
  if (!isAncestor(remoteMain, head)) {
    fail('main y origin/main han divergido; intégralos antes de liberar');
  }
}

try {
  capture('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`]);
  fail(`la etiqueta ${tag} ya existe en local`);
} catch {
  // No existe: es lo que queremos.
}

const remoteTag = capture('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`]);
if (remoteTag) fail(`la etiqueta ${tag} ya existe en origin`);

if (!skipChecks) {
  console.log('release: ejecutando pruebas y comprobación de tipos...');
  run(npm, ['test']);
  run(npm, ['run', 'lint']);
}

const ahead = head !== remoteMain;
if (dryRun) {
  console.log(`release: dry-run OK`);
  console.log(`  rama: main @ ${head.slice(0, 12)}`);
  if (ahead) console.log('  se haría git push origin main (main va por delante de origin/main)');
  console.log(`  se crearía la etiqueta anotada ${tag}`);
  console.log(`  se haría git push origin refs/tags/${tag}`);
  console.log('  al subir la etiqueta se dispara .github/workflows/deploy.yml');
  process.exit(0);
}

if (ahead) {
  console.log('release: main va por delante de origin/main; subiendo main primero...');
  run('git', ['push', 'origin', 'main']);
}

try {
  run('git', ['tag', '-a', tag, '-m', `Release ${tag}`]);
} catch {
  fail(`no se pudo crear la etiqueta ${tag}`);
}

try {
  run('git', ['push', 'origin', `refs/tags/${tag}`]);
} catch {
  fail(`no se pudo subir la etiqueta ${tag}; la etiqueta local existe: bórrala con git tag -d ${tag} si quieres reintentar`);
}

const sha = capture('git', ['rev-parse', '--short', 'HEAD']);
console.log(`release: ${tag} publicada sobre ${sha}; el workflow Deploy se ha disparado.`);
