/**
 * Test suite for VarianceManager
 * 
 * Verifies that the variance manager produces correct statistical properties:
 * - CV scales appropriately with randomness setting
 * - Steady-state variance matches theoretical predictions
 * - Power variations stay within safe bounds
 * - Frequency content matches specifications
 */

const VarianceManager = require('../lib/variance-manager');

/**
 * Calculate coefficient of variation from samples
 * @param {number[]} samples - Array of power variation fractions
 * @returns {number} CV as a decimal (0.05 = 5%)
 */
function calculateCV(samples) {
  const n = samples.length;
  if (n === 0) return 0;
  
  // Calculate mean
  const mean = samples.reduce((sum, x) => sum + x, 0) / n;
  
  // Calculate standard deviation
  const variance = samples.reduce((sum, x) => sum + Math.pow(x - mean, 2), 0) / (n - 1);
  const stdDev = Math.sqrt(variance);
  
  // CV = std / |mean|, but for variations around 0, we use std directly
  // since we're measuring fractional variations
  return stdDev;
}

/**
 * Run simulation and collect samples
 * @param {number} randomness - Randomness setting (0-100)
 * @param {number} power - Target power in watts
 * @param {number} duration - Simulation duration in seconds
 * @param {number} dt - Time step in seconds
 * @returns {number[]} Array of variation fractions
 */
function runSimulation(randomness, power, duration, dt) {
  const vm = new VarianceManager();
  const samples = [];
  
  // Run for specified duration
  const steps = Math.floor(duration / dt);
  for (let i = 0; i < steps; i++) {
    const variation = vm.update(randomness, power, dt);
    samples.push(variation);
  }
  
  return samples;
}

/**
 * Test that CV scales linearly with randomness
 */
function testCVScaling() {
  console.log('\n=== Testing CV Scaling with Randomness ===');
  
  const power = 200;
  const duration = 60; // 60 seconds
  const dt = 0.25; // 4Hz update rate
  
  const testCases = [
    { randomness: 0, expectedCV: 0.000, tolerance: 0.001 },
    { randomness: 25, expectedCV: 0.025, tolerance: 0.005 },
    { randomness: 50, expectedCV: 0.050, tolerance: 0.010 },
    { randomness: 75, expectedCV: 0.075, tolerance: 0.015 },
    { randomness: 100, expectedCV: 0.100, tolerance: 0.020 }
  ];
  
  for (const test of testCases) {
    const samples = runSimulation(test.randomness, power, duration, dt);
    const cv = calculateCV(samples);
    const passed = Math.abs(cv - test.expectedCV) <= test.tolerance;
    
    console.log(`Randomness: ${test.randomness.toString().padStart(3)} | ` +
                `Expected CV: ${(test.expectedCV * 100).toFixed(1)}% | ` +
                `Actual CV: ${(cv * 100).toFixed(1)}% | ` +
                `${passed ? '✓ PASS' : '✗ FAIL'}`);
  }
}

/**
 * Test that variations stay within safe bounds
 */
function testSafetyBounds() {
  console.log('\n=== Testing Safety Bounds ===');
  
  const testCases = [
    { power: 100, randomness: 100, maxAllowed: 0.25 },
    { power: 200, randomness: 100, maxAllowed: 0.20 },
    { power: 400, randomness: 100, maxAllowed: 0.20 },
    { power: 50, randomness: 100, maxAllowed: 0.60 }
  ];
  
  for (const test of testCases) {
    const samples = runSimulation(test.randomness, test.power, 30, 0.25);
    const maxVariation = Math.max(...samples.map(Math.abs));
    const passed = maxVariation <= test.maxAllowed;
    
    console.log(`Power: ${test.power.toString().padStart(3)}W | ` +
                `Max variation: ${(maxVariation * 100).toFixed(1)}% | ` +
                `Limit: ${(test.maxAllowed * 100).toFixed(1)}% | ` +
                `${passed ? '✓ PASS' : '✗ FAIL'}`);
  }
}

/**
 * Test event frequency
 */
