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

// Pré-instanciation des couleurs de paliers hors boucle de rendu
function buildSkyKeyframes() {
  return CONFIG.SKY_KEYFRAMES.map((kf) => ({
    h: kf.h,
    sky: new THREE.Color(kf.sky),
    fog: new THREE.Color(kf.fog),
    sunColor: new THREE.Color(kf.sunColor),
    hemiSky: new THREE.Color(kf.hemiSky),
    hemiGround: new THREE.Color(kf.hemiGround),
    sunIntensity: kf.sunIntensity,
    hemiIntensity: kf.hemiIntensity,
  }));
}

// Crée une texture d'environnement procédurale (IBL) via PMREMGenerator
function createProceduralEnvTexture(renderer) {
  if (!renderer) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, 32);
  grad.addColorStop(0.0, '#6bb8e8');
  grad.addColorStop(0.45, '#d6eef9');
  grad.addColorStop(0.55, '#7a8a6e');
  grad.addColorStop(1.0, '#2e382d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 32);

  const equirectTex = new THREE.CanvasTexture(canvas);
  equirectTex.mapping = THREE.EquirectangularReflectionMapping;
  equirectTex.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromEquirectangular(equirectTex);
  const envTexture = envRT.texture;
  equirectTex.dispose();
  pmrem.dispose();
  return envTexture;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uNightFactor;

  varying vec3 vDir;

  float hash31(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  void main() {
    vec3 dir = normalize(vDir);

    // Dégradé vertical zénith / horizon
    float h = max(dir.y, 0.0);
    vec3 skyCol = mix(uHorizonColor, uZenithColor, pow(h, 0.55));

    // Bande chaude rasante à l'aube et au crépuscule
    float twilight = 1.0 - smoothstep(0.0, 0.35, abs(uSunDir.y));
    if (twilight > 0.001) {
      float horizonBand = exp(-abs(dir.y) * 7.0);
      vec2 dirXZ = dir.xz;
      vec2 sunXZ = uSunDir.xz;
      float lenDirXZ = length(dirXZ);
      float lenSunXZ = length(sunXZ);
      float sunAzimuth = (lenDirXZ > 0.001 && lenSunXZ > 0.001)
        ? max(dot(dirXZ / lenDirXZ, sunXZ / lenSunXZ), 0.0)
        : 0.0;
      skyCol += uSunColor * twilight * horizonBand * (0.25 + 0.55 * pow(sunAzimuth, 2.0));
    }

    // Sol sous l'horizon
    float groundMix = smoothstep(0.0, -0.18, dir.y);
    vec3 col = mix(skyCol, uGroundColor, groundMix);

    float aboveHorizon = smoothstep(-0.05, 0.05, dir.y);

    // Disque solaire net + halo Mie
    float sunDot = max(dot(dir, uSunDir), 0.0);
    float sunDisc = smoothstep(0.9985, 0.9994, sunDot);
    float sunHalo = pow(sunDot, 12.0) * 0.35 + pow(sunDot, 96.0) * 0.7;
    float dayVis = 1.0 - smoothstep(0.6, 0.95, uNightFactor);
    col += uSunColor * (sunDisc * 3.5 + sunHalo) * aboveHorizon * dayVis;

    // Lune opposée + halo
    vec3 moonDir = -uSunDir;
    float moonDot = max(dot(dir, moonDir), 0.0);
    float moonDisc = smoothstep(0.9990, 0.9996, moonDot);
    float moonHalo = pow(moonDot, 48.0) * 0.28;
    col += vec3(0.82, 0.88, 1.0) * (moonDisc * 1.6 + moonHalo) * aboveHorizon * uNightFactor;

    // Étoiles procédurales nocturnes
    if (uNightFactor > 0.01 && dir.y > 0.0) {
      vec3 starCell = floor(dir * 260.0);
      float starRnd = hash31(starCell);
      if (starRnd > 0.994) {
        vec3 cellCenter = normalize(starCell + 0.5);
        float dist = length(dir - cellCenter) * 260.0;
        float starIntensity = smoothstep(0.45, 0.05, dist) * ((starRnd - 0.994) / 0.006);
        float starMask = smoothstep(0.02, 0.25, dir.y) * uNightFactor;
        col += vec3(0.85, 0.90, 1.0) * starIntensity * starMask * 1.4;
      }
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSkySystem(scene, qualityKey = 'medium', renderer = null) {
  const keyframes = buildSkyKeyframes();

  scene.background = null;
  scene.fog = new THREE.Fog(0x000000, 40, 340);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.shadow.camera.left = -48;
  sun.shadow.camera.right = 48;
  sun.shadow.camera.top = 48;
  sun.shadow.camera.bottom = -48;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 280;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.025;
  scene.add(hemi, sun, sun.target);

  // Dôme atmosphérique suivant la caméra
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uZenithColor: { value: new THREE.Color() },
      uHorizonColor: { value: scene.fog.color },
      uGroundColor: { value: hemi.groundColor },
      uSunColor: { value: sun.color },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uNightFactor: { value: 0 },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: true,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(580, 24, 16), skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -1;
  scene.add(skyMesh);

  // IBL procédural généré une seule fois
  const envTexture = createProceduralEnvTexture(renderer);

  function setQuality(nextQualityKey) {
    const q = CONFIG.QUALITY[nextQualityKey] || CONFIG.QUALITY.medium;
    scene.fog.near = q.fogNear;
    scene.fog.far = q.fogFar;
    sun.castShadow = q.shadows;
    sun.shadow.camera.left = -48;
    sun.shadow.camera.right = 48;
    sun.shadow.camera.top = 48;
    sun.shadow.camera.bottom = -48;
    sun.shadow.normalBias = 0.025;
    sun.shadow.camera.updateProjectionMatrix();
    if (q.shadowMapSize > 0) {
      const sizeChanged =
        sun.shadow.mapSize.width !== q.shadowMapSize ||
        sun.shadow.mapSize.height !== q.shadowMapSize;
      if (sizeChanged) {
        sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
        if (sun.shadow.map) {
          sun.shadow.map.dispose();
          sun.shadow.map = null;
        }
      }
    }
    scene.environment = nextQualityKey === 'low' ? null : envTexture;
  }

  setQuality(qualityKey);

  function update(hours, cameraPosition, focus, collectibleMaterials) {
    const h = ((hours % 24) + 24) % 24;
    let k0 = keyframes[0];
    let k1 = keyframes[1];
    for (let i = 0; i < keyframes.length - 1; i++) {
      if (h >= keyframes[i].h && h <= keyframes[i + 1].h) {
        k0 = keyframes[i];
        k1 = keyframes[i + 1];
        break;
      }
    }
    const span = k1.h - k0.h || 1;
    const t = (h - k0.h) / span;

    // Mutation sur place sans allocation
    skyMat.uniforms.uZenithColor.value.lerpColors(k0.sky, k1.sky, t);
    scene.fog.color.lerpColors(k0.fog, k1.fog, t);
    sun.color.lerpColors(k0.sunColor, k1.sunColor, t);
    hemi.color.lerpColors(k0.hemiSky, k1.hemiSky, t);
    hemi.groundColor.lerpColors(k0.hemiGround, k1.hemiGround, t);

    sun.intensity = THREE.MathUtils.lerp(k0.sunIntensity, k1.sunIntensity, t);
    hemi.intensity = THREE.MathUtils.lerp(k0.hemiIntensity, k1.hemiIntensity, t);

    if (cameraPosition) {
      skyMesh.position.copy(cameraPosition);
    }

    // Orbite simple du soleil autour du focus (ou de l'origine)
    const angle = ((h - 6) / 24) * Math.PI * 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cx = focus ? focus.x : 0;
    const cy = focus ? focus.y : 0;
    const cz = focus ? focus.z : 0;
    sun.position.set(cx + cosA * 110, cy + sinA * 110, cz + 40);
    sun.target.position.set(cx, cy, cz);
    sun.target.updateMatrixWorld();

    skyMat.uniforms.uSunDir.value.set(cosA, sinA, 40 / 110).normalize();
    const nightFactor = THREE.MathUtils.clamp(0.5 - 0.5 * sinA, 0, 1);
    skyMat.uniforms.uNightFactor.value = nightFactor;

    // Émissivité des collectibles renforcée la nuit
    if (collectibleMaterials && collectibleMaterials.length > 0) {
      const emissive = THREE.MathUtils.lerp(0.35, 0.85, nightFactor);
      for (let i = 0; i < collectibleMaterials.length; i++) {
        collectibleMaterials[i].emissiveIntensity = emissive;
      }
    }
  }

  // Initialisation des uniformes avant le premier rendu
  update(CONFIG.TIME.startHour, null, null, null);

  return { update, setQuality };
}

// Système de particules léger pré-alloué (zéro allocation par frame)
function createParticles(count, spreadXZ, spreadY, minY) {
  if (!count || count <= 0) {
    return { points: null, update() {} };
  }
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * spreadXZ * 2;
    positions[i * 3 + 1] = minY + Math.random() * spreadY;
    positions[i * 3 + 2] = (Math.random() - 0.5) * spreadXZ * 2;
    speeds[i] = 0.4 + Math.random() * 1.1;
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  geo.setAttribute('position', attr);
  const mat = new THREE.PointsMaterial({
    color: 0xfff6d6,
    size: 0.45,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);

  function update(dt) {
    const maxY = minY + spreadY;
    for (let i = 0; i < count; i++) {
      const yIdx = i * 3 + 1;
      positions[yIdx] += speeds[i] * dt;
      if (positions[yIdx] > maxY) {
        positions[yIdx] = minY;
      }
    }
    attr.needsUpdate = true;
  }

  return { points, update };
}

// Registre des textures mises en cache au niveau module (passe 2+) à ne pas libérer
const CACHED_MODULE_TEXTURES = new Set();

function disposeGroupResources(group) {
  if (!group) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  group.traverse((obj) => {
    if (obj.isInstancedMesh && typeof obj.dispose === 'function') {
      obj.dispose();
    }
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (let i = 0; i < obj.material.length; i++) {
          materials.add(obj.material[i]);
        }
      } else {
        materials.add(obj.material);
      }
    }
  });
  materials.forEach((m) => {
    if (m.map) textures.add(m.map);
    if (m.normalMap) textures.add(m.normalMap);
    if (m.roughnessMap) textures.add(m.roughnessMap);
    if (m.metalnessMap) textures.add(m.metalnessMap);
    if (m.aoMap) textures.add(m.aoMap);
    if (m.emissiveMap) textures.add(m.emissiveMap);
    if (m.alphaMap) textures.add(m.alphaMap);
    if (typeof m.dispose === 'function') m.dispose();
  });
  textures.forEach((tex) => {
    if (!CACHED_MODULE_TEXTURES.has(tex) && typeof tex.dispose === 'function') {
      tex.dispose();
    }
  });
  geometries.forEach((g) => {
    if (typeof g.dispose === 'function') g.dispose();
  });
}

export function disposeWorld(worldObj) {
  if (!worldObj) return;
  if (typeof worldObj.dispose === 'function') {
    worldObj.dispose();
  } else if (worldObj.group) {
    disposeGroupResources(worldObj.group);
  }
}

export function createFlightWorld(qualityKey = 'medium') {
  const group = new THREE.Group();
  const q = CONFIG.QUALITY[qualityKey] || CONFIG.QUALITY.medium;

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
  terrain.receiveShadow = q.shadows;
  group.add(terrain);

  // Lac central
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.water, flatShading: true, transparent: true, opacity: 0.8, roughness: 0.2 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -4;
  group.add(water);

  // Arbres instanciés et grille spatiale 2D XZ (20x20 cellules de 28u sur 560x560)
  const CELL_SIZE = 28;
  const GRID_DIM = 20;
  const HALF_WORLD = size / 2;
  const treeGrid = Array.from({ length: GRID_DIM * GRID_DIM }, () => []);

  const treeCount = q.trees;
  const trunkGeo = new THREE.CylinderGeometry(0.4, 0.6, 4, 5);
  const crownGeo = new THREE.ConeGeometry(2.6, 7, 5);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.trunk, flatShading: true }), treeCount);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.leaves, flatShading: true }), treeCount);
  crowns.castShadow = q.shadows;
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
      const cx = Math.floor((x + HALF_WORLD) / CELL_SIZE);
      const cz = Math.floor((z + HALF_WORLD) / CELL_SIZE);
      if (cx >= 0 && cx < GRID_DIM && cz >= 0 && cz < GRID_DIM) {
        treeGrid[cz * GRID_DIM + cx].push({
          x,
          z,
          baseY: y,
          crownBaseY: y + 3.0 * s,
          topY: y + 9.5 * s,
          trunkR: 0.65 * s,
          crownR: 2.0 * s,
          collidable: true,
        });
      }
    }
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 4.5 * dummy.scale.y;
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
  }
  group.add(trunks, crowns);

  // Détection de collision cylindrique sans allocation mémoire
  function testTreeCollision(x, y, z, radius) {
    const cx = Math.floor((x + HALF_WORLD) / CELL_SIZE);
    const cz = Math.floor((z + HALF_WORLD) / CELL_SIZE);
    if (cx < 0 || cx >= GRID_DIM || cz < 0 || cz >= GRID_DIM) {
      return false;
    }
    for (let dz = -1; dz <= 1; dz++) {
      const nz = cz + dz;
      if (nz < 0 || nz >= GRID_DIM) continue;
      const rowOffset = nz * GRID_DIM;
      for (let dxCell = -1; dxCell <= 1; dxCell++) {
        const nx = cx + dxCell;
        if (nx < 0 || nx >= GRID_DIM) continue;
        const cell = treeGrid[rowOffset + nx];
        for (let i = 0; i < cell.length; i++) {
          const tree = cell[i];
          if (!tree.collidable) continue;
          const dx = x - tree.x;
          const dzTree = z - tree.z;
          const distSq = dx * dx + dzTree * dzTree;
          if (y >= tree.baseY && y < tree.crownBaseY) {
            const r = tree.trunkR + radius;
            if (distSq < r * r) return true;
          } else if (y >= tree.crownBaseY && y <= tree.topY) {
            const r = tree.crownR + radius;
            if (distSq < r * r) return true;
          }
        }
      }
    }
    return false;
  }

  // Collectibles (anneaux & ressources) avec matériaux partagés (3 au lieu de 36)
  const collectibles = [];
  const types = [
    {
      type: 'meat',
      geo: new THREE.OctahedronGeometry(1.5, 0),
      mat: new THREE.MeshStandardMaterial({ color: 0xf87171, flatShading: true, emissive: 0xf87171, emissiveIntensity: 0.35 }),
    },
    {
      type: 'fruit',
      geo: new THREE.IcosahedronGeometry(1.3, 0),
      mat: new THREE.MeshStandardMaterial({ color: 0xc084fc, flatShading: true, emissive: 0xc084fc, emissiveIntensity: 0.35 }),
    },
    {
      type: 'coin',
      geo: new THREE.TorusGeometry(2.6, 0.45, 5, 8),
      mat: new THREE.MeshStandardMaterial({ color: 0xfacc15, flatShading: true, emissive: 0xfacc15, emissiveIntensity: 0.35 }),
    },
  ];
  const sharedMaterials = types.map((t) => t.mat);

  for (let i = 0; i < 36; i++) {
    const t = types[i % types.length];
    const mesh = new THREE.Mesh(t.geo, t.mat);
    const angle = Math.random() * Math.PI * 2;
    const rad = 35 + Math.random() * 170;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    mesh.position.set(x, Math.max(14, terrainHeight(x, z) + 18 + Math.random() * 28), z);
    mesh.userData = { type: t.type, active: true };
    group.add(mesh);
    collectibles.push(mesh);
  }

  // Particules atmosphériques
  const particles = createParticles(q.particles, 160, 50, 8);
  if (particles.points) {
    group.add(particles.points);
  }

  return {
    group,
    collectibles,
    sharedMaterials,
    treeGrid,
    testTreeCollision,
    updateParticles: particles.update,
    dispose: () => disposeGroupResources(group),
  };
}

export function createNestWorld(qualityKey = 'medium') {
  const group = new THREE.Group();
  const q = CONFIG.QUALITY[qualityKey] || CONFIG.QUALITY.medium;

  const cliff = new THREE.Mesh(
    new THREE.CylinderGeometry(11, 14, 10, q.nestSegments),
    new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.cliff, flatShading: true, roughness: 0.9 })
  );
  cliff.position.y = -5.5;
  cliff.castShadow = q.shadows;
  cliff.receiveShadow = q.shadows;
  group.add(cliff);

  const nest = new THREE.Mesh(
    new THREE.TorusGeometry(4.2, 1.1, 6, q.nestSegments),
    new THREE.MeshStandardMaterial({ color: CONFIG.COLORS.nestStraw, flatShading: true, roughness: 0.95 })
  );
  nest.rotation.x = Math.PI / 2;
  nest.position.y = 0.2;
  nest.castShadow = q.shadows;
  nest.receiveShadow = q.shadows;
  group.add(nest);

  const particles = createParticles(q.particles, 14, 10, 0.5);
  if (particles.points) {
    group.add(particles.points);
  }

  return {
    group,
    updateParticles: particles.update,
    dispose: () => disposeGroupResources(group),
  };
}
