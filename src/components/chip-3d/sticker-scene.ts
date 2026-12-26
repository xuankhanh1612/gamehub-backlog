/**
 * The 3D view of the sticker preview (docs/nghiep-vu/142-xem-truoc-in-sticker.md):
 * three target objects — Laptop, Điện Thoại, hộp — drawn in plain three.js, loaded
 * only when the player opens the preview. A sticker dragged from the inventory is
 * placed on the object's surface and shown as it would print. Stores nothing: the
 * placed stickers live in React (src/components/chip-3d/sticker-stage.tsx) and this
 * scene just draws them and reports where the player drops.
 *
 * Each target object has a stickerable surface (the laptop's lid, the phone's back,
 * the box's four sides). A raycast against those surfaces turns a drop into a local
 * position and normal on the object, which the stage turns into a PlacedSticker.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { TARGET_OBJECTS, type PlacedSticker, type TargetObject } from '@/src/lib/chip/sticker-preview';

export type StickerLayout = 'sticker';

/** One stickerable face of a target object: a mesh and its outward normal. */
interface Surface {
    mesh: THREE.Mesh;
    normal: THREE.Vector3;
}

/** One target object: its group and its stickerable surfaces. */
interface TargetObject3D {
    id: TargetObject;
    group: THREE.Group;
    surfaces: Surface[];
}

const PI = Math.PI;
const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.25, ...extra });
const glow = (color: number) => mat(color, { emissive: color, emissiveIntensity: 1.1 });
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const cyl = (a: number, b: number, h: number, open = false) => new THREE.CylinderGeometry(a, b, h, 28, 1, open);

/** A drop on a surface, in the object's own local frame. */
export interface DropHit {
    target: TargetObject;
    x: number;
    y: number;
    z: number;
    /** Outward normal, in the object's local frame. */
    nx: number;
    ny: number;
    nz: number;
}

