# 📘 TE EP-133 K.O. III Web Audio Engine — Complete Codebase Architecture & Technical Documentation

This document provides a comprehensive technical breakdown of the entire **TE EP-133 K.O. III** Web Sampler, Sequencer, and Multi-Bus Audio Processor.

---

## 1. System Overview & Technology Stack

- **Platform**: Modern Web Audio API (`AudioContext`, `BiquadFilterNode`, `GainNode`, `AnalyserNode`, `MediaStreamAudioSourceNode`, `MediaElementAudioSourceNode`, `AudioBufferSourceNode`).
- **Design Philosophy**: High-fidelity analog-inspired Digital Signal Processing (DSP) modeled after the Teenage Engineering EP-133 K.O. II hardware sampler and Baxandall tone stacks.
- **Clock & Scheduling**: High-precision Web Audio lookahead scheduling (`ctx.currentTime`) decoupled from JavaScript's `requestAnimationFrame` and `setTimeout` to prevent UI thread jitter and audio drift.

---

## 2. DSP Node Graph & Signal Routing Architecture

```
[ INPUT SOURCES ]
  ├─ 1. Spotify / Tab Stream (MediaStreamSource) ───┐
  ├─ 2. Local Audio File (MediaElementSource) ─────┤
  └─ 3. Fred again.. Backing Chords (Oscillator) ───┴──▶ [ MAIN CHANNEL BUS ]
                                                            ├─ LowShelf (150Hz)
                                                            ├─ Peaking Mid (1kHz)
                                                            ├─ HighShelf (4kHz)
                                                            ├─ LowPass (200Hz-20kHz)
                                                            └─ Gain (CH1 Volume) ──┐
                                                                                   │
[ 4-PAD DRUM / SAMPLER ENGINE ]                                                    │
  ├─ Pad 1: 909 Analog Sub Kick (Pitch Sweep Sine)  ┐                              │
  ├─ Pad 2: Triple-Burst Clap (Noise + Bandpass)    ┼──▶ [ PADS CHANNEL BUS ]      │
  ├─ Pad 3: Metallic Analog Hat (Noise + Highpass)  │      ├─ LowShelf (150Hz)     │
  └─ Pad 4: Fred Vocal Chop (Formant Saw Synth)     ┘      ├─ Peaking Mid (1kHz)   │
                                                           ├─ HighShelf (4kHz)     │
                                                           ├─ LowPass Filter       │
                                                           └─ Gain (Pads Volume) ──┤
                                                                                   │
                                                                                   ▼
                                                                     ┌────────────────────────┐
                                                                     │   MASTER OUTPUT BUS    │
                                                                     │ ├─ Baxandall 3-Band EQ │
                                                                     │ ├─ Punch-In FX Module  │
                                                                     │ ├─ Master Gain Node    │
                                                                     │ ├─ 256-pt AnalyserNode │
                                                                     │ └─ AudioDestination    │
                                                                     └────────────────────────┘
```

---

## 3. File Breakdown & Component Responsibilities

### 3.1 [`index.html`](file:///C:/Users/PRAKHYAT%20SURAPANENI/.gemini/antigravity/scratch/te-mixer-web/index.html)
- **Chassis & Layout**: Industrial matte charcoal enclosure with corner screws, branding, and ventilation ribs.
- **Dual LCD Segment Displays**: Retro amber LCD rendering active mode (`LIVE MIX`), active target channel bus (`[CH1: MAIN]`, `[CH2: PADS]`), real-time BPM, current Bar/Step count, and numerical EQ readout.
- **VU Meters**: 10-segment dual-channel LED ladders (Green, Yellow, Peak Red).
- **Control Matrices**:
  - Bus Routing Selector toggle switch (`MAIN (SPOTIFY)` vs `CUSTOM PADS` vs `MASTER ALL`).
  - 5 Tactile Rotary Knobs (Bass, Mid, Treble, Lowpass Filter, Channel Volume).
  - 4 Velocity-responsive Drum/Synth Pads with visual LED triggers.
  - 16-Step LED Sequencer Matrix for pattern programming.
  - Punch-in Performance FX bar (`Lowpass Sweep [Z]`, `Beat Repeat [X]`, `Tape Stop [C]`, `Analog Drive [V]`).

### 3.2 [`styles.css`](file:///C:/Users/PRAKHYAT%20SURAPANENI/.gemini/antigravity/scratch/te-mixer-web/styles.css)
- Custom typography utilizing Google's `VT323`, `Share Tech Mono`, and `Space Grotesk`.
- Skeuomorphic mechanical UI styling:
  - Sunken rotary potentiometer cavities with linear radial shadow projections.
  - Authentic momentary click physics for silicone pads (`transform: translateY(2px)`).
  - High-glow CSS neon drop-shadow filters on active VU LED segments.
  - Custom scrollbar and zero-selection rules for low-latency live touch/mouse performance.

### 3.3 [`app.js`](file:///C:/Users/PRAKHYAT%20SURAPANENI/.gemini/antigravity/scratch/te-mixer-web/app.js)
Contains the core state machine and DSP synthesis algorithms:

#### A. State Object Structure:
```javascript
const state = {
    isPowered: true,
    bpm: 128,
    activeBus: 'main', // 'main' | 'pads' | 'master'
    selectedTrack: 0,  // 0: Kick, 1: Clap, 2: Hat, 3: Vocal
    isPlaying: false,
    isRecording: false,
    currentStep: 0,
    patterns: [ /* 4x16 Matrix */ ],
    busSettings: {
        main:   { bass: 0, mid: 0, treb: 0, filter: 20000, vol: 1.0 },
        pads:   { bass: 2, mid: 1, treb: 3, filter: 20000, vol: 1.2 },
        master: { bass: 0, mid: 0, treb: 0, filter: 20000, vol: 1.0 }
    }
};
```

#### B. Synthesis Math & DSP Algorithms:
1. **Punch Kick (`playPunchKick(t)`)**:
   - Uses an exponential frequency glide:
     $$f(t) = 140 \to 38\text{ Hz over } 120\text{ms}$$
   - Coupled with an exponential gain decay for immediate sub-bass punch.
2. **Crisp Clap (`playCrispClap(t)`)**:
   - Generates white noise buffer passed through a centered bandpass biquad filter ($f_c = 1400\text{ Hz}, Q = 1.8$).
   - Modulated by a triple-peak ADSR envelope simulating the physical clapping of acoustic hands.
3. **Analog Hat (`playAnalogHat(t)`)**:
   - Highpass filtered white noise at $f_c = 8500\text{ Hz}$ with an ultra-short 70ms decay.
4. **Fred again.. Vocal Chop (`playFredVocalChop(t)`)**:
   - Dual detuned sawtooth wave oscillators producing a rich chorus texture.
   - Dynamic formant bandpass filter sweeping from $950\text{ Hz} \to 1400\text{ Hz}$ to synthesize the acoustic vocal vowel timbre ("OH $\to$ AH").
5. **Precise Web Audio Lookahead Sequencer (`scheduler()`)**:
   - Utilizes a 25ms interval timer scheduling audio events up to 100ms into the future using `ctx.currentTime` to guarantee microsecond precision regardless of browser UI load.

---

## 4. How to Run Locally

1. Launch directly using the desktop shortcut created on your machine:
   `te miver v1.lnk`
2. Or open [`index.html`](file:///C:/Users/PRAKHYAT%20SURAPANENI/.gemini/antigravity/scratch/te-mixer-web/index.html) in any modern browser (Chrome, Edge, Firefox, Brave).
3. All dependencies (fonts and Web Audio components) are zero-install and run entirely client-side.
