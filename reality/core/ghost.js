/**
 * Zephyr Reality - Ghost & Work-Energy Core Entry Point
 *
 * Exposes Ghost Trail Manager and Work-Energy Tracker adhering to DAG milestone `reality-6`.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../ghost.js'));
  } else {
    root.RealityGhost = factory(root.RealityGhost);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RealityGhost) {
  return RealityGhost;
});
