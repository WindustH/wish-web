#!/usr/bin/env node
// Test-only entry point. The production Vite build does not import this module.
import { spawn } from 'node:child_process';
import { access, readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, sep } from 'node:path';
import { appRoot, webRoot, webSource } from './source.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const frontend = resolve(here, 'frontend');
const register = resolve(here, 'register.mjs');
const [command = 'unit', ...arguments_] = process.argv.slice(2);
const browserSuites = JSON.parse(await readFile(resolve(here, 'browser-suites.json'), 'utf8'));

async function run(args, { continueOnFailure = false } = {}) {
  const child = spawn(process.execPath, ['--import', register, ...args], {
    cwd: webRoot,
    env: { ...process.env, WISH_WEB_REPO: webRoot, WISH_APP_REPO: appRoot },
    stdio: 'inherit',
  });
  const stop = (signal) => child.kill(signal);
  const interrupt = () => stop('SIGINT'),
    terminate = () => stop('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    const code = await new Promise((accept, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        if (signal) console.error(`Check process terminated by ${signal}: ${args.join(' ')}`);
        accept(code ?? 1);
      });
    });
    if (code && !continueOnFailure) process.exit(code);
    return code;
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  }
}
function fixture(name) {
  const path = resolve(frontend, name);
  if (!path.startsWith(frontend + sep) || !/\.(?:mjs|test\.ts)$/.test(path))
    throw Error(`Unknown frontend check: ${name}`);
  return path;
}
try {
  await access(webSource('node_modules/vue/package.json')).catch(() => {
    throw Error(`Install wish-web dependencies first: cd ${webRoot} && ./pnpmw install --frozen-lockfile`);
  });
  if (command === 'unit') {
    const tests = arguments_.length
      ? arguments_
      : (await readdir(frontend)).filter((name) => name.endsWith('.test.ts')).sort();
    if (!tests.length) throw Error('No unit tests selected');
    await run(['--test', ...tests.map(fixture)]);
  } else if (command === 'browser') {
    const files = (await readdir(frontend)).filter((name) => /(?:-browser.*|-regression)\.mjs$/.test(name)).sort();
    const registered = Object.keys(browserSuites).sort();
    if (JSON.stringify(files) !== JSON.stringify(registered))
      throw Error('Browser inventory changed: classify every check in tests/browser-suites.json');
    const [selection = 'ci'] = arguments_;
    const tiers = ['ci', 'extended', 'portable', 'hardware'];
    const separator = arguments_.indexOf('--');
    const extra = separator < 0 ? [] : arguments_.slice(separator + 1);
    if (!Object.values(browserSuites).every((tier) => ['ci', 'extended', 'hardware'].includes(tier)))
      throw Error('Unknown browser suite tier');
    const checks = tiers.includes(selection)
      ? registered.filter((name) =>
          selection === 'portable' ? browserSuites[name] !== 'hardware' : browserSuites[name] === selection,
        )
      : arguments_.slice(0, separator < 0 ? undefined : separator);
    if (extra.length && checks.length !== 1) throw Error('Script arguments require one named browser check');
    if (!checks.length) throw Error('No browser checks selected');
    const failed = [];
    for (const name of checks) {
      if (!browserSuites[name]) throw Error(`Unregistered browser check: ${name}`);
      let args = extra;
      if (name === 'android-back-regression.mjs' && !args.length) {
        if (!process.env.ANDROID_BASE_URL || !process.env.ANDROID_TAB_ID)
          throw Error('Android requires ANDROID_BASE_URL and ANDROID_TAB_ID (or -- <url> <tab>)');
        args = [process.env.ANDROID_BASE_URL, process.env.ANDROID_TAB_ID];
      }
      if (name.startsWith('video-') && browserSuites[name] === 'hardware') {
        if (!process.env.VIDEO_SAMPLE) throw Error(`${name} requires VIDEO_SAMPLE`);
        await access(process.env.VIDEO_SAMPLE);
      }
      console.log(`Browser: ${name}`);
      if (await run([fixture(name), ...args], { continueOnFailure: true })) failed.push(name);
    }
    if (failed.length) throw Error(`Browser checks failed (${failed.length}/${checks.length}): ${failed.join(', ')}`);
    console.log(`Browser checks passed: ${checks.length}`);
  } else if (command === 'benchmark') {
    await run([resolve(here, 'benchmarks/markdown-source-map.mjs')]);
  } else if (command === 'boundaries') {
    await run([resolve(frontend, 'check-boundaries.mjs')]);
  } else if (command === 'api') {
    await run([resolve(frontend, 'selftest-api.ts'), ...arguments_]);
  } else if (command === 'script') {
    const [name, ...args] = arguments_;
    if (!name) throw Error('script needs a file under tests/');
    const script = resolve(here, name);
    if (!script.startsWith(here) || !script.endsWith('.mjs')) throw Error('Expected an .mjs file in tests/');
    await run([script, ...args]);
  } else if (command === 'typecheck') {
    const config = resolve(here, 'tsconfig.json');
    await run([fileURLToPath(webSource('node_modules/vue-tsc/bin/vue-tsc.js')), '--noEmit', '--project', config]);
  } else {
    throw Error(
      'Usage: node tests/run.mjs unit [file.test.ts] | browser [ci|extended|portable|hardware|file.mjs... [-- args]] | benchmark | typecheck | boundaries | api [url] | script <file> [args...]',
    );
  }
} catch (error) {
  console.error(`Web checks: ${error.message}`);
  process.exitCode = 1;
}
