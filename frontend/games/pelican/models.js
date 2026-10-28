import * as THREE from './vendor/three.module.js';

// The coast is built from a small palette of softly shaded, low-poly shapes.
const colors = {
  cream: 0xfff6de, feather: 0xe8e9d9, ivory: 0xfffdf0,
  ink: 0x203e48, rubber: 0x234a51, mint: 0x78cbb6,
  mintDark: 0x258d83, coral: 0xef7159, orange: 0xffb347,
  gold: 0xffcf61, paleGold: 0xffe8a2, metal: 0xd6e1d7,
  wood: 0xc79661, woodDark: 0x976d48, leaf: 0x56a786,
  leafLight: 0x84c49b, sand: 0xf4d6aa, blue: 0x70b8bb,
};
const materials = new Map();
function mat(color, extra = {}) {
  const key = `${color}:${JSON.stringify(extra)}`;
  if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({
    color, roughness: 0.82, metalness: 0, flatShading: true, ...extra,
  }));
  return materials.get(key);
}
const sphereGeometry = new THREE.SphereGeometry(1, 12, 8);
const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
const rodGeometries = new Map();
const yAxis = new THREE.Vector3(0, 1, 0);
const tempA = new THREE.Vector3();
const tempB = new THREE.Vector3();
function mesh(geometry, color, parent, position = [0, 0, 0], extra) {
  const result = new THREE.Mesh(geometry, mat(color, extra));
  result.position.set(...position);
  result.castShadow = true;
  result.receiveShadow = true;
  if (parent) parent.add(result);
  return result;
}
function orb(parent, color, position, scale) {
  const result = mesh(sphereGeometry, color, parent, position);
  result.scale.set(...scale);
  return result;
}
function box(parent, color, position, scale, rotation = 0) {
  const result = mesh(boxGeometry, color, parent, position);
  result.scale.set(...scale);
  result.rotation.y = rotation;
  return result;
}
function rod(parent, color, start, end, radius = 0.045, sides = 8) {
  const key = `${radius}:${sides}`;
  if (!rodGeometries.has(key)) rodGeometries.set(key, new THREE.CylinderGeometry(radius, radius, 1, sides));
  const result = mesh(rodGeometries.get(key), color, parent);
  setRod(result, start, end);
  return result;
}
function setRod(object, start, end) {
  tempA.set(...start);
  tempB.set(...end);
  object.position.copy(tempA).add(tempB).multiplyScalar(0.5);
  tempB.sub(tempA);
  object.scale.y = tempB.length();
  object.quaternion.setFromUnitVectors(yAxis, tempB.normalize());
}
function prism(parent, color, vertices, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return mesh(geometry, color, parent, [0, 0, 0], { side: THREE.DoubleSide });
}

function wheel(parent, z) {
  const group = new THREE.Group();
  group.position.set(0, 0.54, z);
  parent.add(group);
  const tyre = mesh(new THREE.TorusGeometry(0.47, 0.075, 8, 24), colors.rubber, group);
  tyre.rotation.y = Math.PI / 2;
  const rim = mesh(new THREE.TorusGeometry(0.408, 0.022, 6, 24), colors.cream, group);
  rim.rotation.y = Math.PI / 2;
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI * 2) / 10;
    rod(group, colors.metal, [0, 0, 0], [0, Math.cos(angle) * 0.4, Math.sin(angle) * 0.4], 0.012, 4);
  }
  rod(group, colors.mintDark, [-0.12, 0, 0], [0.12, 0, 0], 0.065);
  return group;
}

