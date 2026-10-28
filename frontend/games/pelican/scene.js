import * as THREE from './vendor/three.module.js';
import { createRider, createProp } from './models.js';

// 只在初始化时合并静态模型：保留颜色与形状，减少每帧绘制调用。
export function mergePropGeometry(source) {
  source.updateMatrixWorld(true);
  const buckets = new Map();
  source.traverse(object => {
    if (!object.isMesh) return;
    let bucket = buckets.get(object.material);
    if (!bucket) {
      bucket = { positions: [], normals: [], indices: [] };
      buckets.set(object.material, bucket);
    }
    const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const offset = bucket.positions.length / 3;
    for (let i = 0; i < position.count; i++) {
      bucket.positions.push(position.getX(i), position.getY(i), position.getZ(i));
      bucket.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
    }
    const index = geometry.index;
    for (let i = 0; i < (index ? index.count : position.count); i++) bucket.indices.push(offset + (index ? index.getX(i) : i));
    geometry.dispose();
  });
  const result = new THREE.Group();
  result.name = source.name;
  for (const [material, bucket] of buckets) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normals, 3));
    geometry.setIndex(bucket.indices);
    geometry.computeBoundingSphere();
    result.add(new THREE.Mesh(geometry, material));
  }
  return result;
}

// 此模块只绘制一帧；动画调度、暂停和失焦完全由页面主控负责。
export class CoastView {
  constructor(container) {
    this.container = container;
    this.lowCost = matchMedia('(max-width: 680px), (pointer: coarse)').matches;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe5f2ee);
    this.scene.fog = new THREE.Fog(0xe5f2ee, 55, 125);
    this.camera = new THREE.PerspectiveCamera(49, 1, 0.1, 180);
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lowCost, alpha: false, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.lowCost ? 1 : 1.5));
    this.renderer.shadowMap.enabled = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.renderer.domElement.setAttribute('tabindex', '-1');
    this.renderer.domElement.setAttribute('aria-label', '鹈鹕海岸三车道骑行画面');
    container.appendChild(this.renderer.domElement);
    this.scene.add(new THREE.HemisphereLight(0xfffbeb, 0x72b8ae, 2.5));
    const sun = new THREE.DirectionalLight(0xfff2d4, 3.4);
    sun.position.set(-12, 24, 12);
    this.scene.add(sun);
    this.templates = new Map();
    this.materials = new Map();
    this.unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.shoreGeometry = new THREE.SphereGeometry(1, 9, 5);
    this.markings = [];
    this.roadside = [];
    this.boats = [];
    this.ripples = [];
    this.pool = [];
    this.entities = new Map();
    this.frames = 0;
    this.epoch = 0;
    this.lastDistance = 0;
    this.animationTime = 0;
    this.overflow = 0;
    this.disposed = false;
    this.buildCoast();
    this.rider = createRider();
    this.scene.add(this.rider.group);
    this.rider.group.position.z = 4;
    // 低成本的地影不需要额外渲染通道。
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x786f51, transparent: true, opacity: 0.17, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.set(0.7, 1.5, 1);
    this.shadow.position.set(0, 0.04, 4);
    this.scene.add(this.shadow);
    // 固定 64 个活动槽；每类共享模板的全部几何和材质。
    for (const [kind, count] of [['fish', 40], ['cone', 12], ['crate', 12]]) {
      for (let i = 0; i < count; i++) {
        const mesh = this.prop(kind);
        mesh.visible = false;
        this.scene.add(mesh);
        this.pool.push({ kind, mesh, id: null, epoch: 0 });
      }
    }
    this.resize();
  }

  material(color) {
    if (!this.materials.has(color)) this.materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true }));
    return this.materials.get(color);
  }

  slab(width, height, depth, color, x, y, z) {
    const object = new THREE.Mesh(this.unitBox, this.material(color));
    object.scale.set(width, height, depth);
    object.position.set(x, y, z);
    this.scene.add(object);
    return object;
  }

  prop(kind) {
    if (!this.templates.has(kind)) {
      const template = createProp(kind);
      if (kind === 'crate') {
        // 三层木箱构成高墙，外观明确表示必须换道。
        const upper = template.clone(true);
        const top = template.clone(true);
        upper.position.y = 0.98;
        top.position.y = 1.96;
        template.add(upper, top);
      }
      this.templates.set(kind, mergePropGeometry(template));
    }
    return this.templates.get(kind).clone(true);
  }

  scenery(kind, x, z, scale, rotation) {
    const object = this.prop(kind);
    object.position.set(x, 0, z);
    object.scale.setScalar(scale);
    object.rotation.y = rotation;
    this.scene.add(object);
    this.roadside.push(object);
    return object;
  }

  buildCoast() {
    this.slab(500, 0.3, 500, 0x73c9c2, 0, -0.7, -100);
    this.slab(15, 0.5, 180, 0xf1d9b1, 0, -0.35, -50);
    this.slab(8.6, 0.13, 180, 0xdab994, 0, -0.045, -50);
    for (const x of [-4.18, 4.18]) this.slab(0.17, 0.06, 180, 0xfff3d6, x, 0.045, -50);
    const coastCount = this.lowCost ? 12 : 18;
    for (let i = 0; i < coastCount; i++) {
      for (const side of [-1, 1]) {
        const sand = new THREE.Mesh(this.shoreGeometry, this.material(0xf1d9b1));
        sand.position.set(side * (6.8 + Math.sin(i * 4.9) * 0.7), -0.75, 25 - i * 12);
        sand.scale.set(3.3, 0.65, 7);
        this.scene.add(sand);
        const foam = new THREE.Mesh(this.shoreGeometry, this.material(0xb5e2cf));
        foam.position.set(sand.position.x + side * 0.8, -0.85, sand.position.z);
        foam.scale.set(3.5, 0.55, 7.5);
        this.scene.add(foam);
      }
    }
    for (let i = 0; i < 24; i++) {
      for (const x of [-1.2, 1.2]) this.markings.push(this.slab(0.065, 0.015, 1.5, 0xfff3d6, x, 0.03, 20 - i * 6));
    }
    const count = this.lowCost ? 6 : 10;
    const step = 144 / count;
    for (let i = 0; i < count; i++) {
      const z = 15 - i * step;
      this.scenery('palm', i % 2 ? -6.7 : 6.7, z, 0.85 + (i % 3) * 0.12, i * 1.6);
      this.scenery('rock', i % 2 ? 6.4 : -6.8, z - 6, 0.6 + (i % 4) * 0.12, i);
      if (i % 4 === 1) this.scenery('umbrella', -6.6, z - 5, 0.7, i * 0.8);
    }
    const lighthouse = this.prop('lighthouse');
    lighthouse.position.set(-12, 0, -27);
    lighthouse.scale.setScalar(1.2);
    this.scene.add(lighthouse);
    this.slab(9, 0.5, 10, 0xf1d9b1, -12, -0.35, -27);
    for (let i = 0; i < (this.lowCost ? 2 : 3); i++) {
      const boat = this.prop('boat');
      boat.position.set(i % 2 ? -22 : 19, -0.35, -12 - i * 28);
      boat.rotation.y = 0.6 + i * 0.9;
      boat.scale.setScalar(1.1);
      this.scene.add(boat);
      this.boats.push(boat);
    }
    for (let i = 0; i < (this.lowCost ? 4 : 7); i++) {
      const cloud = this.prop('cloud');
      cloud.position.set(-35 + i * 12, 14 + (i % 3) * 3, -50 - (i % 4) * 14);
      cloud.scale.setScalar(1.4 + (i % 2) * 0.8);
      this.scene.add(cloud);
    }
    for (let i = 0; i < (this.lowCost ? 14 : 30); i++) {
      this.ripples.push(this.slab(1.2 + (i % 4), 0.015, 0.05, 0xb5e2cf, (i % 2 ? -1 : 1) * (12 + (i * 7.1) % 75), -0.53, 30 - (i * 8.3) % 150));
    }
  }

  resize() {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.fov = width < 681 ? 53 : 49;
    this.camera.position.set(width < 681 ? 0 : 5.7, width < 681 ? 8 : 7.2, width < 681 ? 22 : 14);
    this.camera.lookAt(0, 1, -6);
    this.camera.updateProjectionMatrix();
  }

  syncEntities(game) {
    this.epoch++;
    for (const entity of game.entities) {
      const slot = this.entities.get(entity.id);
      if (slot && entity.active !== false) slot.epoch = this.epoch;
    }
    // 先回收已离场实体，再分配本帧的新增实体，避免池中的临时占用。
    for (const [id, slot] of this.entities) {
      if (slot.epoch !== this.epoch) {
        slot.id = null;
        slot.mesh.visible = false;
        this.entities.delete(id);
      }
    }
    for (const entity of game.entities) {
      if (entity.active === false) continue;
      let slot = this.entities.get(entity.id);
      if (!slot) {
        for (const candidate of this.pool) {
          if (candidate.kind === entity.kind && candidate.id === null) { slot = candidate; break; }
        }
        if (!slot) { this.overflow++; continue; }
        slot.id = entity.id;
        this.entities.set(entity.id, slot);
      }
      const object = slot.mesh;
      object.visible = true;
      object.position.set(entity.x, 0, entity.z);
      if (entity.kind === 'fish') {
        const risk = entity.risk || entity.reward > 1;
        object.scale.setScalar(risk ? 1.35 : 1);
        object.rotation.y = this.animationTime * 1.8;
        object.position.y = (risk ? 0.9 : 0) + Math.sin(this.animationTime * 3 + entity.id) * 0.13;
      }
    }
  }

  render(game, dt = 0) {
    if (this.disposed) return;
    const playing = game.phase === 'playing';
    const delta = Math.max(0, Math.min(game.distance - this.lastDistance, 3));
    this.lastDistance = game.distance;
    if (playing) {
      this.animationTime += Math.max(0, Math.min(dt, 0.05));
      for (const object of this.markings) {
        object.position.z += delta;
        if (object.position.z > 24) object.position.z -= 144;
      }
      for (const object of this.roadside) {
        object.position.z += delta;
        if (object.position.z > 28) object.position.z -= 144;
      }
      for (let i = 0; i < this.boats.length; i++) {
        this.boats[i].position.y = -0.36 + Math.sin(this.animationTime * 1.3 + i) * 0.07;
        this.boats[i].rotation.z = Math.sin(this.animationTime + i) * 0.035;
      }
      this.rider.animate(this.animationTime, game.speed, game.y);
    }
    this.rider.group.position.set(game.x || 0, game.y || 0, 4);
    this.rider.group.rotation.z = -(game.laneIndex * 2.4 - 2.4 - game.x) * 0.12;
    this.rider.group.visible = !(game.invulnerable > 0 && playing && Math.floor(this.animationTime * 12) % 2 === 0);
    this.shadow.position.x = game.x || 0;
    this.shadow.material.opacity = 0.17 / (1 + (game.y || 0) * 0.6);
    this.syncEntities(game);
    this.renderer.render(this.scene, this.camera);
    this.frames++;
  }

  reset() {
    for (const slot of this.pool) {
      slot.id = null;
      slot.mesh.visible = false;
    }
    this.entities.clear();
    this.lastDistance = 0;
    this.overflow = 0;
  }

  diagnostics() {
    // WebGL 只会在物体首次进入画面时上传；区分已上传数与实际分配总数。
    const allocated = new Set();
    this.scene.traverse(object => { if (object.geometry) allocated.add(object.geometry); });
    return {
      frames: this.frames, lowCost: this.lowCost, pixelRatio: this.renderer.getPixelRatio(),
      poolSize: this.pool.length, activeMeshes: this.entities.size, overflow: this.overflow,
      drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures,
      allocatedGeometries: allocated.size,
      shadows: this.renderer.shadowMap.enabled,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const geometries = new Set();
    const materials = new Set();
    this.scene.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.entities.clear();
  }
}
