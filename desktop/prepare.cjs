'use strict';

/**
 * Zephyr Labs — Desktop Bundle Preparer & Automated Asset Manifest Verifier
 *
 * Copies all runtime assets, worker scripts, example JSON fixtures, license
 * notices, desktop README (unsigned Windows SmartScreen caveat), and the
 * electron-builder afterPack fuse-hardening hook into desktop/work/<product>/.
 *
 * Verifies automatically that every relative HTML resource (<script src>,
 * <link href>, <a href="*.html">, <img src>), Worker script, importScripts(),
 * static ES import, and product example JSON reference resolves to an existing
 * file inside the prepared bundle without escaping the bundle directory.
 *
 * License: MIT
 */

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');

const PRODUCT_NAMES = {
  reality: 'Zephyr Reality',
  foundry: 'Zephyr Foundry',
  dimension: 'Zephyr Dimension'
};

const PRODUCT_ASSETS = {
  reality: [
    'index.html',
    'app.js',
    'core.js',
    'style.css',
    'LICENSE',
    'spatial.html',
    'spatial.js',
    'spatial-renderer.js',
    'spatial-core.js',
    'integrators.js',
    'rotation.js',
    'contacts.js',
    'expressions.js',
    'ghost.js',
    'sweep.js',
    'sweep-worker.js',
    'verification.js',
    'examples/verification-lab.json'
  ],
  foundry: [
    'index.html',
    'app.js',
    'core.js',
    'style.css',
    'LICENSE',
    'assembly.js',
    'assembly-renderer.js',
    'enclosure-mesh.js',
    'layout.js',
    'csg.js',
    'csg.cjs',
    'csg-worker.cjs',
    'core/csg.js',
    'core/csg-worker.js',
    'board-rules.js',
    'fabrication.js'
  ],
  dimension: [
    'index.html',
    'app.js',
    'core.js',
    'style.css',
    'LICENSE',
    'renderer.js',
    'gltf.js',
    'curves.js',
    'story.js',
    'export.js',
    'examples/product-launch.json'
  ]
};

function getProductAssets(id) {
  if (!Object.hasOwn(PRODUCT_ASSETS, id)) {
    throw new Error('Usage: node desktop/prepare.cjs reality|foundry|dimension');
  }
  return [...PRODUCT_ASSETS[id]];
}

function isExternalRef(ref) {
  const trimmed = String(ref || '').trim();
  return (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('//') ||
    /^(https?|data|blob|mailto|javascript):/i.test(trimmed)
  );
}

