document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const powerSwitch = document.getElementById('power-switch');
    const powerLed = document.getElementById('power-led');
    const inJack = document.getElementById('in-jack');
    const outJack = document.getElementById('out-jack');
    
    const audioUpload = document.getElementById('audio-upload');
    const audioPlayer = document.getElementById('audio-player');
    
    const vuSegments = document.querySelectorAll('.vu-segment');

    // State
    let isPoweredOn = false;
    let audioContext = null;
    let sourceNode = null;
    
    // Nodes
    let bassEQ, midEQ, trebleEQ, pannerNode, masterVolume, analyser;
    let animationId;

    // --- Audio Pipeline Setup ---
    function initAudio() {
        if (!audioContext) {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
            
            // 1. Create Source
            // Try block added because media element source can only be created once per media element
            try {
                sourceNode = audioContext.createMediaElementSource(audioPlayer);
            } catch (e) {
                console.log("Source node already exists");
            }
            
            // 2. Baxandall 3-Band EQ (LowShelf, Peaking, HighShelf)
            bassEQ = audioContext.createBiquadFilter();
            bassEQ.type = 'lowshelf';
            bassEQ.frequency.value = 150; // As per PDF
            
            midEQ = audioContext.createBiquadFilter();
            midEQ.type = 'peaking';
            midEQ.frequency.value = 1000;
            midEQ.Q.value = 1.0; // Gentle bell curve
            
            trebleEQ = audioContext.createBiquadFilter();
            trebleEQ.type = 'highshelf';
            trebleEQ.frequency.value = 4000; // As per PDF

            // 3. Balance (StereoPanner)
            pannerNode = audioContext.createStereoPanner();

            // 4. Master Volume
            masterVolume = audioContext.createGain();
            
            // 5. VU Meter Analyser
            analyser = audioContext.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.8; // Gives the LEDs a slightly sluggish, realistic response

            // 6. Connect Pipeline
            sourceNode
                .connect(bassEQ)
                .connect(midEQ)
                .connect(trebleEQ)
                .connect(pannerNode)
                .connect(masterVolume)
                .connect(analyser)
                .connect(audioContext.destination);

            // Sync initial knob values
            updateNodeFromKnob('knob-bass', bassEQ.gain);
            updateNodeFromKnob('knob-mid', midEQ.gain);
            updateNodeFromKnob('knob-treble', trebleEQ.gain);
            updateNodeFromKnob('knob-balance', pannerNode.pan);
            updateNodeFromKnob('knob-volume', masterVolume.gain);
        }
        
        if (audioContext.state === 'suspended') {
            audioContext.resume();
        }
    }

    // --- Interactions ---

    // Power Switch
    powerSwitch.addEventListener('click', () => {
        isPoweredOn = !isPoweredOn;
        if (isPoweredOn) {
            powerSwitch.classList.add('on');
            powerLed.classList.add('active');
            initAudio();
            drawVUMeter();
            if(!audioPlayer.paused) {
                audioContext.resume();
            }
        } else {
            powerSwitch.classList.remove('on');
            powerLed.classList.remove('active');
            cancelAnimationFrame(animationId);
            clearVUMeter();
            if(audioContext) {
                audioContext.suspend();
            }
        }
    });

    // File Upload handling
    audioUpload.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
            const fileURL = URL.createObjectURL(file);
            audioPlayer.src = fileURL;
            inJack.classList.add('connected');
            outJack.classList.add('connected');
            
            if (isPoweredOn && !audioContext) {
                initAudio();
            }
        }
    });

    // --- Knob Logic ---
    const knobs = document.querySelectorAll('.knob');
    
    knobs.forEach(knob => {
        let isDragging = false;
        let startY = 0;
        let currentVal = parseFloat(knob.getAttribute('data-val'));
        const minVal = parseFloat(knob.getAttribute('data-min'));
        const maxVal = parseFloat(knob.getAttribute('data-max'));
        
        // Setup initial rotation
        updateKnobVisual(knob, currentVal, minVal, maxVal);

        knob.addEventListener('mousedown', (e) => {
            isDragging = true;
            startY = e.clientY;
            document.body.style.cursor = 'ns-resize';
        });

        window.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            
            const deltaY = startY - e.clientY;
            startY = e.clientY;
            
            // Adjust sensitivity
            const range = maxVal - minVal;
            const sensitivity = range * 0.005; 
            
            currentVal += deltaY * sensitivity;
            
            // Clamp
            if (currentVal < minVal) currentVal = minVal;
            if (currentVal > maxVal) currentVal = maxVal;
            
            knob.setAttribute('data-val', currentVal);
            updateKnobVisual(knob, currentVal, minVal, maxVal);
            applyKnobValueToAudio(knob.id, currentVal);
        });

        window.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                document.body.style.cursor = 'default';
            }
        });
    });

    function updateKnobVisual(knob, val, min, max) {
        // Map value to degrees: -135 to 135
        const pct = (val - min) / (max - min);
        const deg = -135 + (pct * 270);
        knob.style.transform = `rotate(${deg}deg)`;
    }

    function updateNodeFromKnob(knobId, audioParam) {
        if (!audioParam) return;
        const knob = document.getElementById(knobId);
        const val = parseFloat(knob.getAttribute('data-val'));
        audioParam.value = val;
    }

    function applyKnobValueToAudio(knobId, val) {
        if (!isPoweredOn || !audioContext) return;
        
        switch (knobId) {
            case 'knob-bass':
                bassEQ.gain.value = val;
                break;
            case 'knob-mid':
                midEQ.gain.value = val;
                break;
            case 'knob-treble':
                trebleEQ.gain.value = val;
                break;
            case 'knob-balance':
                pannerNode.pan.value = val;
                break;
            case 'knob-volume':
                masterVolume.gain.value = val;
                break;
        }
    }

    // --- VU Meter Logic ---
    function drawVUMeter() {
        if (!isPoweredOn || !analyser) return;

        animationId = requestAnimationFrame(drawVUMeter);

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteTimeDomainData(dataArray);

        // Calculate RMS (Root Mean Square) for volume level
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
            const amplitude = (dataArray[i] - 128) / 128.0;
            sum += amplitude * amplitude;
        }
        const rms = Math.sqrt(sum / dataArray.length);
        
        // Map RMS (0 to ~0.5) to LED segments (0 to 10)
        // Adjust the multiplier to change VU sensitivity based on the Rref equivalent in the PDF
        const sensitivity = 25; 
        const level = Math.min(10, Math.floor(rms * sensitivity));

        vuSegments.forEach((segment, index) => {
            if (index < level) {
                segment.classList.add('active');
            } else {
                segment.classList.remove('active');
            }
        });
    }

    function clearVUMeter() {
        vuSegments.forEach(seg => seg.classList.remove('active'));
    }
});
