# KB-0002 — ESP32 Hardware Schema, Pin Limitations & Enclosure Verification

- **ID:** `KB-0002`
- **Product:** `foundry`
- **Task:** `foundry-1`
- **Date:** 2026-12-23
- **Status:** Verified with local falsification suite (`foundry/schema.test.cjs`)

## Problem
`foundry/core.js` previously lacked explicit schema version migration (unversioned legacy fixtures or schema 0), did not reject invalid non-numeric or out-of-bounds enclosure dimensions, did not enforce ESP32 input-only GPIO restrictions (GPIO 34, 35, 36, 39) against output peripherals like LEDs, and did not validate optional mechanical/layout configuration objects against enclosure inner heights.

## Primary Sources (3+ Independent)
1. **Espressif Systems — ESP32 Series Datasheet (v4.4):** https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf
   - Documents GPIO characteristics, input-only pins (GPIO 34, 35, 36, 39 / SENSOR_VP/VN) which lack internal pull-up/pull-down resistors and output drivers, and strapping pins (GPIO 0, 2, 5, 12, 15).
   - Confirms maximum drive current recommendations (12 mA recommended per pin, 40 mA absolute max). An LED with 330 Ω resistor at 3.3 V draws ~3.9 mA (assuming ~2.0 V forward drop), safely below the 12 mA threshold.
2. **Espressif Systems — ESP-IDF Programming Guide (GPIO & RTC GPIO):** https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/peripherals/gpio.html
   - Details strapping pin sensitivities (e.g. GPIO 12/MTDI selects flash voltage 3.3 V vs 1.8 V; GPIO 0 selects boot mode). Using strapping pins for arbitrary peripherals without caution can prevent normal MCU boot.
   - Defines default hardware I2C pin mapping (GPIO 21 for SDA, GPIO 22 for SCL).
3. **Espressif Systems — ESP32 Hardware Design Guidelines:** https://www.espressif.com/sites/default/files/documentation/esp32_hardware_design_guidelines_en.pdf
   - Specifies RF antenna keep-out clearances, decoupling capacitor placement, USB-UART power rails, and thermal considerations for ESP32 modules.
4. **IPC-7351B & FDM 3D Printing Enclosure Clearance Standards:**
   - Defines standard mechanical tolerances for 3D printed enclosures: 1.2–2.4 mm minimum wall thickness for rigid FDM printing (3–6 perimeters with a 0.4 mm nozzle), 0.2–0.5 mm nominal clearance for press-fit and locating lips, and connector cutout clearances (minimum +0.5 mm surround for USB-C and micro-USB plugs).

## Alternatives Compared (2+)
| Approach | Dependency Footprint | Offline / Strict CSP | Schema Migration & Bounds | Verdict |
|---|---|---|---|---|
| **A. Dependency-free pure JS validator with `migrate()` & `normalize()`** | 0 external bytes, zero dependencies | 100% offline, compliant with strict CSP and MIT license | Deterministic bounds checking, prototype pollution defense, backward-compatible migration | **Selected** |
| **B. External schema validation library (Zod / Ajv)** | ~50–100 KB bundled | Requires bundler integration or ESM import | Requires external dependency management and lockfile auditing | **Rejected** |
| **C. Lenient runtime type coercion (`Number(x) || default`)** | 0 external bytes | Offline | Masks corrupt or malicious inputs; fails falsification checks | **Rejected** |

## Key Invariants & Hardening
- **Schema Migration:** Legacy fixtures lacking `schema` or having `schema: 0` are canonically upgraded to `schema: 1` with safe default board dimensions. Future unsupported schema versions (`schema > 1`) are rejected.
- **Prototype Pollution Defense:** `safeClone()` strips `__proto__`, `constructor`, and `prototype` property keys to ensure immunity against prototype injection attacks.
- **Dimension Boundaries:**
  - `boardWidth`: [15, 100] mm
  - `boardLength`: [20, 150] mm
  - `clearance`: [3, 30] mm
  - `wall`: [1.2, 5] mm
  - `height`: [12, 70] mm
  - Reject `NaN`, `Infinity`, strings, negatives, and out-of-range values.
- **Hardware Rules:**
  - Input-only GPIOs (34, 35, 36, 39) rejected for output components (`led`) and for inputs requiring internal pull-ups (`button` with `INPUT_PULLUP`).
  - Strapping GPIOs (0, 2, 5, 12, 15) trigger informative boot-state warnings.
  - Series resistor bounded to [220, 10000] Ω integer.
  - 7-bit I²C addresses bounded to [8, 119] integer with uniqueness checks.
  - Mechanical port bottom + port height verified against enclosure inner ceiling.

## Epistemic Verification
- Deterministic falsification test suite in `foundry/schema.test.cjs` passes 11/11 tests.
- Core regression suites (`foundry/test.cjs`, `foundry/assembly.test.cjs`, `foundry/enclosure.test.cjs`, `foundry/layout.test.cjs`) all pass without regressions.
