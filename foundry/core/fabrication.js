/**
 * Zephyr Foundry — Fabrication Core Module (ESM)
 * Target path per ROADMAP_DAG.json: foundry/core/fabrication.js
 *
 * License: MIT
 */

import FoundryFabricationModule from '../fabrication.js';

export const {
  createZip,
  extractZip,
  build3MFFromTris,
  export3MF,
  parse3MF,
  exportOpenSCAD,
  exportCadQuery,
  exportKiCad,
  exportGLB,
  exportSTL,
  caliperScale,
  calibrationCoupon
} = FoundryFabricationModule;

export default FoundryFabricationModule;
