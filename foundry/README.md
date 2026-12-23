# Zephyr Foundry · 0.1 experimental

An offline classic ESP32 DevKit design workspace. Create low-voltage LED, button and I²C module projects; check pin/address conflicts; export a wiring list, bill of materials, Arduino starter sketch and editable OpenSCAD enclosure concept. Open index.html in a browser or build the Windows desktop app. Run node test.cjs for eight core checks.

This is an early design assistant, not a circuit simulator, PCB editor or physical manufacturing validation system. Generated Arduino code is a starter and has not been compiled against hardware. I²C driver code is not generated. Verify actual board variant, voltage, current, dimensions, connectors and mounting before using or printing. No automatic purchasing or device flashing.

## 0.2 assembly preview
The main workspace now includes an orbitable WebGL board and enclosure, adjustable exploded lid and dimension-linked geometry. Component meshes are schematic approximations, not manufacturer CAD or a validated placement/routing system. The lid is visualized in the closed position at zero explosion. Run `node assembly.test.cjs` for geometry checks.

## 0.3 fabrication
Export independent binary STL files for the base and locating-lip lid directly, or editable OpenSCAD representing the same solid. Mechanical settings are saved in project JSON, including the optional rectangular connector opening and per-side lid clearance. The preview uses the same cell geometry when mechanical parameters are valid. Coordinate-compressed solid boundary meshing removes interior faces; oriented edge incidence, positive signed volume, dimensions and analytical volume are checked. Run node enclosure.test.cjs. Default dimensions are illustrative, not measured against your specific ESP32 variant. No verified mounting bosses, rounded corners, screw retention, electrical clearances, slicer print or physical fit testing yet. For lid printing the exterior face sits on the bed, with the locating lip pointing upward. Adjust port dimensions and print a fit prototype before installing hardware.
