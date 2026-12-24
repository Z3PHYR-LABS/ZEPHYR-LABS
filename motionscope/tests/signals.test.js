import test from 'node:test';
import assert from 'node:assert/strict';
import {
  round,
  targetName,
  sanitizeScriptUrl,
  sanitizeInvoker,
  sanitizeLoafEntry,
  extractScrollTimeline,
  detectSignalsSupport,
  MotionScopeRecorder,
  createRecorder
} from '../extension/recorder.js';
import { validate, migrate, defaults } from '../extension/schema.js';

test('MotionScope Signals: targetName sanitization strips attributes, classes, and IDs', () => {
  assert.equal(targetName(null), 'element');
  assert.equal(targetName({}), 'element');
  assert.equal(targetName({ tagName: 'DIV' }), 'div');
  assert.equal(targetName({ tagName: 'BUTTON', className: 'btn-danger secret', id: 'super-secret' }), 'button');
  assert.equal(targetName({ tagName: '<script>alert(1)</script>' }), 'scriptalert1script');
});

test('MotionScope Signals: sanitizeScriptUrl strips query parameters and hash fragments (zero-PII)', () => {
  assert.equal(sanitizeScriptUrl(''), '');
  assert.equal(
    sanitizeScriptUrl('https://example.com/assets/app.js?token=SECRET_AUTH_TOKEN_99&user=alice#session-123'),
    'https://example.com/assets/app.js'
  );
  assert.equal(
    sanitizeScriptUrl('https://cdn.corp.net/v2/chunk.js?email=user%40domain.com'),
    'https://cdn.corp.net/v2/chunk.js'
  );
  assert.equal(sanitizeScriptUrl('data:text/javascript;base64,c2VjcmV0'), 'inline-script');
  assert.equal(sanitizeScriptUrl('blob:https://example.com/uuid-1234'), 'inline-script');
});

test('MotionScope Signals: sanitizeInvoker strips query parameters, hash fragments, and sensitive DOM element IDs (Finding 1)', () => {
  assert.equal(sanitizeInvoker(''), 'script');
  assert.equal(sanitizeInvoker(null), 'script');
  assert.equal(
    sanitizeInvoker('https://example.com/app.js?token=SUPER_SECRET_TOKEN#alice'),
    'https://example.com/app.js'
  );
  assert.equal(sanitizeInvoker('BUTTON#secret-user-id.onclick'), 'BUTTON.onclick');
  assert.equal(sanitizeInvoker('input#secret-password.onchange?secret=val'), 'input.onchange');
  assert.equal(sanitizeInvoker('#secret-id.onclick'), 'element.onclick');
  assert.equal(sanitizeInvoker('DIV#my-secret-id'), 'DIV');
  assert.equal(sanitizeInvoker('#secret-id'), 'element');
  assert.equal(sanitizeInvoker('app.js#secret-hash'), 'app.js');
  assert.equal(sanitizeInvoker('blob:https://example.com/uuid'), 'inline-script');
  assert.equal(sanitizeInvoker('fetch.then'), 'fetch.then');
  assert.equal(sanitizeInvoker('Window.onload'), 'Window.onload');
});

