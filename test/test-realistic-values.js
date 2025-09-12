/**
 * Unit tests to ensure cycling/running values stay within realistic ranges
 * Prevents unrealistic data that could break apps or look fake
 */

const assert = require('assert');

// Realistic ranges for cycling/running metrics
const REALISTIC_RANGES = {
  cycling: {
    power: {
      min: 0,
      max: 2500,  // 2500W is sprint power for elite cyclists
      typical: { min: 50, max: 400 },  // Typical recreational cyclist
      variation: 50,  // Max sudden change in watts
      zeroWhenResting: true
    },
    cadence: {
      min: 0,
      max: 200,  // 200 RPM is extreme even for track cyclists
      typical: { min: 70, max: 110 },  // Normal cycling cadence
      variation: 20,  // Max sudden change in RPM
      zeroWhenResting: true
    },
    speed: {
      min: 0,
      max: 100,  // 100 km/h is downhill sprint territory
      typical: { min: 15, max: 40 },  // Normal cycling speeds
      variation: 5,  // Max sudden change in km/h
      relationToPower: true  // Speed should correlate with power
    },
    grade: {
      min: -20,  // -20% is extremely steep descent
      max: 25,   // 25% is extreme climb
      typical: { min: -5, max: 10 },
      variation: 2  // Max sudden change in grade %
    },
    heartRate: {
      min: 30,   // Extreme bradycardia
      max: 220,  // Theoretical max (220 - age)
      typical: { min: 60, max: 180 },
      variation: 10,  // Max sudden change in bpm
      lagTime: true  // HR changes should lag behind power changes
    }
  },
  running: {
    speed: {
      min: 0,
      max: 45,  // World record sprint speed
      typical: { min: 8, max: 20 },  // Normal running speeds (km/h)
      variation: 2
    },
    cadence: {
      min: 0,
      max: 250,  // Elite sprinters max
      typical: { min: 160, max: 190 },  // Normal running cadence
      variation: 10
    }
  }
};

// Test functions for realistic value validation
class RealisticValueTester {
  constructor() {
    this.history = {
      power: [],
      cadence: [],
      speed: [],
      heartRate: [],
      grade: []
    };
    this.isResting = false;
  }

  /**
   * Test that a value is within absolute limits
   */
  testAbsoluteRange(value, metric, type = 'cycling') {
    const range = REALISTIC_RANGES[type][metric];
    assert(value >= range.min, `${metric} too low: ${value} < ${range.min}`);
    assert(value <= range.max, `${metric} too high: ${value} > ${range.max}`);
    return true;
  }

  /**
   * Test that variation between consecutive values is realistic
   */
  testVariation(currentValue, previousValue, metric, type = 'cycling') {
    if (previousValue === undefined) return true;
    
    const range = REALISTIC_RANGES[type][metric];
    const change = Math.abs(currentValue - previousValue);
    
    // Allow instant drop to zero when resting
    if (this.isResting && currentValue === 0) return true;
    
    // Allow instant resume from rest
    if (previousValue === 0 && !this.isResting) return true;
    
    assert(change <= range.variation, 
      `${metric} changed too quickly: ${change} > ${range.variation} (${previousValue} -> ${currentValue})`);
    return true;
  }

  /**
   * Test that resting state properly zeros values
   */
  testRestingState(power, cadence, isResting) {
    if (isResting) {
      assert(power === 0, `Power should be 0 when resting, got ${power}`);
      assert(cadence === 0, `Cadence should be 0 when resting, got ${cadence}`);
    }
    return true;
  }

  /**
   * Test power-cadence relationship is realistic
   */
  testPowerCadenceRelationship(power, cadence) {
    // Skip if resting
    if (this.isResting) return true;
    
    // Very high power with very low cadence is unrealistic
    if (power > 300 && cadence < 50) {
      console.warn(`Warning: High power (${power}W) with low cadence (${cadence}RPM) is unusual`);
    }
    
    // Very low power with very high cadence is unrealistic
    if (power < 50 && cadence > 120) {
      console.warn(`Warning: Low power (${power}W) with high cadence (${cadence}RPM) is unusual`);
    }
    
    return true;
  }

  /**
   * Test that heart rate responds appropriately to power
   */
  testHeartRateResponse(heartRate, power, previousHR, previousPower) {
    if (!heartRate || !previousHR) return true;
    
    const powerIncrease = power - (previousPower || power);
    const hrChange = heartRate - previousHR;
    
    // HR should generally increase with power (with lag)
    if (powerIncrease > 50 && hrChange < -5) {
      console.warn(`Warning: HR decreased while power increased significantly`);
    }
    
    // HR shouldn't change too rapidly
    if (Math.abs(hrChange) > 15) {
      console.warn(`Warning: HR changed very rapidly: ${hrChange} bpm`);
    }
    
    return true;
  }

  /**
   * Test grade effects on expected effort
   */
  testGradeEffects(grade, power, cadence) {
    // On steep climbs, very high cadence is unusual
    if (grade > 10 && cadence > 100) {
      console.warn(`Warning: High cadence (${cadence}RPM) on steep climb (${grade}%) is unusual`);
    }
    
    // On steep descents, high power is unusual (should be coasting)
    if (grade < -10 && power > 200) {
      console.warn(`Warning: High power (${power}W) on steep descent (${grade}%) is unusual`);
    }
    
    return true;
  }

