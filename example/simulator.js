var TrainerBLE = require('../lib/zwack-ble-sensor');
const readline = require('readline');
const parseArgs = require('minimist');
const Dashboard = require('./ui/dashboard');
const VarianceManager = require('../lib/variance-manager');
const CadenceManager = require('../lib/cadence-manager');
const PowerManager = require('../lib/power-manager');
const { calculateSpeed } = require('../lib/physics-calculator');

const args = parseArgs(process.argv.slice(2));

const dashboard = new Dashboard();
const debugMode = args.debug || false;
dashboard.setDebugMode(debugMode);

var containsFTMS = false;
var containsRSC = false;
var containsCSP = false;
var containsSPD = false;
var containsPWR = false;
var containsCAD = false;

if ( args.variable === undefined ) {
  console.error("Error: variable parameter is required eg: npm run simulator -- --variable=ftms");
  process.exit(1);
} else {
  containsFTMS = args.variable.includes('ftms');
  containsRSC  = args.variable.includes('rsc');
  containsCSP  = args.variable.includes('csp');
  containsSPD  = args.variable.includes('speed');
  containsPWR  = args.variable.includes('power');
  containsCAD  = args.variable.includes('cadence');
} 

// default parameters
var cadence = 90;
var power = 100;
var runningCadence = 180;
var runningSpeed = 10;  // 6:00 minute mile (for RSC only)
var randomness = 5;
var sensorName = 'Trainer';
var cadenceMode = 'manual';  // 'manual' or 'auto' - controls cadence calculation

// These are not user-controllable - kept for CSP wheel simulation only
var powerMeterSpeed = 18;  // kmh - fixed value for wheel timing calculations
var powerMeterSpeedUnit = 2048;	 // Last Event time expressed in Unit of 1/2048 second

// Saved values for resuming after rest
var savedPower = power;
var savedCadence = cadence;
var isResting = false;

var incr = 10;
var runningIncr = 0.5;
var stroke_count = 0;
var wheel_count = 0;
var wheel_circumference = 2096 // milimeter
var notificationInterval = 1000;
var ftmsInterval = 250;  // FTMS typically updates 4Hz for realistic feel
var rscInterval = 500;   // RSC updates 2Hz for running data
var watts = power;

// Grade state (will be set by FTMS control point)
global.currentGrade = 0;

// Dashboard update interval (separate from BLE notifications)
var dashboardInterval = 250;  // 4Hz for smooth display

// Exponential moving average for smooth, realistic transitions
var smoothedPower = power;
var smoothedCadence = cadence;
var smoothedSpeed = powerMeterSpeed;
var smoothingAlpha = 0.3;  // EMA smoothing factor (0.3 = responsive but smooth)

// Separate display smoothing (3-second moving average for dashboard)
var displayPowerBuffer = [];
var displayCadenceBuffer = [];
var displayWindowMs = 3000; // 3 second window for display averaging
var controlPower = power; // Actual power sent to BLE (trainer dynamics)

// Initialize managers for realistic simulation
var varianceManager = new VarianceManager();
var cadenceManager = new CadenceManager();
var powerManager = new PowerManager({
  powerImbalance: 0.04,  // 4% typical left/right imbalance (Carpes et al. 2010)
  displayWindowMs: 3000, // 3 second display smoothing window
  trainerTau: 3.0        // 3 second ERG mode response time
});

var prevCadTime = 0;
var prevCadInt = 0;
var lastCrankEventTime = Date.now();
var lastWheelEventTime = Date.now();

// Delta-time based timing for accurate physics
var lastPowerUpdateTime = Date.now();
var lastCadenceUpdateTime = Date.now();
var lastFTMSUpdateTime = Date.now();
var lastCSPUpdateTime = Date.now();

readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);

var trainerBLE = new TrainerBLE({ 
  name: sensorName,
  modelNumber: 'ZW-101',
  serialNumber: '1'
});

