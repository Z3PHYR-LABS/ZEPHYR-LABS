const assert = require("assert");
const FoundryLayout = require("./layout.js");

console.log("--- Foundry 3D OBB & Keep-Out Falsification Tests ---");

let testCount = 0;
function test(name, fn) {
  try {
    fn();
    testCount++;
    console.log(`  ✓ [test ${testCount}] ${name}`);
  } catch (err) {
    console.error(`  ✗ [test ${testCount + 1}] FAILED: ${name}`);
    console.error(err);
    process.exit(1);
  }
}

// 1. 3D OBB SAT Falsification: 45-degree rotated box vs axis-aligned box
// Demonstrates that AABB falsely flags collision while 3D OBB SAT correctly resolves separation.
test("Falsification: 45° rotated box vs axis-aligned box proves OBB separation where AABB falsely collides", () => {
  // Box A: Axis-aligned at origin (0, 0, 0), dimensions w=10, l=10, h=10. Extends [-5, 5] on X and Z.
  // Box B: Rotated 45 degrees around Y, center at (8, 0, 8), dimensions w=6, l=6, h=10 (half-extents [3, 5, 3]).
  // Box B half-diagonal on X/Z is 3 * sqrt(2) ≈ 4.2426.
  // Loose AABB for Box B along X is [8 - 4.2426, 8 + 4.2426] = [3.757, 12.243].
  // Box A along X is [-5, 5].
  // The AABB overlap interval on X is [3.757, 5.0] (length 1.243 mm).
  // Likewise on Z, the AABB overlap interval is [3.757, 5.0] (length 1.243 mm).
  // AABB FALSELY REPORTS OVERLAP!
  // But in reality, the distance along the diagonal between Box A corner (5,0,5) and Box B face is > 1.2 mm!
  const obbA = FoundryLayout.obb("boxA", [0, 0, 0], [5, 5, 5], [0, 0, 0]);
  const obbB = FoundryLayout.obb("boxB", [8, 0, 8], [3, 5, 3], [0, 45, 0]);
  
  // AABB of B along X reaches 8 - 4.243 = 3.757 < 5.0 (AABB OVERLAP).
  const aabbOverlap = (obbB.min[0] <= obbA.max[0] && obbB.max[0] >= obbA.min[0]) &&
                      (obbB.min[2] <= obbA.max[2] && obbB.max[2] >= obbA.min[2]);
  assert.strictEqual(aabbOverlap, true, "AABB must overlap on both X and Z axes (falsification premise)");

  // 3D OBB SAT separation check
  const sep = FoundryLayout.separation(obbA, obbB);
  assert.strictEqual(sep.overlap, false, "3D OBB SAT must determine boxes are disjoint (no overlap)");
  assert.ok(sep.distance > 0, "Distance must be strictly positive");
});

// 2. True 3D OBB intersection
test("3D OBB SAT correctly detects intersection when rotated box truly penetrates", () => {
  const obbA = FoundryLayout.obb("boxA", [0, 0, 0], [5, 5, 5], [0, 0, 0]);
  // Moving Box B closer to (5.0, 0, 5.0) causes true geometric intersection
  const obbB = FoundryLayout.obb("boxB", [5.0, 0, 5.0], [3, 5, 3], [0, 45, 0]);
  const sep = FoundryLayout.separation(obbA, obbB);
  assert.strictEqual(sep.overlap, true, "Must detect true geometric intersection");
});

// 2b. Unique Axis A0 face normal separation
test("3D OBB SAT verifies Axis A0 face normal as strictly required separating axis", () => {
  const boxA = FoundryLayout.obb("boxA", [0, 0, 0], [1, 2, 2], [0, 0, 0]);
  const boxB = FoundryLayout.obb("boxB", [2.7, 0.6, -0.2], [1, 2, 2], [5, 20, 0]);
  const sep = FoundryLayout.separation(boxA, boxB);
  assert.strictEqual(sep.overlap, false, "Axis A0 must determine separation where other axes overlap");
  assert.ok(sep.distance > 0, "Distance must be positive");
});

