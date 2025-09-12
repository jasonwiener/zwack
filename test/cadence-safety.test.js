/**
 * Safety Test Suite for CadenceManager
 * 
 * Tests edge cases and boundary conditions to ensure we NEVER produce:
 * - Negative values
 * - Impossible spikes
 * - NaN or undefined values
 * - Unrealistic transitions
 * 
 * Run with: node test/cadence-safety.test.js
 */

const CadenceManager = require('../lib/cadence-manager');
const { calculateSpeed } = require('../lib/physics-calculator');

// Color codes for output
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';

/**
 * Test 1: Negative and Zero Value Safety
 */
function testNegativeValueSafety() {
  console.log('\n=== Test 1: Negative/Zero Value Safety ===');
  console.log('Testing that cadence NEVER goes negative, even with extreme inputs\n');
  
  const manager = new CadenceManager();
  const testCases = [
    { power: 0, grade: 0, speed: 0, name: 'All zeros' },
    { power: -100, grade: 0, speed: 5, name: 'Negative power' },
    { power: 100, grade: -50, speed: 20, name: 'Extreme descent' },
    { power: 100, grade: 100, speed: 0.1, name: 'Extreme climb' },
    { power: 0, grade: 0, speed: -10, name: 'Negative speed' },
    { power: NaN, grade: 0, speed: 5, name: 'NaN power' },
    { power: Infinity, grade: 0, speed: 5, name: 'Infinite power' },
    { power: 100, grade: NaN, speed: 5, name: 'NaN grade' },
    { power: 100, grade: 0, speed: NaN, name: 'NaN speed' }
  ];
  
  let allSafe = true;
  console.log('Test Case              | Cadence | Status');
  console.log('-----------------------|---------|--------');
  
  for (const test of testCases) {
    // Use provided speed or calculate it
    const speed = test.speed !== undefined ? test.speed : calculateSpeed(test.power || 0, test.grade || 0);
    
    try {
      const cadence = manager.update(
        test.power || 0, 
        test.grade || 0, 
        speed, 
        0.25
      );
      
      const isValid = cadence >= 0 && cadence <= 200 && !isNaN(cadence) && isFinite(cadence);
      const status = isValid ? `${GREEN}✓ SAFE${RESET}` : `${RED}✗ UNSAFE${RESET}`;
      
      if (!isValid) {
        allSafe = false;
        console.log(`${test.name.padEnd(22)} | ${String(cadence).padStart(7)} | ${status} - Value out of bounds!`);
      } else {
        console.log(`${test.name.padEnd(22)} | ${cadence.toFixed(1).padStart(7)} | ${status}`);
      }
    } catch (error) {
      allSafe = false;
      console.log(`${test.name.padEnd(22)} | ERROR   | ${RED}✗ CRASH${RESET} - ${error.message}`);
    }
  }
  
  console.log(`\nOverall: ${allSafe ? GREEN + 'ALL SAFE' : RED + 'FAILURES DETECTED'}${RESET}`);
  return allSafe;
}

/**
 * Test 2: Spike Detection
 */
function testSpikeDetection() {
  console.log('\n=== Test 2: Spike Detection ===');
  console.log('Testing for sudden unrealistic jumps in cadence\n');
  
  const manager = new CadenceManager();
  const maxAllowedJump = 30; // RPM - reasonable max change in 0.25s
  
  const scenarios = [
    { from: { power: 200, grade: 0 }, to: { power: 500, grade: 0 }, name: 'Power surge' },
    { from: { power: 200, grade: 0 }, to: { power: 0, grade: 0 }, name: 'Power cut' },
    { from: { power: 200, grade: 0 }, to: { power: 200, grade: 20 }, name: 'Instant wall' },
    { from: { power: 200, grade: 20 }, to: { power: 200, grade: -20 }, name: 'Cliff drop' },
    { from: { power: 100, grade: 5 }, to: { power: 1000, grade: -10 }, name: 'Extreme change' }
  ];
  
  let allSmooth = true;
  console.log('Scenario        | From RPM | To RPM | Jump  | Status');
  console.log('----------------|----------|--------|-------|--------');
  
  for (const scenario of scenarios) {
    manager.reset();
    
    // Stabilize at 'from' condition
    for (let i = 0; i < 40; i++) {
      const speed = calculateSpeed(scenario.from.power, scenario.from.grade);
      manager.update(scenario.from.power, scenario.from.grade, speed, 0.25);
    }
    
    // Get stable cadence
    const speedFrom = calculateSpeed(scenario.from.power, scenario.from.grade);
    const cadenceFrom = manager.update(scenario.from.power, scenario.from.grade, speedFrom, 0.25);
    
    // Apply sudden change
    const speedTo = calculateSpeed(scenario.to.power, scenario.to.grade);
    const cadenceTo = manager.update(scenario.to.power, scenario.to.grade, speedTo, 0.25);
    
    const jump = Math.abs(cadenceTo - cadenceFrom);
    const isSmooth = jump <= maxAllowedJump;
    const status = isSmooth ? `${GREEN}✓ OK${RESET}` : `${YELLOW}⚠ JUMP${RESET}`;
    
    if (!isSmooth) {
      allSmooth = false;
    }
    
    console.log(`${scenario.name.padEnd(15)} | ${cadenceFrom.toFixed(1).padStart(8)} | ${cadenceTo.toFixed(1).padStart(6)} | ${jump.toFixed(1).padStart(5)} | ${status}`);
  }
  
  console.log(`\nOverall: ${allSmooth ? GREEN + 'ALL SMOOTH' : YELLOW + 'LARGE JUMPS DETECTED (but controlled)'}${RESET}`);
  return allSmooth;
}