process.stdin.on('keypress', (str, key) => {
  if (key.name === 'x' || key.name == 'q' || ( key.ctrl && key.name == 'c' ) ) {
    dashboard.stop();
    process.exit(); // eslint-disable-line no-process-exit
  } else if (key.name === 'l') {
    listKeys();
  } else if (key.name === 'd') {
    // Toggle debug mode
    debugMode = !debugMode;
    dashboard.setDebugMode(debugMode);
    dashboard.updateStatus('lastCommand', debugMode ? 'Debug mode enabled' : 'Debug mode disabled');
    dashboard.render();
  } else {
    if( key.shift ) {
      factor = incr;
      runFactor = runningIncr;
    }
    else {
      factor = -incr;
      runFactor = -runningIncr;
    }

    switch(key.name) {
      case 'c':
        if (cadenceMode === 'manual') {
          cadence += factor;
          if( cadence < 0 ) {
            cadence = 0;
          }
          if( cadence > 200 ) {
            cadence = 200;
          }
          dashboard.updateStatus('lastCommand', `Set cadence to ${cadence} RPM`);
        } else {
          dashboard.updateStatus('lastCommand', `Cadence in AUTO mode - use 'a' to switch to manual`);
        }
        dashboard.render();
	break;
      case 'a':
        // Toggle between auto and manual cadence modes
        cadenceMode = cadenceMode === 'auto' ? 'manual' : 'auto';
        dashboard.updateStatus('lastCommand', `Cadence mode: ${cadenceMode.toUpperCase()}`);
        dashboard.update('cadenceMode', cadenceMode);
        console.log(`[CADENCE] Switched to ${cadenceMode.toUpperCase()} mode`);
        if (cadenceMode === 'auto') {
          console.log('[CADENCE] Cadence now controlled by power/grade/speed');
        } else {
          console.log('[CADENCE] Cadence now manually controlled (c/C keys)');
        }
        dashboard.render();
        break;
      case 'p':
        power += factor;
        if( power < 0 ) {
          power = 0;
        }
        if( power > 2500 ) {
          power = 2500;
        }
        dashboard.updateStatus('lastCommand', `Set power to ${power} W`);
	break;
      case 'r':
        randomness += factor;
        if( randomness < 0 ) {
          randomness = 0;
        }
        dashboard.updateStatus('lastCommand', `Set randomness to ${randomness}`);
	break;
      case 's':
        // Speed is calculated by the game from power/grade/weight
        // We don't control speed - removed this control
        dashboard.updateStatus('lastCommand', 'Speed is calculated by the game');
	break;
      // 'd' is now used for debug toggle, not running cadence
      case 'i':
        incr += Math.abs(factor)/factor;
        if( incr < 1 ) {
          incr = 1;
        }
        dashboard.updateStatus('lastCommand', `Set increment to ${incr}`);
	break;
      case 'g':
        // Grade is sent by the game via FTMS SetIndoorBikeSimulation
        // We don't control grade - just display current value
        var currentGrade = global.currentGrade || 0;
        dashboard.updateStatus('lastCommand', `Current grade: ${currentGrade.toFixed(1)}% (set by game)`);
        break;
      case 'z':
        // Rest/stop - simulate stopping pedaling
        if (!isResting) {
          // Save current values
          savedPower = power;
          savedCadence = cadence;
          // Drop to zero
          power = 0;
          cadence = 0;
          isResting = true;
          dashboard.updateStatus('isResting', true);
          dashboard.updateStatus('lastCommand', 'Resting - stopped pedaling');
        } else {
          // Resume from rest
          power = savedPower;
          cadence = savedCadence;
          isResting = false;
          dashboard.updateStatus('isResting', false);
          dashboard.updateStatus('lastCommand', `Resumed: ${power}W @ ${cadence}RPM`);
        }
        break;
      default:
        // Unknown key - don't spam with help
        break;
    }
    updateDashboard();
  }
});

// Simulate Cycling Power - Broadcasting Power & Cadence
// var notifyPowerCPC = function() {
//   watts = Math.floor(Math.random() * randomness + power);
//   
//   stroke_count += 1;
//   if( cadence <= 0) {
//     cadence = 0;
//     setTimeout(notifyPowerCPC, notificationInterval);
//     return;
//   }
// 
//   try {
//     trainerBLE.notifyCSP({'watts': watts, 'rev_count': stroke_count });
//   }
//   catch( e ) {
//     console.error(e);
//   }
//   
//   setTimeout(notifyPowerCPC, notificationInterval);
// };

/**
 * Calculate realistic power using PowerManager
 * Delegates to PowerManager for proper pedal stroke dynamics and trainer response
 * 
 * @param {number} targetPower - Target power in watts
 * @param {number} cadenceRPM - Current cadence in RPM
 * @returns {number} Realistic power value in watts
 */
function calculateRealisticPower(targetPower, cadenceRPM) {
  // Calculate delta time for variance manager
  var now = Date.now();
  var dt = (now - lastPowerUpdateTime) / 1000;
  lastPowerUpdateTime = now;
  
  // Get variation from variance manager
  var variation = varianceManager.update(randomness, targetPower, dt);
  
  // Use PowerManager for all power dynamics
  var realisticPower = powerManager.update(targetPower, cadenceRPM, variation, isResting);
  
  // Update smoothed power for dashboard
  smoothedPower = powerManager.getSmoothedPower();
  
  return realisticPower;
}

