import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';

export function terrainHeight(x, z) {
  const dist = Math.hypot(x, z);
  const ridge = Math.max(0, (dist - 120) * 0.22);
  return (
    Math.sin(x * 0.025) * 8 +
    Math.cos(z * 0.025) * 8 +
    Math.sin((x + z) * 0.012) * 14 +
    ridge
  );
}

export function createFlightWorld(qualityKey) {
  const group = new THREE.Group();
  const q = CONFIG.QUALITY[qualityKey];

  // Terrain low-poly
  const size = 560;
  const segs = qualityKey === 'low' ? 36 : qualityKey === 'medium' ? 56 : 72;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
  }
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.grass, flatShading: true, roughness: 0.95 })
  );
  terrain.receiveShadow = true;
  group.add(terrain);

  // Lac central
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.water, flatShading: true, transparent: true, opacity: 0.8, roughness: 0.2 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -4;
  group.add(water);

  // Arbres instanciés
  const treeCount = q.trees;
  const trunkGeo = new THREE.CylinderGeometry(0.4, 0.6, 4, 5);
  const crownGeo = new THREE.ConeGeometry(2.6, 7, 5);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.trunk, flatShading: true }), treeCount);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.leaves, flatShading: true }), treeCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < treeCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const rad = 25 + Math.random() * 200;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    const y = terrainHeight(x, z);
    if (y < -2) { dummy.scale.setScalar(0); } else {
      const s = 0.7 + Math.random() * 0.9;
      dummy.scale.setScalar(s);
      dummy.position.set(x, y + 2 * s, z);
      dummy.rotation.y = Math.random() * Math.PI;
    }
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 4.5 * dummy.scale.y;
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
  }
  group.add(trunks, crowns);

  // Collectibles (anneaux & ressources)
  const collectibles = [];
  const types = [
    { type: 'meat',  color: 0xf87171, geo: new THREE.OctahedronGeometry(1.5, 0) },
    { type: 'fruit', color: 0xc084fc, geo: new THREE.IcosahedronGeometry(1.3, 0) },
    { type: 'coin',  color: 0xfacc15, geo: new THREE.TorusGeometry(2.6, 0.45, 5, 8) },
  ];
  for (let i = 0; i < 36; i++) {
    const t = types[i % types.length];
    const mat = new THREE.MeshStandardMaterial({ color: t.color, flatShading: true, emissive: t.color, emissiveIntensity: 0.35 });
    const mesh = new THREE.Mesh(t.geo, mat);
    const angle = Math.random() * Math.PI * 2;
    const rad = 35 + Math.random() * 170;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    mesh.position.set(x, Math.max(14, terrainHeight(x, z) + 18 + Math.random() * 28), z);
    mesh.userData = { type: t.type, active: true };
    group.add(mesh);
    collectibles.push(mesh);
  }

  return { group, collectibles };
}

export function createNestWorld() {
  const group = new THREE.Group();
  const cliff = new THREE.Mesh(
    new THREE.CylinderGeometry(11, 14, 10, 7),
    new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.cliff, flatShading: true, roughness: 0.9 })
  );
  cliff.position.y = -5.5;
  group.add(cliff);

  const nest = new THREE.Mesh(
    new THREE.TorusGeometry(4.2, 1.1, 6, 10),
    new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.nestStraw, flatShading: true, roughness: 0.95 })
  );
  nest.rotation.x = Math.PI / 2;
  nest.position.y = 0.2;
  group.add(nest);

  return { group };
}