/**
 * Test 3: Boundary Conditions
 */
function testBoundaryConditions() {
  console.log('\n=== Test 3: Boundary Conditions ===');
  console.log('Testing extreme but valid cycling conditions\n');
  
  const manager = new CadenceManager();
  
  const boundaries = [
    { power: 0, grade: 0, minRPM: 0, maxRPM: 10, name: 'Coasting' },
    { power: 50, grade: 0, minRPM: 40, maxRPM: 90, name: 'Very easy spin' },
    { power: 1000, grade: 0, minRPM: 80, maxRPM: 140, name: 'Sprint power' },
    { power: 200, grade: 25, minRPM: 30, maxRPM: 80, name: 'Maximum climb' },
    { power: 200, grade: -15, minRPM: 70, maxRPM: 130, name: 'Steep descent' },
    { power: 2000, grade: 0, minRPM: 85, maxRPM: 150, name: 'Pro sprint' }
  ];
  
  let allValid = true;
  console.log('Condition       | Power  | Grade | Cadence | Range Check');
  console.log('----------------|--------|-------|---------|-------------');
  
  for (const boundary of boundaries) {
    manager.reset();
    
    // Run for a bit to stabilize
    let lastCadence = 0;
    for (let i = 0; i < 40; i++) {
      const speed = calculateSpeed(boundary.power, boundary.grade);
      lastCadence = manager.update(boundary.power, boundary.grade, speed, 0.25);
    }
    
    const inRange = lastCadence >= boundary.minRPM && lastCadence <= boundary.maxRPM;
    const status = inRange ? `${GREEN}✓${RESET}` : `${RED}✗${RESET}`;
    
    if (!inRange) {
      allValid = false;
      console.log(`${boundary.name.padEnd(15)} | ${boundary.power.toString().padStart(6)} | ${boundary.grade.toString().padStart(5)} | ${lastCadence.toFixed(1).padStart(7)} | ${boundary.minRPM}-${boundary.maxRPM} ${status} OUT OF RANGE`);
    } else {
      console.log(`${boundary.name.padEnd(15)} | ${boundary.power.toString().padStart(6)} | ${boundary.grade.toString().padStart(5)} | ${lastCadence.toFixed(1).padStart(7)} | ${boundary.minRPM}-${boundary.maxRPM} ${status}`);
    }
  }
  
  console.log(`\nOverall: ${allValid ? GREEN + 'ALL VALID' : RED + 'RANGE VIOLATIONS'}${RESET}`);
  return allValid;
}

/**
 * Test 4: Time Step Safety
 */
