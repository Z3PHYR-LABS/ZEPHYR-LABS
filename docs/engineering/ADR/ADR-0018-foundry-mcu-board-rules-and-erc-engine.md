# ADR-0018: Datasheet-Backed MCU Electrical Rule Check (ERC) Engine, Strapping Pin Analysis, and Voltage/Current Modeling for Foundry

- **Status:** Accepted
- **Date:** 2026-12-24
- **Product:** Foundry
- **Task:** `foundry-5` (Electrical Rules & Strapping Verification)
- **Deciders:** `antigravity-gemini-4` (Principal Autonomous Cloud Builder)
- **Epistemic Status:** Automated CI Verified; Independent AI Review Pending

---

## Context & Problem Statement

At baseline and through Phase 1, Foundry focused on geometric dimensions, box packing, and basic component type lists. In real embedded system development, physical enclosure design cannot be decoupled from electrical reality:
1. **Boot Strapping Lockouts:** ESP32 uses several dual-purpose GPIOs (0, 2, 5, 12, 15) sampled on reset to configure chip operation. Attaching peripherals without understanding strapping logic causes severe failure modes:
   - Pulling GPIO 12 (MTDI) HIGH forces internal flash voltage $V_{DD\_SDIO}$ to 1.8 V instead of 3.3 V, causing flash brownout or physical degradation.
   - Pulling GPIO 0 LOW at startup enters UART download mode, preventing normal firmware execution.
2. **Voltage Incompatibility & Latch-Up:** ESP32 GPIOs operate strictly at 3.3 V LVCMOS levels ($V_{max} = 3.6$ V). Direct connection of 5 V logic (e.g. 5V sensors, legacy I2C boards) without level shifting causes oxide breakdown or ESD diode latch-up.
3. **Current Overload & LDO Thermal Limits:** Each GPIO pin has a maximum current rating (recommended $\le 20$ mA, absolute max 40 mA). Furthermore, the onboard 3.3 V low-dropout regulator (LDO) supplies the MCU core (which draws up to 240 mA during Wi-Fi/BT transmission bursts) and all external peripherals, leaving a strict budget ($\approx 200$ mA total) for external LEDs, sensors, and pull-ups. Under-dimensioned resistors can overload single pins and brown out the entire system.
4. **Internal Flash Pin Collisions:** GPIO 6 through 11 are connected internally to the SPI flash die on standard ESP32 modules. Wiring external components to these pins crashes the instruction cache instantly.
5. **Floating Input-Only Pins:** GPIOs 34–39 lack internal pull-up and pull-down transistors. Using them with floating mechanical buttons yields unpredictable floating states.

---

## Considered Alternatives

1. **Alternative A: Ad-Hoc Regex and String Warnings in `foundry/core.js`**
   - *Pros:* Minimal additions to existing file.
   - *Cons:* Cannot be cleanly extended to multi-MCU boards; lacks structured severity ratings; cannot calculate Ohm's law current budgets; cannot distinguish cold boot states from runtime outputs; unmaintainable.
2. **Alternative B: Native SPICE Simulation Integration**
   - *Pros:* Microsecond-level transient simulation.
   - *Cons:* Heavy native dependency, non-deterministic solver convergence, violates 100% offline pure JS runtime requirement and Electron sandbox security.
3. **Selected: Declarative Electrical Rule Check (ERC) Engine (`foundry/core/board-rules.js` and `foundry/board-rules.cjs`)**
   - *Pros:* Fully offline, dependency-free; declarative board definition schema; Ohm's law current modeling ($I = (V_{DD} - V_F) / R$); pin-level and bus-level voltage domain verification; boot-time strapping pin conflict truth tables; structured diagnostic outputs with severity levels (`error`, `warning`, `info`); explicit non-physical certification notice.

---

## Decision

1. **Modular Architecture:**
   - Implement `BoardRules` engine in both `foundry/core/board-rules.js` (ESM for browser/frontend) and `foundry/board-rules.cjs` (CommonJS for Node.js test runners and CLI).
   - Integrate seamlessly with `FoundryCore.inspect(p)` to enrich inspections with deep electrical rules while preserving 100% backward compatibility.
2. **Pin Capability & Hardware Domain Model:**
   - Define comprehensive ESP32 DevKit Classic pin map:
     - `FLASH_PINS`: [6, 7, 8, 9, 10, 11] (strictly prohibited for external use).
     - `INPUT_ONLY_PINS`: [34, 35, 36, 39] (no output driver, no internal pull resistors).
     - `STRAPPING_PINS`: { 0, 2, 5, 12, 15 } with explicit active-boot levels and failure modes.
     - `ADC2_PINS`: [0, 2, 4, 12, 13, 14, 15, 25, 26, 27] (Wi-Fi conflict warning).
     - `DAC_PINS`: [25, 26].
3. **Electrical Rule Checks (ERC):**
   - **Flash Collision Rule:** Error if any part connects to GPIO 6–11.
   - **Boot Strapping Rule:** Error if GPIO 12 is pulled HIGH; Error/Warning if GPIO 0 or 2 or 15 or 5 have conflicting pull states during boot.
   - **Input-Only Resistor Rule:** Error if GPIO 34–39 used as output or button without explicit external pull-up.
   - **Ohm's Law & Current Budget Rule:**
     - Computes $I_{pin} = (3.3 - V_F) / R$ for LED/resistive circuits.
     - Enforces per-pin limit: $\le 20$ mA recommended, $> 40$ mA fatal error.
     - Enforces cumulative board peripheral budget: $\le 200$ mA total; warns if budget exceeded.
   - **Voltage Domain Compatibility Rule:**
     - Detects 5V peripheral connections to 3.3V GPIOs without bidirectional level shifter.
4. **Non-Physical Certification Legal / Technical Guard:**
   - The report explicitly notes: `certification: "NONE — Automated design assistance only; not physical electrical safety, FCC/CE, or UL certification."`

---

## Consequences & Verification

- **Positive:** Catches catastrophic hardware bugs before PCB fabrication or 3D printing; prevents flash memory burnout, boot-loop lockup, and LDO brownouts.
- **Negative:** Slightly expanded test suite and validation runtime (~5 ms overhead per project inspection).
- **Verification Plan:**
  - Predeclared deterministic falsification tests in `foundry/rules.test.cjs` covering:
    1. GPIO 6–11 flash pin rejection.
    2. GPIO 12 MTDI flash voltage burnout hazard.
    3. Low resistor value (<100 Ω) overcurrent violation (>40 mA).
    4. Cumulative peripheral current brownout (>200 mA).
    5. 5V logic overvoltage hazard without level shifter.
    6. Input-only button pullup failure.
    7. Backward compatibility with golden fixtures.
  - Targeted mutation testing in `scripts/mutate-foundry-rules.cjs` requiring 100% kill rate.
