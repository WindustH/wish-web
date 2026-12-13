// Nerd Font v3 glyphs verified against Wish's bundled 'Maple Mono NF CN' font.

export interface NerdIconSpec {
  glyph: string;
  color?: string;
}

const FOLDER_CLOSED: NerdIconSpec = { glyph: '\uE5FF', color: '#6b88a8' };
const FOLDER_OPEN: NerdIconSpec = { glyph: '\uE5FE', color: '#6b88a8' };
const FOLDER_GIT: NerdIconSpec = { glyph: '\uE5FB', color: '#e05538' };
const FOLDER_CONFIG: NerdIconSpec = { glyph: '\uE5FC', color: '#6b88a8' };
const FOLDER_NODE: NerdIconSpec = { glyph: '\uE5FA', color: '#689f63' };

const FILE_DEFAULT: NerdIconSpec = { glyph: '\u{F0224}' };
const FILE_TEXT: NerdIconSpec = { glyph: '\u{F0219}' };
const FILE_BINARY: NerdIconSpec = { glyph: '\uEAE8' };
const FILE_LOCK: NerdIconSpec = { glyph: '\uF023', color: '#a89984' };
const FILE_CONFIG: NerdIconSpec = { glyph: '\uE615', color: '#7f9199' };
const FILE_ENV: NerdIconSpec = { glyph: '\uF462', color: '#d4a238' };
const FILE_LICENSE: NerdIconSpec = { glyph: '\uE60A', color: '#cca33a' };
const FILE_DIFF: NerdIconSpec = { glyph: '\uF440', color: '#58a66e' };
const FILE_LOG: NerdIconSpec = { glyph: '\uF18D', color: '#8b949e' };
const FILE_CSV: NerdIconSpec = { glyph: '\uF1C3', color: '#4da865' };
const FILE_PDF: NerdIconSpec = { glyph: '\uF1C1', color: '#e05d68' };
const FILE_SVG: NerdIconSpec = { glyph: '\u{F0721}', color: '#e89d35' };
const FILE_IMAGE: NerdIconSpec = { glyph: '\uE60D', color: '#a876cf' };
const FILE_VIDEO: NerdIconSpec = { glyph: '\u{F022B}', color: '#e88b35' };
const FILE_AUDIO: NerdIconSpec = { glyph: '\u{F0223}', color: '#de4d86' };
const FILE_ARCHIVE: NerdIconSpec = { glyph: '\uF1C6', color: '#d49a35' };
const FILE_FONT: NerdIconSpec = { glyph: '\uF031', color: '#d96459' };
const FILE_WEBSITE: NerdIconSpec = { glyph: '\uF0AC', color: '#4e95d9' };

