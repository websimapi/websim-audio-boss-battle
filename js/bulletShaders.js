export const vertexShader = `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

export const fragmentShader = `
    uniform vec3 u_color;
    uniform float u_time;
    uniform float u_intensity;
    uniform float u_bass;
    uniform float u_treble;

    varying vec2 vUv;

    // Simple pseudo-random number generator
    float random(vec2 st) {
        return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);
    }

    // Simple noise function
    float noise(vec2 st) {
        vec2 i = floor(st);
        vec2 f = fract(st);

        float a = random(i);
        float b = random(i + vec2(1.0, 0.0));
        float c = random(i + vec2(0.0, 1.0));
        float d = random(i + vec2(1.0, 1.0));

        // Smooth interpolation (smoothstep)
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }


    void main() {
        // Calculate distance from center (0.5, 0.5) in UV space
        float dist = distance(vUv, vec2(0.5));

        // Create a soft edge, discard fragments outside the circle
        float edgeFactor = 1.0 - smoothstep(0.45, 0.5, dist); // Slightly softer edge
        if (edgeFactor < 0.001) discard;

        // --- Effects based on audio ---
        // Pulsating core effect
        float pulseSpeed = 4.0 + u_bass * 12.0 + u_intensity * 4.0; // Speed linked to bass and intensity
        float pulseMagnitude = 0.1 + u_bass * 0.3;                  // Magnitude linked to bass
        // More complex pulse shape
        float pulse = pow(max(0.0, 1.0 - dist * 2.0), 2.5) * pulseMagnitude * (0.6 + sin(u_time * pulseSpeed) * 0.4 + cos(u_time * pulseSpeed * 0.7) * 0.1);

        // Noise / energy effect
        float noiseFreq = 5.0 + u_treble * 15.0;                    // Frequency linked to treble
        float noiseSpeed = 0.5 + u_intensity * 1.0;                 // Speed linked to intensity
        float noiseVal = noise(vUv * noiseFreq + vec2(u_time * noiseSpeed, -u_time * noiseSpeed * 0.5));
        // Noise intensity based on distance from center and audio levels
        float noiseIntensity = pow(max(0.0, 1.0 - dist * 1.5), 2.0) * (0.1 + u_intensity * 0.25) * (0.5 + u_bass * 0.5);
        vec3 noiseColor = vec3(noiseVal * noiseIntensity);

        // Combine base color with effects
        vec3 finalColor = u_color;
        finalColor += vec3(pulse * 1.8);                      // Add pulse color (bright white)
        finalColor += noiseColor * vec3(1.1, 1.1, 1.2);       // Add noise color (slightly blueish tint)

        // Calculate final opacity based on edge softness and intensity
        float opacity = edgeFactor * (0.65 + u_intensity * 0.35); // Base opacity + boost from intensity

        gl_FragColor = vec4(finalColor, opacity);
    }
`;