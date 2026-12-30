/**
 * Zephyr Reality — Main Simulation & UI Application
 *
 * Connects RealityCore, RealityGhost, and RealitySweeps to provide:
 * - 2D physics simulation with semi-implicit Euler integration
 * - Stroboscopic ghost trail overlays
 * - Real-time Work-Energy Theorem verification and multi-series graphing
 * - Background Web Worker parameter sweeps with live progress and cancel
 * - Accessible controls and zero-dependency offline architecture
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const RealityCore = require('./core.js');
    const RealityGhost = require('./ghost.js');
    const RealitySweeps = require('./sweep.js');
    const RealityVerification = require('./verification.js');
    module.exports = factory(root, RealityCore, RealityGhost, RealitySweeps, RealityVerification);
  } else {
    root.RealityApp = factory(root, root.RealityCore, root.RealityGhost, root.RealitySweeps, root.RealityVerification);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root, RealityCore, RealityGhost, RealitySweeps, RealityVerification) {
  const C = RealityCore || (root && root.RealityCore);
  const G = RealityGhost || (root && root.RealityGhost);
  const S = RealitySweeps || (root && root.RealitySweeps);
  const V = RealityVerification || (root && root.RealityVerification) || (C && C.Verification);
  const INT = (root && root.RealityIntegrators) || (typeof require === 'function' ? (() => { try { return require('./integrators.js'); } catch { return null; } })() : null);
  const ROT = (root && root.RealityRotation) || (typeof require === 'function' ? (() => { try { return require('./rotation.js'); } catch { return null; } })() : null);
  const CON = (root && root.RealityContacts) || (typeof require === 'function' ? (() => { try { return require('./contacts.js'); } catch { return null; } })() : null);
  const EXP = (root && root.RealityExpressions) || (C && C.Expressions) || (typeof require === 'function' ? (() => { try { return require('./expressions.js'); } catch { return null; } })() : null);

  function getSweepParamDefaults(param) {
    if (S && typeof S.getDefaultParamBounds === 'function') {
      return S.getDefaultParamBounds(param);
    }
    if (param === 'spring.k') return { min: 25, max: 250 };
    if (param === 'spring.damping') return { min: 0.05, max: 1.5 };
    if (param === 'gravity') return { min: 0, max: 20 };
    if (param === 'bounce') return { min: 0.1, max: 1.0 };
    if (param === 'attraction') return { min: 0.5, max: 10 };
    if (param === 'body.m') return { min: 0.2, max: 5.0 };
    if (param === 'body.vx') return { min: -10, max: 10 };
    return { min: 0, max: 100 };
  }

  function parseBoundInput(val, fallback) {
    if (S && typeof S.parseBound === 'function') {
      return S.parseBound(val, fallback);
    }
    if (val === '' || val === null || val === undefined) return fallback;
    const num = Number(val);
    return Number.isFinite(num) ? num : fallback;
  }

  function parseSamplesInput(val, fallback = 8) {
    if (S && typeof S.parseSamples === 'function') {
      return S.parseSamples(val, fallback);
    }
    if (val === '' || val === null || val === undefined) return fallback;
    const num = Number(val);
    return Number.isFinite(num) && num >= 2 ? Math.floor(num) : fallback;
  }

  function createSweepUIController(doc, sweepsEngine, getScene, onStatus, getGhostTrail, onSweepComplete) {
    const getEl = id => doc.getElementById(id);
    let activeHandle = null;

    function syncDefaults(param) {
      const minInput = getEl('sweep-min');
      const maxInput = getEl('sweep-max');
      if (!minInput || !maxInput) return;
      const defs = (sweepsEngine && typeof sweepsEngine.getDefaultParamBounds === 'function')
        ? sweepsEngine.getDefaultParamBounds(param)
        : getSweepParamDefaults(param);
      minInput.value = String(defs.min);
      maxInput.value = String(defs.max);
    }

    async function dispatchSweep() {
      if (!sweepsEngine) return null;
      const sweepParamEl = getEl('sweep-param');
      const sweepMinEl = getEl('sweep-min');
      const sweepMaxEl = getEl('sweep-max');
      const sweepSamplesEl = getEl('sweep-samples');
      const sweepRunEl = getEl('sweep-run');
      const sweepCancelEl = getEl('sweep-cancel');
      const sweepProgressEl = getEl('sweep-progress');
      const sweepStatusEl = getEl('sweep-status');
      const sweepGhostsEl = getEl('sweep-ghosts-toggle');

      const param = sweepParamEl?.value || 'spring.k';
      const defs = (sweepsEngine && typeof sweepsEngine.getDefaultParamBounds === 'function')
        ? sweepsEngine.getDefaultParamBounds(param)
        : getSweepParamDefaults(param);

      const min = (sweepsEngine && typeof sweepsEngine.parseBound === 'function')
        ? sweepsEngine.parseBound(sweepMinEl?.value, defs.min)
        : parseBoundInput(sweepMinEl?.value, defs.min);

      const max = (sweepsEngine && typeof sweepsEngine.parseBound === 'function')
        ? sweepsEngine.parseBound(sweepMaxEl?.value, defs.max)
        : parseBoundInput(sweepMaxEl?.value, defs.max);

      const samples = (sweepsEngine && typeof sweepsEngine.parseSamples === 'function')
        ? sweepsEngine.parseSamples(sweepSamplesEl?.value, 8)
        : parseSamplesInput(sweepSamplesEl?.value, 8);

      if (sweepRunEl) sweepRunEl.disabled = true;
      if (sweepCancelEl) sweepCancelEl.disabled = false;
      if (sweepProgressEl) {
        sweepProgressEl.value = 0;
        sweepProgressEl.classList.remove('hidden');
      }
      if (sweepStatusEl) sweepStatusEl.textContent = 'Starting parameter sweep...';

      try {
        const currentScene = typeof getScene === 'function' ? getScene() : getScene;
        const handle = sweepsEngine.runParameterSweep(currentScene, {
          parameter: param,
          min,
          max,
          samples,
          duration: 2.5
        }, {
          onProgress: ev => {
            if (sweepProgressEl) sweepProgressEl.value = ev.percent;
            if (sweepStatusEl) {
              const cur = ev.currentResult;
              const periodTxt = cur.period ? `T=${cur.period.toFixed(2)}s` : 'no oscillation';
              sweepStatusEl.textContent = `Trial ${ev.completed}/${ev.total}: ${param}=${cur.paramValue.toFixed(2)} (${periodTxt})`;
            }
          }
        });

        activeHandle = handle;
        const result = await handle.promise;

        const trail = typeof getGhostTrail === 'function' ? getGhostTrail() : getGhostTrail;
        if (trail && sweepGhostsEl && sweepGhostsEl.checked) {
          const trails = result.results.map(r => r.ghostTrail).filter(Boolean);
          trail.setSweepTrails(trails);
        }

        if (sweepStatusEl) {
          const sm = result.summary;
          const periodInfo = sm.avgPeriod ? ` | Avg T: ${sm.avgPeriod.toFixed(2)}s` : '';
          sweepStatusEl.textContent = `Sweep complete (${sm.stableCount}/${sm.samples} stable${periodInfo})`;
        }
        if (typeof onStatus === 'function') onStatus(`Sweep complete: ${result.results.length} trials evaluated.`);
        if (typeof onSweepComplete === 'function') onSweepComplete(result);
        return result;
      } catch (err) {
        if (sweepStatusEl) sweepStatusEl.textContent = `Sweep halted: ${err.message}`;
        if (typeof onStatus === 'function') onStatus(`Sweep error: ${err.message}`);
        throw err;
      } finally {
        activeHandle = null;
        if (sweepRunEl) sweepRunEl.disabled = false;
        if (sweepCancelEl) sweepCancelEl.disabled = true;
        setTimeout(() => {
          if (sweepProgressEl) sweepProgressEl.classList.add('hidden');
        }, 1500);
      }
    }

    function cancelCurrentSweep() {
      if (activeHandle) {
        activeHandle.cancel();
        const sweepStatusEl = getEl('sweep-status');
        if (sweepStatusEl) sweepStatusEl.textContent = 'Cancelling parameter sweep...';
        const sweepCancelEl = getEl('sweep-cancel');
        if (sweepCancelEl) sweepCancelEl.disabled = true;
      }
    }

    const sweepParamSelect = getEl('sweep-param');
    if (sweepParamSelect) {
      sweepParamSelect.onchange = () => syncDefaults(sweepParamSelect.value);
    }
    const sweepRunBtn = getEl('sweep-run');
    if (sweepRunBtn) {
      sweepRunBtn.onclick = () => dispatchSweep().catch(() => {});
    }
    const sweepCancelBtn = getEl('sweep-cancel');
    if (sweepCancelBtn) {
      sweepCancelBtn.onclick = () => cancelCurrentSweep();
    }

    return {
      updateSweepRangeDefaults: syncDefaults,
      runSweep: dispatchSweep,
      cancelSweep: cancelCurrentSweep,
      getActiveHandle: () => activeHandle
    };
  }

  function bindParameterInputs(doc, getScene, getInitial, getTracker, onRebase) {
    const $ = id => doc.getElementById(id);
    for (const [id, key, out] of [
      ['gravity', 'gravity', 'gval'],
      ['attraction', 'G', 'aval'],
      ['bounce', 'bounce', 'bval']
    ]) {
      const input = $(id);
      const output = $(out);
      if (input) {
        input.oninput = () => {
          const val = Number(input.value);
          if (Number.isFinite(val)) {
            const curScene = typeof getScene === 'function' ? getScene() : getScene;
            const curInitial = typeof getInitial === 'function' ? getInitial() : getInitial;
            const tracker = typeof getTracker === 'function' ? getTracker() : getTracker;
            if (curScene) curScene[key] = val;
            if (curInitial) curInitial[key] = val;
            if (output) output.textContent = val.toFixed(2);
            if (tracker) tracker.reset(curScene);
            if (typeof onRebase === 'function') onRebase(curScene);
          }
        };
      }
    }
  }

  function initApp(docOverride) {
    const document = docOverride || (root && root.document);
    if (!document) return null;
    const $ = id => document.getElementById(id);

    const viewCanvas = $('view');
    const ctx = viewCanvas && typeof viewCanvas.getContext === 'function' ? viewCanvas.getContext('2d') : null;
    const graphCanvas = $('graph');
    const gc = graphCanvas && typeof graphCanvas.getContext === 'function' ? graphCanvas.getContext('2d') : null;

  const AUTOSAVE_KEY = 'zephyr.reality.autosave.v1';
  const MAX_HISTORY = 40;
  const VALID_PRESETS = new Set(['pendulum', 'orbit', 'spring', 'collision']);
  const INTEGRATOR_LABELS = {
    'semi-implicit': 'Semi-implicit Euler (240 Hz)',
    verlet: 'Velocity Verlet (Order 2 symplectic)',
    yoshida4: 'Yoshida 4th-order symplectic',
    rk4: 'Classical RK4 (Order 4)'
  };

  const undoStack = [];
  const redoStack = [];

  function loadDraft() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw Error('Invalid autosave payload.');
      }
      const validScene = C.validate(parsed.scene);
      const presetName = VALID_PRESETS.has(parsed.preset) ? parsed.preset : 'pendulum';
      const integ = Object.hasOwn(INTEGRATOR_LABELS, parsed.integrator) ? parsed.integrator : 'semi-implicit';
      return { preset: presetName, integrator: integ, scene: validScene };
    } catch {
      try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(AUTOSAVE_KEY);
      } catch {}
      return null;
    }
  }

  const restoredDraft = loadDraft();
  let currentPreset = restoredDraft ? restoredDraft.preset : 'pendulum';
  let integratorMethod = restoredDraft ? restoredDraft.integrator : 'semi-implicit';
  let scene = restoredDraft ? C.validate(restoredDraft.scene) : C.preset(currentPreset);
  let initial = C.validate(scene);
  const rmMq = (typeof matchMedia === 'function') ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const initReduced = Boolean(rmMq && rmMq.matches);
  let running = !initReduced;
  let rafId = null;
  function scheduleFrame() {
    if (rafId === null && typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(loop);
    }
  }
  let t = 0;
  let acc = 0;
  let last = null;
  let stepCount = 0;
  let placing = false;
  let drag = null;
  let dragStartSnapshot = null;
  let pendingParamSnapshot = null;
  let serial = 0;
  let graphMode = 'work-energy'; // 'work-energy' or 'classic'

  const dt = 1 / 240;

  function snapshotState() {
    return JSON.stringify({
      preset: currentPreset,
      integrator: integratorMethod,
      scene: C.validate(scene)
    });
  }

  function saveDraft() {
    try {
      if (typeof localStorage === 'undefined') return true;
      localStorage.setItem(AUTOSAVE_KEY, snapshotState());
      return true;
    } catch (_) {
      setStatus('Autosave unavailable (storage quota or disabled); export JSON to keep changes.', true);
      return false;
    }
  }

  function syncHistoryButtons() {
    const u = $('undo');
    const r = $('redo');
    if (u) u.disabled = undoStack.length === 0;
    if (r) r.disabled = redoStack.length === 0;
  }

  function pushHistory(preSnapshot) {
    pendingParamSnapshot = null;
    let snap;
    try {
      snap = preSnapshot || snapshotState();
    } catch {
      return;
    }
    if (undoStack.length && undoStack[undoStack.length - 1] === snap) return;
    undoStack.push(snap);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    syncHistoryButtons();
  }

  function isEditableTarget(target) {
    if (!target) return false;
    const tag = String(target.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
  }

  // Initialize Ghost Trail and Work-Energy Tracker
  const ghostTrail = G ? G.createGhostTrail({
    maxGhosts: 15,
    interval: 12,
    enabled: true,
    baseOpacity: 0.35,
    minOpacity: 0.04
  }) : null;

  const workEnergyTracker = G ? G.createWorkEnergyTracker(initial, {
    maxHistory: 180,
    tolerance: 1e-4
  }) : null;

  function setStatus(text, isError = false) {
    const el = $('status');
    const politeEl = $('status-polite');
    const alertEl = $('status-alert');
    const msg = text || '';
    const errFlag = Boolean(isError && msg);
    if (el) {
      el.textContent = msg;
      if (el.classList && typeof el.classList.toggle === 'function') {
        el.classList.toggle('is-error', errFlag);
      }
    }
    if (errFlag) {
      if (politeEl) politeEl.textContent = '';
      if (alertEl) {
        alertEl.textContent = alertEl.textContent === msg ? `${msg}\u00a0` : msg;
      }
    } else {
      if (alertEl) alertEl.textContent = '';
      if (politeEl) {
        politeEl.textContent = (msg && politeEl.textContent === msg) ? `${msg}\u00a0` : msg;
      }
    }
  }

  function syncControls() {
    for (const [id, key, out] of [
      ['gravity', 'gravity', 'gval'],
      ['attraction', 'G', 'aval'],
      ['bounce', 'bounce', 'bval']
    ]) {
      const input = $(id);
      const output = $(out);
      if (input && scene[key] !== undefined) {
        input.value = scene[key];
      }
      if (output && scene[key] !== undefined) {
        output.textContent = scene[key].toFixed(2);
      }
    }

    // Sync sweep parameter defaults based on current scene
    const sweepParam = $('sweep-param');
    if (sweepParam) {
      updateSweepRangeDefaults(sweepParam.value);
    }
  }

  function updateSweepRangeDefaults(param) {
    const minInput = $('sweep-min');
    const maxInput = $('sweep-max');
    if (!minInput || !maxInput) return;

    const defs = getSweepParamDefaults(param);
    minInput.value = String(defs.min);
    maxInput.value = String(defs.max);
  }

  function captureUiTransaction() {
    return {
      scene,
      initial,
      t,
      acc,
      last,
      stepCount,
      accumulatedStepWork,
      pendingParamSnapshot,
      currentPreset,
      integratorMethod,
      undoStack: undoStack.slice(),
      redoStack: redoStack.slice(),
      ghostCp: (ghostTrail && typeof ghostTrail.captureCheckpoint === 'function') ? ghostTrail.captureCheckpoint() : null,
      trackerCp: (workEnergyTracker && typeof workEnergyTracker.captureCheckpoint === 'function') ? workEnergyTracker.captureCheckpoint() : null
    };
  }

  function restoreUiTransaction(tx) {
    if (!tx) return;
    scene = tx.scene;
    initial = tx.initial;
    t = tx.t;
    acc = tx.acc;
    last = tx.last;
    stepCount = tx.stepCount;
    accumulatedStepWork = tx.accumulatedStepWork;
    pendingParamSnapshot = tx.pendingParamSnapshot;
    currentPreset = tx.currentPreset;
    integratorMethod = tx.integratorMethod;
    undoStack.length = 0;
    for (const u of tx.undoStack) undoStack.push(u);
    redoStack.length = 0;
    for (const r of tx.redoStack) redoStack.push(r);
    if (tx.ghostCp !== null && ghostTrail && typeof ghostTrail.restoreCheckpoint === 'function') {
      ghostTrail.restoreCheckpoint(tx.ghostCp);
    }
    if (tx.trackerCp !== null && workEnergyTracker && typeof workEnergyTracker.restoreCheckpoint === 'function') {
      workEnergyTracker.restoreCheckpoint(tx.trackerCp);
    } else if (workEnergyTracker && typeof workEnergyTracker.reset === 'function') {
      try { workEnergyTracker.reset(tx.initial); } catch (_) {}
    }
    const pSel = $('preset');
    if (pSel) pSel.value = currentPreset;
    try { syncControls(); } catch (_) {}
    try { if (typeof syncIntegratorUI === 'function') syncIntegratorUI(); } catch (_) {}
    try { syncHistoryButtons(); } catch (_) {}
  }

  function resetScene(newScene) {
    const nextScene = C.validate(newScene);
    const nextInitial = C.validate(newScene);
    const tx = captureUiTransaction();
    try {
      scene = nextScene;
      initial = nextInitial;
      t = 0;
      acc = 0;
      last = null;
      stepCount = 0;
      accumulatedStepWork = 0;
      if (ghostTrail) ghostTrail.clear();
      if (workEnergyTracker) workEnergyTracker.reset(nextInitial);
      syncControls();
      pendingParamSnapshot = null;
      setStatus('Scene ready.');
      scheduleFrame();
    } catch (err) {
      restoreUiTransaction(tx);
      throw err;
    }
  }

  // --- Input Event Bindings ---
  bindParameterInputs(
    document,
    () => scene,
    () => initial,
    () => workEnergyTracker,
    () => { accumulatedStepWork = 0; }
  );

  for (const id of ['gravity', 'attraction', 'bounce']) {
    const input = $(id);
    if (input && typeof input.addEventListener === 'function') {
      const capturePre = () => {
        if (!pendingParamSnapshot) {
          try { pendingParamSnapshot = snapshotState(); } catch {}
        }
      };
      input.addEventListener('pointerdown', capturePre);
      input.addEventListener('focus', capturePre);
      input.addEventListener('blur', () => {
        pendingParamSnapshot = null;
      });
      input.addEventListener('input', () => {
        if (pendingParamSnapshot) {
          pushHistory(pendingParamSnapshot);
        }
        saveDraft();
        scheduleFrame();
      });
      input.addEventListener('change', () => {
        if (pendingParamSnapshot) {
          pushHistory(pendingParamSnapshot);
        }
        saveDraft();
        scheduleFrame();
      });
    }
  }

  const presetSelect = $('preset');
  if (presetSelect) {
    presetSelect.value = currentPreset;
    presetSelect.onchange = () => {
      const tx = captureUiTransaction();
      try {
        const nextPreset = VALID_PRESETS.has(presetSelect.value) ? presetSelect.value : 'pendulum';
        const nextScene = C.preset(nextPreset);
        let prevSnap = null;
        try { prevSnap = snapshotState(); } catch (_) {}
        resetScene(nextScene);
        currentPreset = nextPreset;
        if (prevSnap !== null) {
          undoStack.push(prevSnap);
          if (undoStack.length > MAX_HISTORY) undoStack.shift();
          redoStack.length = 0;
          syncHistoryButtons();
        }
        saveDraft();
      } catch (err) {
        restoreUiTransaction(tx);
        setStatus(err && err.message ? err.message : String(err), true);
      }
    };
  }

  const integratorSelect = $('integrator');
  const integratorStatusEl = $('integrator-status');
  const modelCaptionEl = $('model-caption');
  function syncIntegratorUI() {
    const label = INTEGRATOR_LABELS[integratorMethod] || INTEGRATOR_LABELS['semi-implicit'];
    if (integratorSelect) integratorSelect.value = integratorMethod;
    if (integratorStatusEl) integratorStatusEl.textContent = `Active: ${label}`;
    if (modelCaptionEl) {
      modelCaptionEl.textContent = `Rigorous two-dimensional Newtonian model · ${label} · Work-Energy theorem conservation balance: E(t) - W_diss(t) = E(0).`;
    }
  }
  syncIntegratorUI();
  if (integratorSelect) {
    integratorSelect.onchange = () => {
      const tx = captureUiTransaction();
      try {
        const next = integratorSelect.value;
        const nextMethod = Object.hasOwn(INTEGRATOR_LABELS, next) ? next : 'semi-implicit';
        let prevSnap = null;
        try { prevSnap = snapshotState(); } catch (_) {}
        integratorMethod = nextMethod;
        syncIntegratorUI();
        const savedOk = saveDraft() !== false;
        if (prevSnap !== null) {
          undoStack.push(prevSnap);
          if (undoStack.length > MAX_HISTORY) undoStack.shift();
          redoStack.length = 0;
          syncHistoryButtons();
        }
        if (savedOk) setStatus(`Integrator set to ${INTEGRATOR_LABELS[integratorMethod]}.`);
        scheduleFrame();
      } catch (err) {
        restoreUiTransaction(tx);
        setStatus(err && err.message ? err.message : String(err), true);
      }
    };
  }

  function applyHistorySnapshot(raw) {
    const parsed = JSON.parse(raw);
    const validScene = C.validate(parsed.scene);
    const tx = captureUiTransaction();
    try {
      resetScene(validScene);
      currentPreset = VALID_PRESETS.has(parsed.preset) ? parsed.preset : 'pendulum';
      integratorMethod = Object.hasOwn(INTEGRATOR_LABELS, parsed.integrator) ? parsed.integrator : 'semi-implicit';
      if (presetSelect) presetSelect.value = currentPreset;
      syncIntegratorUI();
      const savedOk = saveDraft() !== false;
      syncHistoryButtons();
      return savedOk;
    } catch (err) {
      restoreUiTransaction(tx);
      throw err;
    }
  }

  function undo() {
    if (!undoStack.length) return;
    try {
      let current = null;
      let snapWarn = false;
      try { current = snapshotState(); } catch (_) { current = null; snapWarn = true; }
      const target = undoStack[undoStack.length - 1];
      const savedOk = applyHistorySnapshot(target) !== false;
      pendingParamSnapshot = null;
      undoStack.pop();
      if (current !== null) {
        redoStack.push(current);
        if (redoStack.length > MAX_HISTORY) redoStack.shift();
      }
      syncHistoryButtons();
      if (savedOk) setStatus(snapWarn ? 'Undid last change (previous live state could not be saved for redo).' : 'Undid last change.');
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  function redo() {
    if (!redoStack.length) return;
    try {
      let current = null;
      let snapWarn = false;
      try { current = snapshotState(); } catch (_) { current = null; snapWarn = true; }
      const target = redoStack[redoStack.length - 1];
      const savedOk = applyHistorySnapshot(target) !== false;
      pendingParamSnapshot = null;
      redoStack.pop();
      if (current !== null) {
        undoStack.push(current);
        if (undoStack.length > MAX_HISTORY) undoStack.shift();
      }
      syncHistoryButtons();
      if (savedOk) setStatus(snapWarn ? 'Redid change (previous live state could not be saved for undo).' : 'Redid change.');
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  const undoBtn = $('undo');
  if (undoBtn) undoBtn.onclick = undo;
  const redoBtn = $('redo');
  if (redoBtn) redoBtn.onclick = redo;

  if (typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      const key = String(e.key || '').toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    });
  }

  const playBtn = $('play');
  if (playBtn) {
    playBtn.textContent = running ? 'Pause' : 'Run';
    playBtn.onclick = () => {
      running = !running;
      if (!running) { last = null; acc = 0; }
      playBtn.textContent = running ? 'Pause' : 'Run';
      scheduleFrame();
    };
  }
  if (rmMq && typeof rmMq.addEventListener === 'function') {
    rmMq.addEventListener('change', e => {
      if (e.matches) {
        running = false;
        last = null;
        acc = 0;
        if (playBtn) playBtn.textContent = 'Run';
      }
      scheduleFrame();
    });
  }

  const stepBtn = $('step');
  if (stepBtn) {
    stepBtn.onclick = () => {
      running = false;
      last = null;
      acc = 0;
      if (playBtn) playBtn.textContent = 'Run';
      advance();
      draw();
    };
  }

  const resetBtn = $('reset');
  if (resetBtn) {
    resetBtn.onclick = () => {
      const tx = captureUiTransaction();
      try {
        let prevSnap = null;
        try { prevSnap = snapshotState(); } catch (_) {}
        resetScene(initial);
        saveDraft();
        if (prevSnap !== null) {
          undoStack.push(prevSnap);
          if (undoStack.length > MAX_HISTORY) undoStack.shift();
          redoStack.length = 0;
          syncHistoryButtons();
        }
      } catch (err) {
        restoreUiTransaction(tx);
        setStatus(err && err.message ? err.message : String(err), true);
      }
    };
  }

  const addBtn = $('add');
  if (addBtn) {
    addBtn.onclick = () => {
      placing = true;
      setStatus('Click the canvas to place a body.');
    };
  }

  // Ghost Trail UI controls
  const ghostToggle = $('ghost-enabled');
  if (ghostToggle && ghostTrail) {
    ghostToggle.onchange = () => {
      ghostTrail.enabled = ghostToggle.checked;
      scheduleFrame();
    };
  }

  const ghostLength = $('ghost-length');
  const ghostLengthVal = $('ghost-length-val');
  if (ghostLength && ghostTrail) {
    ghostLength.oninput = () => {
      const val = Number(ghostLength.value);
      ghostTrail.maxGhosts = val;
      if (ghostLengthVal) ghostLengthVal.textContent = String(val);
      scheduleFrame();
    };
  }

  const ghostInterval = $('ghost-interval');
  const ghostIntervalVal = $('ghost-interval-val');
  if (ghostInterval && ghostTrail) {
    ghostInterval.oninput = () => {
      const val = Number(ghostInterval.value);
      ghostTrail.interval = val;
      if (ghostIntervalVal) ghostIntervalVal.textContent = `${val} steps`;
      scheduleFrame();
    };
  }

  const ghostClearBtn = $('ghost-clear');
  if (ghostClearBtn && ghostTrail) {
    ghostClearBtn.onclick = () => {
      ghostTrail.clear();
      ghostTrail.clearSweepTrails();
      setStatus('Ghost trails cleared.');
      scheduleFrame();
    };
  }

  // Parameter Sweep UI Controller
  const sweepController = createSweepUIController(document, S, () => scene, setStatus, () => ghostTrail, () => scheduleFrame());

  // Work-Energy Graph Mode Toggle & CSV Export
  const graphModeBtn = $('graph-mode');
  if (graphModeBtn) {
    graphModeBtn.onclick = () => {
      graphMode = graphMode === 'work-energy' ? 'classic' : 'work-energy';
      graphModeBtn.textContent = graphMode === 'work-energy' ? 'Mode: Work-Energy' : 'Mode: Classic';
      scheduleFrame();
    };
  }

  const weCsvBtn = $('we-csv');
  if (weCsvBtn && workEnergyTracker) {
    weCsvBtn.onclick = () => {
      const csv = workEnergyTracker.exportCSV();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'reality-work-energy.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 500);
      setStatus('Work-Energy CSV exported.');
    };
  }

  // --- Canvas Pointer Interactions ---
  function getCanvasPoint(e) {
    const r = viewCanvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * 12,
      y: ((e.clientY - r.top) / r.height) * 8
    };
  }

  if (viewCanvas) {
    viewCanvas.onpointerdown = e => {
      const p = getCanvasPoint(e);
      if (placing) {
        if (scene.bodies.length >= 80) {
          setStatus('Body limit reached.');
          return;
        }
        const m = Math.max(0.1, Math.min(20, Number($('mass')?.value) || 1));
        let id;
        do {
          id = 'body-' + (++serial);
        } while (scene.bodies.some(b => b.id === id));

        pushHistory();
        scene.bodies.push({
          id,
          x: p.x,
          y: p.y,
          vx: 0,
          vy: 0,
          m,
          r: 0.18,
          fixed: false
        });
        initial = C.validate(scene);
        accumulatedStepWork = 0;
        if (workEnergyTracker) workEnergyTracker.reset(initial);
        placing = false;
        const savedOk = saveDraft() !== false;
        if (savedOk) setStatus('Body added.');
        scheduleFrame();
        return;
      }

      drag = scene.bodies.find(b => Math.hypot(b.x - p.x, b.y - p.y) < b.r + 0.15);
      if (drag) {
        try { dragStartSnapshot = snapshotState(); } catch { dragStartSnapshot = null; }
        if (typeof viewCanvas.setPointerCapture === 'function') {
          viewCanvas.setPointerCapture(e.pointerId);
        }
      }
    };

    viewCanvas.onpointermove = e => {
      if (!drag) return;
      const p = getCanvasPoint(e);
      drag.x = Math.max(0.1, Math.min(11.9, p.x));
      drag.y = Math.max(0.1, Math.min(7.9, p.y));
      drag.vx = 0;
      drag.vy = 0;
      scheduleFrame();
    };

    viewCanvas.onpointerup = viewCanvas.onpointercancel = () => {
      if (drag) {
        drag = null;
        if (dragStartSnapshot) {
          pushHistory(dragStartSnapshot);
          dragStartSnapshot = null;
        }
        initial = C.validate(scene);
        accumulatedStepWork = 0;
        if (ghostTrail) ghostTrail.clear();
        if (workEnergyTracker) workEnergyTracker.reset(initial);
        saveDraft();
        scheduleFrame();
      }
    };
  }

  let accumulatedStepWork = 0;

  function stepWithSelectedIntegrator(sc, h) {
    if (integratorMethod === 'semi-implicit' || !INT || typeof INT.step !== 'function') {
      if (G && G.stepWithWorkEnergy) {
        return G.stepWithWorkEnergy(sc, h).stepDissipatedWork;
      }
      C.step(sc, h);
      return 0;
    }
    const idToIdx = new Map(sc.bodies.map((b, i) => [b.id, i]));
    const state3d = {
      gravity: sc.gravity,
      G: sc.G,
      bodies: sc.bodies.map(b => ({
        id: b.id,
        p: [b.x, 8 - b.y, 0],
        v: [b.vx, -b.vy, 0],
        m: b.m,
        fixed: Boolean(b.fixed)
      })),
      springs: (sc.springs || [])
        .map(s => ({ a: idToIdx.get(s.a), b: idToIdx.get(s.b), length: s.length, k: s.k, damping: s.damping }))
        .filter(s => Number.isInteger(s.a) && Number.isInteger(s.b) && s.a !== s.b)
    };
    const outMetrics = { stepDampingWork: 0 };
    const next3d = INT.step(state3d, h, { method: integratorMethod, softeningSq: 0.01, outMetrics });
    for (let i = 0; i < sc.bodies.length; i++) {
      const b = sc.bodies[i];
      if (b.fixed) continue;
      const nb = next3d.bodies[i];
      b.x = nb.p[0];
      b.y = 8 - nb.p[1];
      b.vx = nb.v[0];
      b.vy = -nb.v[1];
    }
    let dissWork = outMetrics.stepDampingWork;
    // Resolve 2D pair collisions and wall reflections consistent with RealityCore / RealityGhost (+ full delta-U)
    const bs = sc.bodies;
    const springs = Array.isArray(sc.springs) ? sc.springs : [];
    const g = Number.isFinite(sc.gravity) ? sc.gravity : 0;
    const Gval = Number.isFinite(sc.G) ? sc.G : 0;
    const idxMap = new Map(bs.map((b, idx) => [b.id, idx]));
    const computeProjU = () => {
      let u = 0;
      if (g !== 0) {
        for (let bi = 0; bi < bs.length; bi++) u += bs[bi].m * g * (8 - bs[bi].y);
      }
      if (springs.length > 0) {
        for (let si = 0; si < springs.length; si++) {
          const l = springs[si];
          if (!Number.isFinite(l.k) || !Number.isFinite(l.length)) throw Error('Non-finite spring parameter.');
          const ai = idxMap.get(l.a), bj = idxMap.get(l.b);
          if (ai === undefined || bj === undefined) continue;
          const sa = bs[ai], sb = bs[bj];
          u += 0.5 * l.k * (Math.hypot(sb.x - sa.x, sb.y - sa.y) - l.length) ** 2;
        }
      }
      if (Gval !== 0) {
        for (let i = 0; i < bs.length; i++) {
          for (let j = i + 1; j < bs.length; j++) {
            const sa = bs[i], sb = bs[j];
            u -= (Gval * sa.m * sb.m) / Math.sqrt((sa.x - sb.x) ** 2 + (sa.y - sb.y) ** 2 + 0.01);
          }
        }
      }
      return u;
    };
    const hasAnyU = g !== 0 || Gval !== 0 || springs.length > 0;
    const uBeforeProj = hasAnyU ? computeProjU() : 0;
    let anyProjected = false;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i], b = bs[j];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), rr = a.r + b.r;
        if (d >= rr) continue;
        const nx = d > 1e-8 ? dx / d : 1, ny = d > 1e-8 ? dy / d : 0;
        const ia = a.fixed ? 0 : 1 / a.m, ib = b.fixed ? 0 : 1 / b.m, sum = ia + ib;
        if (!sum) continue;
        const overlap = rr - d;
        a.x -= nx * overlap * ia / sum;
        a.y -= ny * overlap * ia / sum;
        b.x += nx * overlap * ib / sum;
        b.y += ny * overlap * ib / sum;
        anyProjected = true;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          const impulse = -(1 + sc.bounce) * rel / sum;
          dissWork -= 0.5 * ((1 - sc.bounce * sc.bounce) / sum) * rel * rel;
          a.vx -= impulse * nx * ia;
          a.vy -= impulse * ny * ia;
          b.vx += impulse * nx * ib;
          b.vy += impulse * ny * ib;
        }
      }
    }
    if (sc.wall) {
      for (const b of bs) {
        if (b.fixed) continue;
        if (b.x < b.r) {
          b.x = b.r;
          anyProjected = true;
          if (b.vx < 0) {
            const vn = b.vx;
            b.vx = -b.vx * sc.bounce;
            if (sc.bounce < 1) dissWork -= 0.5 * b.m * vn * vn * (1 - sc.bounce * sc.bounce);
          }
        } else if (b.x > 12 - b.r) {
          b.x = 12 - b.r;
          anyProjected = true;
          if (b.vx > 0) {
            const vn = b.vx;
            b.vx = -b.vx * sc.bounce;
            if (sc.bounce < 1) dissWork -= 0.5 * b.m * vn * vn * (1 - sc.bounce * sc.bounce);
          }
        }
        if (b.y < b.r) {
          b.y = b.r;
          anyProjected = true;
          if (b.vy < 0) {
            const vn = b.vy;
            b.vy = -b.vy * sc.bounce;
            if (sc.bounce < 1) dissWork -= 0.5 * b.m * vn * vn * (1 - sc.bounce * sc.bounce);
          }
        } else if (b.y > 8 - b.r) {
          b.y = 8 - b.r;
          anyProjected = true;
          if (b.vy > 0) {
            const vn = b.vy;
            b.vy = -b.vy * sc.bounce;
            if (sc.bounce < 1) dissWork -= 0.5 * b.m * vn * vn * (1 - sc.bounce * sc.bounce);
          }
        }
      }
    }
    if (anyProjected && hasAnyU) {
      dissWork += (computeProjU() - uBeforeProj);
    }
    if (!Number.isFinite(dissWork) || bs.some(b => ![b.x, b.y, b.vx, b.vy].every(Number.isFinite))) {
      throw Error('Simulation became unstable; reset or lower stiffness.');
    }
    return dissWork;
  }

  // --- Physics Advance & Energy Record ---
  function advance() {
    const prevT = t;
    const prevSteps = stepCount;
    const prevWork = accumulatedStepWork;
    const prevBodies = (scene && Array.isArray(scene.bodies)) ? scene.bodies.map(b => Object.assign({}, b)) : null;
    const prevGhostCp = (ghostTrail && typeof ghostTrail.captureCheckpoint === 'function') ? ghostTrail.captureCheckpoint() : null;
    try {
      const stepWork = stepWithSelectedIntegrator(scene, dt);
      if (!Number.isFinite(stepWork)) throw new Error('Non-finite step work detected.');
      const nextWork = accumulatedStepWork + stepWork;
      if (!Number.isFinite(nextWork)) throw new Error('Accumulated step work overflowed finite bounds.');

      t += dt;
      stepCount++;
      accumulatedStepWork = nextWork;

      // Capture ghost frame
      if (ghostTrail) {
        ghostTrail.capture(scene, t, stepCount);
      }

      // Record work-energy history every 24 steps = 0.1s
      if (stepCount % 24 === 0 && workEnergyTracker) {
        workEnergyTracker.record(scene, t, accumulatedStepWork);
        accumulatedStepWork = 0;
      }
    } catch (e) {
      t = prevT;
      stepCount = prevSteps;
      accumulatedStepWork = prevWork;
      if (prevBodies && scene && Array.isArray(scene.bodies)) scene.bodies = prevBodies;
      if (prevGhostCp !== null && ghostTrail && typeof ghostTrail.restoreCheckpoint === 'function') ghostTrail.restoreCheckpoint(prevGhostCp);
      running = false;
      last = null;
      acc = 0;
      if (playBtn) playBtn.textContent = 'Run';
      setStatus(e && e.message ? e.message : String(e), true);
    }
  }

  // --- Canvas Rendering & HUD ---
  function draw() {
    try {
      if (ctx && viewCanvas) {
        const w = viewCanvas.width || 600;
        const h = viewCanvas.height || 400;
        const k = w / 12;

        ctx.clearRect(0, 0, w, h);

        // Background grid
        ctx.strokeStyle = '#1d2f38';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 12; i++) {
          ctx.beginPath();
          ctx.moveTo(i * k, 0);
          ctx.lineTo(i * k, h);
          ctx.stroke();
        }
        for (let i = 0; i <= 8; i++) {
          ctx.beginPath();
          ctx.moveTo(0, i * k);
          ctx.lineTo(w, i * k);
          ctx.stroke();
        }

        // Render Ghost Trails (past trajectory snapshots)
        if (ghostTrail) {
          ghostTrail.render(ctx, k);
          ghostTrail.renderSweepTrails(ctx, k);
        }

        // Render Springs
        ctx.strokeStyle = '#a3c4cb';
        ctx.lineWidth = 2;
        for (const l of (scene.springs || [])) {
          const a = scene.bodies.find(b => b.id === l.a);
          const b = scene.bodies.find(b => b.id === l.b);
          if (a && b) {
            ctx.beginPath();
            ctx.moveTo(a.x * k, a.y * k);
            ctx.lineTo(b.x * k, b.y * k);
            ctx.stroke();
          }
        }

        // Render Active Bodies & Velocity Vectors
        for (const b of scene.bodies) {
          const x = b.x * k;
          const y = b.y * k;
          ctx.fillStyle = b.fixed ? '#f3b76a' : '#74ebcb';
          ctx.beginPath();
          if (b.fixed) {
            ctx.rect(x - b.r * k, y - b.r * k, b.r * k * 2, b.r * k * 2);
          } else {
            ctx.arc(x, y, b.r * k, 0, Math.PI * 2);
          }
          ctx.fill();

          // Velocity vector
          if (!b.fixed && ((b.vx || 0) !== 0 || (b.vy || 0) !== 0)) {
            ctx.strokeStyle = '#f4f9ff';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + (b.vx || 0) * k * 0.12, y + (b.vy || 0) * k * 0.12);
            ctx.stroke();
          }

          ctx.fillStyle = '#d0e5ee';
          ctx.font = '12px monospace';
          ctx.fillText(b.id, x + 8, y - 10);
        }
      }

      // Update Energy Metrics
      const E = C.energy(scene);
      if (!E || !Number.isFinite(E.kinetic) || !Number.isFinite(E.potential) || !Number.isFinite(E.total)) {
        throw new Error('Non-finite energy readout detected.');
      }
      const keEl = $('ke');
      const peEl = $('pe');
      const teEl = $('te');
      if (keEl) keEl.textContent = E.kinetic.toFixed(2) + ' J';
      if (peEl) peEl.textContent = E.potential.toFixed(2) + ' J';
      if (teEl) teEl.textContent = E.total.toFixed(2) + ' J';

      const clockEl = $('clock');
      if (clockEl) clockEl.textContent = t.toFixed(2) + ' s';

      // Work-Energy Invariant Readouts
      if (workEnergyTracker) {
        const audit = workEnergyTracker.audit(scene, accumulatedStepWork);
        if (!audit || !Number.isFinite(audit.totalWorkDissipated) || !Number.isFinite(audit.balance) || !Number.isFinite(audit.relativeDrift)) {
          throw new Error('Non-finite work-energy audit readout detected.');
        }
        const dissEl = $('we-diss');
        const balEl = $('we-bal');
        const driftEl = $('we-drift');

        if (dissEl) dissEl.textContent = audit.totalWorkDissipated.toFixed(2) + ' J';
        if (balEl) balEl.textContent = audit.balance.toFixed(2) + ' J';
        if (driftEl) driftEl.textContent = (audit.relativeDrift * 100).toFixed(2) + '%';

        // Render Work-Energy Plot on Graph Canvas
        if (gc && graphCanvas) {
          workEnergyTracker.renderPlot(gc, graphCanvas.width || 900, graphCanvas.height || 120, {
            mode: graphMode
          });
        }
      }
    } catch (e) {
      running = false;
      last = null;
      acc = 0;
      if (playBtn) playBtn.textContent = 'Run';
      for (const id of ['ke', 'pe', 'te', 'we-diss', 'we-bal', 'we-drift']) {
        const el = $(id);
        if (el) el.textContent = '—';
      }
      setStatus(e && e.message ? e.message : String(e), true);
    }
  }

  // Main Animation Loop
  function loop(now) {
    rafId = null;
    if (last !== null && running && Number.isFinite(now)) {
      acc += Math.max(0, Math.min(0.05, (now - last) / 1000));
      while (acc >= dt && running) {
        advance();
        if (!running) return;
        acc -= dt;
      }
    }
    last = running ? (Number.isFinite(now) ? ((last !== null && now < last && (last - now) <= 1000) ? last : now) : last) : null;
    draw();
    if (running) {
      scheduleFrame();
    }
  }

  // Scene Import & Export
  function downloadScene(s) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reality-scene.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  const saveBtn = $('save');
  if (saveBtn) saveBtn.onclick = () => downloadScene(scene);

  const loadInput = $('load');
  if (loadInput) {
    loadInput.onchange = async e => {
      try {
        const f = e.target.files[0];
        if (!f) return;
        if (f.size > 250000) throw Error('Scene too large.');
        const nextScene = C.validate(JSON.parse(await f.text()));
        const tx = captureUiTransaction();
        try {
          let prevSnap = null;
          try { prevSnap = snapshotState(); } catch (_) {}
          resetScene(nextScene);
          if (prevSnap !== null) {
            undoStack.push(prevSnap);
            if (undoStack.length > MAX_HISTORY) undoStack.shift();
            redoStack.length = 0;
          }
          saveDraft();
          syncHistoryButtons();
        } catch (saveErr) {
          restoreUiTransaction(tx);
          throw saveErr;
        }
      } catch (err) {
        setStatus(err.message, true);
      }
      e.target.value = '';
    };
  }

  const runVerifBtn = $('run-verification');
  const verifStatusEl = $('verification-status');
  const verifSummaryEl = $('verification-summary');
  let latestVerifReport = null;

  if (runVerifBtn) {
    runVerifBtn.onclick = () => {
      const verifEngine = V || (RealityCore && RealityCore.Verification) || (root && root.RealityVerification);
      if (!verifEngine) {
        if (verifStatusEl) verifStatusEl.textContent = 'Verification engine not available.';
        return;
      }
      try {
        if (verifStatusEl) verifStatusEl.textContent = 'Running verification benchmarks...';
        const labConfig = verifEngine.loadLab ? verifEngine.loadLab() : null;
        const res = verifEngine.verifyAll(labConfig);
        latestVerifReport = verifEngine.generateReport(res, 'markdown');
        if (verifStatusEl) {
          verifStatusEl.textContent = `Verification ${res.allPassed ? 'PASSED' : 'FAILED'}: ${res.passedCount}/${res.totalCount} benchmarks compliant.`;
        }
        if (verifSummaryEl) {
          const allRows = [
            ...(Array.isArray(res.analytical) ? res.analytical : []),
            ...(Array.isArray(res.constrained) ? res.constrained : []),
            ...(Array.isArray(res.contact) ? res.contact : [])
          ];
          verifSummaryEl.replaceChildren(
            ...allRows.map(r => {
              const row = document.createElement('div');
              row.textContent = `${r.passed ? 'PASS' : 'FAIL'} · ${r.id || r.name}`;
              return row;
            })
          );
        }
      } catch (err) {
        if (verifStatusEl) verifStatusEl.textContent = 'Verification error: ' + err.message;
      }
    };
  }

  const exportVerifBtn = $('export-verif-report');
  if (exportVerifBtn) {
    exportVerifBtn.onclick = () => {
      const verifEngine = V || (RealityCore && RealityCore.Verification) || (root && root.RealityVerification);
      if (!latestVerifReport && verifEngine) {
        const labConfig = verifEngine.loadLab ? verifEngine.loadLab() : null;
        const res = verifEngine.verifyAll(labConfig);
        latestVerifReport = verifEngine.generateReport(res, 'markdown');
      }
      if (latestVerifReport) {
        const blob = new Blob([latestVerifReport], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'reality-verification-report.md';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 500);
      }
    };
  }

  const contactsDiagBtn = $('run-contacts-diag');
  const contactsDiagStatusEl = $('contacts-diag-status');
  if (contactsDiagBtn && contactsDiagStatusEl) {
    contactsDiagBtn.onclick = () => {
      if (!ROT || !CON) {
        contactsDiagStatusEl.textContent = 'Rotation/Contacts modules unavailable.';
        return;
      }
      try {
        const rb0 = ROT.createRigidBody({
          m: 3,
          I_body: ROT.Inertia.fromBox(2, 1, 2, 3),
          q: [0, 0, 0, 1],
          omega: [1, 2, 0.5]
        });
        const oxL = Math.hypot(
          rb0.omega[1] * rb0.L[2] - rb0.omega[2] * rb0.L[1],
          rb0.omega[2] * rb0.L[0] - rb0.omega[0] * rb0.L[2],
          rb0.omega[0] * rb0.L[1] - rb0.omega[1] * rb0.L[0]
        );
        const isAniso = rb0.I_body[0] !== rb0.I_body[4] && oxL > 0.5;
        let rb = ROT.safeClone(rb0);
        for (let i = 0; i < 100; i++) rb = ROT.stepYoshida4(rb, 1 / 120);
        const rotAudit = ROT.auditRotationalInvariants(rb0, rb);
        const boxBody = CON.createColliderBody({
          id: 'diag-box',
          shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] },
          p: [0, 0.49, 0],
          v: [0, 0, 0],
          m: 1,
          restitution: 0
        });
        const sc3d = { gravity: [0, -9.81, 0], bodies: [boxBody], planes: [{ normal: [0, 1, 0], offset: 0 }], joints: [] };
        const stepped = CON.stepRigidScene(sc3d, 1 / 120);
        const contactCount = Array.isArray(stepped._lastContacts) ? stepped._lastContacts.length : 0;
        const ok = isAniso && rotAudit.L_drift < 1e-12 && rotAudit.q_norm_err < 1e-12 && contactCount > 0;
        contactsDiagStatusEl.textContent = `${ok ? 'OK' : 'CHECK'} · aniso=${isAniso} · |dL|/|L0|=${rotAudit.L_drift.toExponential(2)} · |dq|=${rotAudit.q_norm_err.toExponential(2)} · contacts=${contactCount}`;
      } catch (err) {
        contactsDiagStatusEl.textContent = '3D diagnostic error: ' + err.message;
      }
    };
  }

  const exprInputEl = $('expr-input');
  const exprEvalBtn = $('expr-eval');
  const exprOutputEl = $('expr-output');
  if (exprEvalBtn && exprInputEl && exprOutputEl) {
    exprEvalBtn.onclick = () => {
      if (!EXP) {
        exprOutputEl.textContent = 'SI Expression AST engine unavailable.';
        return;
      }
      try {
        const ast = EXP.parse(String(exprInputEl.value || ''));
        const tc = EXP.typeCheck(ast);
        if (!tc || !tc.valid) {
          exprOutputEl.textContent = `Dimension error: ${(tc && tc.error) || 'invalid SI expression'}`;
          return;
        }
        const val = EXP.evaluate(ast);
        exprOutputEl.textContent = `${Number.isFinite(val) ? val.toPrecision(6).replace(/\.?0+$/, '') : val} ${tc.formattedDimensions || ''}`.trim();
      } catch (err) {
        exprOutputEl.textContent = 'AST error: ' + err.message;
      }
    };
  }

  // Initial startup
  if (root && typeof root.addEventListener === 'function') {
    root.addEventListener('resize', scheduleFrame);
  }
  syncControls();
  syncHistoryButtons();
  draw();
  if (running) {
    scheduleFrame();
  }

  return {
    getScene: () => scene,
    getInitial: () => initial,
    getTracker: () => workEnergyTracker,
    getGhostTrail: () => ghostTrail,
    getAccumulatedStepWork: () => accumulatedStepWork,
    resetScene,
    syncControls,
    advance,
    draw
  };
  }

  if (typeof root !== 'undefined' && root.document) {
    initApp();
  }

  return {
    getSweepParamDefaults,
    parseBoundInput,
    parseSamplesInput,
    createSweepUIController,
    bindParameterInputs,
    initApp
  };
});