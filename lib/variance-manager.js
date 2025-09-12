/**
 * VarianceManager - Manages power variation using variance budget allocation
 * 
 * This module implements realistic power variations using:
 * - One-pole filters for mean-reverting noise (Ornstein-Uhlenbeck process)
 * - Variance budget allocation across micro, macro, and event components
 * - Proper statistical scaling to achieve target coefficient of variation (CV)
 * 
 * Theory:
 * - Total variance = sum of independent variances
 * - CV allocation: CV_component = CV_total * sqrt(weight_component)
 * - One-pole filter: dx/dt = -k*x + σ*sqrt(2k)*dW/dt
 * - Steady-state variance: Var(x) = σ²
 */

class VarianceManager {
  constructor() {
    /**
     * Variance budget allocation weights (must sum to 1.0)
     * These determine how much each component contributes to total variation
     */
    this.weights = {
      micro: 0.50,  // 50% - High-frequency pedaling variations (0.5-2 Hz)
      macro: 0.35,  // 35% - Low-frequency effort changes (0.02-0.2 Hz)
      events: 0.15  // 15% - Discrete events (gear shifts, position changes)
    };
    
    // Verify weights sum to 1.0
    const totalWeight = Object.values(this.weights).reduce((sum, w) => sum + w, 0);
    if (Math.abs(totalWeight - 1.0) > 0.001) {
      throw new Error(`Variance weights must sum to 1.0, got ${totalWeight}`);
    }
    
    /**
     * One-pole filter states
     * These track the current value of each noise component
     */
    this.xMicro = 0;  // Micro variation state
    this.xMacro = 0;  // Macro variation state
    
    /**
     * Event state management
     * Events are discrete occurrences with duration
     */
    this.eventActive = false;
    this.eventTimer = 0;      // Seconds remaining in current event
    this.eventValue = 0;      // Current event magnitude (fraction)
    
    /**
     * Filter parameters (time constants in seconds)
     * Using time constants instead of bandwidth for clarity
     * tau = 1/k where k is the bandwidth
     */
    this.tauMicro = 0.167;  // ~0.17s time constant (fast variations)
    this.tauMacro = 3.33;   // ~3.3s time constant (slow variations)
    
    // Initialize random seed for reproducibility in tests
    this.randomSeed = null;
  }
  
  /**
   * Update variance manager and get current power variation
   * 
   * @param {number} randomness - User setting 0-100 (0=robot, 50=normal, 100=race)
   * @param {number} targetPower - Target power in watts
   * @param {number} dt - Time step in seconds
   * @returns {number} Power variation as fraction (-0.2 to +0.2 typically)
   */
  update(randomness, targetPower, dt) {
    // Safeguard against invalid dt
    if (!dt || dt <= 0 || dt > 10) {
      dt = 0.25; // Default to 4Hz
    }
    
    // Convert randomness to target coefficient of variation
    // 0 = 0% CV (robot mode), 100 = 10% CV (race simulation)
    const cvTarget = randomness / 1000;
    
    // Calculate individual component CVs using variance budget
    // CV_component = CV_total * sqrt(weight)
    const cvMicro = cvTarget * Math.sqrt(this.weights.micro);
    const cvMacro = cvTarget * Math.sqrt(this.weights.macro);
    const cvEvent = cvTarget * Math.sqrt(this.weights.events);
    
    /**
     * Update micro variations (high-frequency pedaling noise)
     * Using exponential decay with proper scaling for dt-independence
     * x[n+1] = x[n] * exp(-dt/tau) + sigma * sqrt(1 - exp(-2*dt/tau)) * N(0,1)
     * This ensures steady-state variance = sigma² regardless of dt
     */
    const alphaMicro = Math.exp(-dt / this.tauMicro);
    const noiseMicro = this.randn();
    this.xMicro = this.xMicro * alphaMicro + 
                  cvMicro * Math.sqrt(1 - alphaMicro * alphaMicro) * noiseMicro;
    
    /**
     * Update macro variations (low-frequency effort changes)
     * Same exponential decay formula with longer time constant
     */
    const alphaMacro = Math.exp(-dt / this.tauMacro);
    const noiseMacro = this.randn();
    this.xMacro = this.xMacro * alphaMacro + 
                  cvMacro * Math.sqrt(1 - alphaMacro * alphaMacro) * noiseMacro;
    
    /**
     * Handle discrete events (Poisson process)
     * Rate increases with randomness: 0.2-2.0 events/minute
     */
    const eventsPerMinute = 0.2 + 1.8 * (randomness / 100);
    const lambda = eventsPerMinute / 60; // Convert to events per second
    const pEvent = 1 - Math.exp(-lambda * dt); // Probability of event in dt
    
    // Trigger new event if not already active
    if (!this.eventActive && Math.random() < pEvent) {
      // Event magnitude scales with CV but caps based on power
      // Low power: larger relative variations allowed
      // High power: smaller relative variations (safety)
      const fracCap = Math.min(0.10, 25 / Math.max(100, targetPower));
      
      // Sample event value from truncated normal distribution
      this.eventValue = this.clampNormal(0, cvEvent * 2, -fracCap, fracCap);
      
      // Event duration: 0.5-2.0 seconds (gear shifts are quick)
      this.eventTimer = 0.5 + Math.random() * 1.5;
      this.eventActive = true;
    }
    
    // Update event timer
    if (this.eventActive) {
      this.eventTimer -= dt;
      if (this.eventTimer <= 0) {
        this.eventActive = false;
        this.eventValue = 0;
      }
    }
    
    /**
     * Compose total variation from all components
     * Since components are independent, they add linearly
     */
    const totalVariation = this.xMicro + this.xMacro + 
                          (this.eventActive ? this.eventValue : 0);
    
    /**
     * Apply safety clamps to prevent unrealistic values
     * Clamps are power-dependent to maintain realism
     */
    const minFrac = -Math.min(0.20, 60 / Math.max(120, targetPower));
    const maxFrac = Math.min(0.20, 80 / Math.max(120, targetPower));
    
    return Math.max(minFrac, Math.min(maxFrac, totalVariation));
  }
  
  /**
   * Generate standard normal random variable using Box-Muller transform
   * @returns {number} Sample from N(0,1)
   */
  randn() {
    // Box-Muller transform: converts uniform to normal distribution
    const u1 = Math.random();
    const u2 = Math.random();
    
    // Avoid log(0) by using small epsilon
    const epsilon = 1e-10;
    const safeU1 = Math.max(epsilon, u1);
    
    return Math.sqrt(-2 * Math.log(safeU1)) * Math.cos(2 * Math.PI * u2);
  }
  
  /**
   * Sample from truncated normal distribution
   * @param {number} mean - Mean of the distribution
   * @param {number} sd - Standard deviation
   * @param {number} min - Minimum allowed value
   * @param {number} max - Maximum allowed value
   * @returns {number} Clamped sample
   */
  clampNormal(mean, sd, min, max) {
    const value = mean + sd * this.randn();
    return Math.max(min, Math.min(max, value));
  }
  
  /**
   * Reset the variance manager to initial state
   * Useful for testing or when starting a new session
   */
  reset() {
    this.xMicro = 0;
    this.xMacro = 0;
    this.eventActive = false;
    this.eventTimer = 0;
    this.eventValue = 0;
  }
  
  /**
   * Get current state for debugging/monitoring
   * @returns {object} Current internal state
   */
  getState() {
    return {
      micro: this.xMicro,
      macro: this.xMacro,
      event: this.eventActive ? this.eventValue : 0,
      eventActive: this.eventActive,
      eventTimer: this.eventTimer
    };
  }
}

module.exports = VarianceManager;