/** A pelican looking along -Z, seated on an animated bicycle. */
export function createRider() {
  const group = new THREE.Group();
  group.name = 'Pelican and bicycle';
  const wheels = [wheel(group, -0.87), wheel(group, 0.87)];
  const pedalCenter = [0, 0.64, 0.02];
  const seatBase = [0, 1.37, 0.33];
  const handleBase = [0, 1.26, -0.69];
  const rearHub = [0, 0.54, 0.87];
  const frontHub = [0, 0.54, -0.87];
  for (const [a, b] of [
    [pedalCenter, seatBase], [seatBase, handleBase], [handleBase, pedalCenter],
    [seatBase, rearHub], [rearHub, pedalCenter],
  ]) rod(group, colors.mint, a, b, 0.055);
  for (const x of [-0.08, 0.08]) rod(group, colors.mint, [x, 1.37, -0.68], [x, 0.54, -0.87], 0.038);
  rod(group, colors.metal, [0, 1.2, -0.68], [0, 1.65, -0.72], 0.035);
  rod(group, colors.metal, [-0.43, 1.65, -0.72], [0.43, 1.65, -0.72], 0.036);
  for (const x of [-0.43, 0.43]) {
    rod(group, colors.ink, [x, 1.65, -0.72], [x, 1.65, -0.48], 0.058);
  }
  rod(group, colors.metal, [0, 1.28, 0.33], [0, 1.52, 0.33], 0.038);
  orb(group, colors.woodDark, [0, 1.5, 0.36], [0.27, 0.075, 0.24]);
  // A tiny bell, headlamp, and chain make the bike readable at thumbnail size.
  orb(group, colors.gold, [-0.2, 1.71, -0.72], [0.07, 0.055, 0.07]);
  orb(group, colors.cream, [0, 1.15, -0.92], [0.085, 0.085, 0.08]);
  rod(group, colors.rubber, [0.08, 0.54, 0.87], [0.08, 0.64, 0.02], 0.018);
  const gear = mesh(new THREE.TorusGeometry(0.19, 0.025, 5, 16), colors.metal, group, [0.085, 0.64, 0.02]);
  gear.rotation.y = Math.PI / 2;

  const pedals = new THREE.Group();
  pedals.position.set(...pedalCenter);
  group.add(pedals);
  const legParts = [];
  for (const side of [-1, 1]) {
    const crank = rod(pedals, colors.metal, [side * 0.12, 0, 0], [side * 0.24, 0, side * 0.23], 0.023);
    const pedal = box(pedals, colors.ink, [side * 0.27, 0, side * 0.23], [0.24, 0.045, 0.12]);
    const upper = rod(group, colors.orange, [side * 0.27, 1.85, 0.26], [side * 0.3, 1.23, -0.1], 0.05);
    const lower = rod(group, colors.orange, [side * 0.3, 1.23, -0.1], [side * 0.3, 0.67, side * 0.23], 0.042);
    const foot = orb(group, colors.orange, [side * 0.3, 0.67, side * 0.23], [0.15, 0.06, 0.2]);
    legParts.push({ side, upper, lower, foot, pedal, crank, footPosition: [0, 0, 0], knee: [0, 0, 0], hip: [0, 0, 0] });
  }

  const bird = new THREE.Group();
  group.add(bird);
  const body = orb(bird, colors.ivory, [0, 2.13, 0.34], [0.56, 0.66, 0.69]);
  body.rotation.x = -0.22;
  // Three layered tail feathers trail over the rear wheel.
  for (let i = -1; i <= 1; i++) {
    const tail = orb(bird, i === 0 ? colors.cream : colors.feather, [i * 0.12, 1.99, 0.95], [0.15, 0.1, 0.4]);
    tail.rotation.y = i * 0.15;
    tail.rotation.x = 0.25;
  }
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.22, -0.03),
    new THREE.Vector3(0, 2.52, -0.1),
    new THREE.Vector3(0, 2.85, -0.3),
    new THREE.Vector3(0, 3.02, -0.49),
  ]);
  mesh(new THREE.TubeGeometry(neckCurve, 12, 0.2, 8, false), colors.ivory, bird);
  orb(bird, colors.ivory, [0, 3.03, -0.51], [0.3, 0.3, 0.35]);
  // The beak is deliberately long and broad; the rounded lower pouch reads as pelican.
  prism(bird, colors.orange, [
    -0.18, 3.05, -0.7, 0.18, 3.05, -0.7,
    -0.075, 2.99, -1.85, 0.075, 2.99, -1.85,
    -0.16, 2.94, -0.7, 0.16, 2.94, -0.7,
    -0.045, 2.94, -1.85, 0.045, 2.94, -1.85,
  ], [0, 2, 1, 1, 2, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5, 4, 5, 7, 4, 7, 6, 2, 6, 7, 2, 7, 3, 0, 1, 5, 0, 5, 4]);
  const pouch = orb(bird, colors.gold, [0, 2.79, -1.09], [0.18, 0.23, 0.61]);
  pouch.rotation.x = -0.12;
  for (const side of [-1, 1]) {
    orb(bird, colors.orange, [side * 0.255, 3.08, -0.64], [0.04, 0.115, 0.13]);
    orb(bird, colors.ink, [side * 0.286, 3.1, -0.65], [0.025, 0.075, 0.063]);
    orb(bird, colors.ivory, [side * 0.303, 3.125, -0.672], [0.011, 0.021, 0.019]);
    // Soft folded shoulders and long flight feathers holding the handlebars.
    const shoulder = orb(bird, colors.feather, [side * 0.49, 2.15, 0.15], [0.16, 0.37, 0.41]);
    shoulder.rotation.x = -0.45;
    const wing = orb(bird, colors.cream, [side * 0.45, 1.9, -0.25], [0.14, 0.17, 0.49]);
    wing.rotation.x = -0.44;
    for (let i = 0; i < 3; i++) {
      const feather = orb(bird, i === 1 ? colors.ivory : colors.feather,
        [side * (0.41 + i * 0.035), 1.77 - i * 0.04, -0.5], [0.065, 0.06, 0.24]);
      feather.rotation.x = -0.28;
    }
  }
  const helmet = mesh(new THREE.SphereGeometry(0.33, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), colors.mintDark, bird, [0, 3.16, -0.5]);
  helmet.scale.set(1, 0.7, 1.12);
  const helmetStripe = mesh(new THREE.SphereGeometry(0.338, 6, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), colors.mint, bird, [0, 3.16, -0.5]);
  helmetStripe.scale.set(0.18, 0.71, 1.13);
  for (const side of [-1, 1]) rod(bird, colors.mintDark, [side * 0.28, 3.16, -0.49], [side * 0.19, 2.83, -0.47], 0.018, 4);

  const scarf = new THREE.Group();
  scarf.position.set(0, 2.63, -0.16);
  bird.add(scarf);
  const collar = mesh(new THREE.TorusGeometry(0.205, 0.065, 5, 10), colors.coral, scarf);
  collar.rotation.x = Math.PI / 2;
  orb(scarf, colors.coral, [0.17, 0, 0.12], [0.09, 0.09, 0.09]);
  prism(scarf, colors.coral, [
    0.13, 0.03, 0.12, 0.29, 0.04, 0.14,
    0.4, 0.16, 0.65, 0.22, 0.21, 0.82,
    0.24, 0.12, 1.04, 0.08, 0.12, 0.92,
  ], [0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5]);

  let lastTime = null;
  let phase = 0;
  function animate(time, speed = 1, jump = 0) {
    const dt = lastTime === null ? 0 : Math.min(0.05, Math.max(0, time - lastTime));
    lastTime = time;
    phase += dt * Math.max(0, speed) * 0.8;
    for (const item of wheels) item.rotation.x = -phase * 2;
    pedals.rotation.x = -phase;
    for (const limb of legParts) {
      const { side } = limb;
      const { footPosition, knee, hip } = limb;
      footPosition[0] = side * 0.3;
      footPosition[1] = 0.68 + Math.sin(phase) * side * 0.23;
      footPosition[2] = 0.02 + Math.cos(phase) * side * 0.23;
      knee[0] = side * 0.32;
      knee[1] = 1.2 + (footPosition[1] - 0.68) * 0.4;
      knee[2] = -0.12 + footPosition[2] * 0.15;
      hip[0] = side * 0.27;
      hip[1] = 1.85 + Math.sin(phase * 2) * 0.018;
      hip[2] = 0.26;
      setRod(limb.upper, hip, knee);
      setRod(limb.lower, knee, footPosition);
      limb.foot.position.set(...footPosition);
      limb.pedal.rotation.x = phase;
    }
    bird.position.y = Math.sin(phase * 2) * 0.018 + Math.min(jump, 1) * 0.025;
    scarf.rotation.z = Math.sin(time * 8) * 0.055;
    scarf.rotation.x = Math.sin(time * 6) * 0.085;
  }
  return { group, wheels, pedals, scarf, animate };
}

