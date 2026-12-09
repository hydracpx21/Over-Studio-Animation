import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import type { MaterialData, MeshData, Project, SceneObject, Transform, Vec3 } from '../../types';
import { evaluateModifiers } from '../modifiers/modifiers';
import { toBufferGeometry } from '../geometry/meshData';
import { defaultMaterial, downloadBlob, uid } from '../../lib/utils';

function composeWorld(project: Project, obj: SceneObject): THREE.Matrix4 {
  const chain: SceneObject[] = [];
  let cur: SceneObject | undefined = obj;
  while (cur) { chain.unshift(cur); cur = project.objects.find((o) => o.id === cur!.parentId); }
  const m = new THREE.Matrix4();
  for (const o of chain) {
    const t = o.transform;
    const lm = new THREE.Matrix4().compose(
      new THREE.Vector3(...t.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rotation, 'XYZ')),
      new THREE.Vector3(...t.scale),
    );
    m.multiply(lm);
  }
  return m;
}

export async function exportScene(project: Project, format: 'glb' | 'obj'): Promise<Blob> {
  const scene = new THREE.Scene();
  const matById = new Map<string, THREE.MeshStandardMaterial>();
  for (const m of project.materials) {
    matById.set(m.id, new THREE.MeshStandardMaterial({
      color: m.color, roughness: m.roughness, metalness: m.metallic,
      emissive: m.emissive, emissiveIntensity: m.emissiveIntensity,
      opacity: m.opacity, transparent: m.transparent, side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    }));
  }
  for (const obj of project.objects) {
    if (obj.kind === 'mesh' && obj.mesh) {
      const evaluated = evaluateModifiers({ positions: obj.mesh.positions, faces: obj.mesh.faces }, obj.modifiers ?? []);
      const geo = toBufferGeometry(evaluated);
      const mat = (obj.mesh.materialId && matById.get(obj.mesh.materialId)) || new THREE.MeshStandardMaterial({ color: '#b8bfcc' });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = obj.name;
      mesh.applyMatrix4(composeWorld(project, obj));
      scene.add(mesh);
    } else if (obj.kind === 'light' && obj.light) {
      let light: THREE.Light;
      if (obj.light.type === 'directional') light = new THREE.DirectionalLight(obj.light.color, obj.light.intensity);
      else if (obj.light.type === 'spot') light = new THREE.SpotLight(obj.light.color, obj.light.intensity, obj.light.distance, obj.light.angle, obj.light.penumbra);
      else if (obj.light.type === 'ambient') light = new THREE.AmbientLight(obj.light.color, obj.light.intensity);
      else light = new THREE.PointLight(obj.light.color, obj.light.intensity, obj.light.distance);
      light.name = obj.name;
      light.applyMatrix4(composeWorld(project, obj));
      scene.add(light);
    } else if (obj.kind === 'camera' && obj.camera) {
      const cam = obj.camera.projection === 'orthographic'
        ? new THREE.OrthographicCamera(-obj.camera.orthoSize, obj.camera.orthoSize, obj.camera.orthoSize, -obj.camera.orthoSize, obj.camera.near, obj.camera.far)
        : new THREE.PerspectiveCamera(obj.camera.fov, 16 / 9, obj.camera.near, obj.camera.far);
      cam.name = obj.name;
      cam.applyMatrix4(composeWorld(project, obj));
      scene.add(cam);
    }
  }
  if (format === 'obj') {
    const text = new OBJExporter().parse(scene);
    return new Blob([text], { type: 'text/plain' });
  }
  const exporter = new GLTFExporter();
  const data = await exporter.parseAsync(scene, { binary: true });
  return new Blob([data as ArrayBuffer], { type: 'model/gltf-binary' });
}

export async function downloadScene(project: Project, format: 'glb' | 'obj') {
  const blob = await exportScene(project, format);
  downloadBlob(blob, `${project.name.replace(/[^\w\-]+/g, '-').toLowerCase()}.${format}`);
}

function geometryToMeshData(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): MeshData {
  const g = geometry.index ? geometry.clone() : geometry.clone();
  const pos = g.getAttribute('position');
  const index = g.getIndex();
  const positions: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(matrix);
    positions.push(v.x, v.y, v.z);
  }
  const faces: number[][] = [];
  if (index) {
    for (let i = 0; i < index.count; i += 3) faces.push([index.getX(i), index.getX(i + 1), index.getX(i + 2)]);
  } else {
    for (let i = 0; i < pos.count; i += 3) faces.push([i, i + 1, i + 2]);
  }
  return { positions, faces };
}

export async function importModelFile(file: File, collectionId: string): Promise<{ objects: SceneObject[]; materials: MaterialData[] }> {
  const name = file.name.replace(/\.[^.]+$/, '');
  const materials: MaterialData[] = [];
  const objects: SceneObject[] = [];
  const root = new THREE.Group();

  if (/\.(glb|gltf)$/i.test(file.name)) {
    const buf = await file.arrayBuffer();
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    root.add(gltf.scene);
  } else if (/\.obj$/i.test(file.name)) {
    const text = await file.text();
    const obj = new OBJLoader().parse(text);
    root.add(obj);
  } else {
    throw new Error('Formato não suportado. Use GLB, glTF ou OBJ.');
  }
  root.updateMatrixWorld(true);

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry as THREE.BufferGeometry;
    const data = geometryToMeshData(geo, mesh.matrixWorld);
    if (!data.positions.length || !data.faces.length) return;
    let mat = materials.find((m) => m.name === `Importado · ${mesh.name || name}`);
    if (!mat) {
      mat = defaultMaterial(`Importado · ${mesh.name || name}`);
      const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (src && (src as THREE.MeshStandardMaterial).color) {
        mat.color = `#${(src as THREE.MeshStandardMaterial).color.getHexString()}`;
        mat.roughness = (src as any).roughness ?? 0.5;
        mat.metallic = (src as any).metalness ?? 0;
      }
      materials.push(mat);
    }
    const obj: SceneObject = {
      id: uid('obj_'),
      name: mesh.name || `${name} · ${objects.length + 1}`,
      kind: 'mesh',
      parentId: null,
      collectionId,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      visible: true,
      locked: false,
      mesh: { ...data, primitive: 'custom', materialId: mat.id },
      modifiers: [],
    };
    objects.push(obj);
  });

  if (!objects.length) throw new Error('Nenhuma malha encontrada no arquivo.');
  return { objects, materials };
}

export function transformOf(position: Vec3, rotation: Vec3, scale: Vec3): Transform {
  return { position, rotation, scale };
}
