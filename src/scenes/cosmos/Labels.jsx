import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { SUN_RADIUS, bodyById } from '../../data/skyPlan';
import { ARROW, LABELS, arrange, onScreen, pinned, wallsOf, wordsOf } from '../../lib/skyLabels';
import { toHud } from '../../lib/optics';
import { off, pick } from './kit';

const A = new THREE.Vector3(); const RIGHT = new THREE.Vector3(); const UP = new THREE.Vector3(); const RAY = new THREE.Vector3(); const AHEAD = new THREE.Vector3();

/** Заслонено ли тело чем-то круглым: Солнцем или планетой ближе него. */
function hidden(point, id, eye, sky) {
    const away = RAY.subVectors(point, eye).length(); RAY.divideScalar(away);
    return LABELS.some((l) => {
        if (l.near || l.at || l.id === id || !sky.pos[l.id] || l.id === 'comet') return false;
        A.subVectors(sky.pos[l.id], eye); const along = A.dot(RAY); const size = l.id === 'sun' ? SUN_RADIUS : bodyById(l.id).radius;
        return along > 0 && along < away - size && A.lengthSq() - along * along < size * size * 0.9;
    });
}

export function Labels({ sky, far, lane, reversed, active, narrow, onSelect }) {
    const groups = useRef({}); const state = useRef({ keep: {}, plan: {}, tick: 0, shown: {} });
    const texts = useMemo(() => Object.fromEntries(LABELS.map((l) => [l.id, wordsOf(l, { flipped: !!reversed[l.factor], narrow, alone: active === 'gravity' })])), [reversed, active, narrow]);

    useFrame(({ camera, size, controls }, delta) => {
        const s = state.current; const eye = camera.position; const px = size.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
        RIGHT.setFromMatrixColumn(camera.matrixWorld, 0); UP.setFromMatrixColumn(camera.matrixWorld, 1); camera.getWorldDirection(AHEAD);
        const at = (l) => (l.id === 'galaxy' ? RAY.copy(lane).multiplyScalar(400).add(eye) : sky.pos[l.at ?? l.id] ?? far[l.id]);
        s.tick += 1;
        if (s.tick % 5 === 1) {
            const items = []; const nearEarth = eye.distanceTo(sky.pos.earth) < 24;
            // Стрелки к ушедшим телам — только в общем виде: вблизи они заслонили бы то, на что смотрят
            const wide = !active && eye.length() > 50;
            LABELS.forEach((l) => {
                if (l.near && !nearEarth) return;
                const p = new THREE.Vector3().copy(at(l)); const away = p.distanceTo(eye);
                const { x, y, out } = onScreen(p.clone().project(camera), size.width, size.height); const pin = wide && pinned(l);
                if (out && !pin) return;
                if (!out && l.id !== 'sun' && l.id !== 'wind' && hidden(p, l.id === 'moon' ? 'earth' : l.at ?? l.id, eye, sky)) return;
                const r = (l.r / Math.sqrt(Math.max(away * away - l.r * l.r, 0.01))) * px;
                // Мелочь вдали и гигант во весь кадр в подписи не нуждаются
                if (!out && r > size.height * 0.75) return;
                items.push({ id: l.id, x, y, r, w: texts[l.id].w, h: texts[l.id].h, bright: l.id === 'sun', rank: l.factor === active ? -1 : l.rank, prefer: l.prefer, reach: l.reach, pin, out });
            });
            const { width, height } = size;
            s.plan = arrange(items, { width, height, walls: wallsOf(width, height, narrow, !!active), keep: s.keep });
            s.keep = Object.fromEntries(Object.entries(s.plan).map(([id, v]) => [id, v.side]));
        }
        LABELS.forEach((l) => {
            const g = groups.current[l.id]; if (!g) return;
            const now = (s.shown[l.id] ??= { x: 0, y: 0, on: 0, edge: false }); let to = s.plan[l.id];
            // Из кадра к краю и обратно — через затухание, а не полётом через экран
            if (to && (to.side === 'edge') !== now.edge) { if (now.on < 0.03) { now.edge = !now.edge; now.on = 0; } else to = null; }
            const k = 1 - Math.exp(-Math.min(delta, 0.1) * 7);
            if (to) { if (now.on < 0.02) { now.x = to.x; now.y = to.y; } now.x += (to.x - now.x) * k; now.y += (to.y - now.y) * k; }
            now.on += ((to && controls ? 1 : 0) - now.on) * k;
            g.visible = now.on > 0.02; if (!g.visible) return;
            const arrow = l.factor && (g.userData.arrow ??= g.getObjectByName('arrow')); if (arrow) { arrow.visible = now.edge; arrow.material.opacity = now.on * 0.9; }
            if (now.edge) {
                const step = 20 / px; const { w, h } = texts[l.id];
                g.position.copy(eye).addScaledVector(AHEAD, 20).addScaledVector(RIGHT, (now.x - size.width / 2) * step).addScaledVector(UP, (size.height / 2 - now.y) * step); g.quaternion.copy(camera.quaternion); g.scale.setScalar(step);
                if (to) { const cos = Math.cos(to.turn); const sin = Math.sin(to.turn); arrow.rotation.z = -to.turn; arrow.position.set(to.upright ? 0 : Math.sign(cos) * (w / 2 + ARROW / 2), to.upright ? -Math.sign(sin) * (h / 2 + ARROW / 2) : 0, 0); }
            } else {
                const p = A.copy(at(l)); const unit = Math.abs(RAY.subVectors(p, eye).dot(AHEAD)) / px;
                g.position.copy(p).addScaledVector(RIGHT, now.x * unit).addScaledVector(UP, -now.y * unit); g.quaternion.copy(camera.quaternion); g.scale.setScalar(unit);
            }
            g.children.forEach((c) => { if ('fillOpacity' in c) { c.fillOpacity = now.on; c.outlineOpacity = now.on; } });
        });
    });

    return LABELS.map((l) => <Label key={l.id} ref={(g) => { groups.current[l.id] = g; }} label={l} text={texts[l.id]} flipped={!!reversed[l.factor]} active={active === l.factor && !!l.factor} onSelect={onSelect} />);
}

