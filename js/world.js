import * as THREE from '../lib/three.module.js';
import { CONFIG } from './config.js';
import { createTextureLibrary } from './textures.js';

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

    // Teinte des nuages alignée sur la lumière solaire sans allocation
    LAST_CLOUD_TINT.copy(sun.color).lerp(COLOR_WHITE, 0.25);
    ACTIVE_CLOUD_MATERIALS.forEach((mat) => {
      mat.color.copy(LAST_CLOUD_TINT);
    });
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

// Registre des textures mises en cache au niveau module à ne pas libérer
const CACHED_TEXTURES = new Set();
const ACTIVE_CLOUD_MATERIALS = new Set();

function registerCachedTextures(texLib) {
  if (!texLib) return;
  for (const tex of Object.values(texLib)) {
    if (tex) CACHED_TEXTURES.add(tex);
  }
}

// Palette et couleurs de travail pré-allouées (zéro allocation par sommet / par frame)
const COLOR_WHITE = new THREE.Color(0xffffff);
const COLOR_SAND = new THREE.Color(0xd8c690);
const COLOR_GRASS = new THREE.Color(CONFIG.COLORS.grass);
const COLOR_ALPINE = new THREE.Color(0x3e6f3d);
const COLOR_ROCK = new THREE.Color(CONFIG.COLORS.mountain);
const COLOR_CLIFF = new THREE.Color(CONFIG.COLORS.cliff);
const COLOR_ROCK_MOSS = new THREE.Color(0x5c7352);
const COLOR_SNOW = new THREE.Color(0xeef4fa);
const COLOR_CLIFF_DARK = new THREE.Color(0x595046);
const COLOR_CLIFF_MOSS = new THREE.Color(0x4f7d48);
const COLOR_PINE = new THREE.Color(0x2f6b38);
const COLOR_BROADLEAF = new THREE.Color(0x468842);
const COLOR_FIR = new THREE.Color(0x2a5f3b);
const COLOR_ALPINE_TINT = new THREE.Color(0x3b6e6c);
const _workColorA = new THREE.Color();
const _workColorB = new THREE.Color();
const LAST_CLOUD_TINT = new THREE.Color(0xffffff);

// Normal map d'eau 64x64 générée une seule fois (somme de 3 houles sinusoïdales croisées)
function createWaterNormalTexture() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;
  const strength = 0.22;

  for (let y = 0; y < size; y++) {
    const v = (y / size) * twoPi;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * twoPi;
      const dhdu =
        2 * Math.cos(2 * u + v) * 0.4 -
        2 * Math.cos(3 * v - 2 * u) * 0.35 +
        5 * Math.cos(5 * u + 4 * v) * 0.25;
      const dhdv =
        Math.cos(2 * u + v) * 0.4 +
        3 * Math.cos(3 * v - 2 * u) * 0.35 +
        4 * Math.cos(5 * u + 4 * v) * 0.25;

      let nx = -dhdu * strength;
      let ny = -dhdv * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(26, 26);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  CACHED_TEXTURES.add(tex);
  return tex;
}

const WATER_NORMAL_TEXTURE = createWaterNormalTexture();

// Texture de nuage 128x128 générée une seule fois (5 dégradés radiaux doux)
function createCloudSpriteTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const puffs = [
      [64, 66, 44, 0.58],
      [42, 70, 32, 0.48],
      [86, 70, 32, 0.48],
      [52, 48, 30, 0.45],
      [76, 52, 28, 0.42],
    ];
    for (let i = 0; i < puffs.length; i++) {
      const [cx, cy, r, alpha] = puffs[i];
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.55, `rgba(255, 255, 255, ${alpha * 0.45})`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  CACHED_TEXTURES.add(tex);
  return tex;
}

const CLOUD_SPRITE_TEXTURE = createCloudSpriteTexture();

// Concatène 2 cônes en BufferGeometry non indexée pour le pin étagé
function createTieredPineGeometry() {
  const bottom = new THREE.ConeGeometry(2.5, 4.2, 6).toNonIndexed();
  bottom.translate(0, -0.8, 0);
  const top = new THREE.ConeGeometry(1.8, 3.8, 6).toNonIndexed();
  top.translate(0, 1.6, 0);

  const bPos = bottom.attributes.position.array;
  const tPos = top.attributes.position.array;
  const bNorm = bottom.attributes.normal.array;
  const tNorm = top.attributes.normal.array;
  const bUv = bottom.attributes.uv.array;
  const tUv = top.attributes.uv.array;

  const pos = new Float32Array(bPos.length + tPos.length);
  pos.set(bPos, 0);
  pos.set(tPos, bPos.length);

  const norm = new Float32Array(bNorm.length + tNorm.length);
  norm.set(bNorm, 0);
  norm.set(tNorm, bNorm.length);

  const uv = new Float32Array(bUv.length + tUv.length);
  uv.set(bUv, 0);
  uv.set(tUv, bUv.length);

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

  bottom.dispose();
  top.dispose();
  return merged;
}

