import * as THREE from 'three';

/**
 * Фотостудия для слоя «Тело»: вместо неба — тёмная комната с тремя большими
 * софтбоксами. Нужна ради отражений: блик окна в глазах, мягкие полосы света
 * на коже и влажных тканях. Без неё живое выглядит пластиком.
 */
export function buildStudio(gl) {
    const scene = new THREE.Scene();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const wall = new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: new THREE.Color(0.5, 0.52, 0.56) });
    const room = new THREE.Mesh(box, wall);
    room.scale.set(24, 16, 24);
    scene.add(room);
    const floor = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 0.31, 0.31) }));
    floor.scale.set(24, 0.2, 24); floor.position.y = -7.8;
    scene.add(floor);
    const panel = (x, y, z, w, h, k, tint) => {
        const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(k) }));
        m.position.set(x, y, z); m.scale.set(w, h, 0.1); m.lookAt(0, 0, 0);
        scene.add(m);
    };
    panel(7, 5, 6.5, 5, 7, 7, '#fff1e2');
    panel(-8, 2.5, 6, 3, 8, 2.4, '#e4ecff');
    panel(-5, 5, -9, 4, 8, 5, '#dbe8ff');
    panel(0, 7.8, 0, 9, 9, 1.8, '#ffffff');
    const pmrem = new THREE.PMREMGenerator(gl);
    const target = pmrem.fromScene(scene, 0.02);
    pmrem.dispose();
    scene.traverse((o) => o.material?.dispose());
    box.dispose();
    return target;
}
