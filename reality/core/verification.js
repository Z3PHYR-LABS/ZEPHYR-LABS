/**
 * Zephyr Reality - Verification Lab Core Entry Point
 *
 * Exposes the Physical Verification Laboratory Engine adhering to DAG milestone `reality-7`.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../verification.js'));
  } else {
    root.RealityVerification = factory(root.RealityVerification);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RealityVerification) {
  return RealityVerification;
});