// 3. Edge-edge separating axis case (where neither box's face normals separate, but cross product does)
test("3D OBB SAT edge-edge cross-product separating axis resolves non-trivial 3D skew separation", () => {
  // Pure edge-edge separating configuration:
  // All 3 face normals of Box A overlap with Box B's projection.
  // All 3 face normals of Box B overlap with Box A's projection.
  // ONLY the edge-edge cross-product axes separate them!
  const boxA = FoundryLayout.obb("boxA", [0, 0, 0], [1, 1, 1], [0, 0, 0]);
  const boxB = FoundryLayout.obb("boxB", [1, 1, 2.2], [1, 1, 1], [10, 10, 0]);
  
  const sep = FoundryLayout.separation(boxA, boxB);
  assert.strictEqual(sep.overlap, false, "Edge cross-product axis must determine disjoint separation");
  assert.ok(sep.distance > 0.01, `Expected separation distance > 0.01 mm, got ${sep.distance}`);
});

// 4. Connector plug insertion keep-out obstruction
test("Connector plug insertion keep-out flags obstruction when blocked by another component", () => {
  const project = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 25,
    parts: [
      {
        id: "module-with-port",
        type: "i2c",
        placement: {
          inside: true,
          x: 10,
          z: 0,
          y: 2,
          w: 12,
          l: 10,
          h: 8,
          rotation: [0, 0, 0],
          keepouts: [
            {
              id: "usb-plug",
              type: "plug",
              direction: [1, 0, 0], // plug extends in +X direction
              size: [12, 6, 8],      // 12mm insertion depth
              offset: [12, 0, 0]
            }
          ]
        }
      },
      {
        id: "obstructing-cap",
        type: "led",
        placement: {
          inside: true,
          x: 20, // placed directly at x=20, intersecting the plug keepout [10+6=16 to 16+12=28]
          z: 0,
          y: 2,
          w: 6,
          l: 6,
          h: 6
        }
      }
    ]
  };

  const report = FoundryLayout.inspect(project);
  const plugObstruction = report.findings.find(
    f => f.severity === "error" && f.a === "module-with-port" && f.message.includes("obstructed by")
  );
  assert.ok(plugObstruction, "Must report error for connector insertion obstruction");
  assert.strictEqual(plugObstruction.a, "module-with-port");
  assert.strictEqual(plugObstruction.b, "obstructing-cap");
});

// 5. Connector wall collision without port cutout
test("Connector plug insertion flags error if wall blocks plug and no port cutout exists", () => {
  const project = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 25,
    parts: [
      {
        id: "board-ext",
        type: "i2c",
        placement: {
          inside: true,
          x: 16, // Near right wall (+X wall is at (28+12)/2 = 20)
          z: 0,
          y: 2,
          w: 6,
          l: 6,
          h: 6,
          keepouts: [
            {
              id: "dc-jack",
              type: "plug",
              direction: [1, 0, 0],
              size: [15, 6, 6], // extends past wall (16 + 3 + 15 = 34 > 20)
              offset: [10.5, 0, 0]
            }
          ]
        }
      }
    ]
  };

  const report = FoundryLayout.inspect(project);
  const wallObstruction = report.findings.find(
    f => f.severity === "error" && f.message.includes("Connector insertion blocked by enclosure wall")
  );
  assert.ok(wallObstruction, "Must report error when connector plug path breaches wall with no cutout");
});

// 6. ESP32 on-board RF antenna keep-out violation
test("ESP32 on-board RF antenna keep-out detects metal/part intrusion in antenna zone", () => {
  const project = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 25,
    layoutSettings: {
      enableRfKeepout: true
    },
    parts: [
      {
        id: "metal-battery-clip",
        type: "led",
        placement: {
          inside: true,
          x: 0,
          z: -22, // ESP32 antenna is located around z = -52*0.41 ≈ -21.3mm
          y: 5,
          w: 10,
          l: 6,
          h: 6
        }
      }
    ]
  };

  const report = FoundryLayout.inspect(project);
  const rfWarning = report.findings.find(
    f => f.severity === "warning" && f.message.includes("RF antenna")
  );
  assert.ok(rfWarning, "Must report warning for component placed inside RF antenna keep-out");
});

