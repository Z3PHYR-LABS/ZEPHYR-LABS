/**
 * Zephyr Reality - Parameter Sweep Core Entry Point
 *
 * Exposes Parameter Sweep Engine and Trajectory Analyzer adhering to DAG milestone `reality-6`.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../sweep.js'));
  } else {
    root.RealitySweeps = factory(root.RealitySweeps);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RealitySweeps) {
  return RealitySweeps;
});
