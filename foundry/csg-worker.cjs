/**
 * Zephyr Foundry — CSG Node.js Worker Thread Entry Point
 *
 * Runs Constructive Solid Geometry tasks in background worker threads
 * with cooperative cancellation and memory-bounded result transfer.
 *
 * License: MIT
 */

'use strict';

const { parentPort } = require('node:worker_threads');
const { handleMessage } = require('./csg.cjs');

if (parentPort) {
  parentPort.on('message', data => {
    handleMessage(data, reply => parentPort.postMessage(reply));
  });
}
