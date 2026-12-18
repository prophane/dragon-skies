import * as THREE from '../lib/three.module.js';
import { GLTFLoader } from '../lib/GLTFLoader.js';

const DRAGON_MODEL_URL = 'assets/dragon.glb';
const TARGET_HEIGHT = 3;
const HURT_FLASH_COLOR = 0xff3b30;

const gltfLoader = new GLTFLoader();

/**
 * Crée un substitut géométrique discret (2 maillages max) affiché pendant
 * le chargement du modèle GLB ou en cas d'échec de chargement.
 */
function createFallbackDragon() {
  const group = new THREE.Group();

  const bodyGeo = new THREE.ConeGeometry(0.65, 2.2, 6);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x7d858c,
    roughness: 0.6,
    metalness: 0.05,
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.rotation.x = Math.PI / 2;
  bodyMesh.scale.set(1.1, 1.0, 0.45);
  bodyMesh.position.set(0, 0.35, 0);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = false;

  const accentGeo = new THREE.ConeGeometry(0.32, 0.95, 5);
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xe67e22,
    roughness: 0.55,
    metalness: 0.05,
  });
  const accentMesh = new THREE.Mesh(accentGeo, accentMat);
  accentMesh.rotation.x = Math.PI / 2;
  accentMesh.scale.set(1.35, 1.0, 0.28);
  accentMesh.position.set(0, 0.52, -0.2);
  accentMesh.castShadow = true;
  accentMesh.receiveShadow = false;

  group.add(bodyMesh, accentMesh);

  return {
    group,
    dispose() {
      bodyGeo.dispose();
      accentGeo.dispose();
      bodyMat.dispose();
      accentMat.dispose();
    },
  };
}

/**
 * Normalise la taille (hauteur ≈ 3 unités) et l'ancrage au sol (y = 0, centré en X/Z)
 * du modèle chargé via sa boîte englobante, sans modifier le groupe racine externe.
 */
function normalizeModelTransform(model) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);

  if (size.y > 0) {
    const scaleFactor = TARGET_HEIGHT / size.y;
    model.scale.multiplyScalar(scaleFactor);
    model.updateMatrixWorld(true);
    box.setFromObject(model);
  }

  const center = new THREE.Vector3();
  box.getCenter(center);
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y;
}

export function createDragon() {
  const root = new THREE.Group();
  const fallback = createFallbackDragon();
  root.add(fallback.group);

  const hurtMaterials = [];
  let hurtIntensity = 0;
  let mixer = null;
  let flyingAction = null;

  const applyHurtFlash = (intensity) => {
    const v = Math.max(0, Math.min(1, intensity || 0));
    hurtIntensity = v;
    const hex = v > 0 ? HURT_FLASH_COLOR : 0x000000;
    for (const mat of hurtMaterials) {
      mat.emissive.setHex(hex);
      mat.emissiveIntensity = v;
    }
  };

  gltfLoader.load(
    DRAGON_MODEL_URL,
    (gltf) => {
      try {
        const model = gltf.scene;
        if (!model) return;

        const seenMaterials = new Set();
        model.traverse((obj) => {
          if (!obj.isMesh) return;
          obj.castShadow = true;
          obj.receiveShadow = false;

          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat || seenMaterials.has(mat)) continue;
            seenMaterials.add(mat);

            if ('roughness' in mat) mat.roughness = 0.55;
            if ('metalness' in mat) mat.metalness = 0.05;
            if ('flatShading' in mat) {
              mat.flatShading = false;
              mat.needsUpdate = true;
            }

            if (mat.isMeshStandardMaterial) {
              hurtMaterials.push(mat);
            }
          }
        });

        normalizeModelTransform(model);

        const clips = gltf.animations || [];
        if (clips.length > 0) {
          mixer = new THREE.AnimationMixer(model);
          const flyingClip = clips.find((c) => c.name === 'Dragon_Flying') || clips[0];
          if (flyingClip) {
            flyingAction = mixer.clipAction(flyingClip);
            flyingAction.play();
          }
        }

        if (hurtIntensity > 0) {
          applyHurtFlash(hurtIntensity);
        }

        root.remove(fallback.group);
        fallback.dispose();
        root.add(model);
      } catch {
        // En cas d'erreur de préparation, le substitut reste visible sans bloquer le jeu
      }
    },
    undefined,
    () => {
      // Échec de chargement silencieux : le substitut reste affiché dans root
    }
  );

  return {
    root,
    setStageScale(scale) {
      root.scale.setScalar(scale);
    },
    // Flash visuel de dégâts sans altérer les couleurs de base au repos
    setHurtFlash(intensity) {
      applyHurtFlash(intensity);
    },
    animate(dt, { flapSpeed = 3.5, glide = false } = {}) {
      if (!mixer) return;
      if (flyingAction) {
        const targetScale = glide
          ? 0.6
          : Math.max(0.6, Math.min(1.6, flapSpeed * 0.2));
        flyingAction.timeScale = targetScale;
      }
      mixer.update(dt || 0);
    },
  };
}
