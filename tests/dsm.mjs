#!/usr/bin/env node
// Auditable, source-level dependencies. No Vite build or runtime requests needed.
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { webRoot } from './source.mjs';

const kinds = ['value', 'type', 'lazy'];
const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs', '.vue', '.json'];
const slash = (name) => name.split(path.sep).join('/');
const isFile = (name) => statSync(name, { throwIfNoEntry: false })?.isFile();
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function scan(root = webRoot, tools = webRoot) {
  root = path.resolve(root);
  const require = createRequire(path.resolve(tools, 'package.json'));
  const ts = require('typescript');
  const { parse } = require('vue/compiler-sfc');
  const configPath = path.join(root, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) throw Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const resolutionCache = ts.createModuleResolutionCache(root, (file) => file, options);
  const codeFiles = globSync('src/**/*', { cwd: root })
    .filter((file) => extensions.includes(path.extname(file)) && isFile(path.join(root, file)))
    .map(slash)
    .sort();
  const files = new Set(codeFiles);
  const refs = [];
  const inside = (file) =>
    file.startsWith(root + path.sep) && !path.relative(root, file).split(path.sep).includes('node_modules');

  function resolve(from, specifier) {
    const suffix = specifier.slice(1).search(/[?#]/u) + 1;
    const name = suffix ? specifier.slice(0, suffix) : specifier;
    const local = name.startsWith('./') || name.startsWith('../') || name.startsWith('/');
    const direct =
      local && (name.startsWith('/') ? path.join(root, name) : path.resolve(root, path.dirname(from), name));
    if (
      direct &&
      /^src\/generated\//.test(slash(path.relative(root, direct))) &&
      !extensions.includes(path.extname(direct))
    )
      return { to: slash(path.relative(root, direct)), status: 'asset' };
    let file = direct && isFile(direct) ? direct : undefined;
    if (!file) {
      const result = ts.resolveModuleName(name, path.join(root, from), options, ts.sys, resolutionCache).resolvedModule;
      if (result && !result.isExternalLibraryImport && inside(result.resolvedFileName)) file = result.resolvedFileName;
    }
    if (!file && direct) {
      file = [
        ...extensions.map((ext) => direct + ext),
        ...extensions.map((ext) => path.join(direct, 'index' + ext)),
      ].find(isFile);
    }
    if (!file) return { to: null, status: local ? 'unresolved' : 'external' };
    if (!inside(file)) return { to: null, status: 'outside' };
    const to = slash(path.relative(root, file));
    return { to, status: suffix || !extensions.includes(path.extname(file)) ? 'asset' : 'module' };
  }

  function inspect(from, source, startLine, startColumn, scriptKind) {
    const ast = ts.createSourceFile(from, source, ts.ScriptTarget.Latest, true, scriptKind);
    if (ast.parseDiagnostics.length) {
      throw Error(`${from}: ${ts.flattenDiagnosticMessageText(ast.parseDiagnostics[0].messageText, '\n')}`);
    }
    const literal = (node) => !!node && ts.isStringLiteralLike(node);
    function ref(node, specifier, kind, syntax, resolved) {
      const { line, character } = ast.getLineAndCharacterOfPosition(node.getStart(ast));
      const target = resolved ?? (specifier === null ? { to: null, status: 'computed' } : resolve(from, specifier));
      refs.push({
        from,
        line: startLine + line,
        column: character + (line ? 1 : startColumn),
        kind,
        syntax,
        specifier,
        ...target,
      });
      if (target.status === 'module') files.add(target.to);
    }
    function declaration(node, clause, specifier, syntax) {
      if (!literal(specifier)) return;
      const typeOnly =
        ast.isDeclarationFile || (ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly);
      if (!typeOnly) ref(specifier, specifier.text, 'value', syntax);
      if (typeOnly || clause?.elements?.some((element) => element.isTypeOnly)) {
        // An inline type specifier doesn't remove the ES declaration under verbatimModuleSyntax.
        ref(specifier, specifier.text, 'type', syntax);
      }
    }
    const isGlob = (expr) =>
      ts.isPropertyAccessExpression(expr) &&
      expr.name.text === 'glob' &&
      ts.isMetaProperty(expr.expression) &&
      expr.expression.keywordToken === ts.SyntaxKind.ImportKeyword;
    function expandGlob(node) {
      const [pattern, opts, ...rest] = node.arguments;
      const patterns = pattern && ts.isArrayLiteralExpression(pattern) ? [...pattern.elements] : [pattern];
      const eagerProp =
        opts &&
        ts.isObjectLiteralExpression(opts) &&
        opts.properties.find(
          (prop) =>
            ts.isPropertyAssignment(prop) &&
            (ts.isIdentifier(prop.name) || literal(prop.name)) &&
            prop.name.text === 'eager',
        );
      const eager = eagerProp && eagerProp.initializer.kind === ts.SyntaxKind.TrueKeyword;
      const kind = eager ? 'value' : 'lazy';
      if (
        rest.length ||
        !patterns.every(literal) ||
        (opts && (!ts.isObjectLiteralExpression(opts) || opts.properties.length !== (eagerProp ? 1 : 0))) ||
        (eagerProp && ![ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(eagerProp.initializer.kind))
      ) {
        ref(node, null, kind, 'glob');
        return;
      }
      const matches = new Set(),
        excluded = new Set();
      for (const { text } of patterns) {
        const name = text.replace(/^!/, '');
        const patternPath = name.startsWith('/') ? path.normalize(name.slice(1)) : path.join(path.dirname(from), name);
        if (!/^(\.{1,2}\/|\/)/.test(name) || patternPath === '..' || patternPath.startsWith(`..${path.sep}`)) {
          ref(node, null, kind, 'glob');
          return;
        }
        const found = globSync(slash(patternPath), { cwd: root, exclude: ['**/node_modules/**', '**/.git/**'] });
        for (const file of found)
          if (isFile(path.join(root, file))) (text.startsWith('!') ? excluded : matches).add(slash(file));
      }
      const specifier = patterns.map(({ text }) => text).join(' ');
      const included = [...matches].filter((file) => !excluded.has(file)).sort();
      if (!included.length) ref(pattern, specifier, kind, 'glob', { to: null, status: 'unresolved' });
      for (const file of included) {
        ref(pattern, specifier, kind, 'glob', {
          to: file,
          status: extensions.includes(path.extname(file)) ? 'module' : 'asset',
        });
      }
    }
    function visit(node) {
      if (ts.isImportDeclaration(node))
        declaration(node, node.importClause?.namedBindings, node.moduleSpecifier, 'import');
      else if (ts.isExportDeclaration(node)) declaration(node, node.exportClause, node.moduleSpecifier, 'export');
      else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && literal(node.argument.literal))
        ref(node.argument.literal, node.argument.literal.text, 'type', 'import type expression');
      else if (ts.isExternalModuleReference(node) && literal(node.expression))
        ref(node.expression, node.expression.text, node.parent.isTypeOnly ? 'type' : 'value', 'import equals');
      else if (ts.isCallExpression(node)) {
        if (
          node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require')
        ) {
          const arg = node.arguments[0];
          const lazy = node.expression.kind === ts.SyntaxKind.ImportKeyword;
          ref(arg ?? node, literal(arg) ? arg.text : null, lazy ? 'lazy' : 'value', lazy ? 'import()' : 'require()');
        } else if (isGlob(node.expression)) expandGlob(node);
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
  }
  // Set iteration also visits repository-local modules reached outside src/.
  for (const from of files) {
    if (from.endsWith('.json')) continue;
    const source = readFileSync(path.join(root, from), 'utf8');
    if (from.endsWith('.vue')) {
      const { descriptor, errors } = parse(source, { filename: from });
      if (errors.length) throw Error(`${from}: ${errors.map(String).join('; ')}`);
      for (const block of [descriptor.script, descriptor.scriptSetup].filter(Boolean)) {
        if (block.src) throw Error(`${from}: external Vue script requires explicit DSM handling`);
        const kind = { ts: ts.ScriptKind.TS, tsx: ts.ScriptKind.TSX, js: ts.ScriptKind.JS, jsx: ts.ScriptKind.JSX }[
          block.lang ?? 'js'
        ];
        if (!kind) throw Error(`${from}: unsupported script lang ${block.lang}`);
        inspect(from, block.content, block.loc.start.line, block.loc.start.column, kind);
      }
    } else inspect(from, source, 1, 1, undefined);
  }
  refs.sort(
    (a, b) =>
      compare(a.from, b.from) ||
      a.line - b.line ||
      a.column - b.column ||
      compare(a.kind, b.kind) ||
      compare(a.to, b.to),
  );
  return { files: [...files].sort(), refs };
}

export function adjacency(nodes, edges) {
  const graph = new Map(nodes.map((node) => [node, new Set()]));
  for (const { from, to } of edges) graph.get(from).add(to);
  return graph;
}

// Tarjan SCC, including a self-import as a cycle. Input and output are stable.
export function cycles(graph) {
  const index = new Map(),
    low = new Map(),
    stack = [],
    onStack = new Set(),
    result = [];
  function visit(node) {
    index.set(node, index.size);
    low.set(node, index.get(node));
    stack.push(node);
    onStack.add(node);
    for (const next of graph.get(node)) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node), low.get(next)));
      } else if (onStack.has(next)) low.set(node, Math.min(low.get(node), index.get(next)));
    }
    if (index.get(node) !== low.get(node)) return;
    const component = [];
    let next;
    do {
      next = stack.pop();
      onStack.delete(next);
      component.push(next);
    } while (next !== node);
    if (component.length > 1 || graph.get(node).has(node)) result.push(component.sort());
  }
  for (const node of graph.keys()) if (!index.has(node)) visit(node);
  return result.sort((a, b) => compare(a[0], b[0]));
}

