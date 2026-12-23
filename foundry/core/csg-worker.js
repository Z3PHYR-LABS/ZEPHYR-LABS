/**
 * Zephyr Foundry — CSG Web Worker & Node Worker
 *
 * Executes asynchronous Constructive Solid Geometry tasks in background threads
 * with cooperative cancellation and memory-bounded result transfer.
 *
 * License: MIT
 */

import { CSG, auditManifold, CSGJobManager, defaultYield } from './csg.js';

const jobManager = new CSGJobManager();

function handleMessage(data, postReply) {
  if (!data || typeof data !== 'object') {
    postReply({ ok: false, error: 'Invalid worker message: payload must be an object' });
    return;
  }

  const { type, jobId, op, solidA, solidB, options } = data;

  if (type === 'cancel' || data.cancel) {
    if (!jobId) {
      postReply({ ok: false, error: 'Cannot cancel job without jobId' });
      return;
    }
    const cancelled = jobManager.cancelJob(jobId);
    postReply({ ok: true, jobId, type: 'cancelled', cancelled });
    return;
  }

  if (!jobId || !op || !solidA || !solidB) {
    postReply({ ok: false, jobId, error: 'Missing required CSG job parameters: jobId, op, solidA, solidB' });
    return;
  }

  const job = jobManager.createJob(op, solidA, solidB, options);
  job.jobId = jobId;
  jobManager.jobs.set(jobId, job);

  // Yield to allow any pending cancel message in the queue to be handled first
  defaultYield().then(async () => {
    try {
      if (jobManager.isCancelled(jobId)) {
        postReply({
          ok: false,
          jobId,
          cancelled: true,
          error: `Job cancelled: ${jobId}`
        });
        return;
      }

      const result = await jobManager.executeAsync(job, defaultYield);

      if (jobManager.isCancelled(jobId)) {
        postReply({
          ok: false,
          jobId,
          cancelled: true,
          error: `Job cancelled: ${jobId}`
        });
        return;
      }

      postReply({ ok: true, jobId, result });
    } catch (err) {
      const isCancelled = jobManager.isCancelled(jobId);
      postReply({
        ok: false,
        jobId,
        cancelled: isCancelled,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  });
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  // Web Worker environment
  self.onmessage = event => {
    handleMessage(event.data, reply => self.postMessage(reply));
  };
} else if (typeof process !== 'undefined' && process.versions && process.versions.node) {
  // Node.js worker_threads fallback (non-blocking dynamic import without top-level await)
  import('node:worker_threads').then(({ parentPort }) => {
    if (parentPort) {
      parentPort.on('message', data => {
        handleMessage(data, reply => parentPort.postMessage(reply));
      });
    }
  }).catch(() => {});
}

export { handleMessage, jobManager };

