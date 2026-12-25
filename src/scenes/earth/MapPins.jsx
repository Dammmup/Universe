import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { latLonToVec3, surfaceQuaternion } from '../../lib/geo';
import { mapAnchors } from '../../lib/mapAnchors';
import { ADD, useGeometry, useShader } from '../cosmos/kit';

const vertex = /* glsl */ `
varying vec2 vAt;
void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/** Точка места: ядро и круги, расходящиеся по земле. */
const fragment = /* glsl */ `
uniform vec3 uTone; uniform float uTime; uniform float uHeld; uniform float uLot;
varying vec2 vAt;
void main() {
    float r = length(vAt); float px = fwidth(r);
    float wave = fract(uTime * mix(0.32, 0.7, uHeld) + uLot);
    float ring = exp(-pow((r - wave * 0.92) / max(0.035, px), 2.0)) * (1.0 - wave) * (1.0 - wave);
    float still = exp(-pow((r - 0.27) / max(0.028, px * 0.8), 2.0));
    float core = exp(-r * r * 140.0) * 1.8 + exp(-r * r * 26.0) * 0.28;
    vec3 c = uTone * (ring * (0.8 + uHeld) + still * (0.55 + 0.9 * uHeld) + core);
    gl_FragColor = vec4(c * smoothstep(1.0, 0.9, r), 1.0);
    #include <colorspace_fragment>
}`;

function Pin({ place, radius, order }) {
    const enterLocation = useStore((s) => s.enterLocation);
    const spot = useMemo(() => {
        const at = latLonToVec3(place.lat, place.lon, radius * 1.012);
        return { at, turn: surfaceQuaternion(at, new THREE.Quaternion()) };
    }, [place, radius]);
    const plate = useGeometry(() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), []);
    const material = useShader(() => ({
        ...ADD, vertexShader: vertex, fragmentShader: fragment,
        uniforms: { uTone: { value: new THREE.Color(place.accent) }, uHeld: { value: 0 }, uLot: { value: order * 0.37 } },
    }), [place, order]);
    const root = useRef(); const world = useMemo(() => new THREE.Vector3(), []);
    useEffect(() => () => { delete mapAnchors.at[place.id]; }, [place]);

    useFrame(({ camera, size, clock }, delta) => {
        const held = mapAnchors.held === place.id; const u = material.uniforms;
        u.uTime.value = clock.elapsedTime;
        u.uHeld.value = THREE.MathUtils.damp(u.uHeld.value, held ? 1 : 0, 7, Math.min(delta, 0.1));
        root.current.scale.setScalar(0.62 + 0.3 * u.uHeld.value);
        root.current.getWorldPosition(world);
        const far = camera.position.length();
        const face = world.dot(camera.position) / (world.length() * far) - radius / far;
        world.project(camera);
        const p = (mapAnchors.at[place.id] ??= {});
        p.x = (world.x * 0.5 + 0.5) * size.width; p.y = (0.5 - world.y * 0.5) * size.height; p.face = face;
    });

    const hold = (id) => { mapAnchors.held = id; mapAnchors.notify?.(id); document.body.style.cursor = id ? 'pointer' : 'auto'; };
    return (
        <group ref={root} position={spot.at} quaternion={spot.turn}>
            <mesh geometry={plate} material={material} renderOrder={4} raycast={() => null} />
            <mesh
                visible={false}
                onClick={(e) => { if (e.delta > 8) return; e.stopPropagation(); enterLocation(place.id); }}
                onPointerOver={(e) => { e.stopPropagation(); hold(place.id); }}
                onPointerOut={() => hold(null)}
            >
                <sphereGeometry args={[1.5, 8, 6]} />
            </mesh>
        </group>
    );
}

/** Точки мест на глобусе. Их место на экране читают окна (components/MapLenses). */
export default function MapPins({ places, radius }) {
    const centre = useMemo(() => new THREE.Vector3(), []);
    useFrame(({ camera, size }) => {
        const { disc } = mapAnchors; const far = camera.position.length();
        centre.set(0, 0, 0).project(camera);
        disc.x = (centre.x * 0.5 + 0.5) * size.width; disc.y = (0.5 - centre.y * 0.5) * size.height;
        disc.r = (Math.tan(Math.asin(Math.min(0.99, radius / far))) * size.height) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
        mapAnchors.draw?.();
    });
    return <>{places.map((p, i) => <Pin key={p.id} place={p} radius={radius} order={i} />)}</>;
}
