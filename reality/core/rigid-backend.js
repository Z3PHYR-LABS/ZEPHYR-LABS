/**
 * Zephyr Reality - Rigid Backend Core Entry Point
 *
 * Exposes 3D rigid-body contacts, joints, and PGS constraint solvers
 * adhering to DAG milestone `reality-4`.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../contacts.js'));
  } else {
    root.RealityRigidBackend = factory(root.RealityContacts);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RealityContacts) {
  return RealityContacts;
});