const ICON_VUE: NerdIconSpec = { glyph: '\u{F0844}', color: '#41b883' };
const ICON_TS: NerdIconSpec = { glyph: '\uE628', color: '#3178c6' };
const ICON_TSCONFIG: NerdIconSpec = { glyph: '\uE69D', color: '#3178c6' };
const ICON_REACT: NerdIconSpec = { glyph: '\uE7BA', color: '#38a5c9' };
const ICON_JS: NerdIconSpec = { glyph: '\uE60C', color: '#d6aa3b' };
const ICON_RUST: NerdIconSpec = { glyph: '\uE7A8', color: '#de6b48' };
const ICON_PYTHON: NerdIconSpec = { glyph: '\uE73C', color: '#4b8bbe' };
const ICON_GO: NerdIconSpec = { glyph: '\uE65E', color: '#00add8' };
const ICON_C: NerdIconSpec = { glyph: '\uE61E', color: '#599eff' };
const ICON_CPP: NerdIconSpec = { glyph: '\uE61D', color: '#e0557e' };
const ICON_CSHARP: NerdIconSpec = { glyph: '\u{F031B}', color: '#8a52c7' };
const ICON_JAVA: NerdIconSpec = { glyph: '\uE738', color: '#e07038' };
const ICON_KOTLIN: NerdIconSpec = { glyph: '\uE634', color: '#9c6eff' };
const ICON_SWIFT: NerdIconSpec = { glyph: '\uE755', color: '#e85a3c' };
const ICON_RUBY: NerdIconSpec = { glyph: '\uE739', color: '#cc4038' };
const ICON_PHP: NerdIconSpec = { glyph: '\uE73D', color: '#7c88bf' };
const ICON_LUA: NerdIconSpec = { glyph: '\uE620', color: '#51a0cf' };
const ICON_ZIG: NerdIconSpec = { glyph: '\uE6A9', color: '#e89c28' };
const ICON_DART: NerdIconSpec = { glyph: '\uE798', color: '#00a89f' };
const ICON_SVELTE: NerdIconSpec = { glyph: '\uE697', color: '#ee4c2c' };
const ICON_ASTRO: NerdIconSpec = { glyph: '\uE6B3', color: '#e6562e' };
const ICON_HTML: NerdIconSpec = { glyph: '\uE736', color: '#df5930' };
const ICON_CSS: NerdIconSpec = { glyph: '\uE749', color: '#4d96d6' };
const ICON_SASS: NerdIconSpec = { glyph: '\uE603', color: '#c6538c' };
const ICON_TAILWIND: NerdIconSpec = { glyph: '\u{F13FF}', color: '#38bdf8' };
const ICON_JSON: NerdIconSpec = { glyph: '\uE60B', color: '#cca33a' };
const ICON_YAML: NerdIconSpec = { glyph: '\uE6A8', color: '#b86bd1' };
const ICON_TOML: NerdIconSpec = { glyph: '\uE6B2', color: '#c76b3b' };
const ICON_XML: NerdIconSpec = { glyph: '\u{F05C0}', color: '#d97836' };
const ICON_MD: NerdIconSpec = { glyph: '\uF48A', color: '#4aa8b8' };
const ICON_SHELL: NerdIconSpec = { glyph: '\uE795', color: '#65b84c' };
const ICON_SQL: NerdIconSpec = { glyph: '\uE706', color: '#9c88c4' };
const ICON_SQLITE: NerdIconSpec = { glyph: '\uE7C4', color: '#4e95d9' };
const ICON_DOCKER: NerdIconSpec = { glyph: '\u{F0868}', color: '#2a93e6' };
const ICON_GIT: NerdIconSpec = { glyph: '\uE702', color: '#e05538' };
const ICON_MAKE: NerdIconSpec = { glyph: '\uE673', color: '#7f9199' };
const ICON_CMAKE: NerdIconSpec = { glyph: '\uE794', color: '#4e93cf' };
const ICON_NIX: NerdIconSpec = { glyph: '\uF313', color: '#69a4d6' };
const ICON_GRADLE: NerdIconSpec = { glyph: '\uE660', color: '#49a3a8' };
const ICON_NPM: NerdIconSpec = { glyph: '\uE71E', color: '#cb4844' };
const ICON_PNPM: NerdIconSpec = { glyph: '\uE865', color: '#e59a28' };
const ICON_YARN: NerdIconSpec = { glyph: '\uE6A7', color: '#3c94ba' };
const ICON_BUN: NerdIconSpec = { glyph: '\uE76F', color: '#d4a26a' };
const ICON_VITE: NerdIconSpec = { glyph: '\uE8DF', color: '#9c64f2' };
const ICON_ESLINT: NerdIconSpec = { glyph: '\uE655', color: '#6a5ce6' };
const ICON_PRETTIER: NerdIconSpec = { glyph: '\uE6B4', color: '#d4699e' };
const ICON_EDITORCONFIG: NerdIconSpec = { glyph: '\uE652', color: '#7f9199' };
const ICON_WASM: NerdIconSpec = { glyph: '\uE6A1', color: '#7265e3' };
const ICON_GRAPHQL: NerdIconSpec = { glyph: '\uE662', color: '#d64998' };
const ICON_PRISMA: NerdIconSpec = { glyph: '\uE684', color: '#4aa3ba' };
const ICON_TERRAFORM: NerdIconSpec = { glyph: '\uE69A', color: '#7c5ce0' };
const ICON_TEX: NerdIconSpec = { glyph: '\uE69B', color: '#4c9665' };
const ICON_R: NerdIconSpec = { glyph: '\uE68A', color: '#4a86c8' };
const ICON_SCALA: NerdIconSpec = { glyph: '\uE737', color: '#cf4a3e' };
const ICON_ELIXIR: NerdIconSpec = { glyph: '\uE62D', color: '#9263b8' };
const ICON_HASKELL: NerdIconSpec = { glyph: '\uE61F', color: '#8565b8' };
const ICON_OCAML: NerdIconSpec = { glyph: '\uE67A', color: '#df832e' };
const ICON_PERL: NerdIconSpec = { glyph: '\uE769', color: '#4e89b8' };
const ICON_VIM: NerdIconSpec = { glyph: '\uE62B', color: '#4ea64e' };