test('MotionScope Signals: sanitizeLoafEntry normalizes timings and redacts PII and element IDs', () => {
  const origin = 1000;
  const rawLoaf = {
    startTime: 1250.555,
    duration: 85.345,
    blockingDuration: 35.123,
    renderStart: 1300.222,
    styleAndLayoutStart: 1320.111,
    scripts: [
      {
        invoker: 'https://example.com/app.js?token=LEAKED_SECRET_AUTH#alice-hash',
        invokerType: 'classic-script',
        sourceURL: 'https://cdn.site.com/bundle.js?auth=TOP_SECRET_BEARER_TOKEN#user=42',
        sourceFunctionName: 'handleClick',
        duration: 45.678,
        executionStart: 1255.123,
        forcedStyleAndLayoutDuration: 12.345,
        pauseDuration: 0
      },
      {
        invoker: 'BUTTON#user-ssn-submit-btn.onclick',
        invokerType: 'event-listener',
        sourceURL: 'https://cdn.site.com/checkout.js?account=SENSITIVE_ACCOUNT#cc-hash',
        sourceFunctionName: 'processOrder',
        duration: 20
      },
      {
        invoker: 'input#hidden-totp-code.onchange',
        invokerType: 'event-listener',
        sourceURL: '',
        sourceFunctionName: '',
        duration: 10
      }
    ]
  };

  const sanitized = sanitizeLoafEntry(rawLoaf, origin);
  assert.equal(sanitized.kind, 'loaf');
  assert.equal(sanitized.time, 250.56);
  assert.equal(sanitized.duration, 85.35);
  assert.equal(sanitized.blockingDuration, 35.12);
  assert.equal(sanitized.renderStart, 300.22);
  assert.equal(sanitized.styleAndLayoutStart, 320.11);
  assert.equal(sanitized.scripts.length, 3);

  const script0 = sanitized.scripts[0];
  assert.equal(script0.invoker, 'https://example.com/app.js');
  assert.equal(script0.invokerType, 'classic-script');
  assert.equal(script0.sourceURL, 'https://cdn.site.com/bundle.js');

  const script1 = sanitized.scripts[1];
  assert.equal(script1.invoker, 'BUTTON.onclick');
  assert.equal(script1.sourceURL, 'https://cdn.site.com/checkout.js');

  const script2 = sanitized.scripts[2];
  assert.equal(script2.invoker, 'input.onchange');

  // Strict falsification check: serialized report must not contain leaked secrets, tokens, or element IDs
  const testReport = defaults();
  testReport.events = [sanitized];
  const serializedReport = JSON.stringify(testReport);
  assert(!serializedReport.includes('LEAKED_SECRET_AUTH'), 'Must not leak LEAKED_SECRET_AUTH');
  assert(!serializedReport.includes('alice-hash'), 'Must not leak alice-hash');
  assert(!serializedReport.includes('TOP_SECRET_BEARER_TOKEN'), 'Must not leak TOP_SECRET_BEARER_TOKEN');
  assert(!serializedReport.includes('user=42'), 'Must not leak user=42');
  assert(!serializedReport.includes('user-ssn-submit-btn'), 'Must not leak element ID user-ssn-submit-btn');
  assert(!serializedReport.includes('SENSITIVE_ACCOUNT'), 'Must not leak SENSITIVE_ACCOUNT');
  assert(!serializedReport.includes('cc-hash'), 'Must not leak cc-hash');
  assert(!serializedReport.includes('hidden-totp-code'), 'Must not leak element ID hidden-totp-code');
  assert(!script0.sourceURL.includes('TOP_SECRET_BEARER_TOKEN'), 'PII leaked into sourceURL');
  assert(!script0.sourceURL.includes('user=42'), 'Query/hash leaked into sourceURL');
  assert.equal(script0.sourceFunctionName, 'handleClick');
  assert.equal(script0.duration, 45.68);
  assert.equal(script0.executionStart, 255.12);
});

test('MotionScope Signals: sanitizeLoafEntry caps oversized script lists at 10', () => {
  const scripts = Array.from({ length: 35 }, (_, i) => ({
    invoker: `fn_${i}`,
    sourceURL: `https://example.com/s${i}.js?tracker=true`,
    duration: 5
  }));

  const sanitized = sanitizeLoafEntry({ startTime: 100, duration: 60, scripts }, 0);
  assert.equal(sanitized.scripts.length, 10);
  for (const s of sanitized.scripts) {
    assert(!s.sourceURL.includes('?tracker=true'));
  }
});

