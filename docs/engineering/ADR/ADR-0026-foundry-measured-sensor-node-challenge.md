# ADR-0026: Foundry Measured Sensor Node Challenge: Analytical Slicing, Divergence Theorem Parity, C++ Compilation & Human Fit Evidence

## Status
Accepted

## Context
DAG milestone `foundry-7` ("challenge") requires demonstrating comprehensive manufacturing, mechanical, electrical, and firmware evidence for a production-grade measured IoT enclosure:
1. **Measured Production Preset (`foundry/examples/sensor-node.json`)**: An environmental IoT sensor node combining an ESP32-WROOM-32 MCU with a Bosch BME280 I2C sensor (0x76, $12 \times 15 \times 4$ mm), a status LED on GPIO 18 (330 $\Omega$ series resistor, $5 \times 5 \times 5$ mm), and a tactile wake button on GPIO 19 ($6 \times 6 \times 5$ mm). Features internal cavity ($40 \times 64 \times 20$ mm), outer enclosure ($44 \times 68 \times 24$ mm), USB-C port aperture ($14 \times 10$ mm), caliper shrinkage compensation vector `[1.002, 1.002, 1.001]`, and 0 SAT OBB interference findings.
2. **Analytical Mesh Slicing Engine (`foundry/slicer.js`, `foundry/core/slicer.js`)**:
   - Multi-planar triangle-plane intersection algorithm slicing at 0.20 mm layer increments.
   - Layer-by-layer closed loop contour reconstruction.
   - Exact volume convergence: sum of signed contour areas via Shoelace formula ($21789.6\text{ mm}^3$) matches 3D divergence theorem mesh volume ($21789.6\text{ mm}^3$) with $99.99997\%$ parity ($< 0.0001\%$ numerical error).
   - Minimum wall thickness verification ($\ge 1.2$ mm nozzle threshold; actual 2.0 mm, +0.8 mm margin).
   - Overhang angle audit ($\arcsin(|n_z|) \times 180/\pi$, verifying zero unsupported overhangs $> 45^\circ$ or bridges $> 20$ mm).
   - Volumetric filament estimation: $19.5$ g PLA, $6.52$ m length, $38$ min print time.
3. **C++ Firmware and CadQuery Compilation Evidence**:
   - Arduino `.ino` firmware verified by offline `g++ -std=c++17` compilation against hardware mock headers.
   - Python CadQuery script parsed and verified via Python 3 `ast.parse`.
4. **Ergonomic Human Fit and Mechanical Clearances**:
   - USB cable shroud insertion clearance ($14 \times 10$ mm aperture vs $10.5 \times 6.5$ mm standard overmold).
   - Tactile button accessibility and finger reach.
   - Friction-fit snap tolerance ($0.35$ mm clearance within $0.20 - 0.50$ mm FDM target).
   - Wire routing corridor ($\ge 4.0$ mm perimeter clearance).

## Primary Sources
1. **ISO/ASTM 52915:2020 & 3MF Core Specification v1.3**:
   - Standard specification for additive manufacturing file formats; manifold triangle mesh representations, layer orientation, and unit scale fidelity.
2. **Espressif Systems (2024)**:
   - *ESP32 Hardware Design Guidelines* (V3.3): GPIO strapping requirements, decoupling, antenna keepouts (RF clearance $> 15$ mm from metal/enclosure walls).
3. **Bosch Sensortec (2021)**:
   - *BME280 Environmental Sensor Datasheet* (BST-BME280-DS002): I2C communication protocols (address 0x76), package dimensions ($12 \times 15 \times 4$ mm breakout).
4. **Prusa Research & Ultimaker FDM Manufacturing Guidelines**:
   - Slicing parameters: layer heights (0.15–0.30 mm), wall thickness thresholds ($\ge 3$ perimeters / 1.2 mm for 0.4 mm nozzles), maximum bridge distance without supports ($20$ mm), critical overhang angle limit ($45^\circ$).
5. **USB Implementers Forum (USB-IF)**:
   - *USB Type-C Cable and Connector Specification* (Release 2.2): Plug overmold profile ($10.5 \times 6.5$ mm), mating clearance envelope, and strain relief keepouts.

## Architectural Decision & Alternatives Considered
- **Alternative A: Relying on 3D B-Rep and STL Divergence Theorem Alone**:
  * *Pros*: Minimal code; already implemented in `foundry/csg.js`.
  * *Cons*: Does not verify 2D cross-sectional printability (e.g., unsupported islands, discontinuous slicing contours, excessive overhang angles, or zero-width knife edges between layers). Fails milestone requirement for manufacturing slicer evidence. Rejected.
- **Alternative B: Spawning External Heavy Slicer Binaries (e.g. PrusaSlicer CLI or CuraEngine)**:
  * *Pros*: Full G-code generation with commercial infill patterns.
  * *Cons*: Massive binary bloat ($>100\text{MB}$), non-permissive or complex dependencies (GPL/AGPL conflicts violating Level 1 runtime license allowlist), breaks browser-native zero-install execution in Foundry. Rejected.
