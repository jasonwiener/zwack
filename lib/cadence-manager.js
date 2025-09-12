/**
 * CadenceManager - Realistic cadence simulation based on power, gradient, and gear constraints
 * 
 * This module implements evidence-based cadence selection that responds to:
 * - Power output (logistic relationship, not quadratic)
 * - Gradient (saturating effect, not linear)  
 * - Gear constraints (real physics using speed and ratios)
 * - Fatigue accumulation
 * - Standing/sitting transitions
 * 
 * Key Research References:
 * - Foss & Hallén 2004: "The most economical cadence increases with increasing workload"
 *   https://pubmed.ncbi.nlm.nih.gov/15232702/
 * - Sassi et al. 2008: "Effects of gradient and speed on freely chosen cadence"
 *   https://pubmed.ncbi.nlm.nih.gov/19041974/
 * 
 * @module CadenceManager
 */

/**
 * Calculate target cadence based on power, grade, and fatigue
 * Uses a logistic (S-curve) function for power influence, matching research showing
 * economical cadence shifts from ~60 RPM at 0W to ~80 RPM at 350W
 * 
 * @param {number} power - Current power output in watts
 * @param {number} grade - Current gradient in percent (positive = uphill)
 * @param {object} riderPrefs - Rider preference parameters
 * @param {number} fatigue - Fatigue level 0-1
 * @returns {number} Target cadence in RPM
 */
function calculateTargetCadence(power, grade, riderPrefs, fatigue = 0) {
  // Validate and sanitize inputs
  const safePower = (!isFinite(power) || power < 0) ? 0 : Math.min(2000, power);
  const safeGrade = (!isFinite(grade)) ? 0 : Math.max(-30, Math.min(30, grade));
  const safeFatigue = (!isFinite(fatigue)) ? 0 : Math.max(0, Math.min(1, fatigue));
  
  // Logistic function parameters for power->cadence relationship
  // Based on Foss & Hallén 2004: economical cadence increases with workload
  const C_low = riderPrefs.lowCadence || 75;     // RPM at low power
  const C_high = riderPrefs.highCadence || 100;  // RPM at high power
  const P50 = riderPrefs.p50 || 250;             // Power midpoint (watts)
  const kP = riderPrefs.kP || 75;                // Slope parameter (watts)
  
  // S-curve: smooth transition from C_low to C_high as power increases
  const c_power = C_low + (C_high - C_low) / (1 + Math.exp(-(safePower - P50) / kP));
  
  // Grade adjustment using saturating function
  // Calibrated to produce ~7-8 RPM drop at 5% grade (Sassi et al. 2008)
  const A_up = riderPrefs.maxUphillDrop || 14;   // Max RPM drop uphill
  const g0 = riderPrefs.gScale || 6;             // Grade scale factor
  // At 5% grade: 14 * (1 - exp(-5/6)) ≈ 7.9 RPM drop
  const dropUp = (safeGrade > 0) ? A_up * (1 - Math.exp(-safeGrade / g0)) : 0;
  
  // Small descent bump, capped (most effect is gear-limited)
  const A_dn = riderPrefs.maxDownBump || 6;      // Max RPM increase downhill
  const d0 = 3;                                   // Descent threshold (%)
  const bumpDn = (safeGrade < -d0) ? A_dn * (1 - Math.exp(-(Math.abs(safeGrade) - d0) / d0)) : 0;
  
  // Combine effects
  const c_target = c_power - dropUp + bumpDn;
  
  // Fatigue effect (small, bounded to max 5 RPM)
  const fatigueDrop = Math.min(5, safeFatigue * 5);
  
  // Final target with bounds
  const finalTarget = c_target - fatigueDrop;
  
  // Ensure we return a valid, bounded cadence target
  return Math.max(40, Math.min(120, finalTarget));
}