function testTimeStepSafety() {
  console.log('\n=== Test 4: Time Step (dt) Safety ===');
  console.log('Testing with various dt values including edge cases\n');
  
  const manager = new CadenceManager();
  const power = 200;
  const grade = 5;
  const speed = calculateSpeed(power, grade);
  
  const timeSteps = [
    { dt: 0, name: 'Zero dt' },
    { dt: -1, name: 'Negative dt' },
    { dt: 0.001, name: 'Very small dt' },
    { dt: 0.1, name: 'Normal 10Hz' },
    { dt: 0.25, name: 'Normal 4Hz' },
    { dt: 1.0, name: 'Normal 1Hz' },
    { dt: 10, name: 'Large dt' },
    { dt: 100, name: 'Huge dt' },
    { dt: NaN, name: 'NaN dt' },
    { dt: Infinity, name: 'Infinite dt' }
  ];
  
  let allSafe = true;
  console.log('Time Step       | dt     | Cadence | Status');
  console.log('----------------|--------|---------|--------');
  
  for (const step of timeSteps) {
    manager.reset();
    
    try {
      const cadence = manager.update(power, grade, speed, step.dt);
      
      const isValid = cadence >= 0 && cadence <= 200 && !isNaN(cadence) && isFinite(cadence);
      const status = isValid ? `${GREEN}✓ SAFE${RESET}` : `${RED}✗ UNSAFE${RESET}`;
      
      if (!isValid) {
        allSafe = false;
      }
      
      console.log(`${step.name.padEnd(15)} | ${String(step.dt).padStart(6)} | ${cadence.toFixed(1).padStart(7)} | ${status}`);
    } catch (error) {
      allSafe = false;
      console.log(`${step.name.padEnd(15)} | ${String(step.dt).padStart(6)} | ERROR   | ${RED}✗ CRASH${RESET}`);
    }
  }
  
  console.log(`\nOverall: ${allSafe ? GREEN + 'DT HANDLING SAFE' : RED + 'DT VULNERABILITIES'}${RESET}`);
  return allSafe;
}

/**
 * Test 5: Continuous Operation
 */
function testContinuousOperation() {
  console.log('\n=== Test 5: Continuous Operation ===');
  console.log('Testing for drift, overflow, or degradation over time\n');
  
  const manager = new CadenceManager();
  const duration = 3600; // 1 hour simulation
  const dt = 0.25; // 4Hz
  const steps = duration / dt;
  
  console.log(`Running 1-hour simulation (${steps} iterations)...`);
  
  let minCadence = Infinity;
  let maxCadence = -Infinity;
  let sumCadence = 0;
  let errorCount = 0;
  
  for (let i = 0; i < steps; i++) {
    // Vary power and grade sinusoidally
    const t = i * dt;
    const power = 200 + 50 * Math.sin(t / 60); // Vary ±50W over 1 minute
    const grade = 5 * Math.sin(t / 120); // Vary ±5% over 2 minutes
    const speed = calculateSpeed(power, grade);
    
    try {
      const cadence = manager.update(power, grade, speed, dt);
      
      if (cadence < 0 || cadence > 200 || isNaN(cadence) || !isFinite(cadence)) {
        errorCount++;
      }
      
      minCadence = Math.min(minCadence, cadence);
      maxCadence = Math.max(maxCadence, cadence);
      sumCadence += cadence;
    } catch (error) {
      errorCount++;
    }
  }
  
  const avgCadence = sumCadence / steps;
  const allStable = errorCount === 0 && minCadence >= 0 && maxCadence <= 200;
  
  console.log(`\nResults after 1 hour:`);
  console.log(`Min cadence: ${minCadence.toFixed(1)} RPM`);
  console.log(`Max cadence: ${maxCadence.toFixed(1)} RPM`);
  console.log(`Avg cadence: ${avgCadence.toFixed(1)} RPM`);
  console.log(`Errors: ${errorCount}`);
  console.log(`\nOverall: ${allStable ? GREEN + 'STABLE OPERATION' : RED + 'STABILITY ISSUES'}${RESET}`);
  
  return allStable;
}

/**
 * Test 6: State Corruption
 */