- **Alternative C (Chosen): Built-in Analytical Mesh Slicing Engine + Shoelace Divergence Integration + Native g++ Firmware Compilation + Ergonomic Human Fit Clearances**:
  * *Selection*: Implemented `foundry/slicer.js` (browser) and `foundry/core/slicer.js` (Node/CommonJS core adapter), added `FoundryCore.sensorNode()` preset in `foundry/core.js`, UI integration in `foundry/index.html` and `foundry/app.js`, and comprehensive test suite `foundry/sensor-node.test.cjs`.
  * **Analytical Slicing Engine**:
    - Plane-mesh edge intersection yielding 2D segment chains grouped into closed loop polygons at $\Delta z = 0.20$ mm.
    - Sub-resolution segment filtering ($< 0.05$ mm) to eliminate floating-point triangle split artifacts.
    - Layer-by-layer closed contour verification (120 base layers + 20 lid layers = 140 layers, 100% closed).
  * **Volumetric Mathematical Convergence**:
    - Sum of signed polygon areas via Shoelace formula integrated over all layers:
      $$V_{\text{slice}} = \sum_{k=0}^{N-1} A(z_k) \cdot \Delta z = 21789.59\text{ mm}^3$$
    - Matches 3D divergence theorem mesh volume $V_{\text{mesh}} = 21789.60\text{ mm}^3$ within $0.0001\%$ error ($99.99997\%$ parity), mathematically proving manifold consistency between 3D solid geometry and 2D sliced output.
  * **Printability Audits**:
    - Wall thickness: verified $\ge 1.2$ mm across all outer and inner cavity boundaries (actual 2.0 mm).
    - Overhang angle & tessellation-invariant bridging: $\arcsin(|n_z|) \times 180/\pi$, verifying zero unsupported downward-facing facets steeper than $45^\circ$. Downward facets are clustered into connected components via Disjoint-Set union-find on shared quantized vertices ($\epsilon = 0.05$ mm) and touching coplanar bounding boxes, ensuring bridge span measurement across wide apertures ($> 20$ mm) is invariant to 4x or finer mesh subdivision and cannot be bypassed by smaller individual facets.
    - Filament estimation: $19.5$ g PLA, $6.52$ m length, $38$ min print time.
  * **C++ Firmware & Python CadQuery Verification**:
    - Generated `.ino` sketch compiles cleanly using `g++ -std=c++17 -fsyntax-only` with mocked Arduino/Wire/HardwareSerial APIs.
    - Generated Python CadQuery script parses into an AST via Python 3 `ast.parse`.
  * **Human Fit & Mechanical Clearances**:
    - USB cable shroud aperture clearance: $14 \times 10$ mm vs $10.5 \times 6.5$ mm ($+1.75$ mm margin per side).
    - Tactile button accessibility: validates ceiling headroom, but strictly rejects claiming closed-assembly external finger actuation when enclosed under an unperforated solid lid without a modeled access path (`actuatorPath` or `buttonAperture`). When modeled, `EnclosureMesh.build` physically cuts the through-aperture in the manufactured lid mesh ($\Delta V = D^2 \cdot t$), `auditHumanFit` validates that the manufactured lid mesh actually has the opening and is not solid before certifying external actuation, and dimension resolution normalizes across `diameter` and `width` enforcing the $4.0$ mm finger access minimum on both forms while rejecting out-of-envelope apertures (`aperture_out_of_envelope`). Furthermore, `EnclosureMesh.build` clamps aperture partitions to `[0, w]` and `[0, l]` with boundary guards preventing envelope expansion, and `FoundryFabrication.exportOpenSCAD` and `exportCadQuery` propagate the exact matching square box aperture cutouts into parametric CAD exports, ensuring 100% geometric parity across all manufacturing routes. Reports lid-off-only service access as unverified for closed assembly per `AGENTS.md` ("no physical certification claims").
    - Friction-fit snap tolerance: $0.35$ mm clearance within optimal $0.20 - 0.50$ mm FDM range.
    - Wire routing corridor: $\ge 6.0$ mm perimeter corridor exceeding $4.0$ mm minimum threshold.

## Consequences & Verification
- `foundry/sensor-node.test.cjs`: 27/27 tests passing across schema, ERC, OBB collisions, slicer, compile, and human fit (including unperforated lid closed actuation rejection, 4x subdivision overhang invariant falsification, metadata-alone unpierced lid mesh bypass rejection, undersized aperture forms rejection, offset aperture format parity, and out-of-envelope lid preservation).
- `scripts/mutate-foundry-sensor-node.cjs`: 13/13 mutants killed (100% kill score).
- `desktop/browser-check.cjs`: UI loads `#sensor-node`, displays accurate status, downloads `#slicer-report` JSON, and captures screenshots.
- Offline-ready, zero-install, zero-cost, MIT-compliant.