// 7. Thermal keep-out violation detection
test("Thermal keep-out flags warning when component crowds hot voltage regulator", () => {
  const project = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 25,
    layoutSettings: {
      enableThermalKeepout: true
    },
    parts: [
      {
        id: "heat-sensitive-sensor",
        type: "i2c",
        placement: {
          inside: true,
          x: -5.6, // ESP32 regulator is around x = -28*0.2 = -5.6mm, z = 52*0.18 ≈ 9.36mm
          z: 9.5,
          y: 7,   // placed directly above regulator heat sink
          w: 6,
          l: 6,
          h: 6
        }
      }
    ]
  };

  const report = FoundryLayout.inspect(project);
  const thermalWarning = report.findings.find(
    f => f.severity === "warning" && f.message.includes("Thermal")
  );
  assert.ok(thermalWarning, "Must report warning for component placed in thermal chimney");
});

// 8. Lid locating lip perimeter clearance
test("Lid locating lip flags interference near perimeter while center cavity clears", () => {
  const projectPerimeter = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 20, // top = 20 - 2 - 2 = 16. Lip is 2mm deep along perimeter.
    parts: [
      {
        id: "tall-perimeter-cap",
        type: "led",
        placement: {
          inside: true,
          x: 18, // Within 2mm of the inner wall (inner half-width = (28+12)/2 = 20)
          z: 0,
          y: 0,
          w: 3,
          l: 3,
          h: 15 // h=15 > 16 - 2 = 14mm lip clearance!
        }
      }
    ]
  };

  const repPerimeter = FoundryLayout.inspect(projectPerimeter);
  const lipError = repPerimeter.findings.find(
    f => f.severity === "error" && f.message.includes("Lid locating lip")
  );
  assert.ok(lipError, "Must detect interference with lid locating lip near perimeter");

  // Same height in center cavity clears
  const projectCenter = JSON.parse(JSON.stringify(projectPerimeter));
  projectCenter.parts[0].placement.x = 14; // Moved inwards away from the perimeter lip
  const repCenter = FoundryLayout.inspect(projectCenter);
  const centerLipError = repCenter.findings.find(
    f => f.message.includes("Lid locating lip")
  );
  assert.strictEqual(centerLipError, undefined, "Center cavity must clear full vertical height");
});

// 9. Multi-angle packing with keep-out awareness and outward connector orientation
test("Multi-angle auto-placement orients connector outward and preserves keep-outs deterministically", () => {
  const project = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 14,
    wall: 2,
    height: 25,
    parts: [
      {
        id: "sensor1",
        type: "i2c",
        placement: {
          inside: true,
          w: 12,
          l: 8,
          h: 5
        }
      },
      {
        id: "sensor2",
        type: "i2c",
        placement: {
          inside: true,
          w: 8,
          l: 10,
          h: 5,
          keepouts: [
            {
              id: "cable-bend",
              type: "bend",
              direction: [0, 0, 1],
              size: [6, 4, 6],
              offset: [0, 0, 8]
            }
          ]
        }
      }
    ]
  };

  const packed1 = FoundryLayout.pack(project);
  assert.strictEqual(packed1.unplaced.length, 0, "All components should be placed");
  assert.strictEqual(packed1.report.pass, true, "Placed layout must pass inspection");

  // Determinism check
  const packed2 = FoundryLayout.pack(project);
  assert.strictEqual(JSON.stringify(packed1), JSON.stringify(packed2), "Packing must be strictly deterministic");

  // Input immutability
  assert.strictEqual(project.parts[0].placement.x, undefined, "Original project must remain unmutated");
});

