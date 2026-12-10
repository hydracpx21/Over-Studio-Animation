import * as THREE from 'three';
import type {
  ActionData, ArmatureData, CameraData, ExpressionWeights, LightData, MaterialData, MeshData,
  Project, SceneObject, Transform, Vec3,
} from '../../types';
import { evaluateModifiers } from '../modifiers/modifiers';
import { bounds, edgesOf, toBufferGeometry, triangulate } from '../geometry/meshData';
import { compileMaterial } from '../materials/nodegraph';
import { ArmatureRuntime, buildSkin, deformSkin, type SkinRT } from './armatureRuntime';
import {
  ClothSim, HairSim, ParticleSystem, PhysicsSim, bodyRadius, particleMaterial,
} from '../sim/sims';
import { sampleAction } from '../anim/anim';
import { resolveCamera } from '../camera/cinematic';

export interface Runtime {
  id: string;
  kind: SceneObject['kind'];
  group: THREE.Group;
  mesh?: THREE.Mesh;
  material?: THREE.MeshStandardMaterial;
  baseColor?: THREE.Color;
  meshSig?: string;
  meshData?: MeshData;
  baseMeshData?: MeshData;
  triToFace?: number[];
  skin?: SkinRT;
  light?: THREE.Light;
  lightHelper?: THREE.Object3D;
  lightIcon?: THREE.Mesh;
  baseLightColor?: THREE.Color;
  baseLightIntensity?: number;
  camera?: THREE.Camera;
  cameraIcon?: THREE.Mesh;
  armature?: ArmatureRuntime;
  armatureSig?: string;
  particles?: ParticleSystem;
  particlePoints?: THREE.Points;
  cloth?: ClothSim;
  clothMesh?: THREE.Mesh;
  hair?: HairSim;
  hairLines?: THREE.LineSegments;
  sigs: Record<string, string>;
  exprOverride?: Partial<ExpressionWeights>;
}

const DEFAULT_MESH_MAT = () => new THREE.MeshStandardMaterial({ color: '#aeb6c4', roughness: 0.55, metalness: 0.05 });
const ACCENT = 0x8b7cff;

function createCameraIcon(): THREE.Mesh {
  const material = new THREE.MeshBasicMaterial({ color: '#cfd6e2', transparent: true, opacity: 0.95, depthTest: false });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.34), material);
  body.userData.helper = true;
  body.renderOrder = 12;

  const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.09, 0.11, 18),
    new THREE.MeshBasicMaterial({ color: '#232b3a', depthTest: false }),
  );
  lens.rotation.x = Math.PI / 2;
  lens.position.z = -0.225;
  body.add(lens);

  const viewfinder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.09), material);
  viewfinder.position.set(0, 0.125, 0.02);
  body.add(viewfinder);

  const record = new THREE.Mesh(
    new THREE.SphereGeometry(0.022, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff5d73, depthTest: false }),
  );
  record.position.set(0.085, 0.075, 0.18);
  body.add(record);

  const near = 0.17;
  const far = 0.55;
  const nw = 0.12;
  const nh = 0.075;
  const fw = 0.2;
  const fh = 0.13;
  const points = [
    new THREE.Vector3(-nw, nh, -near), new THREE.Vector3(-fw, fh, -far),
    new THREE.Vector3(nw, nh, -near), new THREE.Vector3(fw, fh, -far),
    new THREE.Vector3(-nw, -nh, -near), new THREE.Vector3(-fw, -fh, -far),
    new THREE.Vector3(nw, -nh, -near), new THREE.Vector3(fw, -fh, -far),
    new THREE.Vector3(-fw, fh, -far), new THREE.Vector3(fw, fh, -far),
    new THREE.Vector3(fw, fh, -far), new THREE.Vector3(fw, -fh, -far),
    new THREE.Vector3(fw, -fh, -far), new THREE.Vector3(-fw, -fh, -far),
    new THREE.Vector3(-fw, -fh, -far), new THREE.Vector3(-fw, fh, -far),
  ];
  const lines = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.5, depthTest: false }),
  );
  lines.renderOrder = 11;
  body.add(lines);
  return body;
}

