import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';

export function createDragon() {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.dragonBody, flatShading: true, roughness: 0.7, emissive: 0x000000, emissiveIntensity: 0 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.dragonBelly, flatShading: true, roughness: 0.75 });
  const wingMat = new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.dragonWings, flatShading: true, side: THREE.DoubleSide, roughness: 0.65, emissive: 0x000000, emissiveIntensity: 0 });
  const hornMat = new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.dragonHorns, flatShading: true, roughness: 0.5 });

  // Corps
  const body = new THREE.Mesh(new THREE.DodecahedronGeometry(1.4, 0), bodyMat);
  body.scale.set(0.9, 0.85, 1.55);
  body.castShadow = true;
  root.add(body);

  // Ventre
  const belly = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05, 0), bellyMat);
  belly.scale.set(0.8, 0.6, 1.3);
  belly.position.set(0, -0.45, 0.1);
  root.add(belly);

  // Cou & tête
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.65, 1.9);
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.4, 5), bodyMat);
  snout.rotation.x = Math.PI / 2;
  snout.position.z = 0.55;
  snout.castShadow = true;
  headGroup.add(snout);

  const cranium = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 0), bodyMat);
  cranium.castShadow = true;
  headGroup.add(cranium);

  // Cornes
  const hornGeo = new THREE.ConeGeometry(0.14, 0.8, 4);
  const hornL = new THREE.Mesh(hornGeo, hornMat);
  hornL.position.set(0.32, 0.55, -0.2);
  hornL.rotation.set(-0.5, 0, -0.25);
  hornL.castShadow = true;
  const hornR = hornL.clone();
  hornR.position.x = -0.32;
  hornR.rotation.z = 0.25;
  hornR.castShadow = true;
  headGroup.add(hornL, hornR);
  root.add(headGroup);

  // Ailes (pivots gauche/droite)
  const makeWing = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.9, 0.35, 0.2);
    const shape = new THREE.BufferGeometry();
    const vertices = new Float32Array([
      0, 0, 0.6,
      side * 3.8, 0.6, -0.2,
      side * 2.6, 0, -1.6,
      0, 0, 0.6,
      side * 2.6, 0, -1.6,
      0, -0.1, -1.0,
    ]);
    shape.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    shape.computeVertexNormals();
    const wing = new THREE.Mesh(shape, wingMat);
    wing.castShadow = true;
    pivot.add(wing);
    return pivot;
  };
  const wingL = makeWing(1);
  const wingR = makeWing(-1);
  root.add(wingL, wingR);

  // Queue segmentée
  const tailSegments = [];
  let prev = root;
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, i === 0 ? -0.1 : 0, i === 0 ? -1.8 : -0.95);
    const size = 0.52 - i * 0.09;
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(size, 0), bodyMat);
    mesh.scale.set(0.8, 0.7, 1.4);
    mesh.castShadow = true;
    seg.add(mesh);
    prev.add(seg);
    tailSegments.push(seg);
    prev = seg;
  }

  let flapTime = 0;
  return {
    root,
    setStageScale(scale) { root.scale.setScalar(scale); },
    // Flash visuel de dégâts sans altérer les couleurs de base au repos
    setHurtFlash(intensity) {
      const v = Math.max(0, Math.min(1, intensity || 0));
      const hex = v > 0 ? 0xff3b30 : 0x000000;
      bodyMat.emissive.setHex(hex);
      bodyMat.emissiveIntensity = v;
      wingMat.emissive.setHex(hex);
      wingMat.emissiveIntensity = v;
    },
    animate(dt, { flapSpeed = 3.5, glide = false } = {}) {
      flapTime += dt * (glide ? 1.2 : flapSpeed);
      const amp = glide ? 0.12 : 0.65;
      const angle = Math.sin(flapTime) * amp + (glide ? 0.15 : 0.1);
      wingL.rotation.z = angle;
      wingR.rotation.z = -angle;
      tailSegments.forEach((seg, i) => {
        seg.rotation.y = Math.sin(flapTime * 0.8 - i * 0.7) * 0.22;
        seg.rotation.x = Math.cos(flapTime * 0.5 - i * 0.5) * 0.08;
      });
    },
  };
}
