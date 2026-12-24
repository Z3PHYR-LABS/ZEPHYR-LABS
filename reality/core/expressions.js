/**
 * Zephyr Reality - SI Expressions Core Entry Point
 *
 * Exposes SI AST parsing, dimensional analysis, and closure compiler
 * adhering to DAG milestone `reality-5`.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../expressions.js'));
  } else {
    root.RealityExpressions = factory(root.RealityExpressions);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RealityExpressions) {
  return RealityExpressions;
});
