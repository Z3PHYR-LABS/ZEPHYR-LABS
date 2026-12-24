# KB-0017 — ESP32 Datasheet-Backed Strapping, Voltage Domain, and Electrical Current Rules

- **ID:** `KB-0017`
- **Product:** `foundry`
- **Task:** `foundry-5`
- **Date:** 2026-12-24
- **Status:** Verified with local falsification suite (`foundry/rules.test.cjs`) and mutation checks (`scripts/mutate-foundry-rules.cjs`)

## Problem
In IoT and embedded systems enclosures, physical placement and schematic wiring must respect microcontroller electrical and boot constraints. `foundry/core.js` had rudimentary pin sets and basic string warnings, but lacked:
1. **Datasheet-backed Electrical Rule Checks (ERC):** Formal validation of voltage compatibility (e.g. 5V sensors vs 3.3V LVCMOS GPIO limits), maximum pin source/sink current (Ohm's law simulation: $I = (V_{IO} - V_F) / R$), and cumulative board current budget limits against onboard regulator (LDO) brownouts.
2. **Boot-Time Strapping Pin Conflict Analysis:** Deep verification of boot-critical strapping pins (GPIO 0, 2, 5, 12, 15) to detect boot mode lockup (GPIO 0 pulled LOW during boot), flash voltage mismatch / brownout (MTDI / GPIO 12 pulled HIGH setting VDD_SDIO to 1.8V on a 3.3V flash module), and timing signal collisions.
3. **Internal Bus & Flash Isolation:** Hard rejection of attempts to wire external components to internal SPI flash memory pins (GPIO 6, 7, 8, 9, 10, 11), which triggers fatal CPU instruction cache exceptions.
4. **Input-Only Floating Hazards:** Strict checks ensuring input-only pins (GPIO 34, 35, 36, 39) have external pull resistors or are paired only with active push-pull signals, never floating switches.
5. **Non-Physical Certification Transparency:** Explicit disclaimer that automated rules provide design-time assistance, not physical certification or electrical safety guarantees (per `AGENTS.md`).

## Primary Sources (3+ Independent)
1. **Espressif Systems — ESP32 Series Datasheet (v4.4):** https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf
   - Section 2.2 Pin Descriptions: Defines Pin 6–11 (CMD, CLK, SD0–SD3) reserved for integrated SPI flash.
   - Section 2.4 Strapping Pins: Detailed truth tables for MTDI (GPIO 12), GPIO 0, GPIO 2, MTDO (GPIO 15), and GPIO 5. Specifies that GPIO 12 controls flash voltage (0: 3.3V, 1: 1.8V); pulling it HIGH at boot damages or disables standard 3.3V flash.
   - Section 4.1 Absolute Maximum Ratings & 4.2 Recommended Operating Conditions: $V_{IO}$ range -0.3 V to $V_{DD}+0.3$ V ($3.6$ V max); input pins are NOT 5V tolerant. Max DC output current per pin is 40 mA, with recommended operating limit of 12–20 mA.
2. **Espressif Systems — ESP32 Hardware Design Guidelines (v3.1):** https://www.espressif.com/sites/default/files/documentation/esp32_hardware_design_guidelines_en.pdf
   - Section 2.1 Power Supply: Onboard 3.3V regulator capacity typically bounds external peripheral draw to $\le 200$ mA total after ESP32 RF transmit surges (~240 mA peaks).
   - Section 2.4 Strapping Pins: Recommends avoiding strapping pins for general user buttons or pull-ups that interfere with boot sequencing.
   - Section 2.5 GPIO Pin Configuration: Details ADC2 restriction when Wi-Fi driver is initialized, and absence of pull-up/pull-down hardware on GPI 34–39.
3. **Texas Instruments — Understanding and Comparing Voltage and Current Drive Strengths in Digital CMOS Circuits (SLVA689):** https://www.ti.com/lit/an/slva689/slva689.pdf
   - Explains $V_{OH} / V_{OL}$ voltage drop across CMOS output stages under load, total cumulative package dissipation limits, and risk of latch-up from input over-voltage (> $V_{DD} + 0.3$ V).

## Alternatives Compared (2+)
| Approach | Extensibility | Voltage & Current Modeling | Boot Strap Conflict Matrix | Verdict |
|---|---|---|---|---|
| **A. Modular Electrical Rule Check (ERC) engine (`foundry/core/board-rules.js` & `foundry/board-rules.cjs`)** | High (declarative pin descriptors, extensible MCU boards) | Rigorous (calculates per-pin mA, evaluates 3.3V/5V logic levels, checks cumulative LDO budget) | Complete state matrix (differentiates boot-state pull vs runtime output) | **Selected** |
| **B. Monolithic ad-hoc string warnings in `foundry/core.js`** | Low (brittle regex & nested conditionals) | None (fixed resistor ranges, no current math or voltage verification) | Incomplete (single warning string without pin-specific conflict logic) | **Rejected** |
| **C. External SPICE simulation engine** | Very Low (requires heavy native binary, violates offline single-file rule) | Extremely detailed (differential equations) | Overkill for design-rule verification | **Rejected** |

## Key Invariants & Hardening
- **Flash Protection:** External connections to GPIO 6, 7, 8, 9, 10, or 11 are strictly rejected with fatal errors.
- **Input-Only Pins:** GPIO 34, 35, 36, 39 are strictly rejected for outputs and for buttons without explicit external pull-ups.
- **Strapping Conflicts:**
  - GPIO 12 (MTDI): Pull-up or high-state boot circuits rejected due to 1.8V flash brownout hazard.
  - GPIO 0: Low-state boot circuits (e.g. active-low button without boot-delay or pull-down) trigger boot-mode download warnings.
  - GPIO 2: High-state strapping warnings.
  - GPIO 15: Low-state strapping warnings for silent boot.
- **Voltage Compatibility:** Peripherals operating at 5V logic without bidirectional level shifter or voltage divider are flagged with voltage violation errors ($V_{IN} > 3.6$ V).
- **Current & Ohm's Law:**
  - Per-pin current calculated: $I = (V_{DD} - V_F) / R$. Pin limit $I_{max} = 20$ mA recommended, $40$ mA absolute max.
  - Cumulative peripheral budget: $\le 200$ mA total external draw from 3.3V rail.
- **Non-Physical Disclaimer:** Output report explicitly declares that ERC findings do not substitute for certified lab testing or electrical compliance certification.