export function moduleEdges({ refs }, allowed = kinds) {
  return refs.filter(({ status, kind }) => status === 'module' && allowed.includes(kind));
}

// Count a file pair once in each kind it uses. Union graphs count it just once overall.
export function uniquePairs(edges) {
  const pairs = new Map();
  for (const edge of edges) {
    const key = `${edge.from}\0${edge.to}`;
    if (!pairs.has(key)) pairs.set(key, edge);
  }
  return [...pairs.values()];
}
const graphs = {
  eager: ['value'],
  runtime: ['value', 'lazy'],
  all: kinds,
  type: ['type'],
  lazy: ['lazy'],
};

// Pick a short closed walk starting at the first member; all edges are resolved sites.
function witness(members, graph, edges) {
  const [start] = members;
  const within = new Set(members);
  const queue = [start],
    parent = new Map([[start, null]]);
  for (const from of queue) {
    for (const to of graph.get(from)) {
      if (!within.has(to)) continue;
      if (to === start) {
        const path = [from, to];
        while (path[0] !== start) path.unshift(parent.get(path[0]));
        return path.slice(1).map((target, i) => edges.find((edge) => edge.from === path[i] && edge.to === target));
      }
      if (!parent.has(to)) {
        parent.set(to, from);
        queue.push(to);
      }
    }
  }
  throw Error(`No cycle found within SCC ${members.join(', ')}`);
}

