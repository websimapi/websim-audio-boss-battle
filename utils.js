import * as THREE from 'three';

export function calculateIntensity(dataArray) {
    if (!dataArray || dataArray.length === 0) return 0;
    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i];
    }
    // Normalize intensity (average value) - scale as needed for gameplay
    return (sum / dataArray.length);
}

export function getCameraVisibleBounds(camera, margin = 0) {
    if (!camera) return { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } };

    // Ensure the camera's matrix world is up to date
    camera.updateMatrixWorld();

    const vFOV = THREE.MathUtils.degToRad(camera.fov);
    // Calculate height at the plane z=0 (where the player/boss likely are)
    // The distance is the absolute Z position of the camera if it's looking towards negative Z
    const distance = Math.abs(camera.position.z);
    const height = 2 * Math.tan(vFOV / 2) * distance;
    const width = height * camera.aspect;

    // The center is typically (0, 0) in this setup, adjust if camera moves
    const centerX = 0; // Assuming camera looks at origin
    const centerY = 0;

    return {
        min: { x: centerX - width / 2 - margin, y: centerY - height / 2 - margin },
        max: { x: centerX + width / 2 + margin, y: centerY + height / 2 + margin }
    };
}