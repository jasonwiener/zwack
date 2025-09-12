// Simple ANSI-based dashboard for zwack simulator
const readline = require('readline');

class Dashboard {
  constructor() {
    this.values = {
      power: 100,
      cadence: 90,
      speed: 18,
      heartRate: null,
      grade: 0,
      randomness: 5,
      increment: 10,
      runningSpeed: 10,
      runningCadence: 180,
      gear: '',
      mode: 'SEATED',
      cadenceMode: 'manual'
    };
    this.status = {
      broadcasting: false,
      services: '',
      lastCommand: '',
      isResting: false
    };
    this.debugMode = false;
    this.useCompactMode = process.stdout.columns < 70;
    
    // ANSI escape codes
    this.ESC = '\x1b[';
    this.CLEAR = '\x1b[2J';
    this.HOME = '\x1b[H';
    this.HIDE_CURSOR = '\x1b[?25l';
    this.SHOW_CURSOR = '\x1b[?25h';
    
    // Colors
    this.RESET = '\x1b[0m';
    this.BOLD = '\x1b[1m';
    this.DIM = '\x1b[2m';
    this.GREEN = '\x1b[32m';
    this.YELLOW = '\x1b[33m';
    this.CYAN = '\x1b[36m';
    this.RED = '\x1b[31m';
    this.WHITE = '\x1b[37m';
  }

  start(services) {
    this.status.services = services;
    this.status.broadcasting = true;
    this.hideCursor();
    this.clearScreen();
    this.render();
  }

  stop() {
    this.showCursor();
    this.clearScreen();
  }

  update(key, value) {
    if (this.values.hasOwnProperty(key)) {
      this.values[key] = value;
    }
    // Don't re-render on every update, too frequent
    // Caller should explicitly call render() when needed
  }

  updateStatus(key, value) {
    if (this.status.hasOwnProperty(key)) {
      this.status[key] = value;
    }
  }

  setDebugMode(enabled) {
    this.debugMode = enabled;
    this.render();
  }

  clearScreen() {
    process.stdout.write(this.CLEAR + this.HOME);
  }

  hideCursor() {
    process.stdout.write(this.HIDE_CURSOR);
  }

  showCursor() {
    process.stdout.write(this.SHOW_CURSOR);
  }

  moveTo(row, col) {
    process.stdout.write(`${this.ESC}${row};${col}H`);
  }

  /**
   * Calculate the visible length of a string (excluding ANSI codes)
   */
  visibleLength(str) {
    // Remove ANSI escape sequences to count actual visible characters
    return str.replace(/\x1b\[[0-9;]*m/g, '').length;
  }

  /**
   * Pad a string to a specific visual width, accounting for ANSI codes
   */
  padLine(content, totalWidth = 70) {
    const visibleLen = this.visibleLength(content);
    const paddingNeeded = totalWidth - visibleLen - 4; // -4 for "║ " and " ║"
    if (paddingNeeded > 0) {
      return `║ ${content}${' '.repeat(paddingNeeded)} ║`;
    }
    return `║ ${content} ║`;
  }

  render() {
    if (this.useCompactMode) {
      this.renderCompact();
    } else {
      this.renderFull();
    }
  }

  renderFull() {
    this.clearScreen();
    
    // Fixed width for the box
    const WIDTH = 72;
    const BORDER = '═'.repeat(WIDTH - 2);
    
    // Header
    console.log(`╔${BORDER}╗`);
    console.log(this.padLine('ZWACK CYCLING SIMULATOR'.padStart(47).padEnd(68), WIDTH));
    console.log(`╠${BORDER}╣`);
    
    // Status
    const statusIcon = this.status.broadcasting ? `${this.GREEN}●${this.RESET}` : `${this.RED}○${this.RESET}`;
    const servicesStatus = this.status.services ? `${this.GREEN}✓${this.RESET}` : '';
    
    console.log(this.padLine(`Status: ${statusIcon} Broadcasting`, WIDTH));
    console.log(this.padLine(`Services: ${this.status.services} ${servicesStatus}`, WIDTH));
    console.log(`╠${BORDER}╣`);
    
    // Current Values
    console.log(this.padLine('CURRENT VALUES'.padStart(42).padEnd(68), WIDTH));
    console.log(this.padLine('', WIDTH));
    
    const hrDisplay = this.values.heartRate !== null ? `${this.values.heartRate} bpm` : '-- bpm';
    const zoneDisplay = this.calculateZone();
    const restIndicator = this.status.isResting ? ` ${this.YELLOW}(RESTING)${this.RESET}` : '';
    
    const cadenceModeDisplay = this.values.cadenceMode === 'auto' ? 
      ` ${this.GREEN}[AUTO]${this.RESET}` : '';
    const gearDisplay = this.values.gear && this.values.cadenceMode === 'auto' ? 
      ` ${this.DIM}${this.values.gear}${this.RESET}` : '';
    
    // Build value lines
    const line1 = `Power: ${this.CYAN}${String(this.values.power).padEnd(4)}${this.RESET} W${restIndicator}      ` +
                  `Cadence: ${this.CYAN}${String(this.values.cadence).padEnd(3)}${this.RESET} RPM${cadenceModeDisplay}${gearDisplay}     ` +
                  `Grade: ${this.CYAN}${this.values.grade.toFixed(1)}${this.RESET}%`;
    
    const line2 = `Speed: ${this.CYAN}${this.values.speed.toFixed(1)}${this.RESET} km/h      ` +
                  `Heart Rate: ${this.CYAN}${hrDisplay}${this.RESET}      ` +
                  `Zone: ${zoneDisplay}`;
    
    const line3 = `Randomness: ${this.CYAN}${this.values.randomness}${this.RESET}         ` +
                  `Increment: ${this.CYAN}${this.values.increment}${this.RESET}`;
    
    console.log(this.padLine(line1, WIDTH));
    console.log(this.padLine(line2, WIDTH));
    console.log(this.padLine('', WIDTH));
    console.log(this.padLine(line3, WIDTH));
    console.log(this.padLine('', WIDTH));
    console.log(`╠${BORDER}╣`);
    
    // Controls
    console.log(this.padLine('CONTROLS'.padStart(39).padEnd(68), WIDTH));
    console.log(this.padLine('', WIDTH));
    
    const controls1 = `${this.BOLD}[p/P]${this.RESET} Power ±${this.values.increment}W      ` +
                      `${this.BOLD}[c/C]${this.RESET} Cadence ±${this.values.increment}RPM    ` +
                      `${this.BOLD}[r/R]${this.RESET} Random ±5`;
    
    const controls2 = `${this.BOLD}[i/I]${this.RESET} Change increment    ` +
                      `${this.BOLD}[z]${this.RESET} Rest/Resume      ` +
                      `${this.BOLD}[d]${this.RESET} Debug`;
    
    const controls3 = `${this.BOLD}[a]${this.RESET} Cadence mode (${this.values.cadenceMode === 'auto' ? 'AUTO' : 'MANUAL'})`;
    const controls4 = `${this.BOLD}[x/q]${this.RESET} Exit`;
    
    console.log(this.padLine(controls1, WIDTH));
    console.log(this.padLine('', WIDTH));
    console.log(this.padLine(controls2, WIDTH));
    console.log(this.padLine(controls3, WIDTH));
    console.log(this.padLine(controls4, WIDTH));
    console.log(this.padLine('', WIDTH));
    console.log(`╠${BORDER}╣`);
    
    // Footer
    const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false });
    const lastCmd = this.status.lastCommand || 'Ready';
    const footerContent = `${lastCmd} ${timestamp}`;
    console.log(this.padLine(footerContent, WIDTH));
    console.log(`╚${BORDER}╝`);
    