/**
 * Convert gear ratio and speed to cadence
 * Standard physics: RPM = 60 * speed / circumference * gear_ratio
 * 
 * @param {number} speed_mps - Speed in meters per second
 * @param {number} wheelCircum_m - Wheel circumference in meters
 * @param {number} frontTeeth - Number of teeth on chainring
 * @param {number} rearTeeth - Number of teeth on rear cog
 * @returns {number} Cadence in RPM
 */
function cadenceFromGear(speed_mps, wheelCircum_m, frontTeeth, rearTeeth) {
  // Validate inputs to prevent NaN/Infinity
  if (!isFinite(speed_mps) || !isFinite(wheelCircum_m) || 
      !isFinite(frontTeeth) || !isFinite(rearTeeth) ||
      wheelCircum_m <= 0 || frontTeeth <= 0 || rearTeeth <= 0) {
    return 0; // Safe default for invalid inputs
  }
  
  // Guard against zero/negative speed (track stand or stopped)
  if (speed_mps <= 0.5) return 0;
  
  // Clamp speed to reasonable cycling range (0.5 to 20 m/s = 1.8 to 72 km/h)
  const safeSpeed = Math.max(0.5, Math.min(20, speed_mps));
  
  // Standard gear ratio formula with bounds checking
  // See: https://www.sheldonbrown.com/gear-calc.html
  const rawCadence = (60 * safeSpeed / wheelCircum_m) * (rearTeeth / frontTeeth);
  
  // Clamp to physiological limits (0-180 RPM)
  return Math.max(0, Math.min(180, rawCadence));
}

/**
 * Select the best gear to achieve target cadence at current speed
 * 
 * @param {number} targetCadence - Desired cadence in RPM
 * @param {number} speed_mps - Current speed in m/s
 * @param {number} wheelCircum - Wheel circumference in meters
 * @param {object} gearset - Available gears {chainrings: [], cassette: []}
 * @returns {object|null} Best gear {front, rear} or null if stopped
 */
function selectGear(targetCadence, speed_mps, wheelCircum, gearset) {
  // Don't try to shift when stopped
  if (speed_mps < 0.5) return null;
  
  // Calculate desired gear ratio to achieve target cadence
  const desiredRatio = (targetCadence * wheelCircum) / (60 * speed_mps);
  
  let bestGear = null;
  let minError = Infinity;
  
  // Find the gear combination closest to desired ratio
  for (const front of gearset.chainrings) {
    for (const rear of gearset.cassette) {
      const ratio = rear / front;
      const error = Math.abs(ratio - desiredRatio);
      if (error < minError) {
        minError = error;
        bestGear = { front, rear };
      }
    }
  }
  
  return bestGear;
}

/**
 * Move one gear step toward target (realistic shifting behavior)
 * Riders don't teleport across the cassette - they shift one gear at a time
 * 
 * @param {object} current - Current gear {front, rear}
 * @param {object} desired - Target gear {front, rear}
 * @param {object} gearset - Available gears
 * @returns {object} Next gear to shift to
 */
function stepOneGearToward(current, desired, gearset) {
  if (!desired) return current;
  
  // Prefer rear shifts (faster, less disruptive than front shifts)
  const rearIdx = gearset.cassette.indexOf(current.rear);
  const targetRearIdx = gearset.cassette.indexOf(desired.rear);
  
  if (Math.abs(targetRearIdx - rearIdx) >= 1) {
    // Shift one cog on cassette
    const step = Math.sign(targetRearIdx - rearIdx);
    const newIdx = Math.max(0, Math.min(gearset.cassette.length - 1, rearIdx + step));
    return { front: current.front, rear: gearset.cassette[newIdx] };
  }
  
  // Consider front shift only if rear is matched
  // Front shifts have longer cooldown managed elsewhere
  if (desired.front !== current.front) {
    return { front: desired.front, rear: current.rear };
  }
  
  return current;
}

/**
 * CadenceManager class - Manages realistic cadence simulation
 */
