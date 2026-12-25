/**
 * Zephyr Foundry — Slicer Evidence & Manufacturing Core Module (ESM)
 *
 * License: MIT
 */

import FoundrySlicerModule from '../slicer.js';

export const {
  sliceMesh,
  assembleContours,
  polygonArea,
  auditWallThickness,
  auditOverhangs,
  estimatePrint,
  auditHumanFit,
  auditAll,
  DENSITIES
} = FoundrySlicerModule;

export default FoundrySlicerModule;