const EXACT_FILES: Record<string, NerdIconSpec> = {
  dockerfile: ICON_DOCKER,
  containerfile: ICON_DOCKER,
  '.dockerignore': ICON_DOCKER,
  'compose.yml': ICON_DOCKER,
  'compose.yaml': ICON_DOCKER,
  makefile: ICON_MAKE,
  gnumakefile: ICON_MAKE,
  justfile: ICON_MAKE,
  'cmakelists.txt': ICON_CMAKE,
  'package.json': ICON_NPM,
  'package-lock.json': ICON_NPM,
  '.npmrc': ICON_NPM,
  '.nvmrc': ICON_NPM,
  'pnpm-lock.yaml': ICON_PNPM,
  'pnpm-workspace.yaml': ICON_PNPM,
  '.pnpmfile.cjs': ICON_PNPM,
  'yarn.lock': ICON_YARN,
  '.yarnrc': ICON_YARN,
  '.yarnrc.yml': ICON_YARN,
  'bun.lock': ICON_BUN,
  'bun.lockb': ICON_BUN,
  'bunfig.toml': ICON_BUN,
  'cargo.toml': ICON_RUST,
  'cargo.lock': ICON_RUST,
  'rust-toolchain.toml': ICON_RUST,
  'go.mod': ICON_GO,
  'go.sum': ICON_GO,
  'go.work': ICON_GO,
  'pyproject.toml': ICON_PYTHON,
  'requirements.txt': ICON_PYTHON,
  pipfile: ICON_PYTHON,
  gemfile: ICON_RUBY,
  rakefile: ICON_RUBY,
  gradlew: ICON_GRADLE,
  'gradlew.bat': ICON_GRADLE,
  'flake.lock': ICON_NIX,
  '.gitignore': ICON_GIT,
  '.gitattributes': ICON_GIT,
  '.gitmodules': ICON_GIT,
  '.gitconfig': ICON_GIT,
  '.gitkeep': ICON_GIT,
  '.editorconfig': ICON_EDITORCONFIG,
  '.eslintignore': ICON_ESLINT,
  '.prettierignore': ICON_PRETTIER,
  '.bashrc': ICON_SHELL,
  '.bash_profile': ICON_SHELL,
  '.zshrc': ICON_SHELL,
  '.zprofile': ICON_SHELL,
  '.profile': ICON_SHELL,
  '.vimrc': ICON_VIM,
  '.gvimrc': ICON_VIM,
  license: FILE_LICENSE,
  'license.md': FILE_LICENSE,
  'license.txt': FILE_LICENSE,
  copying: FILE_LICENSE,
};

