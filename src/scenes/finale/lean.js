import * as THREE from 'three';

const SIDE = new THREE.Vector3();
/** Наклоняет круг диорамы к зрителю, с какой бы стороны он ни смотрел. */
export function lean(group, camera, angle) {
    const a = Math.atan2(camera.position.x, camera.position.z);
    group.quaternion.setFromAxisAngle(SIDE.set(Math.cos(a), 0, -Math.sin(a)), angle);
}