// Helper function for realistic cadence variation
function calculateRealisticCadence(targetCadence) {
  // If resting, return 0 - no variations
  if (isResting) {
    smoothedCadence = 0;
    return 0;
  }
  
  // Calculate delta time since last update
  var now = Date.now();
  var dt = (now - lastCadenceUpdateTime) / 1000; // Convert to seconds
  lastCadenceUpdateTime = now;
  
  // In AUTO mode, use CadenceManager for realistic physics-based cadence
  if (cadenceMode === 'auto') {
    // Calculate realistic speed from power and grade
    const speed_mps = calculateSpeed(power, global.currentGrade || 0);
    const speed_kmh = speed_mps * 3.6;
    
    // Get cadence from the manager (physics-based)
    const autoCadence = cadenceManager.update(power, global.currentGrade || 0, speed_mps, dt);
    
    // Get current state for dashboard
    const state = cadenceManager.getState();
    dashboard.update('gear', `${state.gear.front}x${state.gear.rear}`);
    dashboard.update('mode', state.standing ? 'STANDING' : 'SEATED');
    
    // Update display buffer for dashboard smoothing
    displayCadenceBuffer.push({time: now, value: autoCadence});
    displayCadenceBuffer = displayCadenceBuffer.filter(e => now - e.time < displayWindowMs);
    
    // Calculate display average
    if (displayCadenceBuffer.length > 0) {
      var sum = displayCadenceBuffer.reduce((acc, e) => acc + e.value, 0);
      smoothedCadence = sum / displayCadenceBuffer.length;
    } else {
      smoothedCadence = autoCadence;
    }
    
    return Math.floor(autoCadence);
  }
  
  // MANUAL mode - use the original implementation
  // Grade effect on cadence (climbing = lower cadence)
  var gradeEffect = 1;
  if (global.currentGrade > 3) {
    // Reduce cadence by 1% per percent grade above 3%
    gradeEffect = 1 - (Math.min(global.currentGrade, 15) * 0.01);
  } else if (global.currentGrade < -3) {
    // Slight increase on descents (coasting/spinning)
    gradeEffect = 1.05;
  }
  
  // Power zone effect (high power = slightly lower cadence)
  var powerEffect = 1;
  if (power > 350) {
    powerEffect = 0.95; // 5% reduction at high power
  } else if (power < 150) {
    powerEffect = 1.02; // 2% increase at low power
  }
  
  // Natural rhythm variation (smaller, not tied to randomness)
  var rhythmVariation = Math.sin(now / 3000) * 3; // ±3 RPM sine wave
  
  // Gear shifts (Poisson process with dt)
  var gearShift = 0;
  const shiftLambda = 0.5 / 60; // 0.5 events per minute
  if (Math.random() < (1 - Math.exp(-shiftLambda * dt))) {
    gearShift = (Math.random() - 0.5) * 20; // ±10 RPM shift
  }
  
  // Apply effects to target cadence
  var targetWithEffects = targetCadence * gradeEffect * powerEffect;
  var variedCadence = targetWithEffects + rhythmVariation + gearShift;
  
  // Apply exponential moving average with dt-based alpha
  var tauCadence = 0.5; // 0.5 second time constant for cadence
  var alphaCadence = 1 - Math.exp(-dt / tauCadence);
  var controlCadence = alphaCadence * variedCadence + (1 - alphaCadence) * smoothedCadence;
  
  // Update display buffer for dashboard smoothing
  displayCadenceBuffer.push({time: now, value: controlCadence});
  // Remove entries older than display window
  displayCadenceBuffer = displayCadenceBuffer.filter(e => now - e.time < displayWindowMs);
  
  // Calculate display average
  if (displayCadenceBuffer.length > 0) {
    var sum = displayCadenceBuffer.reduce((acc, e) => acc + e.value, 0);
    smoothedCadence = sum / displayCadenceBuffer.length;
  } else {
    smoothedCadence = controlCadence;
  }
  
  // Clamp to reasonable cadence bounds (but allow 0 when stopped)
  var finalCadence = Math.floor(controlCadence);
  if (finalCadence > 0) {
    finalCadence = Math.max(50, Math.min(130, finalCadence));
  }
  return finalCadence;
}