/** Луч мыши видит и скрытые предметы: погасшая подпись ловила бы чужой клик. */
function ifShown(ray, hits) { if (this.parent.visible) THREE.Mesh.prototype.raycast.call(this, ray, hits); }

const Label = React.forwardRef(function Label({ label, text, flipped, active, onSelect }, ref) {
    const root = useRef();
    useLayoutEffect(() => { toHud(root.current); });
    const { big, small } = text; const top = text.h / 2;
    return (
        <group ref={(g) => { root.current = g; ref(g); }} visible={false}>
            <Text material-depthTest={false} font="/Roboto-Regular.ttf" position={[0, top, 0]} fontSize={big} letterSpacing={0.14} color={active ? '#ffffff' : label.factor ? '#dfe6f2' : '#8f9bb0'} anchorX="center" anchorY="top" outlineColor="#02040a" outlineWidth={big * 0.1} outlineBlur={big * 0.3} renderOrder={30} raycast={off}>
                {text.name}
            </Text>
            {text.sub && <Text material-depthTest={false} font="/Roboto-Regular.ttf" position={[0, top - big * 1.28, 0]} fontSize={small} letterSpacing={0.03} color={flipped ? '#8fd0ff' : '#f0bd86'} anchorX="center" anchorY="top" outlineColor="#02040a" outlineWidth={small * 0.1} outlineBlur={small * 0.3} renderOrder={30} raycast={off}>
                {text.sub}
            </Text>}
            {label.factor && <mesh name="arrow" visible={false} scale={[1.55, 0.8, 1]} renderOrder={30} raycast={off}><circleGeometry args={[5, 3]} /><meshBasicMaterial color="#f0bd86" transparent depthTest={false} depthWrite={false} toneMapped={false} /></mesh>}
            {label.factor && <mesh visible={false} scale={[text.w + 8, text.h + 8, 1]} raycast={ifShown} {...pick(onSelect, label.factor)}><planeGeometry /></mesh>}
        </group>
    );
});
