# ADR-0022: Multi-Format Fabrication Engine: 3MF Topology Verification, Parametric OpenSCAD/Python, KiCad PCB Layout, and Caliper Scale Compensation

- **Status:** Accepted
- **Date:** 2026-12-24
- **Product:** Foundry
- **Task:** `foundry-6` (Fabrication Exports & Caliper Scale)
- **Deciders:** `antigravity-gemini-4` (Principal Autonomous Cloud Builder)
- **Epistemic Status:** Automated CI Verified; Independent AI Review Pending

---

## Context & Problem Statement

In Zephyr Foundry (`foundry/`), parametric ESP32/MCU enclosures and assemblies must be fabricated into physical hardware across multiple engineering ecosystems:
1. **Additive Manufacturing (3MF)**: The 3D Manufacturing Format (3MF) is the ISO/IEC standard packaging for slicers (PrusaSlicer, Bambu Studio, Cura). Slicers require watertight 2-manifold triangle meshes within an OPC PKZip container. Foundry needs to export valid 3MF packages and independently parse float32 3MF meshes, validating topology, winding, volume, and wall thickness.
2. **Parametric CAD (OpenSCAD & Python/CadQuery)**: Engineers need editable parametric source files (`.scad` and Python scripts) with configurable variables for board dimensions, wall thickness, clearance, port cutouts, mounting bosses, and shrinkage scaling.
3. **Electronic Design Automation (KiCad)**: Enclosure and PCB boundaries must match. A native KiCad 6/7/8 `.kicad_pcb` S-expression export must provide the board outline (`Edge.Cuts`), connector keepout, RF antenna keepout (preventing copper pours under the 2.4 GHz ESP32 PCB antenna), and component footprints connected to electrical nets.
4. **Spatial 3D Asset (Binary glTF 2.0 / GLB)**: Interactive WebGL/Three.js previews and game/AR engines require self-contained binary glTF assets with PBR metallic-roughness materials.
5. **Physical Caliper Scaling & Tolerancing**: Thermoplastic 3D printing introduces material shrinkage (0.2–1.5%). A digital caliper workflow is required to calculate axis-specific compensation factors ($k_x, k_y, k_z$) from measured test prints, and generate a dedicated 20mm stepped calibration coupon.

---

## Considered Alternatives

1. **Alternative A: Client-Side External Tool Calling / WebAssembly Wrappers**
   - *Pros:* Offloads file generation to external native packages.
   - *Cons:* Violates zero-external-dependency and offline requirement; heavy binaries; incompatible with strict Electron sandbox and web environments.
2. **Alternative B: String Templates for STL/SCAD Only**
   - *Pros:* Simple implementation.
   - *Cons:* Fails acceptance criteria; misses 3MF, KiCad, CadQuery Python, GLB, and caliper shrinkage compensation; provides no independent 3MF topology parser.
3. **Selected: Zero-Dependency Pure-JavaScript Multi-Format Fabrication Engine (`foundry/core/fabrication.js` and `foundry/fabrication.js`)**
   - *Pros:* 100% offline, zero runtime dependencies; provides OPC ZIP container construction and extraction; XML parser; 2-manifold half-edge topological verification and divergence theorem volume calculation; parametric OpenSCAD and CadQuery Python generators; KiCad S-expression PCB generator with RF keepout; binary glTF 2.0 packer; caliper shrinkage scaling and calibration coupon generator.

---

## Decision

1. **Architecture & Module Structure:**
   - Implement `FoundryFabrication` in `foundry/core/fabrication.js` (ESM) and `foundry/fabrication.js` (UMD / CommonJS / browser script).
   - Export utilities: `export3MF`, `parse3MF`, `exportOpenSCAD`, `exportCadQuery`, `exportKiCad`, `exportGLB`, `caliperScale`, `calibrationCoupon`.
2. **3MF Generation & Independent Topology Parser:**
   - **Generation:** Construct standard OPC ZIP archive containing `[Content_Types].xml`, `_rels/.rels`, and `3D/3dmodel.model` XML with millimeter units and `<mesh>` vertices/triangles.
   - **Parsing:** Extract ZIP local file entries, parse XML model, validate float32 coordinates, weld vertices with spatial hash ($\epsilon = 10^{-5}$), verify 2-manifold half-edge topology (every edge has count 2 and net direction sum 0, zero open boundaries, zero non-manifold edges), reject degenerate triangles and flipped facets, and compute closed volume via divergence theorem:
     $$V = \frac{1}{6} \sum_{i} \mathbf{v}_{i,0} \cdot (\mathbf{v}_{i,1} \times \mathbf{v}_{i,2})$$
3. **KiCad PCB Layout (`.kicad_pcb`):**
   - Generate valid S-expression with `(version 20211014)`, `(general (thickness 1.6))`, `Edge.Cuts` boundary rectangle, `F.Keepout` zone under ESP32 PCB antenna and connector opening, footprints for DevKit (`U1`), LEDs (`D1`..), buttons (`SW1`..), I2C (`J1`), and electrical nets.
4. **Parametric OpenSCAD & CadQuery Python:**
   - Generate clean, readable parametric scripts with variables, modules (`enclosure_base()`, `enclosure_lid()`, `pcb_dummy()`, `standoffs()`), and caliper scale transforms.
5. **Binary glTF 2.0 (GLB):**
   - Generate standard 12-byte header, JSON chunk, and aligned BIN chunk with PBR metallic-roughness materials.
6. **Caliper Scale & Calibration Coupon:**
   - Provide shrinkage calculation: $k = L_{\text{nominal}} / L_{\text{measured}}$, scale geometry across $X, Y, Z$.
   - Produce a 20mm stepped calibration coupon mesh with internal bore and stepped walls for digital caliper verification.