test('MotionScope Signals: extractScrollTimeline handles ScrollTimeline and ViewTimeline without throwing on CSSUnitValue', () => {
  // Mock standard document animation
  const docAnim = {
    timeline: { currentTime: 1500 },
    effect: { target: { tagName: 'DIV' } }
  };
  const docRes = extractScrollTimeline(docAnim);
  assert.equal(docRes.timeline, 'document');

  // Mock CSS ScrollTimeline with CSSUnitValue percentage
  class MockScrollTimeline {
    constructor() {
      this.source = { tagName: 'SECTION' };
      this.axis = 'block';
    }
  }
  const scrollAnim = {
    timeline: new MockScrollTimeline(),
    currentTime: { value: 62.5, unit: 'percent' },
    effect: { target: { tagName: 'IMG' } }
  };
  const mockEnv = { ScrollTimeline: MockScrollTimeline, ViewTimeline: class {} };
  const scrollRes = extractScrollTimeline(scrollAnim, mockEnv);
  assert.equal(scrollRes.timeline, 'scroll');
  assert.equal(scrollRes.axis, 'block');
  assert.equal(scrollRes.source, 'section');
  assert.equal(scrollRes.progress, 62.5);

  // Mock CSS ViewTimeline
  class MockViewTimeline {
    constructor() {
      this.subject = { tagName: 'ARTICLE' };
      this.axis = 'inline';
    }
  }
  const viewAnim = {
    timeline: new MockViewTimeline(),
    currentTime: { value: 33.33, unit: 'percent' },
    effect: { target: { tagName: 'P' } }
  };
  const viewEnv = { ScrollTimeline: MockScrollTimeline, ViewTimeline: MockViewTimeline };
  const viewRes = extractScrollTimeline(viewAnim, viewEnv);
  assert.equal(viewRes.timeline, 'view');
  assert.equal(viewRes.axis, 'inline');
  assert.equal(viewRes.source, 'article');
  assert.equal(viewRes.progress, 33.33);

  // ViewTimeline subject not yet in viewport (negative progress, e.g. -25%)
  const viewAnimNegative = {
    timeline: new MockViewTimeline(),
    currentTime: { value: -25, unit: 'percent' },
    effect: { target: { tagName: 'P' } }
  };
  const viewResNegative = extractScrollTimeline(viewAnimNegative, viewEnv);
  assert.equal(viewResNegative.progress, -25);

  // ViewTimeline subject scrolled past viewport (>100% progress, e.g. 125%)
  const viewAnimExceeded = {
    timeline: new MockViewTimeline(),
    currentTime: { value: 125, unit: 'percent' },
    effect: { target: { tagName: 'P' } }
  };
  const viewResExceeded = extractScrollTimeline(viewAnimExceeded, viewEnv);
  assert.equal(viewResExceeded.progress, 125);
});

test('MotionScope Signals: detectSignalsSupport checks available APIs correctly', () => {
  const env = {
    PerformanceObserver: {
      supportedEntryTypes: ['long-animation-frame', 'layout-shift', 'event']
    },
    document: {
      getAnimations: () => []
    },
    ScrollTimeline: class {},
    matchMedia: () => ({ addEventListener: () => {} }),
    visualViewport: {}
  };

  const support = detectSignalsSupport(env);
  assert.equal(support.loaf, true);
  assert.equal(support.longtask, false);
  assert.equal(support['layout-shift'], true);
  assert.equal(support.event, true);
  assert.equal(support.animations, true);
  assert.equal(support.scrollTimeline, true);
  assert.equal(support.matchMedia, true);
  assert.equal(support.visualViewport, true);
});