// Rocher low-poly déformé de façon continue (sans fissure aux arêtes partagées)
function createDeformedRockGeometry() {
  const geo = new THREE.DodecahedronGeometry(1.7);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const factor = 1 + 0.18 * Math.sin(vx * 1.9 + vy * 2.3) * Math.cos(vz * 1.7);
    pos.setXYZ(i, vx * factor, vy * factor, vz * factor);
  }
  geo.computeVertexNormals();
  return geo;
}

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
    ACTIVE_CLOUD_MATERIALS.delete(m);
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
    if (!CACHED_TEXTURES.has(tex) && typeof tex.dispose === 'function') {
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
  const texLib = createTextureLibrary(qualityKey);
  registerCachedTextures(texLib);

  // Terrain low-poly avec couleurs biomiques par sommet (sable, herbe, alpage, roc, neige)
  const size = 560;
  const segs = q.terrainSegs || 56;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
  }
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  const terrainColors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const slope = 1 - Math.abs(norm.getY(i));

    // Herbe -> alpage plus sombre avec l'altitude
    const altT = THREE.MathUtils.clamp((y - 6) / 18, 0, 1);
    _workColorA.copy(COLOR_GRASS).lerp(COLOR_ALPINE, altT);

    // Sable / berge sous y < -1.5 avec transition douce
    if (y < 0.2) {
      const sandT = THREE.MathUtils.clamp((0.2 - y) / 2.8, 0, 1);
      _workColorA.lerp(COLOR_SAND, sandT);
    }

    // Roc sur pentes raides (slope > 0.15) et à mi-hauteur
    const slopeRock = THREE.MathUtils.clamp((slope - 0.15) / 0.22, 0, 1);
    const altRock = THREE.MathUtils.clamp((y - 16) / 12, 0, 1) * 0.65;
    const rockT = Math.min(1, Math.max(slopeRock, altRock));
    if (rockT > 0) {
      _workColorB.copy(COLOR_CLIFF).lerp(COLOR_ROCK, THREE.MathUtils.clamp((y - 8) / 20, 0, 1));
      _workColorA.lerp(_workColorB, rockT);
    }

    // Neige au-dessus de y > 28 sur pentes modérées
    if (y > 28) {
      const snowAlt = THREE.MathUtils.clamp((y - 28) / 7, 0, 1);
      const snowSlope = 1 - THREE.MathUtils.clamp((slope - 0.18) / 0.18, 0, 1);
      _workColorA.lerp(COLOR_SNOW, snowAlt * snowSlope);
    }

    terrainColors[i * 3] = _workColorA.r;
    terrainColors[i * 3 + 1] = _workColorA.g;
    terrainColors[i * 3 + 2] = _workColorA.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(terrainColors, 3));

  const terrain = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      map: texLib.grass,
      vertexColors: true,
      flatShading: true,
      roughness: 0.92,
    })
  );
  terrain.receiveShadow = q.shadows;
  group.add(terrain);

  // Lac central avec normal map animée et ondulation vertex en medium/high
  const waterGeo = new THREE.PlaneGeometry(size, size, q.waterSegs, q.waterSegs);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: CONFIG.COLORS.water,
    normalMap: WATER_NORMAL_TEXTURE,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.14,
    metalness: 0.06,
    transparent: true,
    opacity: 0.84,
  });
  const waterTimeUniform = { value: 0 };
  if (q.waterSegs > 1) {
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterTimeUniform;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          transformed.y += (sin(transformed.x * 0.14 + uTime * 1.4) * 0.15 + cos(transformed.z * 0.16 - uTime * 1.1) * 0.10);`
        );
    };
    waterMat.customProgramCacheKey = () => 'water-ripple-v1';
  }
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = -4;
  group.add(water);

  // Grille spatiale 2D XZ (20x20 cellules de 28u sur 560x560)
  const CELL_SIZE = 28;
  const GRID_DIM = 20;
  const HALF_WORLD = size / 2;
  const treeGrid = Array.from({ length: GRID_DIM * GRID_DIM }, () => []);

  function insertGridObstacle(x, z, entry) {
    const cx = Math.floor((x + HALF_WORLD) / CELL_SIZE);
    const cz = Math.floor((z + HALF_WORLD) / CELL_SIZE);
    if (cx >= 0 && cx < GRID_DIM && cz >= 0 && cz < GRID_DIM) {
      treeGrid[cz * GRID_DIM + cx].push(entry);
    }
  }

  // Végétation : 1 InstancedMesh de troncs + 3 types de houppiers (pin étagé, feuillu, sapin)
  const treeCount = q.trees;
  const pineCount = Math.floor(treeCount * 0.4);
  const broadleafCount = Math.floor(treeCount * 0.3);
  const firCount = treeCount - pineCount - broadleafCount;

  const trunkGeo = new THREE.CylinderGeometry(0.4, 0.6, 4, 5);
  const trunks = new THREE.InstancedMesh(
    trunkGeo,
    new THREE.MeshStandardMaterial({
      map: texLib.bark,
      color: 0xffffff,
      flatShading: true,
      roughness: 0.9,
    }),
    treeCount
  );

  const pineGeo = createTieredPineGeometry();
  const broadleafGeo = new THREE.DodecahedronGeometry(2.3);
  broadleafGeo.scale(1.15, 0.85, 1.15);
  const firGeo = new THREE.ConeGeometry(1.85, 8.5, 6);

  const crownSpecs = [
    {
      mesh: new THREE.InstancedMesh(
        pineGeo,
        new THREE.MeshStandardMaterial({
          map: texLib.leaves,
          color: 0xffffff,
          alphaTest: 0,
          flatShading: true,
        }),
        pineCount
      ),
      baseColor: COLOR_PINE,
      crownOffsetY: 6.5,
      crownBaseOffset: 3.6,
      topOffset: 10.0,
      crownR: 2.1,
    },
    {
      mesh: new THREE.InstancedMesh(
        broadleafGeo,
        new THREE.MeshStandardMaterial({
          map: texLib.leaves,
          color: 0xffffff,
          alphaTest: 0,
          flatShading: true,
        }),
        broadleafCount
      ),
      baseColor: COLOR_BROADLEAF,
      crownOffsetY: 5.2,
      crownBaseOffset: 3.25,
      topOffset: 7.15,
      crownR: 2.3,
    },
    {
      mesh: new THREE.InstancedMesh(
        firGeo,
        new THREE.MeshStandardMaterial({
          map: texLib.leaves,
          color: 0xffffff,
          alphaTest: 0,
          flatShading: true,
        }),
        firCount
      ),
      baseColor: COLOR_FIR,
      crownOffsetY: 6.8,
      crownBaseOffset: 2.55,
      topOffset: 11.05,
      crownR: 1.65,
    },
  ];
  for (let t = 0; t < crownSpecs.length; t++) {
    crownSpecs[t].mesh.castShadow = q.shadows;
  }

  const dummy = new THREE.Object3D();
  for (let i = 0; i < treeCount; i++) {
    let typeIdx = 2;
    let localIdx = i - pineCount - broadleafCount;
    if (i < pineCount) {
      typeIdx = 0;
      localIdx = i;
    } else if (i < pineCount + broadleafCount) {
      typeIdx = 1;
      localIdx = i - pineCount;
    }
    const spec = crownSpecs[typeIdx];

    const angle = Math.random() * Math.PI * 2;
    const rad = 25 + Math.random() * 200;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    const y = terrainHeight(x, z);

    if (y < -2) {
      dummy.scale.setScalar(0);
      dummy.position.set(0, -100, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      spec.mesh.setMatrixAt(localIdx, dummy.matrix);
      spec.mesh.setColorAt(localIdx, spec.baseColor);
    } else {
      const s = 0.7 + Math.random() * 0.9;
      dummy.scale.setScalar(s);
      dummy.position.set(x, y + 2 * s, z);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.y = y + spec.crownOffsetY * s;
      dummy.updateMatrix();
      spec.mesh.setMatrixAt(localIdx, dummy.matrix);

      _workColorA.copy(spec.baseColor);
      if (y > 24) {
        _workColorA.lerp(COLOR_ALPINE_TINT, 0.35);
      }
      _workColorA.offsetHSL((Math.random() - 0.5) * 0.07, 0, (Math.random() - 0.5) * 0.14);
      spec.mesh.setColorAt(localIdx, _workColorA);

      insertGridObstacle(x, z, {
        x,
        z,
        baseY: y,
        crownBaseY: y + spec.crownBaseOffset * s,
        topY: y + spec.topOffset * s,
        trunkR: 0.65 * s,
        crownR: spec.crownR * s,
        collidable: true,
      });
    }
  }
  for (let t = 0; t < crownSpecs.length; t++) {
    if (crownSpecs[t].mesh.instanceColor) {
      crownSpecs[t].mesh.instanceColor.needsUpdate = true;
    }
  }
  group.add(trunks, crownSpecs[0].mesh, crownSpecs[1].mesh, crownSpecs[2].mesh);

  // Rochers instanciés près des berges et pentes
  const rockCount = q.rocks || 0;
  if (rockCount > 0) {
    const rockGeo = createDeformedRockGeometry();
    const rockMat = new THREE.MeshStandardMaterial({
      map: texLib.rock,
      normalMap: texLib.rockNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      color: 0xffffff,
      flatShading: true,
      roughness: 0.95,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = q.shadows;
    rocks.receiveShadow = q.shadows;

    for (let i = 0; i < rockCount; i++) {
      let rx = 0;
      let rz = 0;
      let ry = -10;
      for (let attempt = 0; attempt < 12; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const rad = 22 + Math.random() * 205;
        const cx = Math.cos(angle) * rad;
        const cz = Math.sin(angle) * rad;
        const cy = terrainHeight(cx, cz);
        const onShore = cy >= -2.5 && cy <= 2.5;
        const onSlope = cy >= 8;
        if (onShore || onSlope || (attempt === 11 && cy >= -2.5)) {
          rx = cx;
          rz = cz;
          ry = cy;
          if (onShore || onSlope) break;
        }
      }

      if (ry < -2.5) {
        dummy.scale.setScalar(0);
        dummy.position.set(0, -100, 0);
        dummy.updateMatrix();
        rocks.setMatrixAt(i, dummy.matrix);
        rocks.setColorAt(i, COLOR_ROCK);
        continue;
      }

      const sx = 0.6 + Math.random() * 1.3;
      const sy = 0.5 + Math.random() * 1.0;
      const sz = 0.6 + Math.random() * 1.3;
      dummy.scale.set(sx, sy, sz);
      dummy.position.set(rx, ry + 0.4 * sy, rz);
      dummy.rotation.set(Math.random() * 0.4, Math.random() * Math.PI * 2, Math.random() * 0.4);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);

      const isMossy = Math.random() < 0.35;
      _workColorA.copy(isMossy ? COLOR_ROCK_MOSS : COLOR_ROCK);
      _workColorA.offsetHSL((Math.random() - 0.5) * 0.03, 0, (Math.random() - 0.5) * 0.1);
      rocks.setColorAt(i, _workColorA);

      const approxR = 1.7 * Math.max(sx, sz);
      if (approxR > 2) {
        insertGridObstacle(rx, rz, {
          x: rx,
          z: rz,
          baseY: ry - 1,
          crownBaseY: ry - 1,
          topY: ry + 2.1 * sy,
          trunkR: approxR * 0.85,
          crownR: approxR * 0.85,
          collidable: true,
        });
      }
    }
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    group.add(rocks);
  }

  // Nuages en Sprites dérivant lentement en X
  const cloudCount = q.clouds || 0;
  const cloudSprites = [];
  const cloudSpeeds = new Float32Array(cloudCount);
  if (cloudCount > 0) {
    const cloudMat = new THREE.SpriteMaterial({
      map: CLOUD_SPRITE_TEXTURE,
      color: LAST_CLOUD_TINT.clone(),
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: true,
    });
    ACTIVE_CLOUD_MATERIALS.add(cloudMat);
    const cloudGroup = new THREE.Group();
    for (let i = 0; i < cloudCount; i++) {
      const sprite = new THREE.Sprite(cloudMat);
      sprite.position.set(
        (Math.random() - 0.5) * 480,
        68 + Math.random() * 47,
        (Math.random() - 0.5) * 480
      );
      sprite.scale.set(32 + Math.random() * 34, 16 + Math.random() * 14, 1);
      cloudSpeeds[i] = 1.2 + Math.random() * 1.8;
      cloudGroup.add(sprite);
      cloudSprites.push(sprite);
    }
    group.add(cloudGroup);
  }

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

  // Particules atmosphériques + animation eau & nuages (zéro allocation par frame)
  const particles = createParticles(q.particles, 160, 50, 8);
  if (particles.points) {
    group.add(particles.points);
  }

  function updateWorldEffects(dt) {
    particles.update(dt);
    WATER_NORMAL_TEXTURE.offset.x = (WATER_NORMAL_TEXTURE.offset.x + dt * 0.03) % 1;
    WATER_NORMAL_TEXTURE.offset.y = (WATER_NORMAL_TEXTURE.offset.y + dt * 0.02) % 1;
    if (q.waterSegs > 1) {
      waterTimeUniform.value += dt;
    }
    for (let i = 0; i < cloudSprites.length; i++) {
      const sprite = cloudSprites[i];
      sprite.position.x += cloudSpeeds[i] * dt;
      if (sprite.position.x > 260) {
        sprite.position.x = -260;
      }
    }
  }

  return {
    group,
    collectibles,
    sharedMaterials,
    treeGrid,
    testTreeCollision,
    updateParticles: updateWorldEffects,
    dispose: () => disposeGroupResources(group),
  };
}

export function createNestWorld(qualityKey = 'medium') {
  const group = new THREE.Group();
  const q = CONFIG.QUALITY[qualityKey] || CONFIG.QUALITY.medium;
  const texLib = createTextureLibrary(qualityKey);
  registerCachedTextures(texLib);

  // Falaise du nid avec dégradé vertical (roche sombre -> mousse sommitale)
  const cliffGeo = new THREE.CylinderGeometry(11, 14, 10, q.nestSegments);
  const cliffPos = cliffGeo.attributes.position;
  const cliffColors = new Float32Array(cliffPos.count * 3);
  for (let i = 0; i < cliffPos.count; i++) {
    const t = THREE.MathUtils.clamp((cliffPos.getY(i) + 5) / 10, 0, 1);
    _workColorA.copy(COLOR_CLIFF_DARK).lerp(COLOR_CLIFF_MOSS, t * t);
    cliffColors[i * 3] = _workColorA.r;
    cliffColors[i * 3 + 1] = _workColorA.g;
    cliffColors[i * 3 + 2] = _workColorA.b;
  }
  cliffGeo.setAttribute('color', new THREE.BufferAttribute(cliffColors, 3));
  const cliff = new THREE.Mesh(
    cliffGeo,
    new THREE.MeshStandardMaterial({
      map: texLib.rock,
      normalMap: texLib.rockNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      vertexColors: true,
      flatShading: true,
      roughness: 0.85,
    })
  );
  cliff.position.y = -5.5;
  cliff.castShadow = q.shadows;
  cliff.receiveShadow = q.shadows;
  group.add(cliff);

  const nest = new THREE.Mesh(
    new THREE.TorusGeometry(4.2, 1.1, 6, q.nestSegments),
    new THREE.MeshStandardMaterial({
      map: texLib.bark,
      color: CONFIG.COLORS.nestStraw,
      flatShading: true,
      roughness: 0.95,
    })
  );
  nest.rotation.x = Math.PI / 2;
  nest.position.y = 0.2;
  nest.castShadow = q.shadows;
  nest.receiveShadow = q.shadows;
  group.add(nest);

  // Couronne de 5 à 8 pierres autour du tore de paille
  const stoneCount = qualityKey === 'low' ? 5 : 7;
  const stoneGeo = new THREE.DodecahedronGeometry(0.75);
  const stoneMat = new THREE.MeshStandardMaterial({
    map: texLib.rock,
    normalMap: texLib.rockNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: CONFIG.COLORS.cliff,
    flatShading: true,
    roughness: 0.9,
  });
  for (let i = 0; i < stoneCount; i++) {
    const angle = (i / stoneCount) * Math.PI * 2 + 0.25;
    const rad = 5.4 + (i % 2) * 0.45;
    const stone = new THREE.Mesh(stoneGeo, stoneMat);
    stone.position.set(Math.cos(angle) * rad, -0.05, Math.sin(angle) * rad);
    stone.scale.set(0.85 + (i % 3) * 0.25, 0.55 + (i % 2) * 0.2, 0.8 + ((i + 1) % 3) * 0.2);
    stone.rotation.set(i * 0.4, angle, i * 0.2);
    stone.castShadow = q.shadows;
    stone.receiveShadow = q.shadows;
    group.add(stone);
  }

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