export function createStickerScene(
    canvas: HTMLCanvasElement,
    onDrop: (hit: DropHit, size: number) => void,
    onPickSticker: (id: string | null) => void,
) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070a1f);
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 300);
    scene.add(new THREE.HemisphereLight(0x9db4ff, 0x2a1430, 2));
    const key = new THREE.DirectionalLight(0xffdcb0, 2.8);
    key.position.set(8, 14, 9);
    const rim = new THREE.DirectionalLight(0x4f7bff, 1.6);
    rim.position.set(-9, 5, -8);
    scene.add(key, rim);

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
        const o = new THREE.Mesh(geo, m);
        o.position.set(x, y, z);
        parent.add(o);
        return o;
    };

    // Stars, the same field as the other Chip scenes.
    const stars: number[] = [];
    for (let i = 0; i < 1800; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(60 + Math.random() * 60);
        stars.push(v.x, v.y, v.z);
    }
    const starGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
    const starField = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 0.3, color: 0xcfd9ff }));
    scene.add(starField);

    add(scene, cyl(7, 7.6, 0.4), mat(0x141b40, { roughness: 0.85 }), 0, -2.4, 0);
    add(scene, new THREE.TorusGeometry(6.9, 0.04, 10, 72), glow(0xf97316), 0, -2.18, 0).rotation.x = PI / 2;
    add(scene, new THREE.TorusGeometry(4.3, 0.04, 10, 72), glow(0x2563eb), 0, -2.18, 0).rotation.x = PI / 2;

    // ── The three target objects ───────────────────────────────────────────────────
    const targets: TargetObject3D[] = [];

    const register = (id: TargetObject, group: THREE.Group, surfaces: Surface[]) => {
        targets.push({ id, group, surfaces });
        scene.add(group);
    };

    // Laptop: a base and an open lid. The lid's top face is the stickerable surface.
    const laptop = new THREE.Group();
    laptop.position.set(-3.4, -1.2, 0);
    laptop.rotation.y = 0.5;
    add(laptop, box(3.2, 0.16, 2.2), mat(0xdad7d0, { metalness: 0.6, roughness: 0.3 }), 0, 0, 0);
    const lid = add(laptop, box(3.1, 0.08, 2.1), mat(0xe6e8ed, { metalness: 0.5, roughness: 0.35 }), 0, 0.1, -1.0);
    lid.rotation.x = -1.15;
    add(laptop, box(3.0, 0.02, 2.0), mat(0x121317, { roughness: 0.2 }), 0, 0.12, -0.95).rotation.x = -1.15;
    // The stickerable face: a plane on the lid, oriented with the lid's own rotation.
    const lidFace = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.0), mat(0xeceef5, { metalness: 0.4, roughness: 0.4 }));
    lidFace.position.set(0, 0.13, -1.0);
    lidFace.rotation.copy(lid.rotation);
    lidFace.rotation.x = lid.rotation.x;
    laptop.add(lidFace);
    const lidNormalLocal = new THREE.Vector3(0, 1, 0).applyQuaternion(lidFace.quaternion);
    register('laptop', laptop, [{ mesh: lidFace, normal: lidNormalLocal }]);

    // Phone: a thin slab standing on the floor. The back face is the stickerable surface.
    const phone = new THREE.Group();
    phone.position.set(0.2, -0.9, 0.4);
    phone.rotation.y = -0.4;
    add(phone, box(0.75, 1.5, 0.08), mat(0xdad7d0, { metalness: 0.7, roughness: 0.25 }), 0, 0, 0);
    add(phone, box(0.68, 1.4, 0.02), mat(0x0f1013, { roughness: 0.15 }), 0, 0, 0.045);
    add(phone, cyl(0.06, 0.06, 0.04), mat(0x162238, { metalness: 0.8 }), 0, 0.5, 0.05).rotation.x = PI / 2;
    const phoneBack = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.45), mat(0xe6e8ed, { metalness: 0.5, roughness: 0.35 }));
    phoneBack.position.set(0, 0, -0.045);
    phoneBack.rotation.y = PI;
    phone.add(phoneBack);
    const phoneNormalLocal = new THREE.Vector3(0, 0, -1).applyQuaternion(phoneBack.quaternion);
    register('phone', phone, [{ mesh: phoneBack, normal: phoneNormalLocal }]);

    // Box: a cardboard carton. All four vertical sides are stickerable.
    const boxGroup = new THREE.Group();
    boxGroup.position.set(3.4, -1.2, 0);
    boxGroup.rotation.y = -0.6;
    add(boxGroup, box(1.5, 1.2, 1.2), mat(0xd9b27a, { roughness: 0.85 }), 0, 0, 0);
    add(boxGroup, box(1.52, 0.12, 1.22), mat(0xb58a52, { roughness: 0.9 }), 0, 0.5, 0);
    add(boxGroup, box(1.52, 1.22, 0.1), mat(0xc79a64, { roughness: 0.9 }), 0, 0, 0.6);
    const boxFaces: Surface[] = [];
    for (const [nx, nz, px, pz, w, h] of [
        [0, 1, 0, 0.6, 1.5, 1.2],
        [0, -1, 0, -0.6, 1.5, 1.2],
        [1, 0, 0.75, 0, 1.2, 1.2],
        [-1, 0, -0.75, 0, 1.2, 1.2],
    ] as const) {
        const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat(0xd9b27a, { roughness: 0.85 }));
        face.position.set(px, 0, pz);
        face.lookAt(new THREE.Vector3(px + nx, 0, pz + nz));
        boxGroup.add(face);
        const normal = new THREE.Vector3(nx, 0, nz);
        boxFaces.push({ mesh: face, normal });
    }
    register('box', boxGroup, boxFaces);

    // ── Placed stickers ─────────────────────────────────────────────────────────────
    const textures = new Map<string, THREE.Texture>();
    const stickerMeshes = new Map<string, THREE.Mesh>();

    const loadTexture = (art: string): THREE.Texture => {
        const cached = textures.get(art);
        if (cached) return cached;
        const tex = new THREE.TextureLoader().load(art);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        textures.set(art, tex);
        return tex;
    };

    /** A sticker's aspect ratio from its texture, with a safe default. */
    const aspectOf = (tex: THREE.Texture): number => {
        const img = tex.image as HTMLImageElement | undefined;
        return img && img.width && img.height ? img.width / img.height : 1;
    };

    const rebuildStickers = (list: PlacedSticker[]) => {
        for (const [, mesh] of stickerMeshes) {
            mesh.parent?.remove(mesh);
            mesh.geometry.dispose();
            (mesh.material as THREE.Material).dispose();
        }
        stickerMeshes.clear();
        for (const s of list) {
            const target = targets.find((t) => t.id === s.target);
            if (!target) continue;
            const tex = loadTexture(s.art);
            const aspect = aspectOf(tex);
            const w = s.size;
            const h = w / aspect;
            const mesh = new THREE.Mesh(
                new THREE.PlaneGeometry(w, h),
                new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
            );
            // The sticker sits on the first surface of its target, offset outward.
            const surface = target.surfaces[0];
            mesh.position.set(s.x, s.y, s.z);
            mesh.quaternion.copy(surface.mesh.quaternion);
            mesh.rotation.z = (s.rotation * PI) / 180;
            target.group.add(mesh);
            mesh.userData.stickerId = s.id;
            stickerMeshes.set(s.id, mesh);
        }
    };

    // The drag preview: a sticker following the cursor, billboarded to the camera.
    const dragMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    );
    dragMesh.visible = false;
    dragMesh.renderOrder = 10;
    scene.add(dragMesh);
    let dragAspect = 1;

    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const tmpVec = new THREE.Vector3();

    /** The surface under the cursor, as a local drop hit. */
    const hitTarget = (clientX: number, clientY: number): DropHit | null => {
        const r = canvas.getBoundingClientRect();
        ndc.set(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2);
        ray.setFromCamera(ndc, camera);
        for (const t of targets) {
            for (const s of t.surfaces) {
                const hits = ray.intersectObject(s.mesh, false);
                if (hits.length) {
                    const world = hits[0].point.clone();
                    const local = t.group.worldToLocal(world);
                    // The normal, brought into the object's local frame.
                    const normalWorld = s.normal.clone().applyQuaternion(t.group.quaternion).normalize();
                    const normalLocal = t.group.worldToLocal(normalWorld.clone()).normalize();
                    return {
                        target: t.id,
                        x: local.x,
                        y: local.y,
                        z: local.z,
                        nx: normalLocal.x,
                        ny: normalLocal.y,
                        nz: normalLocal.z,
                    };
                }
            }
        }
        return null;
    };

    const pointers = new Map<number, [number, number]>();
    let moved = 0;
    let pinch = 0;
    let zoom = 1;
    let theta = 0;
    let phi = 1.28;
    let touched = false;
    const view = { y: 0.6, r: 13.5, w: 10 };
    const look = new THREE.Vector3(0, view.y, 0);
    const goal = new THREE.Vector3();

    const down = (e: PointerEvent) => {
        if (!pointers.size) moved = 0;
        pointers.set(e.pointerId, [e.clientX, e.clientY]);
        pinch = 0;
        touched = true;
    };
    const move = (e: PointerEvent) => {
        const p = pointers.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p[0];
        const dy = e.clientY - p[1];
        pointers.set(e.pointerId, [e.clientX, e.clientY]);
        moved += Math.abs(dx) + Math.abs(dy);
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
            if (pinch) zoom = THREE.MathUtils.clamp((zoom * pinch) / d, 0.5, 1.5);
            pinch = d;
            moved = 99;
        } else if (dragAspect) {
            // A single drag with a sticker held: follow the cursor, billboarded to the camera.
            const hit = hitTarget(e.clientX, e.clientY);
            if (hit) {
                const target = targets.find((t) => t.id === hit.target)!;
                tmpVec.set(hit.x, hit.y, hit.z);
                target.group.localToWorld(tmpVec);
                dragMesh.position.copy(tmpVec).addScaledVector(
                    new THREE.Vector3(hit.nx, hit.ny, hit.nz).applyQuaternion(target.group.quaternion),
                    0.02,
                );
                dragMesh.visible = true;
            } else {
                dragMesh.visible = false;
            }
        } else {
            theta -= dx * 0.006;
            phi = THREE.MathUtils.clamp(phi - dy * 0.004, 0.6, 1.65);
        }
    };
    const up = (e: PointerEvent) => {
        if (!pointers.delete(e.pointerId) || e.type !== 'pointerup' || moved > 8) return;
        if (dragAspect) {
            const hit = hitTarget(e.clientX, e.clientY);
            if (hit) {
                const size = THREE.MathUtils.clamp(dragAspect > 1 ? 1.2 : 0.9, 0.3, 1.0);
                onDrop(hit, size);
            }
            dragMesh.visible = false;
        } else {
            // A tap without a drag: pick a placed sticker to remove it.
            const r = canvas.getBoundingClientRect();
            ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
            ray.setFromCamera(ndc, camera);
            const hit = ray.intersectObjects([...stickerMeshes.values()], false)[0];
            if (hit) {
                onPickSticker((hit.object as THREE.Mesh).userData.stickerId as string);
            }
        }
    };
    const wheel = (e: WheelEvent) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        zoom = THREE.MathUtils.clamp(zoom * (1 + e.deltaY * 0.01), 0.5, 1.5);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', up);
    canvas.addEventListener('wheel', wheel, { passive: false });

    // Build the composer BEFORE the resize handler so the handler can safely
    // reference `composer` without hitting a temporal-dead-zone error (the
    // ResizeObserver fires on the next microtask, but the direct `resize()`
    // call below runs synchronously and would touch an uninitialized binding).
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.88));
    composer.addPass(new OutputPass());

    const resize = () => {
        const { clientWidth: w, clientHeight: h } = canvas;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        composer.setSize(w, h);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    };
    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    resize();

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let first = true;
    let visible = true;
    const seen = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    seen.observe(canvas);
    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => {
        const dt = Math.min(clock.getDelta(), 0.05);
        if (!visible) return;
        const t = still ? 0 : clock.elapsedTime;
        const k = still || first ? 1 : 1 - Math.exp(-dt * 4);
        first = false;
        if (!still && !touched) theta += dt * 0.1;
        starField.rotation.y = t * 0.006;
        goal.set(0, view.y, 0);
        let radius = Math.max(view.r, view.w / camera.aspect);
        look.lerp(goal, k);
        goal.setFromSphericalCoords(radius * zoom, phi, theta).add(look);
        camera.position.lerp(goal, k);
        camera.lookAt(look);
        // Billboard the drag preview to the camera.
        if (dragMesh.visible) dragMesh.quaternion.copy(camera.quaternion);
        composer.render();
    });

    return {
        /** Begin showing a sticker being dragged over the scene. */
        showDrag(art: string, aspect: number) {
            dragAspect = aspect;
            const tex = loadTexture(art);
            const w = 1.2;
            const h = w / aspect;
            dragMesh.geometry.dispose();
            dragMesh.geometry = new THREE.PlaneGeometry(w, h);
            (dragMesh.material as THREE.MeshBasicMaterial).map = tex;
            (dragMesh.material as THREE.MeshBasicMaterial).transparent = true;
            dragMesh.visible = true;
        },
        /** Stop showing the drag preview. */
        hideDrag() {
            dragAspect = 0;
            dragMesh.visible = false;
        },
        /** Redraw the placed stickers from the current list. */
        setPlaced(list: PlacedSticker[]) {
            rebuildStickers(list);
        },
        dispose() {
            renderer.setAnimationLoop(null);
            sizes.disconnect();
            seen.disconnect();
            canvas.removeEventListener('pointerdown', down);
            canvas.removeEventListener('pointermove', move);
            canvas.removeEventListener('pointerup', up);
            canvas.removeEventListener('pointercancel', up);
            canvas.removeEventListener('pointerleave', up);
            canvas.removeEventListener('wheel', wheel);
            for (const [, mesh] of stickerMeshes) {
                mesh.geometry.dispose();
                (mesh.material as THREE.Material).dispose();
            }
            stickerMeshes.clear();
            dragMesh.geometry.dispose();
            (dragMesh.material as THREE.Material).dispose();
            for (const tex of textures.values()) tex.dispose();
            scene.traverse((o) => {
                if (!(o instanceof THREE.Mesh) && !(o instanceof THREE.Points)) return;
                o.geometry.dispose();
                for (const m of [o.material].flat()) m.dispose();
            });
            composer.passes.forEach((p) => p.dispose());
            composer.dispose();
            renderer.dispose();
        },
    };
}

/** The target object ids, for the selector. */
export const STICKER_TARGETS = TARGET_OBJECTS;