test('MotionScope Signals: MotionScopeRecorder lifecycle and dynamic DPR tracking via matchMedia', () => {
  let mediaListener = null;
  const mockMediaQuery = {
    matches: true,
    addEventListener: (evt, fn) => { mediaListener = fn; },
    removeEventListener: () => { mediaListener = null; }
  };

  let rAFCallback = null;
  const mockWin = {
    location: { origin: 'https://example.com' },
    devicePixelRatio: 1.0,
    innerWidth: 1440,
    innerHeight: 900,
    matchMedia: query => mockMediaQuery,
    requestAnimationFrame: fn => { rAFCallback = fn; return 1; },
    cancelAnimationFrame: () => { rAFCallback = null; },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  let perfTime = 1000;
  const mockPerf = {
    now: () => perfTime
  };

  const mockDoc = {
    hidden: false,
    visibilityState: 'visible',
    getAnimations: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const recorder = new MotionScopeRecorder({
    env: {
      window: mockWin,
      document: mockDoc,
      performance: mockPerf,
      PerformanceObserver: class {
        observe() {}
        takeRecords() { return []; }
        disconnect() {}
      }
    }
  });

  const startRes = recorder.start();
  assert.equal(startRes.ok, true);
  assert.equal(recorder.active, true);
  assert.equal(recorder.data.viewport.dpr, 1.0);

  // Simulate frame ticks
  perfTime += 16.67;
  if (rAFCallback) rAFCallback(perfTime);
  perfTime += 16.67;
  if (rAFCallback) rAFCallback(perfTime);
  assert(recorder.data.frames.length >= 1, 'Expected at least 1 recorded frame');

  // Simulate dynamic DPR change from 1.0 to 2.0 (e.g. window moved to Retina monitor or zoomed)
  mockWin.devicePixelRatio = 2.0;
  assert(mediaListener, 'Media query listener must be armed');
  mediaListener();

  const dprEvents = recorder.data.events.filter(e => e.kind === 'dpr');
  assert.equal(dprEvents.length, 1);
  assert.equal(dprEvents[0].dpr, 2.0);
  assert.equal(recorder.data.viewport.dpr, 2.0);

  const stopRes = recorder.stop('user');
  assert.equal(stopRes.ok, true);
  assert.equal(recorder.active, false);

  // Validate entire generated report strictly against schema
  assert.doesNotThrow(() => validate(stopRes.report));
});

test('MotionScope Signals: Schema rejects out-of-range DPR values', () => {
  const base = defaults();
  assert.throws(
    () => validate({ ...base, events: [{ kind: 'dpr', time: 10, dpr: 0.05 }] }),
    /Invalid dpr value/
  );
  assert.throws(
    () => validate({ ...base, events: [{ kind: 'dpr', time: 10, dpr: 15 }] }),
    /Invalid dpr value/
  );
  assert.throws(
    () => validate({ ...base, events: [{ kind: 'dpr', time: 10, dpr: NaN }] }),
    /Invalid dpr value/
  );
});

test('MotionScope Signals: Schema validates and migrates LoAF events and ScrollTimeline animations', () => {
  const report = defaults();
  report.events = [
    {
      kind: 'loaf',
      time: 120,
      duration: 65.5,
      blockingDuration: 25,
      renderStart: 130,
      scripts: [
        {
          invoker: 'fetch.then',
          sourceURL: 'https://example.com/api-client.js',
          duration: 35
        }
      ]
    },
    {
      kind: 'dpr',
      time: 250,
      dpr: 1.5,
      width: 1920,
      height: 1080
    }
  ];
  report.animations = [
    {
      id: 0,
      name: 'scroll-fade',
      target: 'header',
      start: 50,
      end: null,
      duration: null,
      timeline: 'scroll',
      axis: 'block',
      timelineSource: 'html',
      progress: 45
    },
    {
      id: 1,
      name: 'view-entering',
      target: 'article',
      start: 50,
      end: null,
      duration: null,
      timeline: 'view',
      axis: 'block',
      timelineSource: 'article',
      progress: -25
    },
    {
      id: 2,
      name: 'view-exited',
      target: 'article',
      start: 50,
      end: null,
      duration: null,
      timeline: 'view',
      axis: 'block',
      timelineSource: 'article',
      progress: 125
    }
  ];

  assert.doesNotThrow(() => validate(report));

  const migrated = migrate(report);
  assert.equal(migrated.events.length, 2);
  assert.equal(migrated.events[0].kind, 'loaf');
  assert.equal(migrated.events[0].duration, 65.5);
  assert.equal(migrated.events[1].kind, 'dpr');
  assert.equal(migrated.events[1].dpr, 1.5);
  assert.equal(migrated.animations[0].timeline, 'scroll');
  assert.equal(migrated.animations[0].axis, 'block');
  assert.equal(migrated.animations[0].progress, 45);
  assert.equal(migrated.animations[1].timeline, 'view');
  assert.equal(migrated.animations[1].progress, -25);
  assert.equal(migrated.animations[2].timeline, 'view');
  assert.equal(migrated.animations[2].progress, 125);
  assert.doesNotThrow(() => validate(migrated));
});