// Simulate Cycling Power - Broadcasting Power ONLY
var notifyPowerCSP = function() {
  // Use realistic power calculation (without cadence since this is power-only)
  watts = calculateRealisticPower(power, 0);

  try {
    trainerBLE.notifyCSP({'watts': watts});
  }
  catch( e ) {
    if (debugMode) console.error(e);
  }
  
  setTimeout(notifyPowerCSP, notificationInterval);
};

// Simulate FTMS Smart Trainer - Broadcasting Power and Cadence
var notifyPowerFTMS = function() {
  // Use realistic calculations for both power and cadence
  var variedCadence = calculateRealisticCadence(cadence);
  watts = calculateRealisticPower(power, variedCadence);

  try {
    trainerBLE.notifyFTMS({'watts': watts, 'cadence': variedCadence});
  }
  catch( e ) {
    if (debugMode) console.error(e);
  }
  
  setTimeout(notifyPowerFTMS, ftmsInterval);
};

// Simulate Cycling Power - Broadcasting Power and Cadence
var notifyCadenceCSP = function() {
  var variedCadence = calculateRealisticCadence(cadence);
  watts = calculateRealisticPower(power, variedCadence);
  stroke_count += 1;
  
  if( variedCadence <= 0) {
    setTimeout(notifyCadenceCSP, notificationInterval);
    return;
  }
  
  // Send the current timestamp as cad_time
  var cad_time = Math.floor((Date.now() * 1024 / 1000)) % 65536;
  
  try {
    trainerBLE.notifyCSP({
      'watts': watts, 
      'rev_count': stroke_count,
      'cad_time': cad_time
    });
  }
  catch( e ) {
    if (debugMode) console.error(e);
  }
  
  // Use varied cadence for next interval timing
  setTimeout(notifyCadenceCSP, 60 * 1000 / variedCadence);
};


// Simulate Cycling Power - Broadcasting Power, Cadence & Speed
// This implementation has known limitations with cadence/speed variation (see README)
var notifyCPCS = function() {
  var now = Date.now();
  
  // Use realistic calculations
  var variedCadence = calculateRealisticCadence(cadence);
  watts = calculateRealisticPower(power, variedCadence);
  
  // Calculate wheel/speed data
  var spd_int = Math.round((wheel_circumference * powerMeterSpeedUnit * 60 * 60) / (1000 * 1000 * powerMeterSpeed));
  
  // Simple approach: increment counts based on elapsed time
  if (cadence > 0) {
    // Calculate expected revolutions since last update
    var timeSinceLastUpdate = now - lastCrankEventTime;
    var expectedRevolutions = (timeSinceLastUpdate / 1000) * (cadence / 60);
    
    if (expectedRevolutions >= 1) {
      stroke_count += Math.floor(expectedRevolutions);
      lastCrankEventTime = now;
      cad_time = Math.floor((now * 1024 / 1000)) % 65536;
    } else {
      cad_time = prevCadTime;
    }
  } else {
    cad_time = prevCadTime;
  }
  
  // Handle wheel/speed timing  
  if (powerMeterSpeed > 0) {
    var timeSinceLastWheel = now - lastWheelEventTime;
    var metersPerRevolution = wheel_circumference / 1000;
    var speedMs = powerMeterSpeed / 3.6;
    var expectedWheelRevs = (timeSinceLastWheel / 1000) * (speedMs / metersPerRevolution);
    
    if (expectedWheelRevs >= 1) {
      wheel_count += Math.floor(expectedWheelRevs);
      lastWheelEventTime = now;
    }
  }
  
  prevCadTime = cad_time;
  
  try {
    trainerBLE.notifyCSP({
      'watts': watts, 
      'rev_count': stroke_count % 65536,  // Ensure 16-bit rollover
      'wheel_count': wheel_count % 65536,  // Ensure 16-bit rollover
      'spd_int': spd_int, 
      'cad_time': cad_time, 
      'cadence': cadence,  // For debug logging only
      'powerMeterSpeed': powerMeterSpeed  // For debug logging only
    });
  }
  catch( e ) {
    if (debugMode) console.error(e);
  }
  
  // Update based on cadence for realistic crank events (at least 4Hz)
  var updateInterval = cadence > 0 ? Math.min(250, 60 * 1000 / cadence) : 250;
  setTimeout(notifyCPCS, updateInterval);
};

