# KB-0021: Multi-Format Fabrication Engine: 3MF Topology Parsing, Parametric OpenSCAD/Python, KiCad PCB Layout, and Caliper Scale Compensation

## Context & Problem Statement
In Zephyr Foundry (`foundry/`), parametric ESP32/MCU enclosures and device assemblies must be fabricated into physical reality across multiple engineering domains (3D printing slicers, CAD modeling, PCB design, 3D visualization).
Per `GEMINI.md` and `AGENTS.md`:
> "Foundry: independently parse float32 STL and 3MF topology, winding, volume, wall thickness; test OBB base/lid and connector, bend, RF, thermal keep-outs; verify MCU strap/input-only/voltage/current rules; no physical certification claims."
> DAG Task `foundry-6`: "3MF topology, SCAD, Python, KiCad, GLB and caliper scale; Applicable regression, offline, security and license checks"

Previously, Foundry generated binary STL and basic OpenSCAD text strings, but lacked:
1. **3MF Manufacturing Format Packaging & Independent Topology Audit**: 3MF (Open Packaging Conventions ZIP containing `[Content_Types].xml`, `_rels/.rels`, and `3D/3dmodel.model` XML) is the modern industry standard for additive manufacturing slicers (PrusaSlicer, Bambu Studio, Cura). Foundry requires both generating valid 3MF packages and independently parsing 3MF files to verify 2-manifold half-edge topological integrity, triangle winding, divergence theorem volume, and wall thickness.
2. **Parametric OpenSCAD (`.scad`) Architecture**: Complete parametric script with variables for board dimensions, wall thickness, clearance, height, port opening, lid lip fit, and mounting bosses.
3. **Parametric Python (CadQuery / build123d) Script**: Programmatic CAD script enabling engineers to import, modify, and export enclosures to STEP/STL within Python CAD toolchains.
4. **KiCad PCB Layout (`.kicad_pcb`) S-Expression Export**: Native EDA export specifying the board outline (`Edge.Cuts`), mounting holes, connector keepout, RF antenna keepout zone (preventing copper pours under the 2.4 GHz ESP32 antenna), component footprints, and netlist connectivity.
5. **Binary glTF 2.0 (`.glb`) Assembly Export**: Packaged 3D asset with PBR materials for WebGL/Three.js integration and spatial visualization.
6. **Caliper Scale Compensation & Calibration Coupon**: Physical 3D printers exhibit material shrinkage (0.2–1.5% for PLA/PETG/ABS). Caliper scale calibration computes axis-specific compensation factors ($k_x, k_y, k_z$) from physical caliper measurements and produces a dedicated calibration test coupon.

## Primary Sources
1. **3MF Consortium (2015/2020).** *3D Manufacturing Format Core Specification 1.2.3* (ISO/IEC 5088).
   - Defines OPC PKZip container structure: `[Content_Types].xml`, `_rels/.rels`, and root model `3D/3dmodel.model`.
   - Specifies XML schema `http://schemas.microsoft.com/3dmanufacturing/core/2015/02`, `<mesh>`, `<vertices>`, `<triangles>` with 0-based indexing and right-hand orientation.
2. **PKWARE Inc. (2012).** *APPNOTE.TXT - .ZIP File Format Specification, Version 6.3.3*.
   - Documents local file headers (`0x04034b50`), central directory records (`0x02014b50`), and end of central directory record (`0x06054b50`), with CRC-32 and compression methods (0 = stored, 8 = deflated).
3. **KiCad Development Team (2021/2024).** *KiCad File Formats: PCB S-Expression Specification*.
   - Documents `(kicad_pcb ...)` grammar: `version`, `generator`, `general`, `layers`, `setup`, `net`, `gr_line`/`gr_rect` on `Edge.Cuts`, `zone` keepout definitions, and `footprint` placements.
4. **Khronos Group (2017/2021).** *glTF 2.0 Specification — Binary glTF (GLB)*.
   - Defines 12-byte header (magic `0x46546c67`), JSON chunk (`0x4e4f534a`), and BIN chunk (`0x004e4942`), buffer views, and PBR metallic-roughness materials.
5. **CadQuery / FreeCAD Community (2020/2024).** *CadQuery Documentation: Parametric Scripting Architecture*.
   - Standard Python parametric modeling pattern for enclosure design, workplanes, pockets, and STEP/STL generation.

## Alternative Comparisons
| Criterion | Alternative A: Static Text Templates & External Converters | Alternative B: Modular Pure-JavaScript Parametric Fabrication Engine (Adopted) |
| :--- | :--- | :--- |
| **Offline & Zero-Dependency** | Relies on external slicer CLIs or server-side conversion tools | 100% pure JavaScript running offline in browser and Node without runtime dependencies |
| **3MF Verification** | Relies on opaque external tools | Independent OPC ZIP extractor, XML parser, directed half-edge manifold validator, and divergence theorem volume calculator |
| **EDA Integration** | Manual user redrawing of board dimensions in KiCad | Native `.kicad_pcb` export with board boundary, RF/connector keepouts, and netlist connectivity |
| **Tolerancing & Fit** | Static nominal dimensions resulting in printer fit issues | Interactive caliper shrinkage scaling ($k_x, k_y, k_z$) and dedicated 20mm stepped test coupon |
| **Security & Safety** | Potential script injection in dynamic code templates | Strict sanitization, zero `eval`, strict bounds checks, prototype pollution defense |

## Verification Architecture
- `foundry/core/fabrication.js` / `foundry/fabrication.js`:
  - `export3MF(model, options)`: Builds compliant 3MF ZIP archive.
  - `parse3MF(buffer, options)`: Independently extracts mesh, verifies watertight topology, winding, volume, and wall thickness.
  - `exportOpenSCAD(project, options)`: Generates clean parametric `.scad` with modules, variables, and caliper scale.
  - `exportCadQuery(project, options)`: Generates valid CadQuery Python script for parametric modeling.
  - `exportKiCad(project, options)`: Generates valid `.kicad_pcb` S-expression layout with `Edge.Cuts`, keepouts, and footprints.
  - `exportGLB(project, model, options)`: Generates binary glTF 2.0 validated by `DimensionGLTF.parseGLB`.
  - `caliperScale(dimensions, measured, options)`: Computes $k_x, k_y, k_z$ and scales geometry.
  - `calibrationCoupon(options)`: Generates 20mm stepped calibration coupon for caliper measurement.