  /**
   * Run all tests on current values
   */
  validateCyclingValues(values) {
    const { power, cadence, speed, heartRate, grade, isResting } = values;
    
    // Update resting state
    this.isResting = isResting;
    
    // Test absolute ranges
    this.testAbsoluteRange(power, 'power');
    this.testAbsoluteRange(cadence, 'cadence');
    this.testAbsoluteRange(speed, 'speed');
    if (grade !== undefined) this.testAbsoluteRange(grade, 'grade');
    if (heartRate) this.testAbsoluteRange(heartRate, 'heartRate');
    
    // Test variations from previous values
    const lastPower = this.history.power[this.history.power.length - 1];
    const lastCadence = this.history.cadence[this.history.cadence.length - 1];
    const lastSpeed = this.history.speed[this.history.speed.length - 1];
    const lastHR = this.history.heartRate[this.history.heartRate.length - 1];
    
    this.testVariation(power, lastPower, 'power');
    this.testVariation(cadence, lastCadence, 'cadence');
    this.testVariation(speed, lastSpeed, 'speed');
    if (heartRate && lastHR) this.testVariation(heartRate, lastHR, 'heartRate');
    
    // Test resting state
    this.testRestingState(power, cadence, isResting);
    
    // Test relationships
    this.testPowerCadenceRelationship(power, cadence);
    if (heartRate && lastHR) {
      this.testHeartRateResponse(heartRate, power, lastHR, lastPower);
    }
    if (grade !== undefined) {
      this.testGradeEffects(grade, power, cadence);
    }
    
    // Update history
    this.history.power.push(power);
    this.history.cadence.push(cadence);
    this.history.speed.push(speed);
    if (heartRate) this.history.heartRate.push(heartRate);
    
    // Keep history limited to last 100 values
    Object.keys(this.history).forEach(key => {
      if (this.history[key].length > 100) {
        this.history[key].shift();
      }
    });
    
    return true;
  }

  /**
   * Run specific test scenarios
   */
  runTestScenarios() {
    console.log('Running realistic value test scenarios...\n');
    
    // Test 1: Normal cycling
    console.log('Test 1: Normal cycling values');
    assert.doesNotThrow(() => {
      this.validateCyclingValues({
        power: 150,
        cadence: 85,
        speed: 25,
        heartRate: 135,
        grade: 0,
        isResting: false
      });
    }, 'Normal cycling values should pass');
    console.log('✓ Passed\n');
    
    // Test 2: Sprinting
    console.log('Test 2: Sprint values');
    assert.doesNotThrow(() => {
      this.validateCyclingValues({
        power: 800,
        cadence: 110,
        speed: 45,
        heartRate: 185,
        grade: 0,
        isResting: false
      });
    }, 'Sprint values should pass');
    console.log('✓ Passed\n');
    
    // Test 3: Climbing
    console.log('Test 3: Climbing values');
    assert.doesNotThrow(() => {
      this.validateCyclingValues({
        power: 250,
        cadence: 70,
        speed: 12,
        heartRate: 165,
        grade: 8,
        isResting: false
      });
    }, 'Climbing values should pass');
    console.log('✓ Passed\n');
    
    // Test 4: Resting
    console.log('Test 4: Resting values');
    assert.doesNotThrow(() => {
      this.validateCyclingValues({
        power: 0,
        cadence: 0,
        speed: 0,
        heartRate: 95,
        grade: 0,
        isResting: true
      });
    }, 'Resting values should pass');
    console.log('✓ Passed\n');
    
    // Test 5: Invalid - power too high
    console.log('Test 5: Invalid power (too high)');
    assert.throws(() => {
      this.validateCyclingValues({
        power: 3000,  // Too high!
        cadence: 90,
        speed: 30,
        heartRate: 150,
        grade: 0,
        isResting: false
      });
    }, 'Should reject power > 2500W');
    console.log('✓ Correctly rejected\n');
    
    // Test 6: Invalid - cadence too high
    console.log('Test 6: Invalid cadence (too high)');
    assert.throws(() => {
      this.validateCyclingValues({
        power: 150,
        cadence: 250,  // Too high!
        speed: 25,
        heartRate: 140,
        grade: 0,
        isResting: false
      });
    }, 'Should reject cadence > 200 RPM');
    console.log('✓ Correctly rejected\n');
    
    // Test 7: Invalid - not zero when resting
    console.log('Test 7: Invalid resting state');
    assert.throws(() => {
      this.validateCyclingValues({
        power: 100,  // Should be 0!
        cadence: 0,
        speed: 0,
        heartRate: 95,
        grade: 0,
        isResting: true
      });
    }, 'Should reject non-zero power when resting');
    console.log('✓ Correctly rejected\n');
    
    console.log('All test scenarios passed! ✅');
  }
}

// Export for use in simulator
module.exports = RealisticValueTester;

// Run tests if executed directly
if (require.main === module) {
  const tester = new RealisticValueTester();
  tester.runTestScenarios();
}