class CadenceManager {
  constructor(riderPrefs = {}) {
    // Realistic gearset (compact 50/34, 11-32 cassette - common gravel/endurance setup)
    this.gearset = riderPrefs.gearset || {
      chainrings: [50, 34],
      cassette: [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 32]
    };
    
    // Current gear state (start in middle gear)
    this.currentGear = { front: 50, rear: 16 };
    
    // Wheel circumference in meters
    // 700x25c ≈ 2112mm (verified from Wahoo/Garmin tables)
    // See: https://support.wahoofitness.com/hc/en-us/articles/115000738484
    this.wheelCircum = riderPrefs.wheelCircum || 2.112;
    
    // State tracking
    this.cadence = 85;              // Current cadence (RPM)
    this.fatigueLevel = 0;          // 0-1 fatigue index
    this.lastShiftTime = 0;         // Last rear shift timestamp
    this.lastFrontShiftTime = 0;    // Last front shift timestamp
    this.standing = false;          // Standing/sitting state
    this.cadenceNoise = 0;          // One-pole filter state for natural jitter
    
    // Rider preferences (configurable)
    this.riderPrefs = {
      lowCadence: riderPrefs.lowCadence || 75,
      highCadence: riderPrefs.highCadence || 95,
      p50: riderPrefs.p50 || 250,
      kP: riderPrefs.kP || 75,
      maxUphillDrop: riderPrefs.maxUphillDrop || 14,
      gScale: riderPrefs.gScale || 6,
      maxDownBump: riderPrefs.maxDownBump || 6,
      ...riderPrefs
    };
  }
  
  /**
   * Main update function - calculates cadence based on all factors
   * 
   * @param {number} power - Current power in watts
   * @param {number} grade - Current grade in percent
   * @param {number} speed_mps - Current speed in m/s
   * @param {number} dt - Time step in seconds (dt-invariant implementation)
   * @returns {number} Current cadence in RPM
   */
  update(power, grade, speed_mps, dt) {
    // Validate and sanitize all inputs
    const safePower = (!isFinite(power) || power < 0) ? 0 : Math.min(2000, power);
    const safeGrade = (!isFinite(grade)) ? 0 : Math.max(-30, Math.min(30, grade));
    const safeSpeed = (!isFinite(speed_mps) || speed_mps < 0) ? 0 : Math.min(30, speed_mps);
    const safeDt = (!isFinite(dt) || dt <= 0) ? 0.25 : Math.min(2, Math.abs(dt)); // Default to 4Hz, cap at 2s
    
    // 0. Check standing/sitting transitions first (affects dynamics)
    this.checkStanding(safePower, safeGrade, safeDt);
    
    // 1. Calculate target cadence from physiology
    const c_target = calculateTargetCadence(safePower, safeGrade, this.riderPrefs, this.fatigueLevel);
    
    // 2. Check if we should shift gears
    this.checkGearShift(c_target, safePower, safeGrade, safeSpeed, safeDt);
    
    // 3. Calculate actual cadence from current gear (may have just shifted)
    let c_gear = cadenceFromGear(safeSpeed, this.wheelCircum,
                                   this.currentGear.front,
                                   this.currentGear.rear);
    
    // CRITICAL FIX: Handle high-speed scenarios realistically
    // Above certain speeds, cyclists can't maintain pedaling
    const speedKmh = safeSpeed * 3.6;
    
    if (speedKmh > 55) {
      // Above 55 km/h (34 mph), cyclists typically coast
      // Can't maintain cadence due to spinning out
      if (safePower < 150) {
        c_gear = 0; // Coasting
      } else {
        // Even with power, cadence is limited by human leg speed
        c_gear = Math.min(110, c_gear);
      }
    } else if (speedKmh > 45) {
      // 45-55 km/h: Limited cadence capability
      if (safeGrade < -5) {
        // On descent, likely coasting or light spinning
        c_gear = Math.min(100, c_gear * 0.6);
      } else {
        // On flats, can maintain higher cadence
        c_gear = Math.min(120, c_gear);
      }
    } else if (speedKmh > 35 && safeGrade < -8) {
      // Moderate speed steep descent - reduced pedaling
      c_gear = Math.min(90, c_gear * 0.7);
    }
    
    // Handle very low speeds
    if (safeSpeed < 1.5) { // Below ~5 km/h
      c_gear = Math.min(50, c_gear); // Very slow pedaling or stopped
    }
    
    // 4. Apply dynamics (first-order response with time constant)
    // Faster response when standing (0.4s) vs sitting (0.8s)
    const tau = this.standing ? 0.4 : 0.8;
    const alpha = Math.max(0, Math.min(1, 1 - Math.exp(-safeDt / tau)));
    
    // Ensure c_gear is valid before using it
    const safeGearCadence = (!isFinite(c_gear)) ? this.cadence : c_gear;
    this.cadence = this.cadence + alpha * (safeGearCadence - this.cadence);
    
    // 5. Add small natural jitter (one-pole noise)
    this.updateNoise(safeDt);
    this.cadence += this.cadenceNoise;
    
    // 6. Update fatigue based on sustained effort
    this.updateFatigue(safePower, safeDt);
    
    // 7. Final bounds check - ensure we NEVER return invalid values
    // Clamp to absolute physiological limits
    this.cadence = Math.max(0, Math.min(180, this.cadence));
    
    // If still not finite, return safe default
    if (!isFinite(this.cadence)) {
      this.cadence = 85; // Safe default cadence
    }
    
    return this.cadence;
  }
  
