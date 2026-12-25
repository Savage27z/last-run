import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const BASE = `${import.meta.env.BASE_URL}assets/`;

export class Assets {
  private manager = new THREE.LoadingManager();
  private gltf = new GLTFLoader(this.manager).setMeshoptDecoder(MeshoptDecoder);
  private textures = new THREE.TextureLoader(this.manager);
  private models = new Map<string, GLTF>();
  private pending: Promise<unknown>[] = [];

  constructor(onProgress: (k: number) => void) {
    this.manager.onProgress = (_url, loaded, total) => onProgress(loaded / total);
  }

  async preload(names: string[]) {
    await Promise.all(names.map(async (name) => this.models.set(name, await this.gltf.loadAsync(`${BASE}${name}.glb`))));
  }

  /** Resolves once every texture asked for so far has arrived. */
  async settle() {
    await Promise.all(this.pending);
  }

  model(name: string): GLTF {
    const found = this.models.get(name);
    if (!found) throw new Error(`Model ${name} was not preloaded`);
    return found;
  }

  environment(name: string, renderer: THREE.WebGLRenderer): Promise<THREE.Texture> {
    return new HDRLoader(this.manager).loadAsync(`${BASE}env/${name}_1k.hdr`).then((hdr) => {
      const generator = new THREE.PMREMGenerator(renderer);
      const texture = generator.fromEquirectangular(hdr).texture;
      hdr.dispose();
      generator.dispose();
      return texture;
    });
  }

  /** A PBR material from a Poly Haven set. UVs are in metres, `size` is how many metres one tile covers. */
  material(name: string, size: number, options: THREE.MeshStandardMaterialParameters & { flat?: boolean } = {}) {
    const { flat, ...rest } = options;
    const map = (suffix: string, srgb = false) => {
      const texture = new THREE.Texture();
      this.pending.push(this.textures.loadAsync(`${BASE}textures/${name}_${suffix}.webp`).then((loaded) => {
        texture.image = loaded.image;
        texture.needsUpdate = true;
      }));
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.setScalar(1 / size);
      texture.anisotropy = 8;
      if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    };
    const arm = map('arm');
    return new THREE.MeshStandardMaterial({
      ...(flat ? {} : { map: map('Diffuse', true) }),
      normalMap: map('nor_gl'),
      roughnessMap: arm,
      metalnessMap: arm,
      metalness: 1,
      roughness: 1,
      ...rest,
    });
  }
}