function createFish(group) {
  const body = orb(group, colors.gold, [0, 1.27, 0], [0.22, 0.25, 0.44]);
  body.rotation.z = -0.13;
  prism(group, colors.orange, [0, 1.27, 0.35, 0, 1.59, 0.66, 0, 0.96, 0.66, 0.08, 1.27, 0.6], [0, 1, 3, 0, 3, 2, 0, 2, 1, 1, 2, 3]);
  prism(group, colors.orange, [0, 1.42, -0.08, 0, 1.69, 0.08, 0, 1.42, 0.23], [0, 1, 2]);
  for (const side of [-1, 1]) {
    orb(group, colors.ink, [side * 0.17, 1.32, -0.24], [0.035, 0.05, 0.045]);
    orb(group, colors.ivory, [side * 0.193, 1.335, -0.252], [0.012, 0.016, 0.015]);
    const fin = orb(group, colors.orange, [side * 0.2, 1.18, 0.04], [0.13, 0.035, 0.16]);
    fin.rotation.z = side * 0.5;
  }
}
function createCone(group) {
  box(group, colors.coral, [0, 0.07, 0], [0.77, 0.14, 0.77]);
  mesh(new THREE.CylinderGeometry(0.085, 0.3, 0.86, 8), colors.coral, group, [0, 0.56, 0]);
  mesh(new THREE.CylinderGeometry(0.15, 0.205, 0.2, 8), colors.cream, group, [0, 0.65, 0]);
}
function createCrate(group) {
  box(group, colors.wood, [0, 0.48, 0], [0.92, 0.92, 0.92]);
  for (const x of [-0.39, 0.39]) box(group, colors.woodDark, [x, 0.48, -0.47], [0.095, 0.98, 0.055]);
  for (const y of [0.12, 0.48, 0.84]) {
    box(group, colors.woodDark, [0, y, -0.47], [0.93, 0.025, 0.035]);
    box(group, colors.woodDark, [0.47, y, 0], [0.035, 0.025, 0.93]);
  }
  const slat = box(group, colors.paleGold, [0, 0.48, -0.5], [0.105, 1.14, 0.045]);
  slat.rotation.z = -Math.PI / 4;
  const topSlat = box(group, colors.woodDark, [0.2, 0.96, 0], [0.09, 0.04, 0.96]);
  topSlat.rotation.y = Math.PI / 8;
}
function palmLeaf(parent, angle, length, width, color) {
  const leaf = new THREE.Group();
  leaf.rotation.y = angle;
  parent.add(leaf);
  const verts = [];
  const indices = [];
  const sections = 5;
  for (let i = 0; i <= sections; i++) {
    const t = i / sections;
    const x = Math.sin(Math.PI * t) * width;
    const y = Math.sin(t * Math.PI) * 0.28 - t * t * 1.1;
    const z = t * length;
    verts.push(-x, y - 0.1 * Math.sin(t * Math.PI), z, 0, y + 0.08, z, x, y - 0.1 * Math.sin(t * Math.PI), z);
    if (i < sections) {
      const n = i * 3;
      indices.push(n, n + 3, n + 1, n + 1, n + 3, n + 4, n + 1, n + 4, n + 2, n + 2, n + 4, n + 5);
    }
  }
  prism(leaf, color, verts, indices);
}
function createPalm(group) {
  const trunk = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.13, 1.8, 0),
    new THREE.Vector3(0.44, 3.5, 0.05), new THREE.Vector3(0.7, 4.8, 0.13),
  ]);
  mesh(new THREE.TubeGeometry(trunk, 6, 0.16, 6, false), colors.wood, group);
  for (let i = 1; i < 8; i++) {
    const p = trunk.getPoint(i / 8);
    const ring = mesh(new THREE.TorusGeometry(0.162, 0.025, 4, 6), colors.woodDark, group, [p.x, p.y, p.z]);
    ring.rotation.x = Math.PI / 2;
  }
  const crown = new THREE.Group();
  crown.position.set(0.7, 4.8, 0.13);
  group.add(crown);
  for (let i = 0; i < 7; i++) palmLeaf(crown, i * Math.PI * 2 / 7, 2.1 + (i % 2) * 0.3, 0.4, i % 2 ? colors.leafLight : colors.leaf);
  for (const [x, z] of [[-0.15, 0.12], [0.16, 0.14], [0.02, -0.16]]) orb(crown, colors.woodDark, [x, -0.2, z], [0.17, 0.22, 0.17]);
}
function createRock(group) {
  const rock = mesh(new THREE.DodecahedronGeometry(0.7, 0), 0xb1c2b0, group, [0, 0.3, 0]);
  rock.scale.set(1, 0.7, 0.8);
  rock.rotation.set(0.2, 0.4, 0.2);
  const little = mesh(new THREE.DodecahedronGeometry(0.32, 0), 0xc5cdb8, group, [0.65, 0.12, 0.25]);
  little.scale.y = 0.6;
}
function createCloud(group) {
  for (const [x, y, z, s] of [[0, 0, 0, 0.9], [-0.9, -0.12, 0, 0.65], [0.9, -0.15, 0, 0.7], [-0.3, 0.3, 0, 0.72]]) {
    const puff = orb(group, 0xfffcf0, [x, y, z], [s, s * 0.65, s * 0.55]);
    puff.castShadow = false;
    puff.receiveShadow = false;
  }
}
function createLighthouse(group) {
  mesh(new THREE.CylinderGeometry(1.35, 1.55, 0.3, 12), colors.cream, group, [0, 0.15, 0]);
  for (let i = 0; i < 5; i++) {
    const bottom = 1.0 - i * 0.09;
    mesh(new THREE.CylinderGeometry(bottom - 0.09, bottom, 1.25, 12), i % 2 === 0 ? colors.cream : colors.coral, group, [0, 0.3 + i * 1.25 + 0.625, 0]);
  }
  mesh(new THREE.CylinderGeometry(0.94, 0.94, 0.18, 12), colors.ink, group, [0, 6.55, 0]);
  mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.05, 10), colors.blue, group, [0, 7.1, 0]);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    rod(group, colors.cream, [Math.cos(a) * 0.56, 6.55, Math.sin(a) * 0.56], [Math.cos(a) * 0.56, 7.65, Math.sin(a) * 0.56], 0.045);
    rod(group, colors.cream, [Math.cos(a) * 0.84, 6.6, Math.sin(a) * 0.84], [Math.cos(a) * 0.84, 6.95, Math.sin(a) * 0.84], 0.035);
  }
  const railing = mesh(new THREE.TorusGeometry(0.85, 0.035, 4, 12), colors.cream, group, [0, 6.96, 0]);
  railing.rotation.x = Math.PI / 2;
  mesh(new THREE.ConeGeometry(0.94, 0.72, 12), colors.coral, group, [0, 8, 0]);
  orb(group, colors.gold, [0, 8.42, 0], [0.1, 0.16, 0.1]);
  box(group, colors.ink, [0, 0.92, -0.98], [0.54, 1.22, 0.08]);
  for (const y of [2.5, 4.8]) box(group, colors.ink, [0, y, -(1.03 - y * 0.065)], [0.27, 0.5, 0.08]);
}
function createUmbrella(group) {
  rod(group, colors.wood, [0, 0, 0], [0, 2.5, 0], 0.04);
  const count = 8;
  for (let i = 0; i < count; i++) {
    const a = i * Math.PI * 2 / count;
    const b = (i + 1) * Math.PI * 2 / count;
    prism(group, i % 2 ? colors.cream : colors.coral,
      [0, 2.65, 0, Math.cos(a) * 1.5, 2.12, Math.sin(a) * 1.5, Math.cos(b) * 1.5, 2.12, Math.sin(b) * 1.5], [0, 1, 2]);
  }
  orb(group, colors.cream, [0, 2.69, 0], [0.08, 0.08, 0.08]);
  const towel = box(group, colors.mint, [0.8, 0.025, 0], [0.8, 0.045, 1.8], 0.15);
  towel.receiveShadow = true;
}
function createBoat(group) {
  // A small wooden sailing boat for the distant bay.
  prism(group, colors.coral, [
    -0.55, 0.35, 0.95, 0.55, 0.35, 0.95, 0.42, 0.35, -0.6, 0, 0.35, -1.3, -0.42, 0.35, -0.6,
    -0.35, -0.1, 0.7, 0.35, -0.1, 0.7, 0.25, -0.1, -0.55, 0, -0.1, -1, -0.25, -0.1, -0.55,
  ], [0, 1, 6, 0, 6, 5, 1, 2, 7, 1, 7, 6, 2, 3, 8, 2, 8, 7, 3, 4, 9, 3, 9, 8, 4, 0, 5, 4, 5, 9, 5, 6, 7, 5, 7, 9, 7, 8, 9]);
  box(group, colors.wood, [0, 0.21, 0.1], [0.7, 0.07, 1.3]);
  rod(group, colors.woodDark, [0, 0.2, 0], [0, 3.15, 0], 0.045);
  rod(group, colors.woodDark, [0, 0.6, 0], [0, 0.6, 1.25], 0.035);
  prism(group, colors.cream, [0, 3.08, 0.06, 0, 0.7, 0.08, 0, 0.7, 1.3, 0.25, 1.4, 0.7], [0, 1, 3, 1, 2, 3, 2, 0, 3]);
  prism(group, colors.gold, [0, 2.8, -0.08, 0, 0.7, -0.08, 0, 0.7, -1.14], [0, 1, 2]);
}

/** Props are grounded at y=0; collectible fish geometry floats at y=1.25. */
export function createProp(kind) {
  const group = new THREE.Group();
  group.name = kind;
  const builders = {
    fish: createFish, cone: createCone, crate: createCrate, palm: createPalm,
    rock: createRock, cloud: createCloud, lighthouse: createLighthouse,
    umbrella: createUmbrella, boat: createBoat,
  };
  if (!builders[kind]) throw new Error(`Unknown coast prop: ${kind}`);
  builders[kind](group);
  return group;
}
