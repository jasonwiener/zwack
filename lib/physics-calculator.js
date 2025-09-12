/**
 * PhysicsCalculator - Calculate cycling speed from power, grade, and environmental factors
 * 
 * Uses standard cycling physics equations to determine speed from power output.
 * This is necessary for realistic cadence simulation since cadence depends on
 * gear ratios and speed.
 * 
 * References:
 * - Martin et al. (1998): "Validation of a Mathematical Model for Road Cycling Power"
 * - https://www.gribble.org/cycling/power_v_speed.html
 * 
 * @module PhysicsCalculator
 */

/**
 * Calculate speed from power using cycling physics
 * Simplified model focusing on the dominant factors
 * 
 * @param {number} power - Power output in watts
 * @param {number} grade - Grade in percent (positive = uphill)
 * @param {object} params - Physical parameters
 * @returns {number} Speed in meters per second
 */
function calculateSpeed(power, grade, params = {}) {
  // Validate inputs
  if (!isFinite(power) || power < 0) power = 0;
  if (!isFinite(grade)) grade = 0;
  
  // Clamp inputs to reasonable ranges
  const safePower = Math.max(0, Math.min(2000, power));
  const safeGrade = Math.max(-30, Math.min(30, grade));
  
  // Default parameters for a typical cyclist
  const defaults = {
    mass: 75,           // Rider + bike mass (kg)
    Crr: 0.004,         // Rolling resistance coefficient
    CdA: 0.32,          // Drag coefficient * frontal area (m²)
    rho: 1.225,         // Air density (kg/m³)
    efficiency: 0.97    // Drivetrain efficiency
  };
  
  const p = { ...defaults, ...params };
  
  // Constants
  const g = 9.81; // Gravity (m/s²)
  
  // Convert grade from percent to decimal
  const gradeDecimal = safeGrade / 100;
  
  // Effective power after drivetrain losses
  const effectivePower = safePower * p.efficiency;
  
  // Special handling for descents - calculate terminal velocity
  if (safeGrade < -2) {
    // On descents, use proper trigonometry for forces
    const theta = Math.atan(gradeDecimal); // Convert grade to angle
    
    // Component of gravity along the slope (negative = downhill)
    const F_gravity_parallel = -p.mass * g * Math.sin(theta);
    
    // Rolling resistance (always opposes motion)
    const F_rolling = p.mass * g * p.Crr * Math.cos(theta);
    
    // Net driving force without pedaling
    const F_net = F_gravity_parallel - F_rolling;
    
    if (F_net > 0) {
      // Calculate terminal velocity where air drag balances net force
      // F_net = 0.5 * CdA * ρ * v²
      const v_terminal = Math.sqrt(2 * F_net / (p.CdA * p.rho));
      
      if (effectivePower <= 10) {
        // Pure coasting - return terminal velocity
        return Math.min(30, v_terminal); // Cap at 108 km/h
      }
      
      // With power on descent, start from terminal velocity
      let v = v_terminal;
      
      // Iterate to find speed with pedaling
      for (let i = 0; i < 10; i++) {
        const F_air = 0.5 * p.CdA * p.rho * v * v;
        // Total force required to maintain speed
        const F_required = F_air - F_gravity_parallel + F_rolling;
        const P_required = F_required * v;
        
        const error = effectivePower - P_required;
        
        // Adjust speed
        const adjustment = error / (p.mass * v + p.CdA * p.rho * v * v);
        v = v + adjustment * 0.5; // Damped adjustment
        
        if (Math.abs(error) < 5) break;
      }
      
      return Math.min(35, Math.max(v_terminal * 0.8, v)); // Reasonable bounds
    }
  }
  
  // For climbs and moderate grades, use Newton-Raphson
  // Better initial guess based on power
  let v = effectivePower > 0 ? Math.sqrt(effectivePower / (p.CdA * p.rho * 0.5)) : 1;
  v = Math.max(1, Math.min(10, v)); // Reasonable starting point
  
  for (let i = 0; i < 15; i++) {
    // Use proper angle for grade
    const theta = Math.atan(gradeDecimal);
    
    // Forces at current speed
    const F_gravity = p.mass * g * Math.sin(theta); // Uphill component
    const F_rolling = p.mass * g * p.Crr * Math.cos(theta);
    const F_air = 0.5 * p.CdA * p.rho * v * v;
    
    // Total resistive force
    const F_total = F_gravity + F_rolling + F_air;
    
    // Power required at this speed
    const P_required = F_total * v;
    
    // Error between available and required power
    const error = effectivePower - P_required;
    
    // Jacobian for Newton-Raphson
    const dP_dv = F_gravity + F_rolling + 1.5 * p.CdA * p.rho * v * v;
    
    if (Math.abs(dP_dv) < 0.001) break; // Avoid division by zero
    
    // Update speed estimate
    const delta = error / dP_dv;
    v = v + delta;
    
    // Keep speed positive
    v = Math.max(0.1, v);
    
    // Convergence check
    if (Math.abs(delta) < 0.001) break;
  }
  
  // Apply realistic bounds based on conditions
  let minSpeed = 0.5; // 1.8 km/h - trackstand speed
  let maxSpeed = 25;  // 90 km/h - high but safe max
  
  // Adjust bounds based on grade and power
  if (safeGrade > 10 && effectivePower < 100) {
    maxSpeed = 5; // Very slow on steep climbs with low power
  } else if (safeGrade < -10) {
    minSpeed = 5; // Minimum 18 km/h on steep descents
    maxSpeed = 35; // Up to 126 km/h on very steep descents
  }
  
  const finalSpeed = Math.max(minSpeed, Math.min(maxSpeed, v));
  
  // Final safety check
  if (!isFinite(finalSpeed)) {
    return 5; // Default to moderate speed if calculation fails
  }
  
  return finalSpeed;
}

/**
 * Convert speed between units
 */
const speedConversions = {
  mpsToKmh: (mps) => mps * 3.6,
  kmhToMps: (kmh) => kmh / 3.6,
  mpsToMph: (mps) => mps * 2.237,
  mphToMps: (mph) => mph / 2.237
};

/**
 * Calculate the power required to maintain a given speed
 * Inverse of calculateSpeed - useful for ERG mode targets
 * 
 * @param {number} speed_mps - Target speed in m/s
 * @param {number} grade - Grade in percent
 * @param {object} params - Physical parameters
 * @returns {number} Required power in watts
 */
function calculatePowerRequired(speed_mps, grade, params = {}) {
  const defaults = {
    mass: 75,
    Crr: 0.004,
    CdA: 0.32,
    rho: 1.225,
    efficiency: 0.97
  };
  
  const p = { ...defaults, ...params };
  const g = 9.81;
  const gradeDecimal = grade / 100;
  
  // Calculate forces
  const F_gravity = p.mass * g * gradeDecimal;
  const F_rolling = p.mass * g * p.Crr;
  const F_air = 0.5 * p.CdA * p.rho * speed_mps * speed_mps;
  
  // Total power required
  const powerRequired = (F_gravity + F_rolling + F_air) * speed_mps;
  
  // Account for drivetrain efficiency
  return powerRequired / p.efficiency;
}

module.exports = {
  calculateSpeed,
  calculatePowerRequired,
  speedConversions
};