const EXT_ICONS: Record<string, NerdIconSpec> = {
  vue: ICON_VUE,
  ts: ICON_TS,
  mts: ICON_TS,
  cts: ICON_TS,
  tsx: ICON_REACT,
  jsx: ICON_REACT,
  js: ICON_JS,
  mjs: ICON_JS,
  cjs: ICON_JS,
  rs: ICON_RUST,
  py: ICON_PYTHON,
  pyi: ICON_PYTHON,
  pyw: ICON_PYTHON,
  ipynb: ICON_PYTHON,
  go: ICON_GO,
  c: ICON_C,
  h: ICON_C,
  cpp: ICON_CPP,
  cc: ICON_CPP,
  cxx: ICON_CPP,
  hpp: ICON_CPP,
  hh: ICON_CPP,
  hxx: ICON_CPP,
  inl: ICON_CPP,
  cs: ICON_CSHARP,
  csx: ICON_CSHARP,
  java: ICON_JAVA,
  jar: ICON_JAVA,
  class: ICON_JAVA,
  kt: ICON_KOTLIN,
  kts: ICON_KOTLIN,
  swift: ICON_SWIFT,
  rb: ICON_RUBY,
  erb: ICON_RUBY,
  gemspec: ICON_RUBY,
  php: ICON_PHP,
  phtml: ICON_PHP,
  lua: ICON_LUA,
  zig: ICON_ZIG,
  zon: ICON_ZIG,
  dart: ICON_DART,
  svelte: ICON_SVELTE,
  astro: ICON_ASTRO,
  html: ICON_HTML,
  htm: ICON_HTML,
  xhtml: ICON_HTML,
  css: ICON_CSS,
  scss: ICON_SASS,
  sass: ICON_SASS,
  less: ICON_SASS,
  styl: ICON_SASS,
  json: ICON_JSON,
  jsonc: ICON_JSON,
  json5: ICON_JSON,
  jsonl: ICON_JSON,
  ndjson: ICON_JSON,
  geojson: ICON_JSON,
  yml: ICON_YAML,
  yaml: ICON_YAML,
  toml: ICON_TOML,
  xml: ICON_XML,
  plist: ICON_XML,
  xaml: ICON_XML,
  xsd: ICON_XML,
  xsl: ICON_XML,
  md: ICON_MD,
  mdx: ICON_MD,
  markdown: ICON_MD,
  sh: ICON_SHELL,
  bash: ICON_SHELL,
  zsh: ICON_SHELL,
  fish: ICON_SHELL,
  ksh: ICON_SHELL,
  csh: ICON_SHELL,
  ps1: ICON_SHELL,
  psm1: ICON_SHELL,
  bat: ICON_SHELL,
  cmd: ICON_SHELL,
  sql: ICON_SQL,
  psql: ICON_SQL,
  ddl: ICON_SQL,
  sqlite: ICON_SQLITE,
  sqlite3: ICON_SQLITE,
  db: ICON_SQLITE,
  db3: ICON_SQLITE,
  cmake: ICON_CMAKE,
  mk: ICON_MAKE,
  nix: ICON_NIX,
  gradle: ICON_GRADLE,
  wasm: ICON_WASM,
  wat: ICON_WASM,
  graphql: ICON_GRAPHQL,
  gql: ICON_GRAPHQL,
  prisma: ICON_PRISMA,
  tf: ICON_TERRAFORM,
  tfvars: ICON_TERRAFORM,
  hcl: ICON_TERRAFORM,
  tex: ICON_TEX,
  sty: ICON_TEX,
  cls: ICON_TEX,
  bib: ICON_TEX,
  r: ICON_R,
  rmd: ICON_R,
  scala: ICON_SCALA,
  sc: ICON_SCALA,
  sbt: ICON_SCALA,
  ex: ICON_ELIXIR,
  exs: ICON_ELIXIR,
  eex: ICON_ELIXIR,
  heex: ICON_ELIXIR,
  hs: ICON_HASKELL,
  lhs: ICON_HASKELL,
  cabal: ICON_HASKELL,
  ml: ICON_OCAML,
  mli: ICON_OCAML,
  opam: ICON_OCAML,
  pl: ICON_PERL,
  pm: ICON_PERL,
  vim: ICON_VIM,
  pdf: FILE_PDF,
  svg: FILE_SVG,
  png: FILE_IMAGE,
  jpg: FILE_IMAGE,
  jpeg: FILE_IMAGE,
  gif: FILE_IMAGE,
  webp: FILE_IMAGE,
  avif: FILE_IMAGE,
  bmp: FILE_IMAGE,
  ico: FILE_IMAGE,
  icns: FILE_IMAGE,
  heic: FILE_IMAGE,
  tiff: FILE_IMAGE,
  tif: FILE_IMAGE,
  mp4: FILE_VIDEO,
  webm: FILE_VIDEO,
  mov: FILE_VIDEO,
  mkv: FILE_VIDEO,
  avi: FILE_VIDEO,
  m4v: FILE_VIDEO,
  mp3: FILE_AUDIO,
  wav: FILE_AUDIO,
  ogg: FILE_AUDIO,
  flac: FILE_AUDIO,
  m4a: FILE_AUDIO,
  opus: FILE_AUDIO,
  aac: FILE_AUDIO,
  zip: FILE_ARCHIVE,
  tar: FILE_ARCHIVE,
  gz: FILE_ARCHIVE,
  tgz: FILE_ARCHIVE,
  bz2: FILE_ARCHIVE,
  xz: FILE_ARCHIVE,
  zst: FILE_ARCHIVE,
  '7z': FILE_ARCHIVE,
  rar: FILE_ARCHIVE,
  apk: FILE_ARCHIVE,
  deb: FILE_ARCHIVE,
  rpm: FILE_ARCHIVE,
  ttf: FILE_FONT,
  otf: FILE_FONT,
  woff: FILE_FONT,
  woff2: FILE_FONT,
  eot: FILE_FONT,
  csv: FILE_CSV,
  tsv: FILE_CSV,
  xlsx: FILE_CSV,
  xls: FILE_CSV,
  diff: FILE_DIFF,
  patch: FILE_DIFF,
  log: FILE_LOG,
  lock: FILE_LOCK,
  ini: FILE_CONFIG,
  cfg: FILE_CONFIG,
  conf: FILE_CONFIG,
  config: FILE_CONFIG,
  properties: FILE_CONFIG,
  service: FILE_CONFIG,
  env: FILE_ENV,
  txt: FILE_TEXT,
  text: FILE_TEXT,
  rst: FILE_TEXT,
  org: FILE_TEXT,
  rtf: FILE_TEXT,
  bin: FILE_BINARY,
  exe: FILE_BINARY,
  dll: FILE_BINARY,
  so: FILE_BINARY,
  dylib: FILE_BINARY,
  o: FILE_BINARY,
  a: FILE_BINARY,
};