// Helper function for realistic running speed/cadence
function calculateRealisticRunning() {
  // Natural cadence variation with slight correlation to speed
  var cadenceNoise = (Math.random() - 0.5) * 2;  // ±1 step/min
  var speedNoise = (Math.random() - 0.5) * 0.2;  // ±0.1 mph
  
  // Apply exponential smoothing
  var targetRunCadence = runningCadence + cadenceNoise;
  var targetRunSpeed = runningSpeed + speedNoise;
  
  // Simulate stride efficiency (cadence and speed are correlated)
  if (Math.random() < 0.3) {  // 30% of time, adjust both together
    var adjustment = (Math.random() - 0.5) * 0.1;
    targetRunSpeed *= (1 + adjustment);
    targetRunCadence *= (1 + adjustment * 0.5);  // Cadence adjusts less
  }
  
  return {
    speed: Math.max(0, targetRunSpeed),
    cadence: Math.max(0, Math.floor(targetRunCadence))
  };
}

// Simulate Running Speed and Cadence - Broadcasting Speed and Cadence
var notifyRSC = function() {
  var running = calculateRealisticRunning();
  
  try {
    trainerBLE.notifyRSC({
      'speed': toMs(running.speed),
      'cadence': running.cadence
    });
  }
  catch( e ) {
    if (debugMode) console.error(e);
  }
  
  setTimeout(notifyRSC, rscInterval);
};

// Update dashboard with current values
function updateDashboard() {
  dashboard.update('power', power);
  dashboard.update('cadence', cadence);
  dashboard.update('speed', powerMeterSpeed);
  dashboard.update('grade', global.currentGrade || 0);
  dashboard.update('randomness', randomness);
  dashboard.update('increment', incr);
  dashboard.update('runningSpeed', runningSpeed);
  dashboard.update('runningCadence', runningCadence);
  dashboard.render();
}

// Dashboard refresh timer
var dashboardRefresh = function() {
  // Update with actual current values (including variations)
  dashboard.update('power', watts || power);
  dashboard.update('cadence', Math.floor(smoothedCadence || cadence));
  dashboard.update('speed', powerMeterSpeed);
  dashboard.update('grade', global.currentGrade || 0);
  dashboard.update('cadenceMode', cadenceMode);
  
  // In auto mode, show gear info
  if (cadenceMode === 'auto') {
    const state = cadenceManager.getState();
    dashboard.update('gear', `${state.gear.front}x${state.gear.rear}`);
    dashboard.update('mode', state.standing ? 'STANDING' : 'SEATED');
  } else {
    dashboard.update('gear', 'MANUAL');
    dashboard.update('mode', '');
  }
  
  dashboard.render();
  
  setTimeout(dashboardRefresh, dashboardInterval);
};

function listParams() {
  // This function is now replaced by the dashboard
  // Keep for backward compatibility but just update dashboard
  updateDashboard();
}

function listKeys() {
  // Keys are now shown in the dashboard
  dashboard.updateStatus('lastCommand', 'Controls shown above');
  dashboard.render();
}

function speedToPace(speed) {
  if( speed === 0 ) {
    return '00:00';
  }
  let t = 60 / speed;
  let minutes = Math.floor(t);
  let seconds = Math.floor((t - minutes) * 60);
  return minutes.toString().padStart(2,'0') + ':' + seconds.toString().padStart(2,'0');
}

function toMs(speed) {
  return (speed * 1.60934) / 3.6;
}

function kmhToMs(speed) {
  return speed/3.6
}

// Main
// Start the dashboard
// args.variable is already a string from minimist
dashboard.start(typeof args.variable === 'string' ? args.variable.toUpperCase() : String(args.variable).toUpperCase());
dashboard.updateStatus('lastCommand', 'Starting simulator...');
updateDashboard();

// Start dashboard refresh timer
setTimeout(dashboardRefresh, dashboardInterval);

// Comment or Uncomment each line depending on what is needed
if ( containsCSP && containsPWR && !containsCAD && !containsSPD ) { notifyPowerCSP(); }	// Simulate Cycling Power Service - Broadcasting Power ONLY
if ( containsCSP && containsPWR &&  containsCAD && !containsSPD ) { notifyCadenceCSP(); }	// Simulate Cycling Power Service  - Broadcasting Power and Cadence
if ( containsCSP && containsPWR &&  containsCAD &&  containsSPD ) { notifyCPCS(); }			// Simulate Cycling Power Service - Broadcasting Power and Cadence and Speed
if ( containsFTMS ) { notifyPowerFTMS(); } 													// Simulate FTMS Smart Trainer - Broadcasting Power and Cadence
if ( containsRSC  ) { notifyRSC(); }														// Simulate Running Speed and Cadence - Broadcasting Speed and Cadence
