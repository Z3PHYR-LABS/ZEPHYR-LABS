/**
 * Zephyr Foundry — CSG Interface & Worker Dispatcher
 *
 * Provides main-thread API for CSG solid operations, background worker dispatch,
 * and cancellation tokens.
 *
 * License: MIT
 */

import {
  Vector3,
  Vertex,
  Plane,
  Polygon,
  BSPNode,
  CSG,
  OrthogonalCSG,
  meshVolume,
  analyticVolume,
  compareVolume,
  auditManifold,
  CSGJobManager,
  defaultYield,
  serializeSolid,
  resolveSolid
} from './core/csg.js';

export {
  Vector3,
  Vertex,
  Plane,
  Polygon,
  BSPNode,
  CSG,
  OrthogonalCSG,
  meshVolume,
  analyticVolume,
  compareVolume,
  auditManifold,
  CSGJobManager,
  defaultYield,
  serializeSolid,
  resolveSolid
};

/**
 * Creates and runs an asynchronous CSG boolean operation with background worker dispatch
 * and immediate cancellable handle return.
 */
export function runCSGOperation(op, solidA, solidB, options = {}) {
  const jobId = options.jobId || `job_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  let isDone = false;
  let isCancelled = false;
  let worker = null;
  let fallbackManager = null;

  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  function cancel() {
    if (isDone || isCancelled) return false;
    isCancelled = true;
    if (fallbackManager) {
      fallbackManager.cancelJob(jobId);
    }
    if (worker) {
      try {
        worker.postMessage({ type: 'cancel', jobId });
        setTimeout(() => {
          try { worker.terminate(); } catch {}
        }, 50);
      } catch {}
    }
    rejectPromise(new Error(`Job cancelled: ${jobId}`));
    return true;
  }

  const isBrowser = typeof window !== 'undefined' || (typeof self !== 'undefined' && typeof Worker !== 'undefined' && typeof process === 'undefined');

  if (isBrowser && typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./core/csg-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = event => {
        const reply = event.data;
        if (!reply || reply.jobId !== jobId) return;
        if (isDone || isCancelled) return;
        if (reply.ok) {
          isDone = true;
          resolvePromise(reply.result);
        } else {
          isDone = true;
          rejectPromise(new Error(reply.error || 'CSG worker execution failed'));
        }
        try { worker.terminate(); } catch {}
      };
      worker.onerror = err => {
        if (isDone || isCancelled) return;
        isDone = true;
        rejectPromise(err);
        try { worker.terminate(); } catch {}
      };
      worker.postMessage({
        jobId,
        op,
        solidA: serializeSolid(solidA),
        solidB: serializeSolid(solidB),
        options
      });
      return { jobId, cancel, promise };
    } catch {}
  } else if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    import('node:worker_threads').then(({ Worker }) => {
      if (isDone || isCancelled) return;
      try {
        const workerUrl = new URL('./csg-worker.cjs', import.meta.url);
        worker = new Worker(workerUrl);
        worker.on('message', reply => {
          if (!reply || reply.jobId !== jobId) return;
          if (isDone || isCancelled) return;
          if (reply.ok) {
            isDone = true;
            resolvePromise(reply.result);
          } else {
            isDone = true;
            rejectPromise(new Error(reply.error || 'CSG worker execution failed'));
          }
          try { worker.terminate(); } catch {}
        });
        worker.on('error', err => {
          if (isDone || isCancelled) return;
          isDone = true;
          rejectPromise(err);
          try { worker.terminate(); } catch {}
        });
        worker.postMessage({
          jobId,
          op,
          solidA: serializeSolid(solidA),
          solidB: serializeSolid(solidB),
          options
        });
      } catch {
        runFallback();
      }
    }).catch(() => {
      runFallback();
    });

    function runFallback() {
      if (isDone || isCancelled) return;
      fallbackManager = new CSGJobManager();
      const job = fallbackManager.createJob(op, solidA, solidB, options);
      job.jobId = jobId;
      fallbackManager.jobs.set(jobId, job);
      defaultYield().then(async () => {
        if (isCancelled || fallbackManager.isCancelled(jobId)) {
          isDone = true;
          rejectPromise(new Error(`Job cancelled: ${jobId}`));
          return;
        }
        try {
          const result = await fallbackManager.executeAsync(job, defaultYield);
          if (isCancelled || fallbackManager.isCancelled(jobId)) {
            isDone = true;
            rejectPromise(new Error(`Job cancelled: ${jobId}`));
            return;
          }
          isDone = true;
          resolvePromise(result);
        } catch (e) {
          isDone = true;
          rejectPromise(e);
        }
      });
    }

    return { jobId, cancel, promise };
  }

  // Fallback for generic JS environment
  fallbackManager = new CSGJobManager();
  const job = fallbackManager.createJob(op, solidA, solidB, options);
  job.jobId = jobId;
  fallbackManager.jobs.set(jobId, job);
  defaultYield().then(async () => {
    if (isCancelled || fallbackManager.isCancelled(jobId)) {
      isDone = true;
      rejectPromise(new Error(`Job cancelled: ${jobId}`));
      return;
    }
    try {
      const result = await fallbackManager.executeAsync(job, defaultYield);
      if (isCancelled || fallbackManager.isCancelled(jobId)) {
        isDone = true;
        rejectPromise(new Error(`Job cancelled: ${jobId}`));
        return;
      }
      isDone = true;
      resolvePromise(result);
    } catch (e) {
      isDone = true;
      rejectPromise(e);
    }
  });

  return { jobId, cancel, promise };
}
