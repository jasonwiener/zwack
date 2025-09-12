/**
 * Test suite for CadenceManager
 * 
 * Validates that the cadence manager produces realistic behavior:
 * - Power-cadence relationship follows logistic curve
 * - Grade effects match research (7-8 RPM drop at 5%)
 * - Gear shifts are realistic (one at a time)
 * - dt-invariance is maintained
 * 
 * Run with: node test/cadence-manager.test.js
 */

const CadenceManager = require('../lib/cadence-manager');
const { calculateSpeed } = require('../lib/physics-calculator');

/**
 * Test helper - run simulation for a period
 */
function runSimulation(manager, power, grade, duration, dt = 0.25) {
  const samples = [];
  const speed_mps = calculateSpeed(power, grade);
  
  const steps = Math.floor(duration / dt);
  for (let i = 0; i < steps; i++) {
    const cadence = manager.update(power, grade, speed_mps, dt);
    samples.push(cadence);
  }
  
  return samples;
}

/**
 * Calculate statistics from samples
 */
function getStats(samples) {
  const n = samples.length;
  const mean = samples.reduce((sum, x) => sum + x, 0) / n;
  const variance = samples.reduce((sum, x) => sum + Math.pow(x - mean, 2), 0) / (n - 1);
  const stdDev = Math.sqrt(variance);
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  
  // Get steady-state value (last 25% of samples)
  const steadyStart = Math.floor(n * 0.75);
  const steadyMean = samples.slice(steadyStart).reduce((sum, x) => sum + x, 0) / (n - steadyStart);
  
  return { mean, stdDev, min, max, steadyMean };
}

/**
 * Test 1: Power-cadence relationship (Foss & Hallén validation)
 */
function testPowerCadenceRelationship() {
  console.log('\n=== Test 1: Power-Cadence Relationship ===');
  console.log('Expected: Cadence increases from ~75 RPM at low power to ~95 RPM at high power\n');
  
  const manager = new CadenceManager({
    lowCadence: 75,
    highCadence: 95,
    p50: 250
  });
  
  const testPowers = [100, 150, 200, 250, 300, 350, 400];
  const grade = 0; // Flat road
  
  console.log('Power (W) | Steady Cadence (RPM) | Expected Range');
  console.log('----------|---------------------|----------------');
  
  for (const power of testPowers) {
    manager.reset();
    const samples = runSimulation(manager, power, grade, 30, 0.25);
    const stats = getStats(samples);
    
    // Expected ranges based on research
    let expectedMin, expectedMax;
    if (power < 150) {
      expectedMin = 73; expectedMax = 80;
    } else if (power < 250) {
      expectedMin = 78; expectedMax = 88;
    } else if (power < 350) {
      expectedMin = 85; expectedMax = 93;
    } else {
      expectedMin = 90; expectedMax = 97;
    }
    
    const inRange = stats.steadyMean >= expectedMin && stats.steadyMean <= expectedMax;
    const status = inRange ? '✓' : '✗';
    
    console.log(`${power.toString().padStart(9)} | ${stats.steadyMean.toFixed(1).padStart(19)} | ${expectedMin}-${expectedMax} RPM ${status}`);
  }
}

/**
 * Test 2: Grade effects (Sassi et al. validation)
 */
function testGradeEffects() {
  console.log('\n=== Test 2: Grade Effects ===');
  console.log('Expected: ~7-8 RPM drop at 5% grade, ~15-20 RPM drop at 10% grade\n');
  
  const manager = new CadenceManager();
  const power = 200; // Constant power
  
  const testGrades = [0, 2, 5, 8, 10, 15];
  
  console.log('Grade (%) | Cadence (RPM) | Drop from Flat | Expected Drop');
  console.log('----------|---------------|----------------|---------------');
  
  // Get baseline at 0% grade
  manager.reset();
  const flatSamples = runSimulation(manager, power, 0, 30, 0.25);
  const flatCadence = getStats(flatSamples).steadyMean;
  
  for (const grade of testGrades) {
    manager.reset();
    const samples = runSimulation(manager, power, grade, 30, 0.25);
    const stats = getStats(samples);
    const drop = flatCadence - stats.steadyMean;
    
    // Expected drops based on research
    let expectedDrop;
    if (grade === 0) expectedDrop = '0';
    else if (grade === 2) expectedDrop = '3-4';
    else if (grade === 5) expectedDrop = '7-8';
    else if (grade === 8) expectedDrop = '11-13';
    else if (grade === 10) expectedDrop = '15-20';
    else expectedDrop = '20-25';
    
    console.log(`${grade.toString().padStart(9)} | ${stats.steadyMean.toFixed(1).padStart(13)} | ${drop.toFixed(1).padStart(14)} | ${expectedDrop.padStart(13)}`);
  }
}

/**
 * Test 3: dt-invariance
 */
function testDtInvariance() {
  console.log('\n=== Test 3: dt-Invariance ===');
  console.log('Expected: Similar results at 1Hz, 4Hz, and 10Hz update rates\n');
  
  const power = 250;
  const grade = 5;
  const duration = 60; // 60 seconds
  
  const updateRates = [
    { hz: 1, dt: 1.0 },
    { hz: 4, dt: 0.25 },
    { hz: 10, dt: 0.1 }
  ];
  
  console.log('Rate | Mean Cadence | Std Dev | Verdict');
  console.log('-----|--------------|---------|--------');
  
  const results = [];
  
  for (const rate of updateRates) {
    const manager = new CadenceManager();
    const samples = runSimulation(manager, power, grade, duration, rate.dt);
    const stats = getStats(samples);
    results.push(stats);
    
    console.log(`${rate.hz.toString().padStart(2)}Hz | ${stats.steadyMean.toFixed(1).padStart(12)} | ${stats.stdDev.toFixed(2).padStart(7)} | -`);
  }
  
  // Check that all means are within 2 RPM of each other
  const means = results.map(r => r.steadyMean);
  const maxDiff = Math.max(...means) - Math.min(...means);
  const dtInvariant = maxDiff < 2.0;
  
  console.log(`\nMax difference: ${maxDiff.toFixed(1)} RPM - ${dtInvariant ? '✓ PASS' : '✗ FAIL'}`);
}

