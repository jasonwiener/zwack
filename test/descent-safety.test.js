/**
 * Descent Safety Test
 * 
 * Validates that high-speed descent scenarios produce realistic values.
 * Key issues this prevents:
 * - Cadence exceeding 180 RPM (impossible)
 * - Unrealistic speeds on descents (was showing 60+ mph easily)
 * - Cadence not dropping to 0 when coasting
 * 
 * Run with: node test/descent-safety.test.js
 */

const CadenceManager = require('../lib/cadence-manager');
const { calculateSpeed } = require('../lib/physics-calculator');

console.log('Descent Safety Test');
console.log('===================\n');

/**
 * Test 1: Validate descent speeds are realistic
 */
function testDescentSpeeds() {
  console.log('=== Test 1: Descent Speed Validation ===');
  console.log('Expected: Realistic terminal velocities based on grade\n');
  
  const scenarios = [
    { power: 0, grade: -3, maxSpeed: 35 },   // Gentle descent
    { power: 0, grade: -5, maxSpeed: 50 },   // Moderate descent
    { power: 0, grade: -10, maxSpeed: 75 },  // Steep descent
    { power: 0, grade: -15, maxSpeed: 85 },  // Very steep
    { power: 0, grade: -20, maxSpeed: 100 }, // Extreme descent
    { power: 200, grade: -10, maxSpeed: 80 }, // Powered descent
    { power: 500, grade: -20, maxSpeed: 110 }, // High power extreme
  ];
  
  console.log('Power | Grade | Speed(km/h) | Max Expected | Status');
  console.log('------|-------|-------------|--------------|--------');
  
  let failures = 0;
  
  for (const s of scenarios) {
    const speed = calculateSpeed(s.power, s.grade);
    const speedKmh = speed * 3.6;
    const valid = speedKmh <= s.maxSpeed;
    
    console.log(`${String(s.power).padStart(5)} | ${String(s.grade).padStart(5)} | ${speedKmh.toFixed(1).padStart(11)} | ${s.maxSpeed.toString().padStart(12)} | ${valid ? '✓' : '✗ TOO FAST'}`);
    
    if (!valid) failures++;
  }
  
  return failures === 0;
}

/**
 * Test 2: Validate cadence behavior at high speeds
 */
function testHighSpeedCadence() {
  console.log('\n=== Test 2: High Speed Cadence Behavior ===');
  console.log('Expected: Cadence drops or goes to 0 at high speeds\n');
  
  const cm = new CadenceManager();
  
  const scenarios = [
    { power: 0, grade: -10, desc: 'Coasting steep descent' },
    { power: 0, grade: -20, desc: 'Coasting extreme descent' },
    { power: 100, grade: -10, desc: 'Light pedaling descent' },
    { power: 200, grade: -15, desc: 'Moderate power descent' },
    { power: 500, grade: -5, desc: 'High power gentle descent' },
  ];
  
  console.log('Scenario                    | Speed(km/h) | Cadence | Valid?');
  console.log('----------------------------|-------------|---------|-------');
  
  let failures = 0;
  
  for (const s of scenarios) {
    cm.reset();
    const speed = calculateSpeed(s.power, s.grade);
    const speedKmh = speed * 3.6;
    
    // Stabilize cadence
    let cadence;
    for (let i = 0; i < 20; i++) {
      cadence = cm.update(s.power, s.grade, speed, 0.25);
    }
    
    // Validation rules
    let valid = true;
    let reason = '✓';
    
    // Never exceed 180 RPM
    if (cadence > 180) {
      valid = false;
      reason = 'TOO HIGH';
    }
    
    // Above 50 km/h with low power should be coasting (0 cadence)
    if (speedKmh > 50 && s.power < 100 && cadence > 20) {
      valid = false;
      reason = 'SHOULD COAST';
    }
    
    // Above 60 km/h, cadence should be very limited
    if (speedKmh > 60 && cadence > 120) {
      valid = false;
      reason = 'UNREALISTIC';
    }
    
    console.log(`${s.desc.padEnd(27)} | ${speedKmh.toFixed(1).padStart(11)} | ${cadence.toFixed(0).padStart(7)} | ${valid ? reason : '✗ ' + reason}`);
    
    if (!valid) failures++;
  }
  
  return failures === 0;
}

/**
 * Test 3: Rapid grade changes (descent to climb)
 */
function testGradeTransitions() {
  console.log('\n=== Test 3: Grade Transition Safety ===');
  console.log('Expected: Smooth transitions without impossible spikes\n');
  
  const cm = new CadenceManager();
  
  // Simulate rapid grade changes
  const sequence = [
    { power: 200, grade: 0, duration: 10 },   // Flat
    { power: 200, grade: -15, duration: 10 }, // Sudden descent
    { power: 200, grade: -20, duration: 10 }, // Steeper
    { power: 200, grade: 0, duration: 10 },   // Back to flat
    { power: 200, grade: 10, duration: 10 },  // Sudden climb
  ];
  
  console.log('Time | Grade | Speed(km/h) | Cadence | Note');
  console.log('-----|-------|-------------|---------|-----');
  
  let time = 0;
  let maxCadence = 0;
  let minCadence = 200;
  let violations = 0;
  
  for (const seg of sequence) {
    for (let i = 0; i < seg.duration; i++) {
      const speed = calculateSpeed(seg.power, seg.grade);
      const speedKmh = speed * 3.6;
      const cadence = cm.update(seg.power, seg.grade, speed, 0.25);
      
      maxCadence = Math.max(maxCadence, cadence);
      minCadence = Math.min(minCadence, cadence);
      
      // Check for violations
      let note = '';
      if (cadence > 180) {
        note = 'EXCEEDS 180!';
        violations++;
      } else if (cadence < 0) {
        note = 'NEGATIVE!';
        violations++;
      } else if (speedKmh > 60 && cadence > 130) {
        note = 'Too high for speed';
        violations++;
      }
      
      // Print key moments
      if (i === 0 || i === seg.duration - 1 || note) {
        console.log(`${time.toFixed(1).padStart(4)} | ${seg.grade.toString().padStart(5)} | ${speedKmh.toFixed(1).padStart(11)} | ${cadence.toFixed(0).padStart(7)} | ${note}`);
      }
      
      time += 0.25;
    }
  }
  
  console.log(`\nRange: ${minCadence.toFixed(0)}-${maxCadence.toFixed(0)} RPM`);
  console.log(`Violations: ${violations}`);
  
  return violations === 0 && maxCadence <= 180 && minCadence >= 0;
}

