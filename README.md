# Zwack BLE

Bluetooth Low Energy cycling trainer simulator.

**Fork changes**: This fork adds physics-based cadence simulation that responds to power and grade changes. The original zwack maintained constant cadence regardless of conditions. Now in AUTO mode, cadence varies from 75-95 RPM based on power output (logistic curve), decreases 7-8 RPM per 5% grade, and properly handles high-speed descents by coasting above 55 km/h instead of showing impossible 180+ RPM values. Toggle between AUTO and MANUAL modes with 'a' key. Also includes terminal UI with aligned borders and modular architecture separating physics, power, and cadence calculations.

![Terminal UI](tui.png)

## Supported Services

* FTMS (Fitness Machine Service) - Indoor bike trainer with grade support
* CSP (Cycling Speed and Power) - Power, cadence, and speed
* RSC (Running Speed and Cadence) - Running metrics

## Changes in This Fork

* Physics-based cadence calculation in AUTO mode
* Manual cadence control in MANUAL mode (toggle with 'a' key)
* Fixed high-speed descent cadence (was exceeding 180 RPM)
* Terminal UI with aligned borders
* Modular architecture (separated physics, power, and cadence modules)
* Input validation to prevent NaN and infinity values
  
# Supports

At this time Zwack runs succesfuly on Mac OSX (Please check Requirements below) and Raspberry PI. Should run on Windows but it hasn't been tested. If it works let me know.

# Installation

Install from npm

    npm i zwack

or clone this repo and run

    npm install

You may need to install Xcode on Mac to compile the `bleno` Bluetooth module.

# Debug Flags

You can see a lot of debug information if you run the simulator or your app with the DEBUG environment variable set to

* csp  - Cycling Power and Cadence messages
* rsc  - Running Speed and Cadence messages
* ftms - Fitness Machine Messages
* ble  - Bluetooth low energy messages

Example:

    DEBUG=rsc npm run simulator
    DEBUG=* npm run simulator

You'll see something similar to this

```
rsc [Zwack notifyRSC] {"speed":4.4703888888888885,"cadence":180} +0ms
rsc Running Speed: 4.4703888888888885 +2ms
rsc Running Cadence: 180 +0ms
rsc [Zwack notifyRSC] {"speed":4.4703888888888885,"cadence":180} +1s
rsc Running Speed: 4.4703888888888885 +0ms
```

# Using the Simulator

Start the simulator:

    npm run simulator -- --variable=ftms

## Keyboard Controls

* `p/P` - Decrease/Increase power by increment
* `c/C` - Decrease/Increase cadence (manual mode only)
* `a` - Toggle AUTO/MANUAL cadence mode
* `z` - Rest mode (power/cadence = 0)
* `i/I` - Change increment (5/10/25/50W)
* `r/R` - Adjust randomness (0-100)
* `d` - Toggle debug mode
* `x` or `q` - Exit

## Cadence Modes

**AUTO**: Cadence calculated from power, grade, and speed using logistic curve (75-95 RPM range). Grade reduces cadence (~7-8 RPM per 5%). Coasting above 55 km/h.

**MANUAL**: Direct cadence control.

# Command Line Arguments

    npm run simulator -- --variable=ftms --variable=rsc --variable=csp --variable=power --variable=cadence --variable=speed

* ftms - enable broadcasting as FTMS service
* rsc  - enable broadcasting as RSC service
* csp  - enable broadcasting as CSP service
* power - enable broadcasting CSP with Power only data
* cadence - enable broadcasting CSP with Cadence data (to be combined with `power`)
* speed - enable broadcasting CSP with Speed data (to be combined with `power` and `cadence`)

# Requirements

Requires NodeJS, and should run in all Bleno (the base BLE module) supported platforms, which are Mac, Windows or Raspberry Pi.

Zwack cannot run on the same computer as the fitness or virtual indoor bike app, you'll need to run them on different systems.

If you have trouble getting BLE to work on MacOS, you can try to install bleno from [abandonware](https://github.com/abandonware/bleno) using the command

 npm install bleno@npm:@abandonware/bleno

## Implementation Details

### Cadence Model

Power-cadence relationship uses logistic curve from Foss & Hallén 2004. Grade effects from Sassi et al. 2008 (saturating function). Gear constraints apply real bicycle physics.

### Power Simulation

Torque varies 20% through pedal stroke (peaks at 90° and 270°). Left/right imbalance 2-4% (Carpes et al. 2010). ERG mode response uses 3-second time constant.

### Physics Calculation

Speed from power using Newton-Raphson iteration solving: P = v(F_gravity + F_rolling + F_aero). Terminal velocity calculated for descents.

### Modules

* `lib/cadence-manager.js` - Cadence calculation
* `lib/power-manager.js` - Power dynamics
* `lib/physics-calculator.js` - Speed from power/grade
* `lib/variance-manager.js` - Ornstein-Uhlenbeck noise
* `example/ui/dashboard.js` - Terminal UI

## Bugs / Feature Enhancement needed

I'm sure there are many bugs but as of now, it works and suits the purpose which is for testing as there are no simulators available for bluetooth (similar in form to simulANT).

## Credits

Initial prototype based on [ble-cycling-power](https://github.com/olympum/ble-cycling-power) code from olympum.

Codes for FTMS support is taken from the [FortuisANT project](https://github.com/WouterJD/FortiusANT) and edited to fit usage as a simulator