function testEventFrequency() {
  console.log('\n=== Testing Event Frequency ===');
  
  const vm = new VarianceManager();
  const duration = 300; // 5 minutes
  const dt = 0.25;
  
  const testCases = [
    { randomness: 0, expectedEventsPerMin: 0.2 },
    { randomness: 50, expectedEventsPerMin: 1.1 },
    { randomness: 100, expectedEventsPerMin: 2.0 }
  ];
  
  for (const test of testCases) {
    vm.reset();
    let eventCount = 0;
    let wasActive = false;
    
    const steps = Math.floor(duration / dt);
    for (let i = 0; i < steps; i++) {
      vm.update(test.randomness, 200, dt);
      const state = vm.getState();
      
      // Count new events
      if (state.eventActive && !wasActive) {
        eventCount++;
      }
      wasActive = state.eventActive;
    }
    
    const eventsPerMin = eventCount / (duration / 60);
    const error = Math.abs(eventsPerMin - test.expectedEventsPerMin);
    const passed = error < 0.5; // Allow ±0.5 events/min variance
    
    console.log(`Randomness: ${test.randomness.toString().padStart(3)} | ` +
                `Expected: ${test.expectedEventsPerMin.toFixed(1)} events/min | ` +
                `Actual: ${eventsPerMin.toFixed(1)} events/min | ` +
                `${passed ? '✓ PASS' : '✗ FAIL'}`);
  }
}

/**
 * Test that variance components sum correctly
 */
function testVarianceDecomposition() {
  console.log('\n=== Testing Variance Decomposition ===');
  
  const vm = new VarianceManager();
  const randomness = 50;
  const power = 200;
  const duration = 120;
  const dt = 0.25;
  
  // Collect component samples
  const microSamples = [];
  const macroSamples = [];
  const eventSamples = [];
  const totalSamples = [];
  
  vm.reset();
  const steps = Math.floor(duration / dt);
  for (let i = 0; i < steps; i++) {
    const total = vm.update(randomness, power, dt);
    const state = vm.getState();
    
    microSamples.push(state.micro);
    macroSamples.push(state.macro);
    eventSamples.push(state.event);
    totalSamples.push(total);
  }
  
  // Calculate variances
  const varMicro = calculateCV(microSamples) ** 2;
  const varMacro = calculateCV(macroSamples) ** 2;
  const varEvent = calculateCV(eventSamples) ** 2;
  const varTotal = calculateCV(totalSamples) ** 2;
  
  // Check if component variances approximately sum to total
  const varSum = varMicro + varMacro + varEvent;
  const error = Math.abs(varSum - varTotal) / varTotal;
  const passed = error < 0.2; // Allow 20% error due to sampling
  
  console.log(`Micro variance:  ${(Math.sqrt(varMicro) * 100).toFixed(2)}% CV`);
  console.log(`Macro variance:  ${(Math.sqrt(varMacro) * 100).toFixed(2)}% CV`);
  console.log(`Event variance:  ${(Math.sqrt(varEvent) * 100).toFixed(2)}% CV`);
  console.log(`Total variance:  ${(Math.sqrt(varTotal) * 100).toFixed(2)}% CV`);
  console.log(`Sum check: ${passed ? '✓ PASS' : '✗ FAIL'} (${(error * 100).toFixed(1)}% error)`);
}

/**
 * Test update rate independence
 */
function testUpdateRateIndependence() {
  console.log('\n=== Testing Update Rate Independence ===');
  
  const randomness = 50;
  const power = 200;
  const duration = 60;
  
  const rates = [
    { hz: 1, dt: 1.0 },
    { hz: 4, dt: 0.25 },
    { hz: 10, dt: 0.1 }
  ];
  
  const cvs = [];
  for (const rate of rates) {
    const samples = runSimulation(randomness, power, duration, rate.dt);
    const cv = calculateCV(samples);
    cvs.push(cv);
    
    console.log(`Update rate: ${rate.hz.toString().padStart(2)}Hz | ` +
                `CV: ${(cv * 100).toFixed(2)}%`);
  }
  
  // Check that all CVs are similar (within 20% of each other)
  const maxCV = Math.max(...cvs);
  const minCV = Math.min(...cvs);
  const variation = (maxCV - minCV) / maxCV;
  const passed = variation < 0.2;
  
  console.log(`CV variation across rates: ${(variation * 100).toFixed(1)}% | ` +
              `${passed ? '✓ PASS' : '✗ FAIL'}`);
}

// Run all tests
console.log('VarianceManager Test Suite');
console.log('==========================');

testCVScaling();
testSafetyBounds();
testEventFrequency();
testVarianceDecomposition();
testUpdateRateIndependence();

console.log('\n==========================');
console.log('Test suite complete');