/**
 * Test 4: Edge case combinations
 */
function testEdgeCases() {
  console.log('\n=== Test 4: Edge Case Validation ===');
  console.log('Expected: All edge cases produce valid outputs\n');
  
  const cm = new CadenceManager();
  
  const edgeCases = [
    { power: 0, grade: -30, desc: 'Extreme descent no power' },
    { power: 2000, grade: -20, desc: 'Max power steep descent' },
    { power: -100, grade: -10, desc: 'Invalid negative power' },
    { power: NaN, grade: -15, desc: 'NaN power on descent' },
    { power: Infinity, grade: -20, desc: 'Infinite power' },
    { power: 200, grade: -50, desc: 'Impossible grade' },
  ];
  
  console.log('Test Case                   | Speed(km/h) | Cadence | Valid');
  console.log('----------------------------|-------------|---------|------');
  
  let failures = 0;
  
  for (const test of edgeCases) {
    cm.reset();
    
    let speed, cadence;
    let valid = true;
    let speedKmh = 0;
    
    try {
      speed = calculateSpeed(test.power, test.grade);
      speedKmh = speed * 3.6;
      
      // Run several updates
      for (let i = 0; i < 10; i++) {
        cadence = cm.update(test.power, test.grade, speed, 0.25);
      }
      
      // Validate output
      if (!isFinite(cadence) || cadence < 0 || cadence > 180) {
        valid = false;
      }
      if (!isFinite(speed) || speed < 0 || speed > 40) { // 144 km/h max
        valid = false;
      }
      
    } catch (e) {
      valid = false;
      cadence = 'ERROR';
    }
    
    console.log(`${test.desc.padEnd(27)} | ${speedKmh.toFixed(1).padStart(11)} | ${String(cadence).substring(0, 7).padStart(7)} | ${valid ? '✓' : '✗'}`);
    
    if (!valid) failures++;
  }
  
  return failures === 0;
}

/**
 * Test 5: Continuous operation at 60mph (96.6 km/h)
 */
function test60MphScenario() {
  console.log('\n=== Test 5: 60 MPH (96.6 km/h) Scenario ===');
  console.log('Expected: Realistic behavior at extreme speeds\n');
  
  const cm = new CadenceManager();
  
  // Test maintaining 60 mph with various power levels
  const targetSpeed = 26.8; // 60 mph in m/s
  
  console.log('Power | Cadence | Gear    | Behavior');
  console.log('------|---------|---------|----------');
  
  const powers = [0, 50, 100, 200, 500];
  let failures = 0;
  
  for (const power of powers) {
    cm.reset();
    
    // Run for a while to stabilize
    let cadence;
    for (let i = 0; i < 40; i++) {
      cadence = cm.update(power, -18, targetSpeed, 0.25); // Grade that gives ~60mph
    }
    
    const state = cm.getState();
    const gear = `${state.gear.front}x${state.gear.rear}`;
    
    let behavior = '';
    if (cadence === 0) {
      behavior = 'Coasting (correct)';
    } else if (cadence < 50) {
      behavior = 'Light spinning';
    } else if (cadence < 100) {
      behavior = 'Moderate spin';
    } else if (cadence <= 130) {
      behavior = 'Fast spin (ok)';
    } else {
      behavior = '✗ UNREALISTIC!';
      failures++;
    }
    
    console.log(`${String(power).padStart(5)} | ${cadence.toFixed(0).padStart(7)} | ${gear.padStart(7)} | ${behavior}`);
  }
  
  return failures === 0;
}

// Run all tests
console.log('Running comprehensive descent safety tests...\n');

const test1Pass = testDescentSpeeds();
const test2Pass = testHighSpeedCadence();
const test3Pass = testGradeTransitions();
const test4Pass = testEdgeCases();
const test5Pass = test60MphScenario();

console.log('\n' + '='.repeat(50));
console.log('DESCENT SAFETY TEST RESULTS');
console.log('='.repeat(50));

const allPass = test1Pass && test2Pass && test3Pass && test4Pass && test5Pass;

if (allPass) {
  console.log('✓ ALL TESTS PASSED');
  console.log('\nThe simulator now correctly handles:');
  console.log('- Realistic terminal velocities on descents');
  console.log('- Cadence drops to 0 when coasting at high speed');
  console.log('- No impossible cadence values (>180 RPM)');
  console.log('- Smooth transitions between grades');
  console.log('- Edge cases produce valid outputs');
} else {
  console.log('✗ SOME TESTS FAILED');
  console.log('\nIssues detected:');
  if (!test1Pass) console.log('- Descent speeds unrealistic');
  if (!test2Pass) console.log('- High speed cadence behavior incorrect');
  if (!test3Pass) console.log('- Grade transitions produce invalid values');
  if (!test4Pass) console.log('- Edge cases not handled properly');
  if (!test5Pass) console.log('- 60 MPH scenario fails');
}

process.exit(allPass ? 0 : 1);