    if (this.debugMode) {
      console.log(`\n${this.DIM}Debug mode enabled - raw data will appear below${this.RESET}`);
    }
  }

  renderCompact() {
    this.clearScreen();
    
    const statusIcon = this.status.broadcasting ? `${this.GREEN}●${this.RESET}` : `${this.RED}○${this.RESET}`;
    
    console.log(`ZWACK SIMULATOR ${statusIcon} | ${this.status.services}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    
    const hrDisplay = this.values.heartRate !== null ? `${this.values.heartRate}` : '--';
    const restIndicator = this.status.isResting ? ` ${this.YELLOW}[REST]${this.RESET}` : '';
    const cadenceModeCompact = this.values.cadenceMode === 'auto' ? `${this.GREEN}[A]${this.RESET}` : '';
    console.log(`Power: ${this.CYAN}${this.values.power}W${this.RESET}${restIndicator}  ` +
                `Cadence: ${this.CYAN}${this.values.cadence}rpm${this.RESET}${cadenceModeCompact}  ` +
                `Grade: ${this.CYAN}${this.values.grade.toFixed(1)}%${this.RESET}  ` +
                `HR: ${this.CYAN}${hrDisplay}${this.RESET}`);
    console.log(`Speed: ${this.CYAN}${this.values.speed.toFixed(1)}km/h${this.RESET}  ` +
                `Random: ${this.CYAN}${this.values.randomness}${this.RESET}  ` +
                `Increment: ${this.CYAN}${this.values.increment}${this.RESET}  ` +
                `Zone: ${this.calculateZone()}`);
    console.log();
    console.log(`${this.BOLD}[p/P]${this.RESET}Power ${this.BOLD}[c/C]${this.RESET}Cadence ${this.BOLD}[r/R]${this.RESET}Random`);
    console.log(`${this.BOLD}[i/I]${this.RESET}Incr ${this.BOLD}[z]${this.RESET}Rest ${this.BOLD}[a]${this.RESET}Mode ${this.BOLD}[d]${this.RESET}Debug ${this.BOLD}[x]${this.RESET}Exit`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    
    if (this.status.lastCommand) {
      console.log(this.status.lastCommand);
    } else {
      console.log('Ready');
    }
    
    if (this.debugMode) {
      console.log(`${this.DIM}Debug enabled${this.RESET}`);
    }
  }

  calculateZone() {
    // Simple power zone calculation (would need FTP setting for accuracy)
    const ftpEstimate = 250; // Would be configurable
    const pctFTP = (this.values.power / ftpEstimate) * 100;
    
    if (pctFTP < 55) return `${this.DIM}Z1${this.RESET}`;
    if (pctFTP < 75) return `${this.GREEN}Z2${this.RESET}`;
    if (pctFTP < 90) return `${this.YELLOW}Z3${this.RESET}`;
    if (pctFTP < 105) return `${this.YELLOW}${this.BOLD}Z4${this.RESET}`;
    if (pctFTP < 120) return `${this.RED}Z5${this.RESET}`;
    return `${this.RED}${this.BOLD}Z6${this.RESET}`;
  }

  // Update specific value in place (for high-frequency updates)
  updateInPlace(row, col, value) {
    this.moveTo(row, col);
    process.stdout.write(value);
  }

  log(message) {
    if (this.debugMode) {
      // In debug mode, let it print below the UI
      console.log(`${this.DIM}[DEBUG] ${message}${this.RESET}`);
    }
    // Otherwise suppress the message
  }
}

module.exports = Dashboard;