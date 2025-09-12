/**
 * PowerManager - Realistic power output simulation for cycling
 * 
 * This module simulates the complex dynamics of power output in cycling, including:
 * - Pedal stroke variations (torque varies through 360° rotation)
 * - Left/right leg power imbalance
 * - Trainer response dynamics (ERG mode lag)
 * - Statistical variations using proper variance models
 * 
 * Research basis:
 * - Bini & Hume 2014: "Effects of bicycle saddle height on knee injury risk"
 *   Documents ~20% torque variation through pedal stroke
 * - Carpes et al. 2010: "On the bilateral asymmetry during running and cycling"
 *   Shows typical 45/55 to 48/52 L/R power split
 * - Nimmerichter et al. 2009: "Effects of low and high cadence interval training"
 *   Validates power-cadence relationships
 * 
 * @module PowerManager
 */

'use strict';

/**
 * PowerManager class for realistic power simulation
 */
class PowerManager {
  constructor(options = {}) {
    // Pedal stroke dynamics
    this.pedalAngle = 0; // Current angle in pedal rotation (0-360°)
    
    // Power imbalance (L/R leg difference)
    // Research shows 2-5% typical imbalance (Carpes et al. 2010)
    this.powerImbalance = options.powerImbalance || 0.02; // 2% default
    
    // Trainer dynamics
    this.controlPower = 0; // Current trainer control loop power
    
    // Time tracking for dt calculation
    this.lastUpdateTime = Date.now();
    
    // Display smoothing buffer (for dashboard)
    this.displayBuffer = [];
    this.displayWindowMs = options.displayWindowMs || 3000; // 3 second window
    
    // Smoothed value for display
    this.smoothedPower = 0;
    
    // Configuration
    this.config = {
      // Torque variation amplitude through pedal stroke
      // Research: 15-25% variation is typical (Bini & Hume 2014)
      torqueVariation: options.torqueVariation || 0.20, // 20%
      
      // Trainer response time constant
      // ERG mode trainers typically take 2-5 seconds to reach target
      // See: TrainerRoad's "ERG Mode Explained" documentation
      trainerTau: options.trainerTau || 3.0, // 3 seconds
      
      // Maximum power imbalance allowed (safety limit)
      maxImbalance: options.maxImbalance || 0.10, // 10% max
      
      ...options
    };
    
    // Validate configuration
    this.validateConfig();
  }
  
  /**
   * Validate configuration parameters
   */
  validateConfig() {
    // Ensure power imbalance is reasonable
    if (Math.abs(this.powerImbalance) > this.config.maxImbalance) {
      console.warn(`Power imbalance ${this.powerImbalance} exceeds max ${this.config.maxImbalance}, clamping`);
      this.powerImbalance = Math.sign(this.powerImbalance) * this.config.maxImbalance;
    }
    
    // Ensure torque variation is reasonable (0-40% max)
    if (this.config.torqueVariation < 0 || this.config.torqueVariation > 0.40) {
      console.warn(`Torque variation ${this.config.torqueVariation} out of range, using default 0.20`);
      this.config.torqueVariation = 0.20;
    }
  }
  
  /**
   * Calculate realistic power with all dynamics
   * 
   * @param {number} targetPower - Target power in watts
   * @param {number} cadenceRPM - Current cadence in RPM
   * @param {number} variation - Variation factor from VarianceManager (0-1 scale)
   * @param {boolean} isResting - Whether rider is resting
   * @returns {number} Realistic instantaneous power in watts
   */
  update(targetPower, cadenceRPM, variation = 0, isResting = false) {
    // If resting, immediately return 0
    if (isResting) {
      this.smoothedPower = 0;
      this.controlPower = 0;
      this.displayBuffer = [];
      return 0;
    }
    
    // Calculate actual time delta
    const now = Date.now();
    const dt = Math.min(1, (now - this.lastUpdateTime) / 1000); // Cap at 1 second
    this.lastUpdateTime = now;
    
    // Validate inputs
    const safePower = Math.max(0, Math.min(2500, targetPower || 0));
    const safeCadence = Math.max(0, Math.min(200, cadenceRPM || 0));
    
    // 1. Update pedal angle based on cadence
    if (safeCadence > 0) {
      // Advance angle: degrees = RPM * 360°/rev * dt_seconds / 60 seconds/minute
      this.pedalAngle = (this.pedalAngle + (safeCadence * 360 * dt / 60)) % 360;
    }
    
    // 2. Calculate torque variation through pedal stroke
    // Peak torque occurs at ~90° and ~270° (3 and 9 o'clock positions)
    // This creates the characteristic "peanut" shape in pedal stroke analysis
    // See: Pioneer Power Meter pedaling monitor graphs
    const torqueMultiplier = 1 + this.config.torqueVariation * Math.sin(this.pedalAngle * Math.PI / 180);
    
    // 3. Apply left/right leg imbalance
    // Left leg stroke: 0-180°, Right leg stroke: 180-360°
    const imbalanceMultiplier = this.pedalAngle < 180 ? 
      (1 + this.powerImbalance) : // Left leg
      (1 - this.powerImbalance);  // Right leg
    
    // 4. Calculate instantaneous power
    let instantPower = safePower * torqueMultiplier * imbalanceMultiplier;
    
    // 5. Apply statistical variations
    instantPower *= (1 + variation);
    
    // 6. Apply trainer dynamics (ERG mode response lag)
    // First-order response: P(t) = P_target * (1 - e^(-t/tau))
    // This simulates the ~3 second lag when changing power targets
    const alpha = 1 - Math.exp(-dt / this.config.trainerTau);
    this.controlPower = alpha * instantPower + (1 - alpha) * this.controlPower;
    
    // 7. Update display buffer for smoothing
    this.displayBuffer.push({ time: now, value: this.controlPower });
    
    // Remove old entries outside the display window
    const cutoffTime = now - this.config.displayWindowMs;
    this.displayBuffer = this.displayBuffer.filter(e => e.time > cutoffTime);
    
    // 8. Calculate smoothed power for display
    if (this.displayBuffer.length > 0) {
      const sum = this.displayBuffer.reduce((acc, e) => acc + e.value, 0);
      this.smoothedPower = sum / this.displayBuffer.length;
    } else {
      this.smoothedPower = this.controlPower;
    }
    
    // Return integer watts (BLE characteristic requires integer)
    return Math.max(0, Math.floor(this.controlPower));
  }
  
  /**
   * Get current smoothed power for display
   * @returns {number} Smoothed power in watts
   */
  getSmoothedPower() {
    return Math.floor(this.smoothedPower);
  }
  
  /**
   * Get current state for debugging
   * @returns {object} Current internal state
   */
  getState() {
    return {
      pedalAngle: this.pedalAngle,
      controlPower: this.controlPower,
      smoothedPower: this.smoothedPower,
      bufferSize: this.displayBuffer.length,
      powerImbalance: this.powerImbalance
    };
  }
  
  /**
   * Reset to initial state
   */
  reset() {
    this.pedalAngle = 0;
    this.controlPower = 0;
    this.smoothedPower = 0;
    this.displayBuffer = [];
    this.lastUpdateTime = Date.now();
  }
  
  /**
   * Set power imbalance (for testing L/R differences)
   * @param {number} imbalance - Imbalance factor (-0.1 to 0.1)
   */
  setPowerImbalance(imbalance) {
    this.powerImbalance = Math.max(-this.config.maxImbalance, 
                                   Math.min(this.config.maxImbalance, imbalance));
  }
}

module.exports = PowerManager;