const CONFIG_FOLDERS = new Set([
  '.config',
  '.github',
  '.gitlab',
  '.vscode',
  '.idea',
  '.cargo',
  '.claude',
  '.gemini',
  '.agents',
  '.cursor',
  'config',
]);

export function nerdFolderIcon(name?: string, open = false): NerdIconSpec {
  const base = (name || '').split(/[\\/]/).filter(Boolean).at(-1)?.toLowerCase() ?? '';
  if (base === '.git') return FOLDER_GIT;
  if (base === 'node_modules') return FOLDER_NODE;
  if (CONFIG_FOLDERS.has(base)) return FOLDER_CONFIG;
  return open ? FOLDER_OPEN : FOLDER_CLOSED;
}

export function nerdFileIcon(name: string, mime?: string): NerdIconSpec {
  const m = (mime || '').toLowerCase();
  if (m === 'application/vnd.wish.website') return FILE_WEBSITE;

  const base = (name || '').split(/[\\/]/).filter(Boolean).at(-1)?.toLowerCase() ?? '';
  if (base) {
    const exact = EXACT_FILES[base];
    if (exact) return exact;
    if (base.startsWith('.env')) return FILE_ENV;
    if (base.startsWith('dockerfile.') || base.startsWith('docker-compose')) return ICON_DOCKER;
    if (base.startsWith('tsconfig') && base.endsWith('.json')) return ICON_TSCONFIG;
    if (base.startsWith('jsconfig') && base.endsWith('.json')) return ICON_JS;
    if (base.startsWith('vite.config.') || base.startsWith('vitest.config.')) return ICON_VITE;
    if (base.startsWith('tailwind.config.')) return ICON_TAILWIND;
    if (base.startsWith('eslint.config.') || base.startsWith('.eslintrc')) return ICON_ESLINT;
    if (base.startsWith('prettier.config.') || base.startsWith('.prettierrc')) return ICON_PRETTIER;
    if (base.endsWith('.gradle.kts')) return ICON_GRADLE;
    if (
      base.endsWith('.tar.gz') ||
      base.endsWith('.tar.xz') ||
      base.endsWith('.tar.bz2') ||
      base.endsWith('.tar.zst')
    ) {
      return FILE_ARCHIVE;
    }

    const dot = base.lastIndexOf('.');
    if (dot > 0 && dot < base.length - 1) {
      const ext = base.slice(dot + 1);
      const hit = EXT_ICONS[ext];
      if (hit) return hit;
    }
  }

  if (m === 'application/pdf') return FILE_PDF;
  if (m === 'image/svg+xml') return FILE_SVG;
  if (m.startsWith('image/')) return FILE_IMAGE;
  if (m.startsWith('video/')) return FILE_VIDEO;
  if (m.startsWith('audio/')) return FILE_AUDIO;
  if (m === 'application/json' || m.endsWith('+json')) return ICON_JSON;
  if (m === 'text/markdown') return ICON_MD;
  if (m === 'text/html') return ICON_HTML;
  if (m === 'text/css') return ICON_CSS;
  if (m === 'text/csv') return FILE_CSV;
  if (m.includes('javascript')) return ICON_JS;
  if (m.includes('typescript')) return ICON_TS;
  if (m.includes('xml')) return ICON_XML;
  if (m.includes('zip') || m.includes('gzip') || m.includes('tar') || m.includes('7z') || m.includes('compressed')) {
    return FILE_ARCHIVE;
  }
  if (m.startsWith('text/')) return FILE_TEXT;
  if (m === 'application/octet-stream') return FILE_BINARY;
  return FILE_DEFAULT;
}
