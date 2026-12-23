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
  CSGJobManager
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
  CSGJobManager
};

/**
 * Creates and runs an asynchronous CSG boolean operation with optional worker acceleration.
 */
export async function runCSGOperation(op, solidA, solidB, options = {}) {
  const manager = new CSGJobManager();
  const job = manager.createJob(op, solidA, solidB, options);
  return {
    jobId: job.jobId,
    cancel: () => manager.cancelJob(job.jobId),
    promise: Promise.resolve().then(() => manager.execute(job))
  };
}