export function analyze(scanResult, classifiers = {}) {
  const { files } = scanResult;
  const pairs = Object.fromEntries(kinds.map((kind) => [kind, uniquePairs(moduleEdges(scanResult, [kind]))]));
  const summaries = Object.fromEntries(
    Object.entries(graphs).map(([name, included]) => {
      const edges = uniquePairs(included.flatMap((kind) => pairs[kind]));
      const graph = adjacency(files, edges);
      const components = cycles(graph).map((members) => ({ members, witness: witness(members, graph, edges) }));
      return [name, { filePairs: edges.length, components }];
    }),
  );
  const groups = Object.fromEntries(
    Object.entries(classifiers).map(([name, classify]) => {
      const roles = [...new Set(files.map(classify))].sort();
      const cells = new Map();
      for (const [kind, edges] of Object.entries(pairs)) {
        for (const edge of edges) {
          const from = classify(edge.from),
            to = classify(edge.to),
            key = `${from}\0${to}`;
          if (!cells.has(key)) cells.set(key, { from, to, value: 0, type: 0, lazy: 0 });
          cells.get(key)[kind]++;
        }
      }
      const components = Object.fromEntries(
        Object.entries(graphs).map(([graph, included]) => {
          const cross = [...cells.values()].filter(
            (cell) => cell.from !== cell.to && included.some((kind) => cell[kind]),
          );
          const groups = cycles(adjacency(roles, cross)).map((members) => {
            const fileSccs = summaries[graph].components
              .filter(({ members: files }) => {
                const footprint = [...new Set(files.map(classify))];
                return footprint.length > 1 && footprint.every((role) => members.includes(role));
              })
              .map(({ members }) => members);
            return {
              members,
              classification: fileSccs.length ? 'contains-cross-role-file-scc' : 'aggregation-only',
              fileSccs,
            };
          });
          return [graph, groups];
        }),
      );
      return [
        name,
        {
          roles,
          cells: [...cells.values()].sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to)),
          components,
        },
      ];
    }),
  );
  return { summaries, groups };
}

