import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const tsc = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');

execFileSync(tsc, ['-p', 'tsconfig.client.json'], { cwd: root, stdio: 'inherit' });

const output = join(root, 'dist', '.client-tmp');
const modules = readdirSync(output)
  .filter((file) => file.endsWith('.js'))
  .sort()
  .map(
    (file) => `${JSON.stringify(`./${file}`)}: (exports,require)=>{\n${readFileSync(join(output, file), 'utf8')}\n}`,
  );
const wrapped = [
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
  `const modules = {${modules.join(',\n')}};`,
  'const cache = new Map();',
  'function load(id) {',
  '  if (!Object.hasOwn(modules, id)) return require(id);',
  '  if (cache.has(id)) return cache.get(id);',
  '  const exports = {};',
  '  cache.set(id, exports);',
  '  modules[id](exports, load);',
  '  return exports;',
  '}',
  'return load("./index.js"); } });',
  '',
].join('\n');

writeFileSync(join(root, 'dist', 'client.js'), wrapped, 'utf8');
rmSync(join(root, 'dist', '.client-tmp'), { recursive: true, force: true });