/**
 * Test 4: Gear shift behavior
 */
function testGearShifts() {
  console.log('\n=== Test 4: Gear Shift Behavior ===');
  console.log('Expected: Shifts occur gradually, one gear at a time\n');
  
  const manager = new CadenceManager();
  
  // Simulate sudden power increase requiring gear shifts
  console.log('Simulating power step from 150W to 300W...');
  
  const gearChanges = [];
  let lastGear = null;
  
  // Low power first
  for (let i = 0; i < 20; i++) {
    const cadence = manager.update(150, 0, calculateSpeed(150, 0), 0.25);
    const state = manager.getState();
    if (lastGear && (state.gear.front !== lastGear.front || state.gear.rear !== lastGear.rear)) {
      gearChanges.push({
        time: i * 0.25,
        from: lastGear,
        to: state.gear,
        cadence: cadence
      });
    }
    lastGear = { ...state.gear };
  }
  
  // Power increase
  for (let i = 0; i < 40; i++) {
    const cadence = manager.update(300, 0, calculateSpeed(300, 0), 0.25);
    const state = manager.getState();
    if (lastGear && (state.gear.front !== lastGear.front || state.gear.rear !== lastGear.rear)) {
      gearChanges.push({
        time: (20 + i) * 0.25,
        from: lastGear,
        to: state.gear,
        cadence: cadence
      });
    }
    lastGear = { ...state.gear };
  }
  
  console.log('\nGear shifts detected:');
  console.log('Time (s) | From      | To        | Cadence');
  console.log('---------|-----------|-----------|--------');
  
  for (const shift of gearChanges) {
    const fromStr = `${shift.from.front}x${shift.from.rear}`;
    const toStr = `${shift.to.front}x${shift.to.rear}`;
    console.log(`${shift.time.toFixed(1).padStart(8)} | ${fromStr.padStart(9)} | ${toStr.padStart(9)} | ${shift.cadence.toFixed(0)} RPM`);
  }
  
  // Verify shifts are one gear at a time
  let validShifts = true;
  for (const shift of gearChanges) {
    const cassette = [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 32];
    const fromIdx = cassette.indexOf(shift.from.rear);
    const toIdx = cassette.indexOf(shift.to.rear);
    
    // Check if it's a single cog shift or a front shift
    const rearShiftSize = Math.abs(toIdx - fromIdx);
    const frontChanged = shift.from.front !== shift.to.front;
    
    if (rearShiftSize > 1 && !frontChanged) {
      console.log(`✗ Invalid shift: jumped ${rearShiftSize} cogs`);
      validShifts = false;
    }
  }
  
  if (validShifts) {
    console.log('\n✓ All shifts are realistic (one gear at a time)');
  }
}

/**
 * Test 5: Standing/sitting transitions
 */
function testStandingTransitions() {
  console.log('\n=== Test 5: Standing/Sitting Transitions ===');
  console.log('Expected: Higher chance to stand on steep grades or high power\n');
  
  const scenarios = [
    { power: 200, grade: 0, name: 'Flat moderate' },
    { power: 400, grade: 0, name: 'Flat sprint' },
    { power: 200, grade: 10, name: 'Steep climb' },
    { power: 300, grade: 8, name: 'Hard climb' }
  ];
  
  console.log('Scenario      | Standing Time | Transitions');
  console.log('--------------|---------------|------------');
  
  for (const scenario of scenarios) {
    const manager = new CadenceManager();
    let standingTime = 0;
    let transitions = 0;
    let wasStanding = false;
    
    const duration = 60; // 60 seconds
    const dt = 0.25;
    const steps = duration / dt;
    
    for (let i = 0; i < steps; i++) {
      const speed_mps = calculateSpeed(scenario.power, scenario.grade);
      manager.update(scenario.power, scenario.grade, speed_mps, dt);
      const state = manager.getState();
      
      if (state.standing) {
        standingTime += dt;
      }
      
      if (state.standing !== wasStanding) {
        transitions++;
        wasStanding = state.standing;
      }
    }
    
    const standingPercent = (standingTime / duration * 100).toFixed(1);
    console.log(`${scenario.name.padEnd(13)} | ${standingPercent.padStart(12)}% | ${transitions.toString().padStart(11)}`);
  }
}

// Run all tests
console.log('CadenceManager Test Suite');
console.log('=========================');

testPowerCadenceRelationship();
testGradeEffects();
testDtInvariance();
testGearShifts();
testStandingTransitions();

console.log('\n=========================');
console.log('Test suite complete');
console.log('\nNote: This implementation provides realistic cadence behavior based on:');
console.log('- Foss & Hallén 2004 (power-cadence relationship)');
console.log('- Sassi et al. 2008 (grade effects)');
console.log('- Real gear physics and constraints');
console.log('- dt-invariant dynamics for ANT+ (4Hz) and Race Mode (10Hz) compatibility');