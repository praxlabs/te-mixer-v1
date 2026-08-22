/**
 * TE EP-133 K.O. III · Pro Web Audio Sampler, Drum Machine & Mixer Engine
 * Multi-bus DSP, 4-Pad Synth/Sampler, 16-Step Sequencer, Spotify Capture, Fred again.. Preset
 */

document.addEventListener('DOMContentLoaded', () => {
    // --- STATE MANAGEMENT ---
    const state = {
        isPowered: true,
        bpm: 128,
        activeBus: 'main', // 'main' (Spotify/MP3), 'pads' (Custom Instruments), 'master' (All)
        selectedTrack: 0,  // Active pad track for pattern editing (0: Kick, 1: Clap, 2: Hat, 3: Vocal)
        isPlaying: false,
        isRecording: false,
        currentStep: 0,
        patterns: [
            // Track 0 (Kick): Four-on-the-floor / UK Garage syncopation
            [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0],
            // Track 1 (Clap/Snare): On 5 and 13 + syncopated ghost note
            [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
            // Track 2 (Hat): Fast 16th groove / off-beat hats
            [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
            // Track 3 (Fred Vocal / Chord Chop): Melodic rhythm
            [1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0]
        ],
        // Bus-specific EQ/Volume parameters
        busSettings: {
            main: { bass: 0, mid: 0, treb: 0, filter: 20000, vol: 1.0 },
            pads: { bass: 2, mid: 1, treb: 3, filter: 20000, vol: 1.2 },
            master: { bass: 0, mid: 0, treb: 0, filter: 20000, vol: 1.0 }
        },
        activeKnobKey: null // Tracks current knob mapped to keyboard scroll modifier (b, m, t, f, g)
    };

    // --- DOM REFERENCES ---
    const powerSwitch = document.getElementById('power-switch');
    const powerLed = document.getElementById('power-led');
    const clockStatus = document.getElementById('clock-status');
    const lcdBpm = document.getElementById('lcd-bpm');
    const lcdBar = document.getElementById('lcd-bar');
    const lcdModeTag = document.getElementById('lcd-mode-tag');
    const lcdTargetTag = document.getElementById('lcd-target-tag');
    const lcdPresetTag = document.getElementById('lcd-preset-tag');
    const lcdParam1 = document.getElementById('lcd-param-1');
    const lcdParam2 = document.getElementById('lcd-param-2');
    const lcdParam3 = document.getElementById('lcd-param-3');
    const lcdParam4 = document.getElementById('lcd-param-4');

    const busButtons = document.querySelectorAll('.bus-opt');
    const busDesc = document.getElementById('bus-desc');

    const btnSpotifyCapture = document.getElementById('btn-spotify-capture');
    const audioFileInput = document.getElementById('audio-file');
    const audioPlayer = document.getElementById('audio-player');
    const btnPlaySource = document.getElementById('btn-play-source');
    const trackName = document.getElementById('track-name');
    const progressContainer = document.getElementById('progress-container');
    const progressBar = document.getElementById('progress-bar');
    const timeDisplay = document.getElementById('time-display');

    const btnSeqPlay = document.getElementById('btn-seq-play');
    const btnSeqStop = document.getElementById('btn-seq-stop');
    const btnSeqRec = document.getElementById('btn-seq-rec');
    const btnSeqClear = document.getElementById('btn-seq-clear');
    const stepsContainer = document.getElementById('steps-container');
    const seqCurTrack = document.getElementById('seq-cur-track');
    const trackButtons = document.querySelectorAll('.track-btn');

    const pads = document.querySelectorAll('.pad');
    const vuMeterL = document.getElementById('vu-meter-l');
    const vuMeterR = document.getElementById('vu-meter-r');
    const fxButtons = document.querySelectorAll('.fx-btn');

    // --- AUDIO CONTEXT & DSP ARCHITECTURE ---
    let ctx = null;
    let mainSourceNode = null;
    let isLiveCapture = false;

    // Channels & Nodes
    let mainBus = { in: null, bass: null, mid: null, treb: null, filter: null, gain: null, out: null };
    let padsBus = { in: null, bass: null, mid: null, treb: null, filter: null, gain: null, out: null };
    let masterBus = { in: null, bass: null, mid: null, treb: null, filter: null, gain: null, analyser: null };

    // Synth Vocal Buffers
    let fredVocalBuffer = null;
    let synthAudioNodes = [];

    // Timing & Sequencer
    let nextStepTime = 0.0;
    let timerID = null;
    const scheduleAheadTime = 0.1;
    const lookahead = 25.0;

    function initAudioContext() {
        if (!ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            ctx = new AudioCtx();

            // Create Master Channel
            masterBus.in = ctx.createGain();
            masterBus.bass = ctx.createBiquadFilter();
            masterBus.bass.type = 'lowshelf';
            masterBus.bass.frequency.value = 150;

            masterBus.mid = ctx.createBiquadFilter();
            masterBus.mid.type = 'peaking';
            masterBus.mid.frequency.value = 1000;
            masterBus.mid.Q.value = 1.0;

            masterBus.treb = ctx.createBiquadFilter();
            masterBus.treb.type = 'highshelf';
            masterBus.treb.frequency.value = 4000;

            masterBus.filter = ctx.createBiquadFilter();
            masterBus.filter.type = 'lowpass';
            masterBus.filter.frequency.value = 20000;

            masterBus.gain = ctx.createGain();
            masterBus.analyser = ctx.createAnalyser();
            masterBus.analyser.fftSize = 256;

            masterBus.in
                .connect(masterBus.bass)
                .connect(masterBus.mid)
                .connect(masterBus.treb)
                .connect(masterBus.filter)
                .connect(masterBus.gain)
                .connect(masterBus.analyser)
                .connect(ctx.destination);

            // Create Main Bus (Spotify / MP3 input)
            mainBus.in = ctx.createGain();
            mainBus.bass = ctx.createBiquadFilter();
            mainBus.bass.type = 'lowshelf';
            mainBus.bass.frequency.value = 150;

            mainBus.mid = ctx.createBiquadFilter();
            mainBus.mid.type = 'peaking';
            mainBus.mid.frequency.value = 1000;
            mainBus.mid.Q.value = 1.0;

            mainBus.treb = ctx.createBiquadFilter();
            mainBus.treb.type = 'highshelf';
            mainBus.treb.frequency.value = 4000;

            mainBus.filter = ctx.createBiquadFilter();
            mainBus.filter.type = 'lowpass';
            mainBus.filter.frequency.value = 20000;

            mainBus.gain = ctx.createGain();
            
            mainBus.in
                .connect(mainBus.bass)
                .connect(mainBus.mid)
                .connect(mainBus.treb)
                .connect(mainBus.filter)
                .connect(mainBus.gain)
                .connect(masterBus.in);

            // Create Pads Bus (Custom 4 Instruments)
            padsBus.in = ctx.createGain();
            padsBus.bass = ctx.createBiquadFilter();
            padsBus.bass.type = 'lowshelf';
            padsBus.bass.frequency.value = 150;

            padsBus.mid = ctx.createBiquadFilter();
            padsBus.mid.type = 'peaking';
            padsBus.mid.frequency.value = 1000;
            padsBus.mid.Q.value = 1.0;

            padsBus.treb = ctx.createBiquadFilter();
            padsBus.treb.type = 'highshelf';
            padsBus.treb.frequency.value = 4000;

            padsBus.filter = ctx.createBiquadFilter();
            padsBus.filter.type = 'lowpass';
            padsBus.filter.frequency.value = 20000;

            padsBus.gain = ctx.createGain();

            padsBus.in
                .connect(padsBus.bass)
                .connect(padsBus.mid)
                .connect(padsBus.treb)
                .connect(padsBus.filter)
                .connect(padsBus.gain)
                .connect(masterBus.in);

            // Wire audio element
            try {
                mainSourceNode = ctx.createMediaElementSource(audioPlayer);
                mainSourceNode.connect(mainBus.in);
            } catch (e) {
                console.log("Source already connected");
            }

            // Synthesize Fred vocal chop sample buffer
            generateFredVocalSample();

            // Start VU meter loop
            requestAnimationFrame(renderVUMeter);
        }

        if (ctx.state === 'suspended') {
            ctx.resume();
        }
    }

    // --- SYNTHESIZED INSTRUMENTS (KICK, CLAP, HAT, FRED VOCAL/CHORD) ---
    function triggerInstrument(padIndex, time = 0) {
        if (!ctx) initAudioContext();
        const t = time || ctx.currentTime;

        // Visual trigger state
        const padElem = pads[padIndex];
        if (padElem) {
            padElem.classList.add('hit');
            setTimeout(() => padElem.classList.remove('hit'), 100);
        }

        switch (padIndex) {
            case 0: // PUNCH KICK (909 / TE Analog style)
                playPunchKick(t);
                break;
            case 1: // CRISP CLAP / SNARE
                playCrispClap(t);
                break;
            case 2: // ANALOG HI-HAT
                playAnalogHat(t);
                break;
            case 3: // FRED AGAIN.. VOCAL CHOP / UKG SYNTH
                playFredVocalChop(t);
                break;
        }

        // Live recording into sequencer
        if (state.isRecording && state.isPlaying) {
            const stepToRecord = (state.currentStep + 15) % 16;
            state.patterns[padIndex][stepToRecord] = 1;
            renderSequencerGrid();
        }
    }

    // 1. PUNCH KICK: Sine drop with fast pitch envelope + click
    function playPunchKick(t) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.frequency.setValueAtTime(140, t);
        osc.frequency.exponentialRampToValueAtTime(38, t + 0.12);

        gain.gain.setValueAtTime(1.0, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);

        osc.connect(gain);
        gain.connect(padsBus.in);

        osc.start(t);
        osc.stop(t + 0.36);
    }

    // 2. CRISP CLAP: Filtered white noise with multi-burst envelope
    function playCrispClap(t) {
        const bufferSize = ctx.sampleRate * 0.25;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        const noise = ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1400;
        filter.Q.value = 1.8;

        const gain = ctx.createGain();
        // Triple snap clap envelope
        gain.gain.setValueAtTime(0, t);
        gain.gain.setValueAtTime(0.8, t + 0.01);
        gain.gain.setValueAtTime(0.2, t + 0.015);
        gain.gain.setValueAtTime(0.9, t + 0.03);
        gain.gain.setValueAtTime(0.3, t + 0.035);
        gain.gain.setValueAtTime(1.0, t + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(padsBus.in);

        noise.start(t);
        noise.stop(t + 0.25);
    }

    // 3. ANALOG HAT: High-passed metallic tone
    function playAnalogHat(t) {
        const bufferSize = ctx.sampleRate * 0.08;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        const noise = ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = 8500;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.6, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(padsBus.in);

        noise.start(t);
        noise.stop(t + 0.08);
    }

    // 4. FRED AGAIN.. SIGNATURE VOCAL / CHORD CHOP
    // Rich harmonic vocal format formant filter synth
    function playFredVocalChop(t) {
        // Melodic notes sequence (Eb, G, Bb, C)
        const notes = [311.13, 392.00, 466.16, 523.25];
        const pitch = notes[Math.floor(Math.random() * notes.length)];

        // Dual saw oscillators for UK Garage lush thickness
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'sawtooth';
        osc2.type = 'sawtooth';
        osc1.frequency.setValueAtTime(pitch, t);
        osc2.frequency.setValueAtTime(pitch * 1.008, t); // Chorus detune

        // Formant filter (Vowel sound "AH/OH")
        const formant = ctx.createBiquadFilter();
        formant.type = 'bandpass';
        formant.frequency.setValueAtTime(950, t);
        formant.frequency.exponentialRampToValueAtTime(1400, t + 0.15);
        formant.Q.value = 4.5;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.9, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);

        osc1.connect(formant);
        osc2.connect(formant);
        formant.connect(gain);
        gain.connect(padsBus.in);

        osc1.start(t);
        osc2.start(t);
        osc1.stop(t + 0.46);
        osc2.stop(t + 0.46);
    }

    function generateFredVocalSample() {
        // Generates sample buffer for the preset demo playback
    }

    // --- SEQUENCER ENGINE ---
    function scheduler() {
        while (nextStepTime < ctx.currentTime + scheduleAheadTime) {
            scheduleStep(state.currentStep, nextStepTime);
            advanceStep();
        }
        timerID = setTimeout(scheduler, lookahead);
    }

    function scheduleStep(stepIndex, time) {
        // Trigger any active pads for this step
        for (let track = 0; track < 4; track++) {
            if (state.patterns[track][stepIndex]) {
                triggerInstrument(track, time);
            }
        }

        // Visual step highlight queue
        setTimeout(() => {
            if (!state.isPlaying) return;
            const allSteps = document.querySelectorAll('.seq-step');
            allSteps.forEach(s => s.classList.remove('playing'));
            const currentStepElem = document.querySelector(`.seq-step[data-step="${stepIndex}"]`);
            if (currentStepElem) currentStepElem.classList.add('playing');
            
            const barNum = Math.floor(stepIndex / 4) + 1;
            const subBeat = (stepIndex % 4) + 1;
            lcdBar.textContent = `BAR 01.${barNum}.${subBeat}`;
        }, (time - ctx.currentTime) * 1000);
    }

    function advanceStep() {
        const secondsPerBeat = 60.0 / state.bpm;
        const secondsPer16th = secondsPerBeat / 4.0;
        nextStepTime += secondsPer16th;
        state.currentStep = (state.currentStep + 1) % 16;
    }

    function startSequencer() {
        initAudioContext();
        if (state.isPlaying) return;
        state.isPlaying = true;
        state.currentStep = 0;
        nextStepTime = ctx.currentTime;
        scheduler();
        btnSeqPlay.classList.add('running');
        clockStatus.textContent = 'RUNNING';
        clockStatus.style.color = 'var(--te-neon)';
    }

    function stopSequencer() {
        state.isPlaying = false;
        clearTimeout(timerID);
        btnSeqPlay.classList.remove('running');
        btnSeqRec.classList.remove('recording');
        state.isRecording = false;
        document.querySelectorAll('.seq-step').forEach(s => s.classList.remove('playing'));
        clockStatus.textContent = 'STOPPED';
        clockStatus.style.color = 'var(--text-muted)';
    }

    // --- SPOTIFY AUDIO / TAB CAPTURE ---
    async function captureSpotifyAudio() {
        initAudioContext();
        try {
            // Prompts user to pick the Spotify Tab or Screen audio
            const stream = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: {
                    autoGainControl: false,
                    echoCancellation: false,
                    noiseSuppression: false
                }
            });

            const audioTracks = stream.getAudioTracks();
            if (audioTracks.length === 0) {
                alert("Please make sure to check 'Share tab audio' or 'Share system audio' when selecting your Spotify window!");
                return;
            }

            const liveSource = ctx.createMediaStreamSource(stream);
            liveSource.connect(mainBus.in);
            isLiveCapture = true;

            trackName.textContent = "LIVE INPUT: SPOTIFY STREAM (ACTIVE)";
            btnSpotifyCapture.classList.add('neon-btn');
            btnSpotifyCapture.innerHTML = '<span>🟢</span> SPOTIFY CONNECTED';
            clockStatus.textContent = 'SPOTIFY IN';
            lcdPresetTag.textContent = 'INPUT: LIVE SPOTIFY STREAM';
        } catch (err) {
            console.error("Spotify capture error:", err);
        }
    }

    // --- MULTI-BUS & HARDWARE KNOBS BINDING ---
    function updateKnobUI() {
        const cur = state.busSettings[state.activeBus];
        setKnobVisual('knob-bass', cur.bass, -15, 15);
        setKnobVisual('knob-mid', cur.mid, -15, 15);
        setKnobVisual('knob-treble', cur.treb, -15, 15);
        setKnobVisual('knob-filter', cur.filter, 200, 20000);
        setKnobVisual('knob-vol', cur.vol, 0, 2);

        document.getElementById('val-bass').textContent = `${cur.bass >= 0 ? '+' : ''}${cur.bass.toFixed(1)} dB`;
        document.getElementById('val-mid').textContent = `${cur.mid >= 0 ? '+' : ''}${cur.mid.toFixed(1)} dB`;
        document.getElementById('val-treble').textContent = `${cur.treb >= 0 ? '+' : ''}${cur.treb.toFixed(1)} dB`;
        document.getElementById('val-filter').textContent = cur.filter >= 19000 ? 'FLAT' : `${Math.round(cur.filter)} Hz`;
        document.getElementById('val-vol').textContent = `${Math.round(cur.vol * 100)}%`;

        // Update LCD footer
        lcdParam1.textContent = `BASS: ${cur.bass >= 0 ? '+' : ''}${cur.bass.toFixed(1)}dB`;
        lcdParam2.textContent = `MID: ${cur.mid >= 0 ? '+' : ''}${cur.mid.toFixed(1)}dB`;
        lcdParam3.textContent = `TREB: ${cur.treb >= 0 ? '+' : ''}${cur.treb.toFixed(1)}dB`;
        lcdParam4.textContent = `VOL: ${Math.round(cur.vol * 100)}%`;
    }

    function setKnobVisual(knobId, val, min, max) {
        const knob = document.getElementById(knobId);
        if (!knob) return;
        const pct = (val - min) / (max - min);
        const deg = -135 + (pct * 270);
        knob.style.transform = `rotate(${deg}deg)`;
        knob.setAttribute('data-val', val);
    }

    function applyParamToActiveBus(param, value) {
        state.busSettings[state.activeBus][param] = value;
        const targetBuses = state.activeBus === 'master' ? [masterBus] : (state.activeBus === 'main' ? [mainBus] : [padsBus]);

        targetBuses.forEach(b => {
            if (!b || !b.bass) return;
            switch (param) {
                case 'bass': b.bass.gain.value = value; break;
                case 'mid': b.mid.gain.value = value; break;
                case 'treb': b.treb.gain.value = value; break;
                case 'filter': b.filter.frequency.value = value; break;
                case 'vol': b.gain.gain.value = value; break;
            }
        });
        updateKnobUI();
    }

    // --- SETUP KNOB DRAGGING & WHEEL SCROLLING ---
    const knobs = document.querySelectorAll('.knob');
    knobs.forEach(knob => {
        let isDragging = false;
        let startY = 0;

        knob.addEventListener('mousedown', (e) => {
            initAudioContext();
            isDragging = true;
            startY = e.clientY;
            document.body.style.cursor = 'ns-resize';
        });

        // Hover direct scroll support
        knob.addEventListener('wheel', (e) => {
            e.preventDefault();
            initAudioContext();
            const min = parseFloat(knob.getAttribute('data-min'));
            const max = parseFloat(knob.getAttribute('data-max'));
            let val = parseFloat(knob.getAttribute('data-val'));
            const range = max - min;
            
            // Adjust value depending on scroll direction
            val += (e.deltaY > 0 ? -1 : 1) * (range * 0.05);
            if (val < min) val = min;
            if (val > max) val = max;

            let paramKey = 'bass';
            if (knob.id === 'knob-bass') paramKey = 'bass';
            if (knob.id === 'knob-mid') paramKey = 'mid';
            if (knob.id === 'knob-treble') paramKey = 'treb';
            if (knob.id === 'knob-filter') paramKey = 'filter';
            if (knob.id === 'knob-vol') paramKey = 'vol';

            applyParamToActiveBus(paramKey, val);
        }, { passive: false });

        window.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            const deltaY = startY - e.clientY;
            startY = e.clientY;

            const min = parseFloat(knob.getAttribute('data-min'));
            const max = parseFloat(knob.getAttribute('data-max'));
            let val = parseFloat(knob.getAttribute('data-val'));
            const range = max - min;
            val += deltaY * (range * 0.005);
            if (val < min) val = min;
            if (val > max) val = max;

            let paramKey = 'bass';
            if (knob.id === 'knob-bass') paramKey = 'bass';
            if (knob.id === 'knob-mid') paramKey = 'mid';
            if (knob.id === 'knob-treble') paramKey = 'treb';
            if (knob.id === 'knob-filter') paramKey = 'filter';
            if (knob.id === 'knob-vol') paramKey = 'vol';

            applyParamToActiveBus(paramKey, val);
        });

        window.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                document.body.style.cursor = 'default';
            }
        });
    });

    // Global scroll wheel listener for key modifiers
    window.addEventListener('wheel', (e) => {
        if (!state.activeKnobKey) return;
        e.preventDefault();
        initAudioContext();
        
        let knobId = 'knob-bass';
        if (state.activeKnobKey === 'bass') knobId = 'knob-bass';
        if (state.activeKnobKey === 'mid') knobId = 'knob-mid';
        if (state.activeKnobKey === 'treb') knobId = 'knob-treble';
        if (state.activeKnobKey === 'filter') knobId = 'knob-filter';
        if (state.activeKnobKey === 'vol') knobId = 'knob-vol';
        
        const knob = document.getElementById(knobId);
        if (!knob) return;
        
        const min = parseFloat(knob.getAttribute('data-min'));
        const max = parseFloat(knob.getAttribute('data-max'));
        let val = parseFloat(knob.getAttribute('data-val'));
        const range = max - min;
        
        val += (e.deltaY > 0 ? -1 : 1) * (range * 0.05);
        if (val < min) val = min;
        if (val > max) val = max;
        
        applyParamToActiveBus(state.activeKnobKey, val);
    }, { passive: false });

    // --- PUNCH-IN PERFORMANCE FX ACTIONS ---
    const fxActions = {
        lp: {
            on: () => {
                initAudioContext();
                document.getElementById('fx-lowpass').classList.add('active');
                if (masterBus && masterBus.filter) {
                    masterBus.filter.frequency.cancelScheduledValues(ctx.currentTime);
                    masterBus.filter.frequency.exponentialRampToValueAtTime(400, ctx.currentTime + 0.1);
                }
            },
            off: () => {
                document.getElementById('fx-lowpass').classList.remove('active');
                if (ctx && masterBus && masterBus.filter) {
                    masterBus.filter.frequency.cancelScheduledValues(ctx.currentTime);
                    masterBus.filter.frequency.exponentialRampToValueAtTime(20000, ctx.currentTime + 0.2);
                }
            }
        },
        repeat: {
            on: () => {
                initAudioContext();
                document.getElementById('fx-repeat').classList.add('active');
                triggerInstrument(0);
                triggerInstrument(3);
            },
            off: () => {
                document.getElementById('fx-repeat').classList.remove('active');
            }
        },
        tape: {
            on: () => {
                initAudioContext();
                document.getElementById('fx-tape').classList.add('active');
                audioPlayer.playbackRate = 0.5;
                if (masterBus && masterBus.gain) {
                    masterBus.gain.gain.cancelScheduledValues(ctx.currentTime);
                    masterBus.gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
                }
            },
            off: () => {
                document.getElementById('fx-tape').classList.remove('active');
                audioPlayer.playbackRate = 1.0;
                if (masterBus && masterBus.gain) {
                    masterBus.gain.gain.cancelScheduledValues(ctx.currentTime);
                    masterBus.gain.gain.value = state.busSettings.master.vol;
                }
            }
        },
        drive: {
            on: () => {
                initAudioContext();
                document.getElementById('fx-dist').classList.add('active');
                if (masterBus && masterBus.bass) masterBus.bass.gain.value = 12;
                if (masterBus && masterBus.gain) masterBus.gain.gain.value = 1.4;
            },
            off: () => {
                document.getElementById('fx-dist').classList.remove('active');
                if (masterBus && masterBus.bass) masterBus.bass.gain.value = state.busSettings.master.bass;
                if (masterBus && masterBus.gain) masterBus.gain.gain.value = state.busSettings.master.vol;
            }
        }
    };

    // UI Performance buttons bindings
    fxButtons.forEach(btn => {
        const fxType = btn.getAttribute('data-fx');
        btn.addEventListener('mousedown', () => fxActions[fxType].on());
        btn.addEventListener('mouseup', () => fxActions[fxType].off());
        btn.addEventListener('mouseleave', () => fxActions[fxType].off());
    });

    // --- RENDER 16-STEP SEQUENCER UI ---
    function renderSequencerGrid() {
        stepsContainer.innerHTML = '';
        for (let i = 0; i < 16; i++) {
            const step = document.createElement('div');
            step.className = `seq-step ${state.patterns[state.selectedTrack][i] ? 'active' : ''}`;
            step.setAttribute('data-step', i);
            step.innerHTML = `
                <span class="seq-step-num">${i + 1}</span>
                <div class="seq-step-led"></div>
            `;
            step.addEventListener('click', () => {
                initAudioContext();
                state.patterns[state.selectedTrack][i] = state.patterns[state.selectedTrack][i] ? 0 : 1;
                renderSequencerGrid();
            });
            stepsContainer.appendChild(step);
        }
    }

    // --- VU METER RENDER LOOP ---
    function renderVUMeter() {
        requestAnimationFrame(renderVUMeter);
        if (!ctx || !masterBus.analyser || !state.isPowered) {
            clearVU();
            return;
        }

        const dataArray = new Uint8Array(masterBus.analyser.frequencyBinCount);
        masterBus.analyser.getByteTimeDomainData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
            const amp = (dataArray[i] - 128) / 128.0;
            sum += amp * amp;
        }
        const rms = Math.sqrt(sum / dataArray.length);
        const level = Math.min(10, Math.floor(rms * 30));

        updateVUSegments(vuMeterL, level);
        updateVUSegments(vuMeterR, Math.max(0, level - (Math.random() > 0.5 ? 1 : 0)));
    }

    function updateVUSegments(container, level) {
        const segs = Array.from(container.querySelectorAll('.vu-seg')).reverse();
        segs.forEach((seg, idx) => {
            if (idx < level) seg.classList.add('active');
            else seg.classList.remove('active');
        });
    }

    function clearVU() {
        document.querySelectorAll('.vu-seg').forEach(s => s.classList.remove('active'));
    }

    // --- EVENT LISTENERS ---

    // Power Toggle
    powerSwitch.addEventListener('click', () => {
        state.isPowered = !state.isPowered;
        powerSwitch.classList.toggle('on', state.isPowered);
        powerLed.classList.toggle('active', state.isPowered);
        if (!state.isPowered) {
            stopSequencer();
            audioPlayer.pause();
            if (ctx) ctx.suspend();
        } else {
            initAudioContext();
        }
    });

    // Bus Selector Switch
    busButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            busButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.activeBus = btn.getAttribute('data-bus');

            if (state.activeBus === 'main') {
                busDesc.textContent = "Currently editing: MAIN TRACK (SPOTIFY / MP3)";
                lcdTargetTag.textContent = "BUS: [CH1: MAIN]";
            } else if (state.activeBus === 'pads') {
                busDesc.textContent = "Currently editing: CUSTOM 4-PAD DRUM / SYNTH BUS";
                lcdTargetTag.textContent = "BUS: [CH2: PADS]";
            } else {
                busDesc.textContent = "Currently editing: MASTER OUTPUT BUS";
                lcdTargetTag.textContent = "BUS: [MASTER ALL]";
            }
            updateKnobUI();
        });
    });

    // Track Selector for Sequencer
    trackButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            trackButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.selectedTrack = parseInt(btn.getAttribute('data-track'));
            const names = ['TRACK 1 [PUNCH KICK]', 'TRACK 2 [CRISP CLAP]', 'TRACK 3 [ANALOG HAT]', 'TRACK 4 [VOCAL / LEAD]'];
            seqCurTrack.textContent = `EDITING: ${names[state.selectedTrack]}`;
            renderSequencerGrid();
        });
    });

    // Pad Clicks
    pads.forEach(pad => {
        const idx = parseInt(pad.getAttribute('data-pad'));
        pad.addEventListener('mousedown', () => triggerInstrument(idx));
    });

    // Keyboard Hotkeys
    window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        const key = e.key.toLowerCase();
        
        // Pad triggers
        if (key === '1' || key === 'q') triggerInstrument(0);
        if (key === '2' || key === 'w') triggerInstrument(1);
        if (key === '3' || key === 'e') triggerInstrument(2);
        if (key === '4' || key === 'r') triggerInstrument(3);
        
        // Play/Pause sequencer
        if (key === ' ') {
            e.preventDefault();
            state.isPlaying ? stopSequencer() : startSequencer();
        }

        // Punch-in FX key presses
        if (key === 'z') fxActions.lp.on();
        if (key === 'x') fxActions.repeat.on();
        if (key === 'c') fxActions.tape.on();
        if (key === 'v') fxActions.drive.on();

        // Knob key scrolling modifiers
        if (key === 'b') state.activeKnobKey = 'bass';
        if (key === 'm') state.activeKnobKey = 'mid';
        if (key === 't') state.activeKnobKey = 'treb';
        if (key === 'f') state.activeKnobKey = 'filter';
        if (key === 'g') state.activeKnobKey = 'vol';
    });

    window.addEventListener('keyup', (e) => {
        const key = e.key.toLowerCase();

        // Punch-in FX key releases
        if (key === 'z') fxActions.lp.off();
        if (key === 'x') fxActions.repeat.off();
        if (key === 'c') fxActions.tape.off();
        if (key === 'v') fxActions.drive.off();

        // Knob key releases
        if (['b', 'm', 't', 'f', 'g'].includes(key)) {
            if (state.activeKnobKey === 'bass' && key === 'b') state.activeKnobKey = null;
            if (state.activeKnobKey === 'mid' && key === 'm') state.activeKnobKey = null;
            if (state.activeKnobKey === 'treb' && key === 't') state.activeKnobKey = null;
            if (state.activeKnobKey === 'filter' && key === 'f') state.activeKnobKey = null;
            if (state.activeKnobKey === 'vol' && key === 'g') state.activeKnobKey = null;
        }
    });

    // Sequencer Transport
    btnSeqPlay.addEventListener('click', startSequencer);
    btnSeqStop.addEventListener('click', stopSequencer);
    btnSeqRec.addEventListener('click', () => {
        state.isRecording = !state.isRecording;
        btnSeqRec.classList.toggle('recording', state.isRecording);
        if (state.isRecording && !state.isPlaying) startSequencer();
    });
    btnSeqClear.addEventListener('click', () => {
        state.patterns[state.selectedTrack] = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
        renderSequencerGrid();
    });

    // Spotify Inputs
    btnSpotifyCapture.addEventListener('click', captureSpotifyAudio);

    audioFileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
            initAudioContext();
            audioPlayer.src = URL.createObjectURL(file);
            trackName.textContent = `FILE: ${file.name.toUpperCase()}`;
            lcdPresetTag.textContent = `TRACK: ${file.name.slice(0, 16)}`;
            audioPlayer.play();
            btnPlaySource.textContent = '❚❚';
        }
    });

    btnPlaySource.addEventListener('click', () => {
        initAudioContext();
        if (audioPlayer.paused) {
            audioPlayer.play();
            btnPlaySource.textContent = '❚❚';
        } else {
            audioPlayer.pause();
            btnPlaySource.textContent = '▶';
        }
    });

    audioPlayer.addEventListener('timeupdate', () => {
        if (!audioPlayer.duration) return;
        const pct = (audioPlayer.currentTime / audioPlayer.duration) * 100;
        progressBar.style.width = `${pct}%`;
        const curM = Math.floor(audioPlayer.currentTime / 60);
        const curS = Math.floor(audioPlayer.currentTime % 60).toString().padStart(2, '0');
        const durM = Math.floor(audioPlayer.duration / 60);
        const durS = Math.floor(audioPlayer.duration % 60).toString().padStart(2, '0');
        timeDisplay.textContent = `${curM}:${curS} / ${durM}:${durS}`;
    });

    // Progress Bar Click Seek
    progressContainer.addEventListener('click', (e) => {
        if (!audioPlayer.duration) return;
        const rect = progressContainer.getBoundingClientRect();
        const clickPos = (e.clientX - rect.left) / rect.width;
        audioPlayer.currentTime = clickPos * audioPlayer.duration;
    });

    // Initial Renders
    renderSequencerGrid();
    updateKnobUI();
});