  /**
   * Check if gear shift should occur (dt-based Poisson process)
   * Uses realistic shift rates and cooldown periods
   */
  checkGearShift(c_target, power, grade, speed_mps, dt) {
    // Calculate current gear's cadence
    const c_gear = cadenceFromGear(speed_mps, this.wheelCircum,
                                   this.currentGear.front,
                                   this.currentGear.rear);
    
    // Don't shift when stopped or coasting
    if (!c_gear || speed_mps < 0.5) return;
    
    // Cooldown periods (prevent shift spam)
    const timeSinceRearShift = (Date.now() - this.lastShiftTime) / 1000;
    const timeSinceFrontShift = (Date.now() - this.lastFrontShiftTime) / 1000;
    
    // Check if shifting is allowed
    const canShiftRear = timeSinceRearShift >= 2.0;   // 2s cooldown for rear
    const canShiftFront = timeSinceFrontShift >= 4.0; // 4s cooldown for chainring
    
    // Calculate shift urgency using Poisson rate
    const cadenceError = Math.abs(c_target - c_gear);
    const baseRate = 1 / 60;                          // 1 shift/min baseline
    const errorRate = (cadenceError / 20) * (2 / 60); // Error-proportional rate
    const gradeRate = Math.abs(grade) > 5 ? 1 / 60 : 0; // Extra shifts on hills
    const totalRate = baseRate + errorRate + gradeRate;
    
    // dt-invariant probability (works at 1Hz, 4Hz, or 10Hz)
    const pShift = 1 - Math.exp(-totalRate * dt);
    
    if (Math.random() < pShift) {
      // Find ideal gear, then step one gear toward it
      const targetGear = selectGear(c_target, speed_mps, this.wheelCircum, this.gearset);
      const nextGear = stepOneGearToward(this.currentGear, targetGear, this.gearset);
      
      // Check if this is a front or rear shift
      const isFrontShift = nextGear.front !== this.currentGear.front;
      
      // Apply shift if cooldown allows
      if ((isFrontShift && canShiftFront) || (!isFrontShift && canShiftRear)) {
        this.currentGear = nextGear;
        this.lastShiftTime = Date.now();
        
        if (isFrontShift) {
          this.lastFrontShiftTime = Date.now();
          // Front shifts cause temporary cadence drop (chain has to move further)
          this.cadence -= 8;
        }
      }
    }
  }
  