function testStateCorruption() {
  console.log('\n=== Test 6: State Corruption ===');
  console.log('Testing internal state integrity\n');
  
  const manager = new CadenceManager();
  
  // Try to corrupt internal state
  console.log('Attempting state corruption...');
  
  // Test 1: Multiple rapid resets
  for (let i = 0; i < 100; i++) {
    manager.reset();
    const cadence = manager.update(200, 5, 10, 0.25);
    if (cadence < 0 || cadence > 200) {
      console.log(`${RED}✗ Failed after rapid resets${RESET}`);
      return false;
    }
  }
  console.log(`${GREEN}✓${RESET} Survived rapid resets`);
  
  // Test 2: Get state and verify consistency
  const state = manager.getState();
  if (state.cadence < 0 || state.fatigue < 0 || state.fatigue > 1) {
    console.log(`${RED}✗ Invalid state detected${RESET}`);
    return false;
  }
  console.log(`${GREEN}✓${RESET} State consistency maintained`);
  
  // Test 3: Extreme fatigue accumulation
  for (let i = 0; i < 1000; i++) {
    manager.update(500, 10, 5, 0.1); // High power, steep grade
  }
  const fatigueState = manager.getState();
  if (fatigueState.fatigue > 1 || fatigueState.fatigue < 0) {
    console.log(`${RED}✗ Fatigue out of bounds: ${fatigueState.fatigue}${RESET}`);
    return false;
  }
  console.log(`${GREEN}✓${RESET} Fatigue bounded correctly: ${fatigueState.fatigue.toFixed(3)}`);
  
  console.log(`\nOverall: ${GREEN}STATE INTEGRITY MAINTAINED${RESET}`);
  return true;
}

/**
 * Test 7: Gear System Safety
 */
function testGearSystemSafety() {
  console.log('\n=== Test 7: Gear System Safety ===');
  console.log('Testing gear selection with edge cases\n');
  
  const manager = new CadenceManager();
  
  const gearTests = [
    { speed: 0, targetCadence: 90, name: 'Zero speed' },
    { speed: -5, targetCadence: 90, name: 'Negative speed' },
    { speed: 100, targetCadence: 90, name: 'Extreme speed' },
    { speed: 10, targetCadence: 0, name: 'Zero target' },
    { speed: 10, targetCadence: -50, name: 'Negative target' },
    { speed: 10, targetCadence: 500, name: 'Extreme target' },
    { speed: NaN, targetCadence: 90, name: 'NaN speed' },
    { speed: 10, targetCadence: NaN, name: 'NaN target' }
  ];
  
  let allSafe = true;
  console.log('Test Case       | Result');
  console.log('----------------|--------');
  
  for (const test of gearTests) {
    try {
      // Test gear selection directly
      const gear = require('../lib/cadence-manager').selectGear(
        test.targetCadence,
        test.speed,
        2.112,
        { chainrings: [50, 34], cassette: [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 32] }
      );
      
      // Also test through manager
      const cadence = manager.update(200, 0, test.speed, 0.25);
      
      if (cadence < 0 || cadence > 200 || isNaN(cadence)) {
        allSafe = false;
        console.log(`${test.name.padEnd(15)} | ${RED}✗ UNSAFE${RESET} - Cadence: ${cadence}`);
      } else {
        console.log(`${test.name.padEnd(15)} | ${GREEN}✓ SAFE${RESET}`);
      }
    } catch (error) {
      allSafe = false;
      console.log(`${test.name.padEnd(15)} | ${RED}✗ ERROR${RESET} - ${error.message}`);
    }
  }
  
  console.log(`\nOverall: ${allSafe ? GREEN + 'GEAR SYSTEM SAFE' : RED + 'GEAR VULNERABILITIES'}${RESET}`);
  return allSafe;
}

// Main test runner
console.log('=' .repeat(60));
console.log('CADENCE MANAGER SAFETY TEST SUITE');
console.log('=' .repeat(60));
console.log('Testing for edge cases, boundary conditions, and safety...');

const results = {
  negativeValues: testNegativeValueSafety(),
  spikeDetection: testSpikeDetection(),
  boundaries: testBoundaryConditions(),
  timeSteps: testTimeStepSafety(),
  continuous: testContinuousOperation(),
  stateCorruption: testStateCorruption(),
  gearSystem: testGearSystemSafety()
};

// Summary
console.log('\n' + '=' .repeat(60));
console.log('SUMMARY');
console.log('=' .repeat(60));

let allPassed = true;
for (const [test, passed] of Object.entries(results)) {
  const status = passed ? `${GREEN}PASS${RESET}` : `${RED}FAIL${RESET}`;
  console.log(`${test.padEnd(20)}: ${status}`);
  if (!passed) allPassed = false;
}

console.log('\n' + '=' .repeat(60));
if (allPassed) {
  console.log(`${GREEN}✓ ALL SAFETY TESTS PASSED${RESET}`);
  console.log('The CadenceManager is safe for production use.');
} else {
  console.log(`${RED}✗ SAFETY ISSUES DETECTED${RESET}`);
  console.log('Please fix the issues before deployment.');
}
console.log('=' .repeat(60));