function addSphericalUVs(geo: THREE.BufferGeometry, mesh: MeshData) {
  const b = bounds(mesh);
  const count = mesh.positions.length / 3;
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = mesh.positions[i * 3] - b.center[0];
    const y = mesh.positions[i * 3 + 1] - b.center[1];
    const z = mesh.positions[i * 3 + 2] - b.center[2];
    uv[i * 2] = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
    uv[i * 2 + 1] = b.size[1] > 0.00001 ? (y + b.size[1] / 2) / b.size[1] : 0.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function hashSample(m: MeshData): number {
  const n = m.positions.length;
  if (!n) return 0;
  let h = n * 31 + m.faces.length;
  for (const i of [0, Math.floor(n / 3), n - 3]) h = (h * 131 + Math.round(m.positions[i] * 1000)) | 0;
  return h;
}

export class SceneRuntime {
  scene: THREE.Scene;
  project: Project | null = null;
  runtimes = new Map<string, Runtime>();
  private materials = new Map<string, { key: string; mat: THREE.MeshStandardMaterial; textures: THREE.Texture[] }>();
  private imageCache = new Map<string, THREE.Texture>();
  defaultMaterial = DEFAULT_MESH_MAT();
  clayMaterial = new THREE.MeshStandardMaterial({ color: '#b9c1cf', roughness: 0.7, metalness: 0.02 });
  wireMaterial = new THREE.MeshBasicMaterial({ color: '#8fa3bf', wireframe: true });
  private helperGroup = new THREE.Group();
  private grid: THREE.Mesh;
  private gridMaterial: THREE.ShaderMaterial;
  private gridEnabled = true;
  private ground: THREE.Mesh;
  private axes: THREE.AxesHelper;
  private ambient: THREE.AmbientLight;
  private hemi: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private backgroundSig = '';
  private backgroundTex: THREE.Texture | null = null;
  private physics = new PhysicsSim();
  private physicsIds = new Set<string>();
  private collectionVisible = new Map<string, boolean>();
  shading: 'solid' | 'material' | 'wireframe' | 'rendered' = 'material';
  editMode = false;
  boneOverrides = new Map<string, Map<string, Vec3>>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.helperGroup.name = 'helpers';
    scene.add(this.helperGroup);

    this.gridMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uMinor: { value: new THREE.Color('#2a3548') },
        uMajor: { value: new THREE.Color('#5a6a8a') },
        uAxisX: { value: new THREE.Color('#b84b58') },
        uAxisZ: { value: new THREE.Color('#4666b8') },
        uCameraXZ: { value: new THREE.Vector2(0, 0) },
        uFade: { value: 320 },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec3 vWorld;
        uniform vec3 uMinor;
        uniform vec3 uMajor;
        uniform vec3 uAxisX;
        uniform vec3 uAxisZ;
        uniform vec2 uCameraXZ;
        uniform float uFade;
        float lineMask(vec2 p, float spacing) {
          vec2 coord = p / spacing;
          vec2 width = fwidth(coord);
          vec2 grid = abs(fract(coord - 0.5) - 0.5) / max(width, vec2(1e-5));
          return 1.0 - min(min(grid.x, grid.y), 1.0);
        }
        void main() {
          vec2 p = vWorld.xz;
          float minor = lineMask(p, 1.0);
          float major = lineMask(p, 10.0);
          float xAxis = 1.0 - min(abs(p.y) / max(fwidth(p.y), 1e-5), 1.0);
          float zAxis = 1.0 - min(abs(p.x) / max(fwidth(p.x), 1e-5), 1.0);
          vec3 color = mix(uMinor, uMajor, major);
          float alpha = max(minor * 0.38, major * 0.82);
          color = mix(color, uAxisX, xAxis);
          color = mix(color, uAxisZ, zAxis);
          alpha = max(alpha, max(xAxis, zAxis) * 0.95);
          float d = distance(p, uCameraXZ);
          alpha *= 1.0 - smoothstep(uFade * 0.45, uFade, d);
          if (alpha < 0.008) discard;
          gl_FragColor = vec4(color, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(100000, 100000), this.gridMaterial);
    this.grid.rotation.x = -Math.PI / 2;
    this.grid.position.y = 0.001;
    this.grid.frustumCulled = false;
    this.grid.renderOrder = 1;
    this.grid.userData.helper = true;
    this.helperGroup.add(this.grid);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(100000, 100000),
      new THREE.MeshStandardMaterial({ color: '#0d1016', roughness: 0.96, metalness: 0 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.002;
    this.ground.receiveShadow = true;
    this.ground.userData.helper = true;
    scene.add(this.ground);

    this.axes = new THREE.AxesHelper(1.6);
    this.axes.userData.helper = true;
    this.helperGroup.add(this.axes);

    this.ambient = new THREE.AmbientLight('#9fb4ff', 0.5);
    this.hemi = new THREE.HemisphereLight('#bcd0ff', '#0a0c10', 0.5);
    this.keyLight = new THREE.DirectionalLight('#fff6ea', 1.4);
    this.keyLight.position.set(5, 9, 6);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.normalBias = 0.03;
    this.keyLight.shadow.camera.left = -12;
    this.keyLight.shadow.camera.right = 12;
    this.keyLight.shadow.camera.top = 12;
    this.keyLight.shadow.camera.bottom = -12;
    this.keyLight.shadow.camera.far = 40;
    scene.add(this.ambient, this.hemi, this.keyLight);
    this.keyLight.target.position.set(0, 0.8, 0);
    scene.add(this.keyLight.target);
  }

  setHelpersVisible(visible: boolean) {
    this.helperGroup.visible = visible;
    this.grid.visible = visible && this.gridEnabled && (this.project?.environment.gridVisible ?? true);
    this.ground.visible = visible && (this.project?.environment.groundVisible ?? true);
    for (const rt of this.runtimes.values()) {
      if (rt.lightHelper) rt.lightHelper.visible = visible;
      if (rt.cameraIcon) rt.cameraIcon.visible = visible;
      if (rt.lightIcon) rt.lightIcon.visible = visible;
    }
  }

  setEditorMode(mode: string) {
    const next = mode === 'edit' || mode === 'sculpt';
    if (next !== this.editMode) {
      this.editMode = next;
      if (this.project) {
        for (const rt of this.runtimes.values()) {
          const obj = this.project.objects.find((o) => o.id === rt.id);
          if (obj && obj.kind === 'mesh') this.rebuildMesh(rt, obj, this.project);
        }
      }
    }
  }

  setShading(mode: 'solid' | 'material' | 'wireframe' | 'rendered') {
    this.shading = mode;
    for (const rt of this.runtimes.values()) {
      if (!rt.mesh) continue;
      if (mode === 'solid') rt.mesh.material = this.clayMaterial;
      else if (mode === 'wireframe') rt.mesh.material = this.wireMaterial;
      else rt.mesh.material = rt.material ?? this.defaultMaterial;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Sync                                                              */
  /* ---------------------------------------------------------------- */

  sync(project: Project) {
    this.project = project;
    this.applyEnvironment(project);
    this.rebuildMaterials(project);
    this.collectionVisible = new Map(project.collections.map((c) => [c.id, c.visible]));
    const ordered = [...project.objects].sort((a, b) => {
      if (a.kind === 'armature' && b.kind !== 'armature') return -1;
      if (b.kind === 'armature' && a.kind !== 'armature') return 1;
      return 0;
    });
    const alive = new Set<string>();
    for (const obj of ordered) {
      alive.add(obj.id);
      let rt = this.runtimes.get(obj.id);
      if (!rt || rt.kind !== obj.kind) {
        if (rt) this.disposeRuntime(rt);
        rt = this.createRuntime(obj);
        this.runtimes.set(obj.id, rt);
      }
      this.updateRuntime(rt, obj, project);
    }
    for (const [id, rt] of [...this.runtimes]) {
      if (!alive.has(id)) { this.disposeRuntime(rt); this.runtimes.delete(id); }
    }
    for (const obj of project.objects) {
      const rt = this.runtimes.get(obj.id);
      if (!rt) continue;
      const parent = obj.parentId ? this.runtimes.get(obj.parentId)?.group ?? this.scene : this.scene;
      if (rt.group.parent !== parent) parent.add(rt.group);
    }
    this.rebuildPhysics(project);
    this.applyBaseState();
    this.setShading(this.shading);
  }

  private applyEnvironment(project: Project) {
    const env = project.environment;
    const sig = JSON.stringify(env);
    if (sig !== this.backgroundSig) {
      this.backgroundSig = sig;
      if (this.backgroundTex) this.backgroundTex.dispose();
      this.backgroundTex = null;
      if (env.background === 'solid') {
        this.scene.background = new THREE.Color(env.colorB);
      } else {
        const c = document.createElement('canvas');
        c.width = 8; c.height = 256;
        const ctx = c.getContext('2d')!;
        const g = ctx.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, env.colorA);
        g.addColorStop(1, env.colorB);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 8, 256);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        this.backgroundTex = tex;
        this.scene.background = tex;
      }
    }
    this.scene.fog = env.fogEnabled ? new THREE.Fog(env.fogColor, env.fogNear, env.fogFar) : null;
    this.ambient.color.set(env.ambientColor);
    this.ambient.intensity = env.ambientIntensity;
    this.hemi.intensity = env.ambientIntensity * 0.8;
    this.hemi.color.set(env.ambientColor);
    this.grid.visible = this.gridEnabled && env.gridVisible;
    this.ground.visible = env.groundVisible;
    (this.ground.material as THREE.MeshStandardMaterial).color.set(env.groundColor);
  }

  private rebuildMaterials(project: Project) {
    const alive = new Set(project.materials.map((m) => m.id));
    for (const [id, entry] of [...this.materials]) {
      if (!alive.has(id)) {
        entry.mat.dispose();
        entry.textures.forEach((t) => t.dispose());
        this.materials.delete(id);
      }
    }
    for (const mat of project.materials) {
      const key = JSON.stringify(mat);
      const hit = this.materials.get(mat.id);
      if (hit && hit.key === key) continue;
      if (hit) { hit.mat.dispose(); hit.textures.forEach((t) => t.dispose()); }
      const compiled = compileMaterial(mat, project.textures, this.imageCache);
      this.materials.set(mat.id, { key, mat: compiled.material, textures: compiled.textures });
    }
  }

  getMaterial(matId: string | null | undefined): THREE.MeshStandardMaterial {
    if (!matId) return this.defaultMaterial;
    return this.materials.get(matId)?.mat ?? this.defaultMaterial;
  }

  private createRuntime(obj: SceneObject): Runtime {
    const group = new THREE.Group();
    group.name = obj.name;
    group.userData.objectId = obj.id;
    const rt: Runtime = { id: obj.id, kind: obj.kind, group, sigs: {} };

    if (obj.kind === 'mesh') {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.defaultMaterial);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.objectId = obj.id;
      group.add(mesh);
      rt.mesh = mesh;
    } else if (obj.kind === 'light') {
      rt.lightIcon = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 12, 8),
        new THREE.MeshBasicMaterial({ color: obj.light?.color ?? '#ffffff' }),
      );
      rt.lightIcon.userData.helper = true;
      group.add(rt.lightIcon);
    } else if (obj.kind === 'camera') {
      const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
      group.add(cam);
      rt.camera = cam;
      const icon = createCameraIcon();
      icon.userData.objectId = obj.id;
      group.add(icon);
      rt.cameraIcon = icon;
    } else if (obj.kind === 'armature') {
      rt.armature = new ArmatureRuntime(group);
    } else if (obj.kind === 'empty' || obj.kind === 'group') {
      const axes = new THREE.AxesHelper(0.5);
      axes.userData.helper = true;
      group.add(axes);
    } else if (obj.kind === 'particles') {
      const sys = new ParticleSystem(obj.particles!);
      const geo = sys.buildGeometry();
      const points = new THREE.Points(geo, particleMaterial());
      points.userData.objectId = obj.id;
      points.frustumCulled = false;
      group.add(points);
      rt.particles = sys;
      rt.particlePoints = points;
    } else if (obj.kind === 'cloth') {
      const sys = new ClothSim(obj.cloth!);
      const geo = sys.buildGeometry();
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        color: obj.cloth?.color ?? '#c8cdd6', roughness: 0.85, metalness: 0, side: THREE.DoubleSide,
      }));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.objectId = obj.id;
      group.add(mesh);
      rt.cloth = sys;
      rt.clothMesh = mesh;
    } else if (obj.kind === 'hair') {
      const sys = new HairSim(obj.hair!);
      const lines = new THREE.LineSegments(
        sys.buildGeometry(),
        new THREE.LineBasicMaterial({ color: obj.hair?.color ?? '#3a2a20' }),
      );
      lines.userData.objectId = obj.id;
      lines.frustumCulled = false;
      group.add(lines);
      rt.hair = sys;
      rt.hairLines = lines;
    }
    this.scene.add(group);
    return rt;
  }

  private updateRuntime(rt: Runtime, obj: SceneObject, project: Project) {
    rt.group.name = obj.name;
    rt.group.visible = obj.visible && (this.collectionVisible.get(obj.collectionId) ?? true);
    this.applyTransform(rt.group, obj.transform);

    if (obj.kind === 'mesh' && rt.mesh && obj.mesh) {
      const sig = JSON.stringify(obj.modifiers ?? []) + '|' + hashSample(obj.mesh) + '|' + (obj.mesh.materialId ?? '') + '|' + (obj.meshRev ?? 0) + '|' + this.editMode;
      if (rt.meshSig !== sig) {
        rt.meshSig = sig;
        this.rebuildMesh(rt, obj, project);
      }
      const mat = this.getMaterial(obj.mesh.materialId);
      rt.material = mat;
      rt.baseColor = mat.color.clone();
      rt.mesh.material = this.shading === 'solid' ? this.clayMaterial : this.shading === 'wireframe' ? this.wireMaterial : mat;
      if (obj.skin) {
        const armObj = project.objects.find((o) => o.id === obj.skin!.armatureId);
        const armRt = obj.skin ? this.runtimes.get(obj.skin.armatureId) : undefined;
        if (armObj?.armature && armRt?.armature) {
          const source = rt.meshData!;
          if (!rt.skin || rt.skin.source.positions.length !== source.positions.length) {
            rt.skin = buildSkin(source, armObj.armature, obj.skin.influences);
          } else {
            rt.skin.source = source;
          }
        }
      } else {
        rt.skin = undefined;
      }
    }

    if (obj.kind === 'light' && obj.light) {
      this.updateLight(rt, obj, obj.light);
    }
    if (obj.kind === 'camera' && obj.camera) {
      this.updateCamera(rt, obj, obj.camera);
    }
    if (obj.kind === 'armature' && obj.armature && rt.armature) {
      const sig = JSON.stringify(obj.armature.bones);
      if (rt.armatureSig !== sig) {
        rt.armatureSig = sig;
        rt.armature.build(obj.armature);
      }
    }
    if (obj.kind === 'particles' && obj.particles) {
      const sig = JSON.stringify(obj.particles);
      if (rt.sigs.particles !== sig) {
        rt.sigs.particles = sig;
        rt.particles = new ParticleSystem(obj.particles);
        if (rt.particlePoints) {
          rt.particlePoints.geometry.dispose();
          rt.particlePoints.geometry = rt.particles.buildGeometry();
        }
      }
    }
    if (obj.kind === 'cloth' && obj.cloth) {
      const sig = JSON.stringify(obj.cloth);
      if (rt.sigs.cloth !== sig) {
        rt.sigs.cloth = sig;
        rt.cloth = new ClothSim(obj.cloth);
        if (rt.clothMesh) {
          rt.clothMesh.geometry.dispose();
          rt.clothMesh.geometry = rt.cloth.buildGeometry();
          (rt.clothMesh.material as THREE.MeshStandardMaterial).color.set(obj.cloth.color);
        }
      }
    }
    if (obj.kind === 'hair' && obj.hair) {
      const sig = JSON.stringify(obj.hair);
      if (rt.sigs.hair !== sig) {
        rt.sigs.hair = sig;
        rt.hair = new HairSim(obj.hair);
        if (rt.hairLines) {
          rt.hairLines.geometry.dispose();
          rt.hairLines.geometry = rt.hair.buildGeometry();
          (rt.hairLines.material as THREE.LineBasicMaterial).color.set(obj.hair.color);
        }
      }
    }
  }

  private rebuildMesh(rt: Runtime, obj: SceneObject, project: Project) {
    if (!obj.mesh || !rt.mesh) return;
    const base: MeshData = { positions: [...obj.mesh.positions], faces: obj.mesh.faces.map((f) => [...f]) };
    const evaluated = this.editMode ? base : evaluateModifiers(base, obj.modifiers ?? []);
    const geo = toBufferGeometry(evaluated);
    addSphericalUVs(geo, evaluated);
    rt.mesh.geometry.dispose();
    rt.mesh.geometry = geo;
    rt.meshData = evaluated;
    rt.baseMeshData = base;
    rt.triToFace = [];
    evaluated.faces.forEach((f, fi) => {
      for (let i = 1; i < f.length - 1; i++) rt.triToFace!.push(fi);
    });
    rt.skin = undefined;
    if (obj.skin) {
      const armObj = project.objects.find((o) => o.id === obj.skin!.armatureId);
      if (armObj?.armature) rt.skin = buildSkin(evaluated, armObj.armature, obj.skin.influences);
    }
    rt.mesh.material = this.shading === 'solid' ? this.clayMaterial : this.shading === 'wireframe' ? this.wireMaterial : (rt.material ?? this.defaultMaterial);
  }

  private updateLight(rt: Runtime, obj: SceneObject, data: LightData) {
    const sig = JSON.stringify(data);
    if (rt.sigs.light !== sig) {
      rt.sigs.light = sig;
      if (rt.light) { rt.light.removeFromParent(); }
      if (rt.lightHelper) { rt.lightHelper.removeFromParent(); }
      if (rt.lightIcon) rt.lightIcon.removeFromParent();
      let light: THREE.Light;
      switch (data.type) {
        case 'ambient': light = new THREE.AmbientLight(data.color, data.intensity); break;
        case 'directional': {
          const d = new THREE.DirectionalLight(data.color, data.intensity);
          d.castShadow = data.castShadow;
          d.shadow.mapSize.set(2048, 2048);
          d.shadow.normalBias = 0.03;
          d.shadow.camera.left = -12; d.shadow.camera.right = 12;
          d.shadow.camera.top = 12; d.shadow.camera.bottom = -12;
          d.target.position.set(0, 0.8, 0);
          rt.group.add(d.target);
          light = d;
          break;
        }
        case 'spot': {
          const s = new THREE.SpotLight(data.color, data.intensity, data.distance, data.angle, data.penumbra, data.decay);
          s.castShadow = data.castShadow;
          s.shadow.mapSize.set(2048, 2048);
          s.shadow.normalBias = 0.03;
          s.target.position.set(0, 0, 0);
          rt.group.add(s.target);
          light = s;
          break;
        }
        case 'area': {
          const a = new THREE.RectAreaLight(data.color, data.intensity, data.width, data.height);
          a.lookAt(0, 0, -1);
          light = a;
          break;
        }
        case 'point': default: {
          const p = new THREE.PointLight(data.color, data.intensity, data.distance, data.decay);
          p.castShadow = data.castShadow;
          p.shadow.mapSize.set(1024, 1024);
          p.shadow.normalBias = 0.04;
          light = p;
        }
      }
      rt.light = light;
      rt.baseLightColor = new THREE.Color(data.color);
      rt.baseLightIntensity = data.intensity;
      rt.group.add(light);
      const icon = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 12, 8),
        new THREE.MeshBasicMaterial({ color: data.color }),
      );
      icon.userData.helper = true;
      rt.group.add(icon);
      rt.lightIcon = icon;
      let helper: THREE.Object3D | null = null;
      if (data.type === 'point') helper = new THREE.PointLightHelper(light as THREE.PointLight, 0.25, data.color);
      else if (data.type === 'directional') helper = new THREE.DirectionalLightHelper(light as THREE.DirectionalLight, 0.6, data.color);
      else if (data.type === 'spot') helper = new THREE.SpotLightHelper(light as THREE.SpotLight, data.color);
      if (helper) {
        helper.userData.helper = true;
        this.scene.add(helper);
        rt.lightHelper = helper;
      }
    } else if (rt.light) {
      rt.light.color.set(data.color);
      rt.light.intensity = data.intensity;
      rt.baseLightColor = new THREE.Color(data.color);
      rt.baseLightIntensity = data.intensity;
    }
  }

  private updateCamera(rt: Runtime, obj: SceneObject, data: CameraData) {
    const resolved = resolveCamera(data);
    const sig = JSON.stringify(resolved);
    if (rt.sigs.camera !== sig || !rt.camera) {
      rt.sigs.camera = sig;
      if (rt.camera) rt.camera.removeFromParent();
      let cam: THREE.Camera;
      if (resolved.projection === 'orthographic') {
        const o = new THREE.OrthographicCamera(-resolved.orthoSize, resolved.orthoSize, resolved.orthoSize, -resolved.orthoSize, resolved.near, resolved.far);
        cam = o;
      } else {
        cam = new THREE.PerspectiveCamera(resolved.fov, 16 / 9, resolved.near, resolved.far);
      }
      cam.userData.objectId = obj.id;
      rt.group.add(cam);
      rt.camera = cam;
    }
  }

  private rebuildPhysics(project: Project) {
    this.physics = new PhysicsSim();
    this.physicsIds.clear();
    for (const obj of project.objects) {
      if (obj.physics?.enabled) {
        this.physics.add(obj.id, obj.transform.position, obj.transform.rotation, bodyRadius(obj));
        this.physicsIds.add(obj.id);
      }
    }
  }

  applyTransform(group: THREE.Object3D, t: Transform) {
    group.position.set(t.position[0], t.position[1], t.position[2]);
    group.rotation.set(t.rotation[0], t.rotation[1], t.rotation[2], 'XYZ');
    group.scale.set(t.scale[0], t.scale[1], t.scale[2]);
  }

  applyBaseState(skipId?: string | null) {
    if (!this.project) return;
    for (const rt of this.runtimes.values()) {
      if (rt.id === skipId) continue;
      const obj = this.project.objects.find((o) => o.id === rt.id);
      if (!obj) continue;
      rt.group.visible = obj.visible && (this.collectionVisible.get(obj.collectionId) ?? true);
      this.applyTransform(rt.group, obj.transform);
      if (rt.material && rt.baseColor) rt.material.color.copy(rt.baseColor);
      if (rt.light && rt.baseLightColor) {
        rt.light.color.copy(rt.baseLightColor);
        rt.light.intensity = rt.baseLightIntensity ?? rt.light.intensity;
      }
      if (rt.camera && obj.camera) {
        const camData = resolveCamera(obj.camera);
        rt.camera.userData.focusDistance = camData.focusDistance;
        rt.camera.userData.aperture = camData.aperture;
        rt.camera.userData.iso = camData.iso;
        rt.camera.userData.shutter = camData.shutter;
        rt.camera.userData.exposure = camData.exposure;
        rt.camera.userData.focusMode = camData.focusMode;
        rt.camera.userData.focusObjectId = camData.focusObjectId;
        rt.camera.userData.sensorWidth = camData.sensorWidth;
        rt.camera.userData.focalLength = camData.focalLength;
        if (rt.camera instanceof THREE.PerspectiveCamera) {
          if (rt.camera.fov !== camData.fov) { rt.camera.fov = camData.fov; rt.camera.updateProjectionMatrix(); }
        }
      }
    }
    if (!skipId) {
      this.boneOverrides.clear();
      for (const rt of this.runtimes.values()) rt.exprOverride = undefined;
    }
  }

  applyAnimation(action: ActionData | undefined, frame: number, skipId?: string | null) {
    this.applyBaseState(skipId);
    if (!action) { this.updateSkeleton(); return; }
    const sampled = sampleAction(action, frame);
    this.boneOverrides.clear();
    for (const [targetId, paths] of sampled) {
      const rt = this.runtimes.get(targetId);
      if (!rt || targetId === skipId) continue;
      const obj = this.project?.objects.find((o) => o.id === targetId);
      for (const [path, value] of paths) {
        if (path === 'position') rt.group.position.set(value[0], value[1], value[2]);
        else if (path === 'rotation') rt.group.rotation.set(value[0], value[1], value[2], 'XYZ');
        else if (path === 'scale') rt.group.scale.set(value[0], value[1], value[2]);
        else if (path === 'material.color' && rt.material) rt.material.color.setRGB(value[0], value[1], value[2], THREE.SRGBColorSpace);
        else if (path === 'material.roughness' && rt.material) rt.material.roughness = value[0];
        else if (path === 'material.metallic' && rt.material) rt.material.metalness = value[0];
        else if (path === 'light.intensity' && rt.light) rt.light.intensity = value[0];
        else if (path === 'light.color' && rt.light) rt.light.color.setRGB(value[0], value[1], value[2], THREE.SRGBColorSpace);
        else if (path === 'camera.fov' && rt.camera instanceof THREE.PerspectiveCamera) {
          rt.camera.fov = value[0];
          rt.camera.updateProjectionMatrix();
        } else if (path === 'camera.focusDistance' && rt.camera) {
          rt.camera.userData.focusDistance = value[0];
        } else if (path === 'camera.aperture' && rt.camera) {
          rt.camera.userData.aperture = value[0];
        } else if (path === 'camera.iso' && rt.camera) {
          rt.camera.userData.iso = value[0];
        } else if (path === 'camera.shutter' && rt.camera) {
          rt.camera.userData.shutter = value[0];
        } else if (path === 'camera.exposure' && rt.camera) {
          rt.camera.userData.exposure = value[0];
        } else if (path.startsWith('bone.')) {
          const boneId = path.split('.')[1];
          if (!this.boneOverrides.has(targetId)) this.boneOverrides.set(targetId, new Map());
          this.boneOverrides.get(targetId)!.set(boneId, [value[0], value[1], value[2]]);
        } else if (path.startsWith('expression.') && obj) {
          const key = path.split('.')[1] as keyof ExpressionWeights;
          rt.exprOverride = { ...(rt.exprOverride ?? {}), [key]: value[0] };
        }
      }
    }
    this.updateSkeleton();
  }

  updateSkeleton() {
    if (!this.project) return;
    const relCache = new Map<string, Map<string, THREE.Matrix4>>();
    for (const obj of this.project.objects) {
      if (obj.kind !== 'armature' || !obj.armature) continue;
      const rt = this.runtimes.get(obj.id);
      if (!rt?.armature) continue;
      const overrides = this.boneOverrides.get(obj.id) ?? null;
      rt.armature.applyPose(obj.armature, overrides);
      rt.armature.updateVisuals();
      relCache.set(obj.id, rt.armature.relativeMatrices());
    }
    for (const obj of this.project.objects) {
      if (!obj.skin) continue;
      const rt = this.runtimes.get(obj.id);
      const armRt = this.runtimes.get(obj.skin.armatureId);
      if (!rt?.skin || !armRt?.armature || !rt.mesh) continue;
      const rel = relCache.get(obj.skin.armatureId);
      if (!rel) continue;
      const attr = rt.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const overrides = this.boneOverrides.get(obj.skin.armatureId);
      const armData = this.project.objects.find((o) => o.id === obj.skin!.armatureId)?.armature;
      const poseSig = JSON.stringify({ base: armData?.pose ?? {}, over: overrides ? [...overrides.entries()] : [], expr: rt.exprOverride ?? obj.expressions ?? {} });
      const changed = deformSkin(rt.skin, armRt.armature, rt.exprOverride ?? obj.expressions, rel, attr, poseSig);
      if (changed) {
        rt.mesh.geometry.computeVertexNormals();
        rt.mesh.geometry.computeBoundingSphere();
      }
    }
  }

  stepSims(dt: number, playing: boolean) {
    if (!this.project) return;
    for (const rt of this.runtimes.values()) {
      if (rt.particles && rt.particlePoints && playing) {
        rt.particles.step(dt);
        const geo = rt.particles.buildGeometry();
        rt.particlePoints.geometry.dispose();
        rt.particlePoints.geometry = geo;
      }
      if (rt.cloth && rt.clothMesh && playing) {
        rt.cloth.step(dt);
        rt.cloth.updateGeometry(rt.clothMesh.geometry);
      }
      if (rt.hair && rt.hairLines && playing) {
        rt.hair.step(dt);
        rt.hair.updateGeometry(rt.hairLines.geometry);
      }
    }
    if (playing && this.project.physics.enabled && this.physics.bodies.length) {
      this.physics.step(dt, this.project.physics.gravity, this.project.physics.groundY, this.project.physics.restitution, this.project.physics.friction);
      for (const body of this.physics.bodies) {
        const rt = this.runtimes.get(body.id);
        if (!rt) continue;
        rt.group.position.set(body.pos[0], body.pos[1], body.pos[2]);
        rt.group.rotation.set(body.rot[0], body.rot[1], body.rot[2], 'XYZ');
      }
    }
  }

  resetSims() {
    for (const rt of this.runtimes.values()) {
      if (rt.particles) { rt.particles.reset(); if (rt.particlePoints) { rt.particlePoints.geometry.dispose(); rt.particlePoints.geometry = rt.particles.buildGeometry(); } }
      if (rt.cloth) { rt.cloth.reset(); if (rt.clothMesh) rt.cloth.updateGeometry(rt.clothMesh.geometry); }
      if (rt.hair) { rt.hair.reset(); if (rt.hairLines) rt.hair.updateGeometry(rt.hairLines.geometry); }
    }
    this.physics.reset();
  }

  updateHelpers() {
    for (const rt of this.runtimes.values()) {
      (rt.lightHelper as any)?.update?.();
    }
  }

  setGridVisible(v: boolean) {
    this.gridEnabled = v;
    this.grid.visible = v;
  }

  updateGrid(center: THREE.Vector3, cameraPos: THREE.Vector3) {
    const snap = 10;
    const x = Math.round(center.x / snap) * snap;
    const z = Math.round(center.z / snap) * snap;
    this.grid.position.set(x, 0.001, z);
    this.ground.position.set(x, -0.002, z);
    const fade = Math.max(320, cameraPos.distanceTo(center) * 2.4);
    (this.gridMaterial.uniforms.uCameraXZ.value as THREE.Vector2).set(cameraPos.x, cameraPos.z);
    this.gridMaterial.uniforms.uFade.value = fade;
  }

  prepareOutput() {
    this.helperGroup.visible = false;
    this.ground.visible = this.project?.environment.groundVisible ?? true;
    for (const rt of this.runtimes.values()) {
      if (rt.lightHelper) rt.lightHelper.visible = false;
      if (rt.cameraIcon) rt.cameraIcon.visible = false;
      if (rt.lightIcon) rt.lightIcon.visible = false;
      if (rt.armature) {
        rt.armature.lines.visible = false;
        rt.armature.joints.visible = false;
        rt.armature.selectedLine.visible = false;
      }
    }
  }

  restoreOutput() {
    this.helperGroup.visible = true;
    this.setHelpersVisible(true);
    for (const rt of this.runtimes.values()) {
      if (rt.armature) {
        rt.armature.lines.visible = true;
        rt.armature.joints.visible = true;
      }
    }
  }

  disposeRuntime(rt: Runtime) {
    rt.mesh?.geometry.dispose();
    rt.clothMesh?.geometry.dispose();
    rt.hairLines?.geometry.dispose();
    rt.particlePoints?.geometry.dispose();
    rt.armature?.dispose();
    rt.lightHelper?.removeFromParent();
    rt.group.removeFromParent();
    rt.group.traverse((o) => {
      if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
    });
  }

  getMeshRuntimes(): Runtime[] {
    return [...this.runtimes.values()].filter((r) => r.mesh || r.clothMesh || r.hairLines || r.particlePoints);
  }

  getPickables(): THREE.Object3D[] {
    const list: THREE.Object3D[] = [];
    for (const rt of this.runtimes.values()) {
      if (rt.mesh) list.push(rt.mesh);
      if (rt.cameraIcon) list.push(rt.cameraIcon);
      if (rt.clothMesh) list.push(rt.clothMesh);
      if (rt.particlePoints) list.push(rt.particlePoints);
      if (rt.hairLines) list.push(rt.hairLines);
    }
    return list;
  }

  edgesFor(objId: string): Array<[number, number]> {
    const rt = this.runtimes.get(objId);
    if (!rt?.baseMeshData) return [];
    return [...edgesOf(rt.baseMeshData).values()];
  }

  triFaceMap(objId: string): number[] | undefined {
    return this.runtimes.get(objId)?.triToFace;
  }

  dispose() {
    for (const rt of this.runtimes.values()) this.disposeRuntime(rt);
    this.runtimes.clear();
    for (const m of this.materials.values()) { m.mat.dispose(); m.textures.forEach((t) => t.dispose()); }
    this.defaultMaterial.dispose();
    this.clayMaterial.dispose();
    this.backgroundTex?.dispose();
    this.grid.geometry.dispose();
    this.gridMaterial.dispose();
    this.ground.geometry.dispose();
  }
}
