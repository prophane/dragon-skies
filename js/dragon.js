import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';
import { createTextureLibrary } from './textures.js';

export function createDragon() {
  const root = new THREE.Group();
  const { dragonScale } = createTextureLibrary();
  const bodyMat = new THREE.MeshStandardMaterial({
    map: dragonScale,
    color: CONFIG.COLORS.dragonBody,
    flatShading: true,
    roughness: 0.55,
    metalness: 0.08,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const bellyMat = new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.dragonBelly, flatShading: true, roughness: 0.75 });
  const wingMat = new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.dragonWings, flatShading: true, side: THREE.DoubleSide, roughness: 0.52, emissive: 0x000000, emissiveIntensity: 0 });
  const hornMat = new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.dragonHorns, flatShading: true, roughness: 0.35 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.dragonEye, emissive: CONFIG.COLORS.dragonEyeGlow, emissiveIntensity: 0.75, roughness: 0.25, flatShading: true });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.2, flatShading: true });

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

  // Mâchoire inférieure légère
  const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.05, 4), bodyMat);
  jaw.scale.set(0.95, 1.0, 0.45);
  jaw.rotation.set(Math.PI / 2 + 0.08, 0, Math.PI / 4);
  jaw.position.set(0, -0.22, 0.45);
  jaw.castShadow = true;
  headGroup.add(jaw);

  // Yeux ambre, pupilles fendues, arcades sourcilières et narines
  const eyeGeo = new THREE.OctahedronGeometry(0.13, 0);
  const pupilGeo = new THREE.OctahedronGeometry(0.08, 0);
  const browGeo = new THREE.BoxGeometry(0.16, 0.07, 0.28);
  const nostrilGeo = new THREE.OctahedronGeometry(0.065, 0);
  for (const side of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(side * 0.42, 0.22, 0.36);
    eye.castShadow = true;

    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.scale.set(0.35, 1.0, 0.45);
    pupil.position.set(side * 0.49, 0.22, 0.41);
    pupil.castShadow = true;

    const brow = new THREE.Mesh(browGeo, bodyMat);
    brow.position.set(side * 0.42, 0.35, 0.34);
    brow.rotation.set(0.15, side * -0.2, side * 0.25);
    brow.castShadow = true;

    const nostril = new THREE.Mesh(nostrilGeo, bodyMat);
    nostril.position.set(side * 0.14, 0.14, 1.02);
    nostril.castShadow = true;

    headGroup.add(eye, pupil, brow, nostril);
  }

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

  // Crête dorsale (nuque et échine)
  const crestGeo = new THREE.ConeGeometry(0.11, 0.38, 4);
  const crestSpecs = [
    { y: 1.02, z: 1.25, rx: -0.25, s: 0.9 },
    { y: 1.16, z: 0.55, rx: -0.2,  s: 1.15 },
    { y: 1.12, z: -0.2, rx: -0.22, s: 1.05 },
    { y: 0.92, z: -0.95, rx: -0.3, s: 0.85 },
  ];
  for (const spec of crestSpecs) {
    const spine = new THREE.Mesh(crestGeo, hornMat);
    spine.position.set(0, spec.y, spec.z);
    spine.rotation.x = spec.rx;
    spine.scale.setScalar(spec.s);
    spine.castShadow = true;
    root.add(spine);
  }

  // Pattes arrière repliées avec griffes (visibles en vol)
  const legGeo = new THREE.OctahedronGeometry(0.32, 0);
  const clawGeo = new THREE.ConeGeometry(0.09, 0.3, 4);
  for (const side of [1, -1]) {
    const leg = new THREE.Mesh(legGeo, bodyMat);
    leg.scale.set(0.65, 0.65, 1.45);
    leg.position.set(side * 0.72, -0.68, -1.05);
    leg.rotation.x = -0.25;
    leg.castShadow = true;

    const claw = new THREE.Mesh(clawGeo, hornMat);
    claw.position.set(side * 0.72, -0.82, -1.5);
    claw.rotation.x = -Math.PI / 2 - 0.35;
    claw.castShadow = true;

    root.add(leg, claw);
  }

  // Ailes articulées (pivots gauche/droite + articulation externe)
  const innerBoneGeo = new THREE.BoxGeometry(2.08, 0.14, 0.14);
  const outerBoneGeo = new THREE.BoxGeometry(1.96, 0.1, 0.1);
  const ribOuterGeo = new THREE.BoxGeometry(0.05, 0.05, 1.82);
  const ribInnerGeo = new THREE.BoxGeometry(0.05, 0.05, 1.6);

  const makeWing = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.9, 0.35, 0.2);

    const innerGeo = new THREE.BufferGeometry();
    innerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, 0.6,
      side * 2.0, 0.32, 0.18,
      side * 1.6, 0, -1.35,
      0, 0, 0.6,
      side * 1.6, 0, -1.35,
      0, -0.1, -1.0,
    ]), 3));
    innerGeo.computeVertexNormals();
    const innerWing = new THREE.Mesh(innerGeo, wingMat);
    innerWing.castShadow = true;
    pivot.add(innerWing);

    // Bras osseux interne sur le bord d'attaque
    const innerBone = new THREE.Mesh(innerBoneGeo, bodyMat);
    innerBone.position.set(side * 1.0, 0.16, 0.39);
    innerBone.rotation.set(0, side * 0.207, side * 0.158);
    innerBone.castShadow = true;
    pivot.add(innerBone);

    // Articulation externe (outerWing)
    const outerWing = new THREE.Group();
    outerWing.position.set(side * 2.0, 0.32, 0.18);

    const outerGeo = new THREE.BufferGeometry();
    outerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, 0,
      side * 1.9, 0.28, -0.4,
      side * 0.7, -0.25, -1.7,
      0, 0, 0,
      side * 0.7, -0.25, -1.7,
      -side * 0.4, -0.32, -1.53,
    ]), 3));
    outerGeo.computeVertexNormals();
    const outerMesh = new THREE.Mesh(outerGeo, wingMat);
    outerMesh.castShadow = true;
    outerWing.add(outerMesh);

    // Bras osseux externe + 2 nervures
    const outerBone = new THREE.Mesh(outerBoneGeo, bodyMat);
    outerBone.position.set(side * 0.95, 0.14, -0.2);
    outerBone.rotation.set(0, side * 0.208, side * 0.146);
    outerBone.castShadow = true;

    const rib1 = new THREE.Mesh(ribOuterGeo, hornMat);
    rib1.position.set(side * 0.35, -0.125, -0.85);
    rib1.rotation.set(-0.146, -side * 0.39, 0);
    rib1.castShadow = true;

    const rib2 = new THREE.Mesh(ribInnerGeo, hornMat);
    rib2.position.set(-side * 0.2, -0.16, -0.765);
    rib2.rotation.set(-0.206, side * 0.256, 0);
    rib2.castShadow = true;

    outerWing.add(outerBone, rib1, rib2);
    pivot.add(outerWing);
    return { pivot, outerWing };
  };
  const wingL = makeWing(1);
  const wingR = makeWing(-1);
  root.add(wingL.pivot, wingR.pivot);

  // Queue segmentée avec épines et aileron terminal en losange
  const tailSegments = [];
  const tailSpineGeo = new THREE.ConeGeometry(0.07, 0.26, 4);
  let prev = root;
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, i === 0 ? -0.1 : 0, i === 0 ? -1.8 : -0.95);
    const size = 0.52 - i * 0.09;
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(size, 0), bodyMat);
    mesh.scale.set(0.8, 0.7, 1.4);
    mesh.castShadow = true;
    seg.add(mesh);

    const tailSpine = new THREE.Mesh(tailSpineGeo, hornMat);
    tailSpine.position.set(0, size * 0.65, 0);
    tailSpine.rotation.x = -0.35;
    tailSpine.scale.setScalar(1 - i * 0.12);
    tailSpine.castShadow = true;
    seg.add(tailSpine);

    prev.add(seg);
    tailSegments.push(seg);
    prev = seg;
  }

  const tailFin = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), wingMat);
  tailFin.scale.set(1.1, 0.14, 1.45);
  tailFin.position.set(0, 0, -0.55);
  tailFin.castShadow = true;
  prev.add(tailFin);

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
      const outerAngle = Math.sin(flapTime - 0.55) * amp * 0.55;
      wingL.pivot.rotation.z = angle;
      wingR.pivot.rotation.z = -angle;
      wingL.outerWing.rotation.z = outerAngle;
      wingR.outerWing.rotation.z = -outerAngle;
      for (let i = 0; i < tailSegments.length; i++) {
        const seg = tailSegments[i];
        seg.rotation.y = Math.sin(flapTime * 0.8 - i * 0.7) * 0.22;
        seg.rotation.x = Math.cos(flapTime * 0.5 - i * 0.5) * 0.08;
      }
      tailFin.rotation.x = Math.sin(flapTime * 0.8 - 2.4) * 0.12;
    },
  };
}