// 11. Falsification: Validate plug clearance against the actual enclosure cutout
// Reproduces Codex P1 finding: top-level port object must not exempt plugs breaching closed walls,
// and plug paths must match actual mechanical cutout aperture dimensions.
test("Falsification: Top-level port object does not exempt plug breaching closed +X wall with mechanical port disabled", () => {
  const project = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 14,
    wall: 2,
    height: 25,
    mechanical: { port: false },
    port: {}, // Dummy top-level port object must NOT suppress wall breach!
    parts: [
      {
        id: "part-breaching-x",
        type: "i2c",
        placement: {
          inside: true,
          x: 23,
          z: 0,
          y: 1,
          w: 4,
          l: 4,
          h: 4,
          keepouts: [
            {
              id: "plug-x",
              type: "plug",
              offset: [10, 0, 0], // Extends +X by 16mm (from x=23+2=25 to 41 > interior wall 28)
              size: [16, 2, 2]
            }
          ]
        }
      }
    ]
  };

  const report = FoundryLayout.inspect(project);
  assert.strictEqual(report.pass, false, "Must fail inspection when plug breaches closed +X wall");
  const wallFinding = report.findings.find(
    f => f.severity === "error" && f.a === "part-breaching-x" && f.message.includes("Connector insertion blocked by enclosure wall")
  );
  assert.ok(wallFinding, "Must report wall obstruction error for plug crossing closed +X wall despite top-level port:{}");
});

test("Aperture validation: Plug through front +Z cutout passes when matching aperture and fails when exceeding dimensions", () => {
  // Enclosure with standard mechanical port: portWidth=12, portHeight=8, portBottom=4, wall=2
  // Layout coordinates on +Z wall: X in [-6, 6], Y in [2, 10]
  const validProject = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 25,
    mechanical: {
      port: true,
      portWidth: 12,
      portHeight: 8,
      portBottom: 4,
      portOffset: 0
    },
    parts: [
      {
        id: "usb-connector-valid",
        type: "i2c",
        placement: {
          inside: true,
          x: 0,
          z: 26, // Near front wall (+Z wall at (52+12)/2 = 32)
          y: 3,
          w: 8,
          l: 6,
          h: 4,
          keepouts: [
            {
              id: "plug-valid",
              type: "plug",
              offset: [0, 2, 8], // Plug center at x=0, y=5 (in [2,10]), z=34 (breaches z=32 by 2mm)
              size: [10, 6, 12]   // Width 10 <= 12, Height 6 <= 8 (fits inside aperture!)
            }
          ]
        }
      }
    ]
  };

  const validRep = FoundryLayout.inspect(validProject);
  const validPlugErr = validRep.findings.find(f => f.a === "usb-connector-valid" && f.message.includes("Connector insertion"));
  assert.strictEqual(validPlugErr, undefined, "Plug matching aperture must not report error");

  // Invalid: Plug exceeds aperture width (16mm > 12mm aperture)
  const wideProject = JSON.parse(JSON.stringify(validProject));
  wideProject.parts[0].id = "usb-connector-wide";
  wideProject.parts[0].placement.keepouts[0].size = [16, 6, 12];
  const wideRep = FoundryLayout.inspect(wideProject);
  assert.strictEqual(wideRep.pass, false, "Must fail when plug exceeds port aperture width");
  assert.ok(wideRep.findings.some(f => f.a === "usb-connector-wide" && f.message.includes("Connector insertion blocked by enclosure wall")), "Must flag plug exceeding aperture width");

  // Invalid: Mechanical port disabled (port: false)
  const closedProject = JSON.parse(JSON.stringify(validProject));
  closedProject.parts[0].id = "usb-connector-closed";
  closedProject.mechanical.port = false;
  const closedRep = FoundryLayout.inspect(closedProject);
  assert.strictEqual(closedRep.pass, false, "Must fail when mechanical port is disabled");
  assert.ok(closedRep.findings.some(f => f.a === "usb-connector-closed" && f.message.includes("Connector insertion blocked by enclosure wall")), "Must flag breach when mechanical port is disabled");
});