  /**
   * Update natural cadence jitter using one-pole filter
   * Creates realistic "breathing" in cadence without periodic patterns
   */
  updateNoise(dt) {
    // Validate dt
    const safeDt = (!isFinite(dt) || dt <= 0) ? 0.25 : Math.min(2, Math.abs(dt));
    
    // One-pole filter parameters
    const k = 2.0;    // Bandwidth ~2 rad/s (creates 0.1-0.5 Hz variations)
    const sigma = 0.6; // ~0.6 RPM standard deviation (subtle breathing)
    
    // Generate normal random variable (Box-Muller transform)
    const randn = () => {
      const u1 = Math.random();
      const u2 = Math.random();
      return Math.sqrt(-2 * Math.log(Math.max(1e-10, u1))) * Math.cos(2 * Math.PI * u2);
    };
    
    // Update noise state (Ornstein-Uhlenbeck process)
    // dt-invariant formulation ensures same behavior at any update rate
    const noiseUpdate = -k * this.cadenceNoise * safeDt +
                       sigma * Math.sqrt(2 * k * safeDt) * randn();
    
    // Bound the noise to prevent runaway
    this.cadenceNoise += noiseUpdate;
    this.cadenceNoise = Math.max(-2, Math.min(2, this.cadenceNoise)); // ±2 RPM max noise
  }
  
  /**
   * Check for standing/sitting transitions
   * Uses dt-based Poisson process for realistic timing
   */
  checkStanding(power, grade, dt) {
    // Higher chance to stand on steep hills or high power efforts
    const standingUrgency = (grade > 8 || power > 400) ? 0.3 : 0.05;
    const pStand = 1 - Math.exp(-standingUrgency * dt);
    
    if (!this.standing && Math.random() < pStand) {
      this.standing = true;
      // Standing causes temporary cadence drop
      this.cadence -= 10;
    } else if (this.standing) {
      // Exit standing with proper hazard rate (not linear probability)
      const pSit = 1 - Math.exp(-0.1 * dt); // 0.1/s exit rate
      if (Math.random() < pSit) {
        this.standing = false;
      }
    }
  }
  
  /**
   * Update fatigue level based on sustained effort
   * Accumulates above FTP, recovers below
   */
  updateFatigue(power, dt) {
    // Simple fatigue model based on FTP fraction
    const ftpFraction = power / (this.riderPrefs.ftp || 250);
    
    if (ftpFraction > 1.0) {
      // Accumulate fatigue above FTP
      // 10 minutes at 110% FTP = 0.1 fatigue
      this.fatigueLevel += (ftpFraction - 1.0) * dt / 600;
    } else {
      // Slow recovery below FTP (5 minute time constant)
      this.fatigueLevel *= Math.exp(-dt / 300);
    }
    
    // Clamp to valid range
    this.fatigueLevel = Math.min(1, Math.max(0, this.fatigueLevel));
  }
  
  /**
   * Get current state for debugging/monitoring
   */
  getState() {
    return {
      cadence: this.cadence,
      gear: this.currentGear,
      fatigue: this.fatigueLevel,
      standing: this.standing,
      noise: this.cadenceNoise
    };
  }
  
  /**
   * Reset to initial state
   */
  reset() {
    this.cadence = 85;
    this.fatigueLevel = 0;
    this.standing = false;
    this.cadenceNoise = 0;
    this.currentGear = { front: 50, rear: 16 };
    this.lastShiftTime = 0;
    this.lastFrontShiftTime = 0;
  }
}

// Export the class and helper functions
module.exports = CadenceManager;
module.exports.calculateTargetCadence = calculateTargetCadence;
module.exports.cadenceFromGear = cadenceFromGear;
module.exports.selectGear = selectGear;
module.exports.stepOneGearToward = stepOneGearToward;