function normalizeRefPath(ref) {
  return String(ref || '').split(/[?#]/)[0].trim();
}

function parseHtmlReferences(html) {
  const refs = [];
  const patterns = [
    { kind: 'script', re: /<script\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi },
    { kind: 'link', re: /<link\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi },
    { kind: 'img', re: /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi },
    { kind: 'page', re: /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+\.html(?:[?#][^"]*)?)"|'([^']+\.html(?:[?#][^']*)?)')/gi }
  ];
  for (const { kind, re } of patterns) {
    let m;
    while ((m = re.exec(html)) !== null) {
      const raw = m[1] || m[2] || m[3] || '';
      if (isExternalRef(raw)) continue;
      const clean = normalizeRefPath(raw);
      if (clean) refs.push({ kind, ref: clean });
    }
  }
  return refs;
}

function parseJsAssetReferences(source) {
  const refs = [];
  const addRef = (kind, raw) => {
    if (isExternalRef(raw)) return;
    const clean = normalizeRefPath(raw);
    if (!clean) return;
    refs.push({ kind, ref: clean });
  };

  // new Worker(new URL('./worker.js', ...))
  const workerUrlRe = /new\s+Worker\s*\(\s*new\s+URL\s*\(\s*(['"])([^'"]+)\1/g;
  let m;
  while ((m = workerUrlRe.exec(source)) !== null) addRef('worker', m[2]);

  // new Worker('./worker.js')
  const workerDirectRe = /new\s+Worker\s*\(\s*(['"])([^'"]+)\1/g;
  while ((m = workerDirectRe.exec(source)) !== null) addRef('worker', m[2]);

  // importScripts('a.js', 'b.js')
  const importScriptsRe = /importScripts\s*\(([^)]+)\)/g;
  while ((m = importScriptsRe.exec(source)) !== null) {
    const argRe = /(['"])([^'"]+)\1/g;
    let a;
    while ((a = argRe.exec(m[1])) !== null) addRef('importScripts', a[2]);
  }

  // Static ES module imports/exports from relative paths
  const esmRe = /(?:^|[;\n])\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?(['"])(\.\.?\/[^'"]+)\1/g;
  while ((m = esmRe.exec(source)) !== null) addRef('esm', m[2]);

  // path.join(__dirname, 'examples', 'file.json')
  const pathJoinExampleRe = /path\.join\s*\(\s*__dirname\s*,\s*(['"])examples\1\s*,\s*(['"])([^'"]+\.json)\2/g;
  while ((m = pathJoinExampleRe.exec(source)) !== null) addRef('example', `examples/${m[3]}`);

  // Quoted relative examples/*.json references (ignoring parent ../product/examples/... fallbacks)
  const quotedExampleRe = /(['"])(\.\/)?(examples\/[A-Za-z0-9_.-]+\.json)\1/g;
  while ((m = quotedExampleRe.exec(source)) !== null) addRef('example', m[3]);

  return refs;
}

function listFilesRecursive(baseDir, relPrefix = '') {
  const out = [];
  if (!fs.existsSync(baseDir)) return out;
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full, rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

function verifyAssetManifest(id, bundleDir, { repoRoot = REPO_ROOT } = {}) {
  if (!Object.hasOwn(PRODUCT_NAMES, id)) {
    return { ok: false, checkedFiles: 0, missing: [], errors: [`Unknown product: ${id}`] };
  }
  const absBundle = path.resolve(bundleDir);
  const missing = [];
  const errors = [];
  const checkedRefs = new Set();

  if (!fs.existsSync(absBundle)) {
    return { ok: false, checkedFiles: 0, missing: [absBundle], errors: [`Bundle directory does not exist: ${absBundle}`] };
  }

  const checkRef = (fromRel, kind, ref) => {
    const key = `${fromRel} -> ${kind}:${ref}`;
    if (checkedRefs.has(key)) return;
    checkedRefs.add(key);

    const baseDir = path.dirname(path.join(absBundle, fromRel));
    const resolved = path.resolve(baseDir, ref);
    if (resolved !== absBundle && !resolved.startsWith(absBundle + path.sep)) {
      errors.push(`Asset reference escapes bundle root: ${fromRel} references "${ref}"`);
      return;
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      const relTarget = path.relative(absBundle, resolved).replace(/\\/g, '/');
      missing.push(relTarget);
      errors.push(`Missing ${kind} asset "${ref}" (resolved: ${relTarget}) referenced by ${fromRel}`);
    }
  };

  // Ensure index.html exists and verify all declared source assets are present
  const required = getProductAssets(id);
  for (const rel of required) {
    const full = path.join(absBundle, rel);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      if (!missing.includes(rel)) missing.push(rel);
      errors.push(`Missing declared product asset: ${rel}`);
    }
  }

  // Also cross-check against live source HTML files so newly added <script src> tags fail closed
  const srcProductDir = path.join(repoRoot, id);
  if (fs.existsSync(srcProductDir)) {
    for (const srcHtml of fs.readdirSync(srcProductDir).filter(f => f.endsWith('.html'))) {
      const srcHtmlPath = path.join(srcProductDir, srcHtml);
      const htmlText = fs.readFileSync(srcHtmlPath, 'utf8');
      for (const { kind, ref } of parseHtmlReferences(htmlText)) {
        checkRef(srcHtml, kind, ref);
      }
    }
  }

  // Inspect every HTML and JS/CJS/MJS file inside the prepared bundle
  const bundleFiles = listFilesRecursive(absBundle);
  for (const rel of bundleFiles) {
    if (rel === 'main.cjs' || rel === 'after-pack.cjs') continue;
    const ext = path.extname(rel).toLowerCase();
    const full = path.join(absBundle, rel);
    if (ext === '.html') {
      const html = fs.readFileSync(full, 'utf8');
      for (const { kind, ref } of parseHtmlReferences(html)) {
        checkRef(rel, kind, ref);
      }
    } else if (ext === '.js' || ext === '.cjs' || ext === '.mjs') {
      const js = fs.readFileSync(full, 'utf8');
      for (const { kind, ref } of parseJsAssetReferences(js)) {
        checkRef(rel, kind, ref);
      }
    }
  }

  return {
    ok: errors.length === 0,
    checkedFiles: bundleFiles.length,
    checkedReferences: checkedRefs.size,
    missing: [...new Set(missing)],
    errors: [...new Set(errors)]
  };
}

function copyFileEnsuringDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function prepareProduct(id, { repoRoot = REPO_ROOT, desktopDir = __dirname, outDir = null } = {}) {
  if (!Object.hasOwn(PRODUCT_NAMES, id)) {
    throw new Error('Usage: node desktop/prepare.cjs reality|foundry|dimension');
  }
  const assets = getProductAssets(id);
  const out = outDir ? path.resolve(outDir) : path.join(desktopDir, 'work', id);
  fs.mkdirSync(out, { recursive: true });

  for (const name of assets) {
    const src = path.join(repoRoot, id, name);
    if (!fs.existsSync(src)) {
      throw new Error(`Source asset missing for ${id}: ${src}`);
    }
    copyFileEnsuringDir(src, path.join(out, name));
  }

  const extraBundledFiles = [];
  const desktopReadmeSrc = path.join(desktopDir, 'README.md');
  if (fs.existsSync(desktopReadmeSrc)) {
    copyFileEnsuringDir(desktopReadmeSrc, path.join(out, 'DESKTOP_README.md'));
    extraBundledFiles.push('DESKTOP_README.md');
  }
  const noticesSrc = path.join(repoRoot, 'THIRD_PARTY_NOTICES.md');
  if (fs.existsSync(noticesSrc)) {
    copyFileEnsuringDir(noticesSrc, path.join(out, 'THIRD_PARTY_NOTICES.md'));
    extraBundledFiles.push('THIRD_PARTY_NOTICES.md');
  }

  copyFileEnsuringDir(path.join(desktopDir, 'main.cjs'), path.join(out, 'main.cjs'));
  copyFileEnsuringDir(path.join(desktopDir, 'after-pack.cjs'), path.join(out, 'after-pack.cjs'));

  const pkg = {
    name: `zephyr-${id}`,
    version: '0.6.0',
    description: `${PRODUCT_NAMES[id]} experimental desktop preview`,
    author: 'Zephyr Labs',
    license: 'MIT',
    private: true,
    main: 'main.cjs',
    scripts: {
      start: 'electron .',
      dist: 'electron-builder --win portable --x64 --publish never'
    },
    devDependencies: {
      electron: '45.8.2',
      'electron-builder': '26.18.0'
    },
    build: {
      appId: `net.zephyrlabs.${id}`,
      productName: PRODUCT_NAMES[id],
      afterPack: './after-pack.cjs',
      files: ['main.cjs', ...assets, ...extraBundledFiles],
      directories: { output: 'dist' },
      win: {
        target: ['portable'],
        signAndEditExecutable: false
      },
      artifactName: `Zephyr-${id}-\${version}-\${arch}.\${ext}`,
      npmRebuild: false
    }
  };
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify(pkg, null, 2));

  const lockSrc = path.join(desktopDir, 'package-lock.json');
  if (fs.existsSync(lockSrc)) {
    const lock = JSON.parse(fs.readFileSync(lockSrc, 'utf8'));
    lock.name = pkg.name;
    lock.version = pkg.version;
    if (lock.packages && lock.packages['']) {
      lock.packages[''].name = pkg.name;
      lock.packages[''].version = pkg.version;
    }
    fs.writeFileSync(path.join(out, 'package-lock.json'), JSON.stringify(lock, null, 2));
  }

  const verification = verifyAssetManifest(id, out, { repoRoot });
  if (!verification.ok) {
    throw new Error(`Asset manifest verification failed for ${id}:\n - ${verification.errors.join('\n - ')}`);
  }

  return { outDir: out, verification };
}

module.exports = {
  PRODUCT_NAMES,
  PRODUCT_ASSETS,
  getProductAssets,
  parseHtmlReferences,
  parseJsAssetReferences,
  verifyAssetManifest,
  prepareProduct
};

if (require.main === module) {
  const id = process.argv[2];
  const verifyOnly = process.argv.includes('--verify-only');
  if (verifyOnly) {
    const targetDir = process.argv[3] || path.join(__dirname, 'work', id);
    const result = verifyAssetManifest(id, targetDir);
    if (!result.ok) {
      console.error(`Asset manifest check FAILED for ${id}:\n - ${result.errors.join('\n - ')}`);
      process.exit(1);
    }
    console.log(JSON.stringify({ product: id, mode: 'verify-only', ...result }));
  } else {
    const { outDir } = prepareProduct(id);
    console.log(outDir);
  }
}
