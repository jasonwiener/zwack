/**
 * Value validator to ensure cycling/running metrics stay within realistic bounds
 * This is used at runtime to prevent impossible values
 */

class ValueValidator {
  constructor() {
    // Define hard limits that should never be exceeded
    this.limits = {
      power: { min: 0, max: 2500 },      // Watts
      cadence: { min: 0, max: 130 },     // RPM
      speed: { min: 0, max: 100 },       // km/h
      heartRate: { min: 30, max: 220 },  // BPM
      grade: { min: -20, max: 25 },      // Percentage
      runningSpeed: { min: 0, max: 45 }, // km/h
      runningCadence: { min: 0, max: 250 } // steps/min
    };
  }

  /**
   * Clamp a value to realistic bounds
   */
  clamp(value, metric) {
    if (!this.limits[metric]) return value;
    
    const { min, max } = this.limits[metric];
    if (value < min) return min;
    if (value > max) return max;
    return value;
  }

  /**
   * Validate and fix cycling values
   */
  validateCycling(power, cadence, speed, isResting) {
    // When resting, force zeros
    if (isResting) {
      return {
        power: 0,
        cadence: 0,
        speed: 0
      };
    }

    // Clamp to realistic ranges
    return {
      power: this.clamp(power, 'power'),
      cadence: this.clamp(cadence, 'cadence'),
      speed: this.clamp(speed, 'speed')
    };
  }

  /**
   * Validate and fix running values
   */
  validateRunning(speed, cadence) {
    return {
      speed: this.clamp(speed, 'runningSpeed'),
      cadence: this.clamp(cadence, 'runningCadence')
    };
  }

  /**
   * Validate heart rate
   */
  validateHeartRate(hr) {
    return this.clamp(hr, 'heartRate');
  }

  /**
   * Validate grade
   */
  validateGrade(grade) {
    return this.clamp(grade, 'grade');
  }
}

module.exports = ValueValidator;