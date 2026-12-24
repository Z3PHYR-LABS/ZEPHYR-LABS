/**
 * Zephyr Reality — Dedicated Web Worker & Worker Thread for Parameter Sweeps
 *
 * Runs simulation parameter sweeps in background thread without blocking the UI thread.
 * Supports:
 * - Browser Web Worker (self.onmessage / self.postMessage)
 * - Node.js worker_threads (parentPort.on / parentPort.postMessage)
 * - Job cancellation (cancel message)
 * - Step-by-step progress events
 *
 * License: MIT
 */

'use strict';

(function () {
  const isNode = typeof process !== 'undefined' && process.versions && process.versions.node && typeof require === 'function';

  let RealityGhost = null;
  let RealitySweeps = null;

  if (isNode) {
    try {
      RealityGhost = require('./ghost.js');
      RealitySweeps = require('./sweep.js');
    } catch {}
  } else if (typeof importScripts === 'function') {
    try {
      importScripts('ghost.js', 'sweep.js');
      RealityGhost = self.RealityGhost;
      RealitySweeps = self.RealitySweeps;
    } catch {}
  }

  let isCancelled = false;
  let currentJobId = null;

  function handleMessage(msg, postFn) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'cancel') {
      if (msg.jobId === currentJobId) {
        isCancelled = true;
      }
      return;
    }

    if (msg.type === 'start') {
      currentJobId = msg.jobId;
      isCancelled = false;

      const { jobId, scene, config, paramValues } = msg;

      try {
        const Sweeps = RealitySweeps || (typeof globalThis !== 'undefined' ? globalThis.RealitySweeps : null);
        if (!Sweeps) {
          throw new Error('RealitySweeps module not loaded in worker');
        }

        const results = [];
        for (let i = 0; i < paramValues.length; i++) {
          if (isCancelled) {
            postFn({
              type: 'error',
              jobId,
              error: `Parameter sweep cancelled: ${jobId}`
            });
            return;
          }

          const val = paramValues[i];
          const trialResult = Sweeps.executeSweepTrial(scene, config, val, i);
          results.push(trialResult);

          postFn({
            type: 'progress',
            jobId,
            completed: i + 1,
            total: paramValues.length,
            percent: Math.round(((i + 1) / paramValues.length) * 100),
            currentResult: trialResult
          });
        }

        const stableRuns = results.filter(r => r.stable);
        const periods = stableRuns.map(r => r.period).filter(p => p !== null);
        const amplitudes = stableRuns.map(r => r.amplitude);

        const summary = {
          jobId,
          parameter: config.parameter,
          min: config.min,
          max: config.max,
          samples: config.samples,
          stableCount: stableRuns.length,
          avgPeriod: periods.length ? Number((periods.reduce((a, b) => a + b, 0) / periods.length).toFixed(4)) : null,
          avgAmplitude: amplitudes.length ? Number((amplitudes.reduce((a, b) => a + b, 0) / amplitudes.length).toFixed(4)) : null
        };

        postFn({
          type: 'done',
          jobId,
          result: {
            jobId,
            config,
            results,
            summary
          }
        });
      } catch (err) {
        postFn({
          type: 'error',
          jobId,
          error: err.message || String(err)
        });
      }
    }
  }

  // Set up listeners for worker environment
  if (isNode) {
    try {
      const { parentPort } = require('node:worker_threads');
      if (parentPort) {
        parentPort.on('message', data => handleMessage(data, reply => parentPort.postMessage(reply)));
      }
    } catch {}
  } else if (typeof self !== 'undefined') {
    self.onmessage = function (event) {
      handleMessage(event.data, reply => self.postMessage(reply));
    };
  }
})();