test("Falsification: Preserve part-level keep-outs during auto-placement and reject certification of unplaceable plug", () => {
  const project = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 14,
    wall: 2,
    height: 25,
    mechanical: { port: false },
    parts: [
      {
        id: "c",
        type: "i2c",
        placement: { inside: true, w: 4, l: 4, h: 4 },
        keepouts: [{ type: "plug", offset: [0, 0, 10], size: [8, 4, 100] }]
      }
    ]
  };

  const packed = FoundryLayout.pack(project);
  assert.strictEqual(packed.unplaced.includes("c"), true, "Part with 100mm plug in closed enclosure cannot be placed");
  assert.strictEqual(packed.report.pass, false, "Pack report must not certify layout when plug breaches closed wall");
  assert.ok(packed.report.findings.some(f => f.message.includes("Connector insertion blocked by enclosure wall")), "Must retain connector obstruction finding");
});

// 12. Security: Prototype pollution & non-finite parameter defense
test("Security: Prototype pollution and invalid non-finite geometry rejection", () => {
  const evilProject = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 22,
    layoutSettings: JSON.parse('{"__proto__":{"polluted":true},"gap":1}'),
    parts: [
      {
        id: "evil-part",
        type: "led",
        placement: {
          inside: true,
          x: NaN,
          z: 0,
          y: 0
        }
      }
    ]
  };

  assert.strictEqual(({}).polluted, undefined, "Must not pollute Object.prototype before test");
  assert.throws(() => {
    FoundryLayout.inspect(evilProject);
  }, /invalid|envelope/i, "Must throw on NaN coordinates");
  assert.strictEqual(({}).polluted, undefined, "Must not pollute Object.prototype after test");
});

// 13. SYS-028 falsification: turn:true, yaw, and composed keepout orientation R_component * R_keepout
test("SYS-028 falsification: turn:true and yaw update rotation and keepout OBBs compose parent rotation", () => {
  const turned = FoundryLayout.component({
    id: "rect-turn",
    type: "i2c",
    placement: { inside: true, x: 0, z: 0, y: 1, w: 12, l: 4, h: 4, turn: true }
  });
  assert.deepStrictEqual(turned.rotation, [0, 90, 0], "turn:true must produce rotation [0, 90, 0] (not shadowed by default [0,0,0])");
  assert.ok(Math.abs(turned.axes[0][2] - (-1)) < 1e-6 && Math.abs(turned.axes[2][0] - 1) < 1e-6, "turn:true axes must rotate 90° around Y");

  const yawed = FoundryLayout.component({
    id: "rect-yaw",
    type: "i2c",
    placement: { inside: true, x: 0, z: 0, y: 1, w: 12, l: 4, h: 4, yaw: 45 }
  });
  assert.deepStrictEqual(yawed.rotation, [0, 45, 0], "yaw:45 must produce rotation [0, 45, 0]");

  // Keepout attached to a component rotated by 90° around Y with local keepout rotation [0, 30, 0]
  // Composed world rotation must be 120° around Y (not unrotated 30°).
  const item = {
    id: "mod-rot",
    type: "i2c",
    placement: {
      inside: true, x: 0, z: 0, y: 1, w: 6, l: 6, h: 4, turn: true,
      keepouts: [{ id: "k1", type: "plug", size: [10, 4, 2], offset: [0, 0, 8], rotation: [0, 30, 0] }]
    }
  };
  const compOBB = FoundryLayout.component(item);
  const kos = FoundryLayout.getKeepouts(item, compOBB, { w: 40, l: 64, top: 20, gap: 1, wall: 2 });
  assert.strictEqual(kos.length, 1);
  const ko = kos[0];
  const expectedRad = (120 * Math.PI) / 180;
  // R_y(120°) column 0 is [cos(120°), 0, -sin(120°)]
  assert.ok(
    Math.abs(ko.axes[0][0] - Math.cos(expectedRad)) < 1e-5 &&
    Math.abs(ko.axes[0][2] - (-Math.sin(expectedRad))) < 1e-5,
    `Keepout axis u0 (${ko.axes[0]}) must match composed R_comp(90°)*R_ko(30°)=120°`
  );

  // Verify rotated blocker is detected using the composed keepout frame (not unrotated frame)
  // Component at (0,0,0), yaw=90°, keepout offset [0,0,8] -> world center (8, 3, 0), composed yaw=120°.
  // Long axis (half-extent 5) points along [cos120, 0, -sin120] = [-0.5, 0, -0.866].
  // Point (8 + 4*(-0.5), 3, 0 + 4*(-0.866)) = (6, 3, -3.464) lies INSIDE the rotated 120° keepout
  // but OUTSIDE the unrotated 30° keepout (which goes along [+0.866, 0, -0.5]!).
  const rotProject = {
    boardWidth: 40, boardLength: 60, clearance: 12, wall: 2, height: 24,
    mechanical: { port: false },
    parts: [
      {
        id: "parent-rot",
        type: "i2c",
        placement: {
          inside: true, x: 0, z: 0, y: 1, w: 6, l: 6, h: 4, turn: true,
          keepouts: [{ id: "k-rot", type: "plug", size: [10, 4, 2], offset: [0, 0, 8], rotation: [0, 30, 0] }]
        }
      },
      {
        id: "rotated-blocker",
        type: "led",
        placement: { inside: true, x: 6, z: -3.5, y: 1, w: 2, l: 2, h: 4 }
      }
    ]
  };
  const report = FoundryLayout.inspect(rotProject);
  assert.ok(
    report.findings.some(f => f.severity === "error" && f.a === "parent-rot" && f.b === "rotated-blocker"),
    "Must detect rotated-blocker intersecting composed 120° rotated keepout OBB"
  );
});

