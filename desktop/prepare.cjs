'use strict';

/**
 * Zephyr Labs — Desktop Bundle Preparer & Automated Asset Manifest Verifier
 *
 * Copies all runtime assets, worker scripts, example JSON fixtures, license
 * notices, desktop README (unsigned Windows SmartScreen caveat), and the
 * electron-builder afterPack fuse-hardening & artifact-exclusion hook into
 * desktop/work/<product>/.
 *
 * Verifies automatically that every relative HTML resource (<script src>,
 * <link href>, <a href="*.html">, <img src>), Worker script (including
 * two-statement `const workerUrl = new URL('./...'); new Worker(workerUrl)`),
 * importScripts(), static/dynamic ES import, relative require('./...'), and
 * product example JSON reference resolves to a real file inside the prepared
 * bundle (with fs.realpathSync symlink containment) AND is included in
 * package.json build.files.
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
    'spatial.css',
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
    'board-rules.cjs',
    'fabrication.js',
    'slicer.js',
    'core/slicer.js',
    'examples/sensor-node.json'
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
    'core/curves.js',
    'core/story.js',
    'core/export.js',
    'core/gltf.js',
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

  let m;

  // 1. new Worker(new URL('./worker.js', ...))
  const workerUrlRe = /new\s+Worker\s*\(\s*new\s+URL\s*\(\s*(['"])([^'"]+)\1/g;
  while ((m = workerUrlRe.exec(source)) !== null) addRef('worker', m[2]);

  // 2. new Worker('./worker.js')
  const workerDirectRe = /new\s+Worker\s*\(\s*(['"])([^'"]+)\1/g;
  while ((m = workerDirectRe.exec(source)) !== null) addRef('worker', m[2]);

  // 3. Two-statement `const/let/var workerUrl = new URL('./worker.js', ...); ... new Worker(workerUrl)`
  const urlBindings = new Map();
  const urlBindRe = /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*new\s+URL\s*\(\s*(['"])([^'"]+)\2/g;
  while ((m = urlBindRe.exec(source)) !== null) {
    const arr = urlBindings.get(m[1]) || [];
    arr.push(m[3]);
    urlBindings.set(m[1], arr);
  }
  const workerIdentRe = /new\s+Worker\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*[,)]/g;
  while ((m = workerIdentRe.exec(source)) !== null) {
    const targets = urlBindings.get(m[1]);
    if (targets) {
      for (const target of targets) addRef('worker', target);
    }
  }

  // 4. importScripts('a.js', 'b.js')
  const importScriptsRe = /importScripts\s*\(([^)]+)\)/g;
  while ((m = importScriptsRe.exec(source)) !== null) {
    const argRe = /(['"])([^'"]+)\1/g;
    let a;
    while ((a = argRe.exec(m[1])) !== null) addRef('importScripts', a[2]);
  }

  // 5. Static ES module imports/exports from relative paths
  const esmRe = /(?:^|[;\n])\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?(['"])(\.\.?\/[^'"]+)\1/g;
  while ((m = esmRe.exec(source)) !== null) addRef('esm', m[2]);

  // 6. Dynamic import('./...' or '../...')
  const dynImportRe = /\bimport\s*\(\s*(['"])(\.\.?\/[^'"]+)\1\s*\)/g;
  while ((m = dynImportRe.exec(source)) !== null) addRef('dynamic-import', m[2]);

  // 7. Relative require('./...' or '../...'), skipping nested-shim catch fallbacks like `catch { try { core = require('../core.js'); } catch {} }`
  const reqRe = /\brequire\s*\(\s*(['"])(\.\.?\/[^'"]+)\1\s*\)/g;
  while ((m = reqRe.exec(source)) !== null) {
    const ref = m[2];
    if (ref.startsWith('../')) {
      const before = source.slice(Math.max(0, m.index - 120), m.index);
      const isNestedFallback = /catch\s*(?:\([^)]*\))?\s*\{\s*try\s*\{[^}]*$/s.test(before) && source.includes(`require('./${ref.slice(3)}')`);
      if (isNestedFallback) continue;
    }
    addRef('require', ref);
  }

  // 8. path.join(__dirname, 'examples', 'file.json')
  const pathJoinExampleRe = /path\.join\s*\(\s*__dirname\s*,\s*(['"])examples\1\s*,\s*(['"])([^'"]+\.json)\2/g;
  while ((m = pathJoinExampleRe.exec(source)) !== null) addRef('example', `examples/${m[3]}`);

  // 9. Quoted relative JSON asset references (`./foo.json`, `examples/foo.json`)
  const quotedJsonRe = /(['"])(\.\/)?((?:examples\/)[A-Za-z0-9_./-]+\.json|[A-Za-z0-9_-]+\.json)\1/g;
  while ((m = quotedJsonRe.exec(source)) !== null) {
    const raw = m[3];
    // Skip non-asset metadata filenames written as download names or package.json checks
    if (/^(package|dimension-scene|foundry-project|foundry-fit-report|experiment)\.json$/i.test(raw)) continue;
    if (m[2] === './' || raw.startsWith('examples/')) {
      addRef('example', raw);
    }
  }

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
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      out.push(rel);
    }
  }
  return out;
}

function verifyAssetManifest(id, bundleDir, { repoRoot = REPO_ROOT } = {}) {
  if (!Object.hasOwn(PRODUCT_NAMES, id)) {
    return { ok: false, checkedFiles: 0, checkedReferences: 0, missing: [], errors: [`Unknown product: ${id}`] };
  }
  const absBundle = path.resolve(bundleDir);
  const missing = [];
  const errors = [];
  const checkedRefs = new Set();
  const requiredBuildFiles = new Set();

  if (!fs.existsSync(absBundle)) {
    return { ok: false, checkedFiles: 0, checkedReferences: 0, missing: [absBundle], errors: [`Bundle directory does not exist: ${absBundle}`] };
  }
  const realBundleRoot = fs.realpathSync(absBundle);

  const isInsideRealBundle = fullPath => {
    try {
      const realTarget = fs.realpathSync(fullPath);
      return realTarget === realBundleRoot || realTarget.startsWith(realBundleRoot + path.sep);
    } catch {
      return false;
    }
  };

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
    if (!fs.existsSync(resolved)) {
      const relTarget = path.relative(absBundle, resolved).replace(/\\/g, '/');
      missing.push(relTarget);
      errors.push(`Missing ${kind} asset "${ref}" (resolved: ${relTarget}) referenced by ${fromRel}`);
      return;
    }
    if (!isInsideRealBundle(resolved)) {
      const relTarget = path.relative(absBundle, resolved).replace(/\\/g, '/');
      errors.push(`Symlink escapes bundle root: ${fromRel} references "${ref}" (${relTarget})`);
      return;
    }
    if (!fs.statSync(resolved).isFile()) {
      const relTarget = path.relative(absBundle, resolved).replace(/\\/g, '/');
      missing.push(relTarget);
      errors.push(`Referenced ${kind} asset is not a regular file: ${relTarget} (from ${fromRel})`);
      return;
    }
    const relTarget = path.relative(absBundle, resolved).replace(/\\/g, '/');
    requiredBuildFiles.add(relTarget);
  };

  const required = getProductAssets(id);
  for (const rel of required) {
    const full = path.join(absBundle, rel);
    if (!fs.existsSync(full)) {
      if (!missing.includes(rel)) missing.push(rel);
      errors.push(`Missing declared product asset: ${rel}`);
    } else if (!isInsideRealBundle(full)) {
      errors.push(`Declared asset symlink escapes bundle root: ${rel}`);
    } else if (!fs.statSync(full).isFile()) {
      if (!missing.includes(rel)) missing.push(rel);
      errors.push(`Declared product asset is not a regular file: ${rel}`);
    } else {
      requiredBuildFiles.add(rel.replace(/\\/g, '/'));
    }
  }

  // Cross-check against live source HTML files so newly added <script src> tags fail closed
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
    const full = path.join(absBundle, rel);
    if (!isInsideRealBundle(full)) {
      errors.push(`Symlink escapes bundle root: ${rel}`);
      continue;
    }
    const ext = path.extname(rel).toLowerCase();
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

  // Verify every required/discovered asset is listed in package.json build.files
  const pkgPath = path.join(absBundle, 'package.json');
  if (fs.existsSync(pkgPath) && isInsideRealBundle(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const buildFiles = new Set(
        Array.isArray(pkg.build?.files) ? pkg.build.files.map(f => String(f).replace(/\\/g, '/').replace(/^\.\//, '')) : []
      );
      for (const reqFile of requiredBuildFiles) {
        if (!buildFiles.has(reqFile)) {
          errors.push(`package.json build.files missing required/referenced asset: ${reqFile}`);
        }
      }
    } catch (err) {
      errors.push(`Failed to parse bundle package.json: ${err.message}`);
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

function assertSafeSourceFile(src, allowedRoot) {
  const lstat = fs.lstatSync(src);
  if (lstat.isSymbolicLink()) {
    throw new Error(`Symlink rejected in desktop bundle source: ${src}`);
  }
  if (!lstat.isFile()) {
    throw new Error(`Desktop bundle source is not a regular file: ${src}`);
  }
  if (allowedRoot) {
    const realRoot = fs.realpathSync(allowedRoot);
    const realSrc = fs.realpathSync(src);
    if (realSrc !== realRoot && !realSrc.startsWith(realRoot + path.sep)) {
      throw new Error(`Desktop bundle source escapes allowed root (${allowedRoot}): ${src}`);
    }
  }
}

function copyFileEnsuringDir(src, dest, allowedRoot = null) {
  assertSafeSourceFile(src, allowedRoot);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function cleanStaleWorkDir(outDir) {
  if (!fs.existsSync(outDir)) return;
  for (const entry of fs.readdirSync(outDir)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    fs.rmSync(path.join(outDir, entry), { recursive: true, force: true });
  }
}

const DEFAULT_RELEASE_VERSION = '1.0.0';
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function validateReleaseVersion(rawVersion) {
  const version = String(rawVersion == null ? '' : rawVersion).trim();
  if (!SEMVER_RE.test(version)) {
    throw new Error(`Invalid ZEPHYR_RELEASE_VERSION "${rawVersion}": must match /^\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$/`);
  }
  return version;
}

function resolveReleaseVersion(explicitVersion) {
  if (explicitVersion !== undefined && explicitVersion !== null && explicitVersion !== '') {
    return validateReleaseVersion(explicitVersion);
  }
  if (process.env.ZEPHYR_RELEASE_VERSION !== undefined && process.env.ZEPHYR_RELEASE_VERSION !== '') {
    return validateReleaseVersion(process.env.ZEPHYR_RELEASE_VERSION);
  }
  return DEFAULT_RELEASE_VERSION;
}

function prepareProduct(id, { repoRoot = REPO_ROOT, desktopDir = __dirname, outDir = null, version = null } = {}) {
  if (!Object.hasOwn(PRODUCT_NAMES, id)) {
    throw new Error('Usage: node desktop/prepare.cjs reality|foundry|dimension');
  }
  const releaseVersion = resolveReleaseVersion(version);
  const assets = getProductAssets(id);
  const out = outDir ? path.resolve(outDir) : path.join(desktopDir, 'work', id);
  fs.mkdirSync(out, { recursive: true });
  cleanStaleWorkDir(out);

  for (const name of assets) {
    const src = path.join(repoRoot, id, name);
    if (!fs.existsSync(src)) {
      throw new Error(`Source asset missing for ${id}: ${src}`);
    }
    copyFileEnsuringDir(src, path.join(out, name), repoRoot);
  }

  const extraBundledFiles = [];
  const desktopReadmeSrc = path.join(desktopDir, 'README.md');
  if (fs.existsSync(desktopReadmeSrc)) {
    copyFileEnsuringDir(desktopReadmeSrc, path.join(out, 'DESKTOP_README.md'), desktopDir);
    extraBundledFiles.push('DESKTOP_README.md');
  }
  const noticesSrc = path.join(repoRoot, 'THIRD_PARTY_NOTICES.md');
  if (fs.existsSync(noticesSrc)) {
    copyFileEnsuringDir(noticesSrc, path.join(out, 'THIRD_PARTY_NOTICES.md'), repoRoot);
    extraBundledFiles.push('THIRD_PARTY_NOTICES.md');
  }

  copyFileEnsuringDir(path.join(desktopDir, 'main.cjs'), path.join(out, 'main.cjs'), desktopDir);
  copyFileEnsuringDir(path.join(desktopDir, 'after-pack.cjs'), path.join(out, 'after-pack.cjs'), desktopDir);

  const pkg = {
    name: `zephyr-${id}`,
    version: releaseVersion,
    description: `${PRODUCT_NAMES[id]} — Offline Desktop Studio`,
    author: 'Zephyr Labs',
    homepage: 'https://github.com/Z3PHYR-LABS/ZEPHYR-LABS',
    license: 'MIT',
    private: true,
    main: 'main.cjs',
    scripts: {
      start: 'electron .',
      dist: 'electron-builder --win portable --x64 --publish never',
      'dist:win': 'electron-builder --win portable --x64 --publish never',
      'dist:linux': 'electron-builder --linux AppImage deb --x64 --publish never',
      'dist:mac:arm64': 'electron-builder --mac dmg --arm64 --publish never',
      'dist:mac:x64': 'electron-builder --mac dmg --x64 --publish never'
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
        signAndEditExecutable: false,
        artifactName: `Zephyr-${id}-\${version}-win-\${arch}.\${ext}`
      },
      linux: {
        target: ['AppImage', 'deb'],
        category: 'Science',
        maintainer: 'Zephyr Labs <opensource@zephyrlabs.org>',
        synopsis: `${PRODUCT_NAMES[id]} — Offline Desktop Studio`,
        description: 'Zero-cost, offline-first scientific and engineering studio by Zephyr Labs.',
        artifactName: `Zephyr-${id}-\${version}-linux-\${arch}.\${ext}`
      },
      mac: {
        target: [{ target: 'dmg', arch: ['arm64', 'x64'] }],
        category: 'public.app-category.developer-tools',
        identity: null,
        hardenedRuntime: false,
        gatekeeperAssess: false,
        artifactName: `Zephyr-${id}-\${version}-macos-\${arch}.\${ext}`
      },
      artifactName: `Zephyr-${id}-\${version}-win-\${arch}.\${ext}`,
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

  return { outDir: out, version: releaseVersion, verification };
}

module.exports = {
  DEFAULT_RELEASE_VERSION,
  SEMVER_RE,
  PRODUCT_NAMES,
  PRODUCT_ASSETS,
  validateReleaseVersion,
  resolveReleaseVersion,
  getProductAssets,
  parseHtmlReferences,
  parseJsAssetReferences,
  verifyAssetManifest,
  cleanStaleWorkDir,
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