function writeMatrix(out, groups) {
  for (const [name, { roles, cells }] of Object.entries(groups)) {
    const byPair = new Map(cells.map((cell) => [`${cell.from}\0${cell.to}`, cell]));
    const rows = [['from \\ to (value/type/lazy)', ...roles]];
    for (const from of roles) {
      rows.push([
        from,
        ...roles.map((to) => {
          const cell = byPair.get(`${from}\0${to}`);
          return cell ? kinds.map((kind) => cell[kind]).join('/') : '';
        }),
      ]);
    }
    writeFileSync(path.join(out, `${name}.tsv`), rows.map((row) => row.join('\t')).join('\n') + '\n');
  }
}

function revision(root) {
  try {
    const git = (...args) =>
      execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (git('rev-parse', '--show-toplevel') !== root) return null;
    return {
      commit: git('rev-parse', 'HEAD'),
      dirty: !!git('status', '--porcelain', '--', 'src', 'tsconfig.json', 'package.json'),
    };
  } catch {
    return null;
  }
}

async function main(args) {
  const [outArg, sourceRoot = webRoot] = args;
  if (!outArg || args.length > 2) throw Error('Usage: node web/dsm.mjs <out-dir> [source-checkout]');
  const { bucket, responsibility } = await import('./dsm-roles.mjs');
  const root = path.resolve(sourceRoot),
    out = path.resolve(outArg);
  const scanned = scan(root);
  const analysis = analyze(scanned, { bucket, responsibility });
  mkdirSync(out, { recursive: true });
  const save = (file, value) => writeFileSync(path.join(out, file), JSON.stringify(value, null, 2) + '\n');
  save('summary.json', {
    revision: revision(root),
    files: scanned.files.length,
    referenceSitesByStatus: Object.fromEntries(
      [...new Set(scanned.refs.map(({ status }) => status))]
        .sort()
        .map((status) => [status, scanned.refs.filter((ref) => ref.status === status).length]),
    ),
    unassigned: scanned.files.filter((file) => responsibility(file).endsWith('/unassigned')),
    ...analysis,
  });
  writeFileSync(path.join(out, 'edges.jsonl'), scanned.refs.map((ref) => JSON.stringify(ref)).join('\n') + '\n');
  writeFileSync(
    path.join(out, 'files.tsv'),
    [
      'file\tbucket\tresponsibility',
      ...scanned.files.map((file) => [file, bucket(file), responsibility(file)].join('\t')),
    ].join('\n') + '\n',
  );
  writeMatrix(out, analysis.groups);
  for (const [name, { filePairs, components }] of Object.entries(analysis.summaries)) {
    console.log(`${name}: ${filePairs} unique file pairs, ${components.length} cyclic SCC(s)`);
    for (const { members } of components) console.log(`  ${members.join(', ')}`);
  }
  console.log(`Wrote DSM evidence to ${out}`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
