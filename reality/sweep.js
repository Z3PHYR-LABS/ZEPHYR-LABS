/**
 * Zephyr Reality — Parameter Sweep Engine & Trajectory Analyzer
 *
 * Implements:
 * 1. Parameter Sweep Configuration & Validation:
 *    - Sweeps physical parameters (spring.k, spring.damping, gravity, bounce, attraction, body mass)
 *    - Bounded trial runs (2 <= N <= 50, duration <= 10s)
 * 2. Trajectory Spectral & Kinematic Analysis:
 *    - Mean center calculation & zero-crossing / turning point detection.
 *    - Oscillation period T, natural frequency f = 1/T, and peak amplitude A_max.
 *    - Energy decay rate & damping ratio zeta.
 *    - Work-energy dissipation audit and numerical stability classification.
 * 3. Background Worker Dispatcher with Cancellable Handles:
 *    - Web Worker in browser environments.
 *    - node:worker_threads in Node.js environments.
 *    - Cooperative chunked fallback if worker execution is unavailable.
 *    - Immediate cancel() termination without UI thread lockup.
 *
 * Strict zero-eval, CSP-compliant, offline-first architecture.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const RealityGhost = require('./ghost.js');
    module.exports = factory(RealityGhost);
  } else {
    root.RealitySweeps = factory(root.RealityGhost);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RealityGhost) {

  const SUPPORTED_PARAMS = [
    'spring.k',
    'spring.damping',
    'gravity',
    'bounce',
    'attraction',
    'body.m',
    'body.vx'
  ];

  function isFiniteNumber(x) {
    return typeof x === 'number' && Number.isFinite(x);
  }

  function clamp(x, min, max) {
    return Math.max(min, Math.min(max, x));
  }

  function getDefaultParamBounds(param) {
    switch (param) {
      case 'spring.k':
        return { min: 25, max: 250 };
      case 'spring.damping':
        return { min: 0.05, max: 1.5 };
      case 'gravity':
        return { min: 0, max: 20 };
      case 'bounce':
        return { min: 0.1, max: 1.0 };
      case 'attraction':
        return { min: 0.5, max: 10 };
      case 'body.m':
        return { min: 0.2, max: 5.0 };
      case 'body.vx':
        return { min: -10, max: 10 };
      default:
        return { min: 0, max: 100 };
    }
  }

  function parseBound(val, fallback) {
    if (val === '' || val === null || val === undefined) return fallback;
    const num = Number(val);
    return isFiniteNumber(num) ? num : fallback;
  }

  function parseSamples(val, fallback = 8) {
    if (val === '' || val === null || val === undefined) return fallback;
    const num = Number(val);
    return isFiniteNumber(num) && num >= 2 ? Math.floor(clamp(num, 2, 50)) : fallback;
  }

  function safeClone(obj, depth = 0, maxDepth = 64) {
    if (depth > maxDepth) {
      throw new Error('Maximum clone depth exceeded');
    }
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(item => safeClone(item, depth + 1, maxDepth));
    const out = Object.create(null);
    for (const key of Object.keys(obj)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = safeClone(obj[key], depth + 1, maxDepth);
    }
    return Object.assign({}, out);
  }

  /**
   * Validates and normalizes parameter sweep configuration.
   */
  function validateSweepConfig(config) {
    if (!config || typeof config !== 'object') {
      throw new Error('Invalid sweep configuration: object required');
    }

    const param = String(config.parameter || 'spring.k');
    if (!SUPPORTED_PARAMS.includes(param)) {
      throw new Error(`Unsupported sweep parameter: ${param}. Supported: ${SUPPORTED_PARAMS.join(', ')}`);
    }

    const min = Number(config.min);
    const max = Number(config.max);
    if (!isFiniteNumber(min) || !isFiniteNumber(max)) {
      throw new Error('Invalid sweep range: min and max must be finite numbers');
    }
    if (min > max) {
      throw new Error(`Invalid sweep range: min (${min}) cannot exceed max (${max})`);
    }

    // Default or clamp samples
    const samples = Math.floor(clamp(Number(config.samples) || 8, 2, 50));
    // Default or clamp duration
    const duration = clamp(Number(config.duration) || 2.5, 0.1, 10.0);
    // Integration timestep
    const dt = clamp(Number(config.dt) || (1 / 240), 1 / 1000, 1 / 30);

    return {
      parameter: param,
      min,
      max,
      samples,
      duration,
      dt,
      targetId: config.targetId ? String(config.targetId) : null
    };
  }

  /**
   * Applies a swept parameter value to a clone of the scene.
   */
  function applySweepParameter(baseScene, parameter, value, targetId = null) {
    const scene = safeClone(baseScene);

    if (parameter === 'gravity') {
      scene.gravity = clamp(value, -50, 50);
    } else if (parameter === 'bounce') {
      scene.bounce = clamp(value, 0, 1);
    } else if (parameter === 'attraction') {
      scene.G = clamp(value, 0, 50);
    } else if (parameter === 'spring.k') {
      const kVal = clamp(value, 0, 1000);
      if (Array.isArray(scene.springs)) {
        for (const sp of scene.springs) {
          if (!targetId || sp.a === targetId || sp.b === targetId) {
            sp.k = kVal;
          }
        }
      }
    } else if (parameter === 'spring.damping') {
      const dVal = clamp(value, 0, 50);
      if (Array.isArray(scene.springs)) {
        for (const sp of scene.springs) {
          if (!targetId || sp.a === targetId || sp.b === targetId) {
            sp.damping = dVal;
          }
        }
      }
    } else if (parameter === 'body.m') {
      const mVal = clamp(value, 0.01, 100);
      const target = targetId ? scene.bodies.find(b => b.id === targetId) : scene.bodies.find(b => !b.fixed);
      if (target) target.m = mVal;
    } else if (parameter === 'body.vx') {
      const vxVal = clamp(value, -50, 50);
      const target = targetId ? scene.bodies.find(b => b.id === targetId) : scene.bodies.find(b => !b.fixed);
      if (target) target.vx = vxVal;
    }

    return scene;
  }

  /**
   * Analyzes an array of trajectory position samples { t, x, y, vx, vy, kinetic, potential, total }
   * to determine oscillation period, peak amplitude, decay rate, and stability.
   */
  function analyzeTrajectory(samples, dt = 1 / 240) {
    if (!Array.isArray(samples) || samples.length < 4) {
      return {
        stable: false,
        period: null,
        frequency: null,
        amplitude: 0,
        decayRate: 0,
        dampingRatio: 0,
        peakCount: 0
      };
    }

    // Check for non-finite values (instability)
    for (const pt of samples) {
      if (!isFiniteNumber(pt.x) || !isFiniteNumber(pt.y) || !isFiniteNumber(pt.total)) {
        return {
          stable: false,
          period: null,
          frequency: null,
          amplitude: 0,
          decayRate: 0,
          dampingRatio: 0,
          peakCount: 0
        };
      }
    }

    // Determine primary motion axis (X or Y) based on variance
    const meanX = samples.reduce((s, p) => s + p.x, 0) / samples.length;
    const meanY = samples.reduce((s, p) => s + p.y, 0) / samples.length;
    const varX = samples.reduce((s, p) => s + Math.pow(p.x - meanX, 2), 0) / samples.length;
    const varY = samples.reduce((s, p) => s + Math.pow(p.y - meanY, 2), 0) / samples.length;

    const useX = varX >= varY;
    const signal = samples.map(p => (useX ? p.x - meanX : p.y - meanY));
    const times = samples.map(p => p.t);

    // Calculate maximum amplitude
    const maxAmp = Math.max(...signal.map(Math.abs));

    // Detect positive zero-crossings
    const zeroCrossings = [];
    for (let i = 1; i < signal.length; i++) {
      if (signal[i - 1] <= 0 && signal[i] > 0) {
        // Linear interpolation for exact crossing time
        const frac = -signal[i - 1] / (signal[i] - signal[i - 1] + 1e-12);
        const tCross = times[i - 1] + frac * (times[i] - times[i - 1]);
        zeroCrossings.push(tCross);
      }
    }

    // Detect peaks (local maxima)
    const peaks = [];
    for (let i = 1; i < signal.length - 1; i++) {
      if (signal[i] > signal[i - 1] && signal[i] >= signal[i + 1] && signal[i] > maxAmp * 0.1) {
        peaks.push({ t: times[i], amp: signal[i] });
      }
    }

    // Compute period T
    let period = null;
    let frequency = null;

    if (zeroCrossings.length >= 2) {
      const intervals = [];
      for (let i = 1; i < zeroCrossings.length; i++) {
        intervals.push(zeroCrossings[i] - zeroCrossings[i - 1]);
      }
      period = intervals.reduce((s, x) => s + x, 0) / intervals.length;
      frequency = period > 1e-6 ? 1 / period : null;
    } else if (peaks.length >= 2) {
      const intervals = [];
      for (let i = 1; i < peaks.length; i++) {
        intervals.push(peaks[i].t - peaks[i - 1].t);
      }
      period = intervals.reduce((s, x) => s + x, 0) / intervals.length;
      frequency = period > 1e-6 ? 1 / period : null;
    }

    // Compute damping decay rate lambda from peaks: A(t) = A0 * exp(-lambda * t)
    let decayRate = 0;
    let dampingRatio = 0;
    if (peaks.length >= 2) {
      const pFirst = peaks[0];
      const pLast = peaks[peaks.length - 1];
      const dtSpan = pLast.t - pFirst.t;
      if (dtSpan > 0.05 && pFirst.amp > 1e-5 && pLast.amp > 1e-5) {
        const ratio = pFirst.amp / pLast.amp;
        if (ratio > 1) {
          decayRate = Math.log(ratio) / dtSpan;
          if (period && period > 0) {
            const omega_n = 2 * Math.PI / period;
            dampingRatio = clamp(decayRate / omega_n, 0, 1);
          }
        }
      }
    }

    return {
      stable: true,
      period: period ? Number(period.toFixed(4)) : null,
      frequency: frequency ? Number(frequency.toFixed(3)) : null,
      amplitude: Number(maxAmp.toFixed(4)),
      decayRate: Number(decayRate.toFixed(4)),
      dampingRatio: Number(dampingRatio.toFixed(4)),
      peakCount: peaks.length
    };
  }

  /**
   * Executes a single simulation trial for a swept parameter value.
   */
  function executeSweepTrial(baseScene, config, paramValue, trialIndex, options = {}) {
    const Reality = RealityGhost || (typeof root !== 'undefined' ? root.RealityGhost : null);
    const stepFn = (Reality && Reality.stepWithWorkEnergy) || null;

    const trialScene = applySweepParameter(baseScene, config.parameter, paramValue, config.targetId);
    const primaryBody = trialScene.bodies.find(b => !b.fixed) || trialScene.bodies[0];

    const dt = config.dt;
    const totalSteps = Math.ceil(config.duration / dt);
    const sampleInterval = Math.max(1, Math.floor(totalSteps / 120)); // Up to 120 trajectory samples

    const trajectory = [];
    const ghostPoints = []; // 30 points for rendering sweep ghost trail
    const ghostInterval = Math.max(1, Math.floor(totalSteps / 30));

    let t = 0;
    let totalWork = 0;
    let isStable = true;

    // Palette of distinct hues for sweep trails
    const HUES = ['#74ebcb', '#75baff', '#f3b76a', '#ff7b90', '#c3a6ff', '#eafff9', '#ffd166', '#06d6a0'];
    const trailColor = HUES[trialIndex % HUES.length];

    for (let step = 0; step < totalSteps; step++) {
      try {
        if (stepFn) {
          const stepResult = stepFn(trialScene, dt);
          totalWork += stepResult.stepDissipatedWork;
        } else {
          // Fallback semi-implicit Euler
          const bs = trialScene.bodies;
          const f = bs.map(b => ({ x: 0, y: b.m * (trialScene.gravity || 0) }));
          const ix = new Map(bs.map((b, i) => [b.id, i]));
          for (const l of (trialScene.springs || [])) {
            const a = bs[ix.get(l.a)];
            const b = bs[ix.get(l.b)];
            if (!a || !b) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d = Math.hypot(dx, dy);
            if (d < 1e-8) continue;
            const nx = dx / d;
            const ny = dy / d;
            const q = (l.k || 0) * (d - l.length) + (l.damping || 0) * ((b.vx - a.vx) * nx + (b.vy - a.vy) * ny);
            f[ix.get(l.a)].x += q * nx;
            f[ix.get(l.a)].y += q * ny;
            f[ix.get(l.b)].x -= q * nx;
            f[ix.get(l.b)].y -= q * ny;
          }
          bs.forEach((b, i) => {
            if (b.fixed) return;
            b.vx += (f[i].x / b.m) * dt;
            b.vy += (f[i].y / b.m) * dt;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
          });
        }
        t += dt;

        if (step % sampleInterval === 0 && primaryBody) {
          const energy = (Reality && Reality.computeSceneEnergy) ? Reality.computeSceneEnergy(trialScene) : { total: 0 };
          trajectory.push({
            t,
            x: primaryBody.x,
            y: primaryBody.y,
            vx: primaryBody.vx || 0,
            vy: primaryBody.vy || 0,
            total: energy.total
          });
        }

        if (step % ghostInterval === 0 && primaryBody) {
          ghostPoints.push({
            x: primaryBody.x,
            y: primaryBody.y,
            t
          });
        }
      } catch (err) {
        isStable = false;
        break;
      }
    }

    const analysis = analyzeTrajectory(trajectory, dt);
    const finalEnergy = (Reality && Reality.computeSceneEnergy) ? Reality.computeSceneEnergy(trialScene).total : 0;

    return {
      trialIndex,
      paramValue: Number(paramValue.toFixed(4)),
      stable: isStable && analysis.stable,
      period: analysis.period,
      frequency: analysis.frequency,
      amplitude: analysis.amplitude,
      decayRate: analysis.decayRate,
      dampingRatio: analysis.dampingRatio,
      finalEnergy: Number(finalEnergy.toFixed(3)),
      workDissipated: Number(totalWork.toFixed(3)),
      ghostTrail: {
        label: `${config.parameter}=${paramValue.toFixed(2)}`,
        paramValue,
        color: trailColor,
        points: ghostPoints
      }
    };
  }

  /**
   * Runs a complete parameter sweep across N samples.
   * Dispatches via Web Worker (in browser) or worker_threads (in Node),
   * with asynchronous chunked fallback.
   *
   * Returns a cancellable handle: { jobId, promise, cancel: () => boolean }
   */
  function runParameterSweep(baseScene, config, options = {}) {
    const validated = validateSweepConfig(config);
    const jobId = options.jobId || `sweep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const rawTimeout = (options.timeoutMs === undefined || options.timeoutMs === null) ? 15000 : Number(options.timeoutMs);
    const timeoutMs = Number.isFinite(rawTimeout) ? Math.max(10, Math.min(30000, rawTimeout)) : 15000;

    let isCancelled = false;
    let isTimedOut = false;
    let isDone = false;
    let terminalStatus = 'running';
    let worker = null;
    let timeoutTimer = null;

    let resolvePromise;
    let rejectPromise;
    const promise = new Promise((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });

    function abort(status, message) {
      if (isDone || isCancelled || isTimedOut) return false;
      terminalStatus = status;
      if (status === 'timeout') isTimedOut = true;
      else isCancelled = true;
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (worker) {
        try {
          if (typeof worker.terminate === 'function') worker.terminate();
        } catch {}
      }
      const err = new Error(message);
      err.status = status;
      err.jobId = jobId;
      rejectPromise(err);
      return true;
    }

    function cancel() {
      return abort('cancelled', `Parameter sweep cancelled: ${jobId}`);
    }

    function getStatus() {
      return terminalStatus;
    }

    // Set timeout guard
    timeoutTimer = setTimeout(() => {
      abort('timeout', `Parameter sweep timed out after ${timeoutMs}ms: ${jobId}`);
    }, timeoutMs);

    // Compute parameter step values
    const stepSize = validated.samples > 1 ? (validated.max - validated.min) / (validated.samples - 1) : 0;
    const paramValues = Array.from({ length: validated.samples }, (_, i) => validated.min + i * stepSize);

    // Attempt browser Web Worker
    const isBrowser = typeof window !== 'undefined' && typeof Worker !== 'undefined';
    if (isBrowser) {
      try {
        const workerUrl = new URL('./sweep-worker.js', window.location.href);
        worker = new Worker(workerUrl);

        worker.onmessage = event => {
          if (isCancelled || isTimedOut || isDone) return;
          const msg = event.data;
          if (!msg || msg.jobId !== jobId) return;

          if (msg.type === 'progress') {
            if (typeof options.onProgress === 'function') {
              options.onProgress(msg);
              if (isCancelled || isTimedOut || isDone) return;
            }
          } else if (msg.type === 'done') {
            isDone = true;
            terminalStatus = 'done';
            if (timeoutTimer) {
              clearTimeout(timeoutTimer);
              timeoutTimer = null;
            }
            try { worker.terminate(); } catch {}
            resolvePromise({ ...msg.result, status: 'done' });
          } else if (msg.type === 'error') {
            isDone = true;
            terminalStatus = 'error';
            if (timeoutTimer) {
              clearTimeout(timeoutTimer);
              timeoutTimer = null;
            }
            try { worker.terminate(); } catch {}
            rejectPromise(new Error(msg.error || 'Worker sweep failed'));
          }
        };

        worker.onerror = err => {
          if (isCancelled || isTimedOut || isDone) return;
          isDone = true;
          terminalStatus = 'error';
          if (timeoutTimer) {
            clearTimeout(timeoutTimer);
            timeoutTimer = null;
          }
          try { worker.terminate(); } catch {}
          rejectPromise(err);
        };

        worker.postMessage({
          type: 'start',
          jobId,
          scene: safeClone(baseScene),
          config: validated,
          paramValues
        });

        return { jobId, promise, cancel, getStatus };
      } catch (e) {
        // Fall back to cooperative chunking
      }
    }

    // Cooperative chunked execution (Node or worker fallback)
    const results = [];
    let currentIdx = 0;

    function runNextChunk() {
      if (isCancelled || isTimedOut) return;

      const tStart = Date.now();
      while (currentIdx < paramValues.length && Date.now() - tStart < 30) {
        const val = paramValues[currentIdx];
        const trialResult = executeSweepTrial(baseScene, validated, val, currentIdx, options);
        results.push(trialResult);
        currentIdx++;

        if (typeof options.onProgress === 'function') {
          options.onProgress({
            type: 'progress',
            jobId,
            completed: currentIdx,
            total: paramValues.length,
            percent: Math.round((currentIdx / paramValues.length) * 100),
            currentResult: trialResult
          });
          if (isCancelled || isTimedOut) return;
        }
      }

      if (isCancelled || isTimedOut) return;

      if (currentIdx < paramValues.length) {
        // Yield to event loop to avoid locking the UI / test process
        setTimeout(runNextChunk, 4);
      } else {
        isDone = true;
        terminalStatus = 'done';
        if (timeoutTimer) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }

        const stableRuns = results.filter(r => r.stable);
        const periods = stableRuns.map(r => r.period).filter(p => p !== null);
        const amplitudes = stableRuns.map(r => r.amplitude);

        const summary = {
          jobId,
          parameter: validated.parameter,
          min: validated.min,
          max: validated.max,
          samples: validated.samples,
          stableCount: stableRuns.length,
          avgPeriod: periods.length ? Number((periods.reduce((a, b) => a + b, 0) / periods.length).toFixed(4)) : null,
          avgAmplitude: amplitudes.length ? Number((amplitudes.reduce((a, b) => a + b, 0) / amplitudes.length).toFixed(4)) : null
        };

        const finalPayload = {
          jobId,
          status: 'done',
          config: validated,
          results,
          summary
        };

        resolvePromise(finalPayload);
      }
    }

    // Launch execution
    setTimeout(runNextChunk, 0);

    return { jobId, promise, cancel, getStatus };
  }

  return {
    SUPPORTED_PARAMS,
    getDefaultParamBounds,
    parseBound,
    parseSamples,
    validateSweepConfig,
    applySweepParameter,
    analyzeTrajectory,
    executeSweepTrial,
    runParameterSweep
  };
});