test("SCI-R1-001 falsification: satTest evaluates all 15 axes and returns maximum projection gap", () => {
  const rad = 30 * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  // Two 30-deg rotated boxes with halfExtents [5, 5, 5]
  // Separation along local axis 0 (uA0 = [c, 0, -s]): 10.1 mm center-to-center => 0.1 mm gap
  // Separation along local axis 1 (uA1 = [0, 1, 0]): 40 mm center-to-center => 30 mm gap
  const boxA = FoundryLayout.obb("boxA", [0, 0, 0], [5, 5, 5], [0, 30, 0]);
  const boxB = FoundryLayout.obb("boxB", [10.1 * c, 40, -10.1 * s], [5, 5, 5], [0, 30, 0]);
  const res = FoundryLayout.satTest(boxA, boxB);
  assert.strictEqual(res.overlap, false, "Separated boxes must not overlap");
  assert.ok(res.distance >= 30 - 1e-5, `Expected satTest distance >= 30 mm (within EPS), got ${res.distance}`);

  // Two 45-deg rotated LEDs separated by 18 mm in Y must not trigger false clearance warning
  const ledProject = {
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 30,
    parts: [
      { id: "ledA", type: "led", placement: { inside: true, x: 0, z: 0, y: 2, w: 5, l: 5, h: 4, rotation: [0, 45, 0] } },
      { id: "ledB", type: "led", placement: { inside: true, x: 5.1 * Math.SQRT1_2, z: -5.1 * Math.SQRT1_2, y: 20, w: 5, l: 5, h: 4, rotation: [0, 45, 0] } }
    ]
  };
  const report = FoundryLayout.inspect(ledProject);
  const falseClearance = report.findings.filter(f => (f.a === "ledA" && f.b === "ledB") || (f.a === "ledB" && f.b === "ledA"));
  assert.strictEqual(falseClearance.length, 0, `Expected no false clearance warning for LEDs separated by 18mm in Y, got ${JSON.stringify(falseClearance)}`);
});

console.log(`\nAll ${testCount} Foundry 3D OBB & Keep-Out falsification tests passed!`);

