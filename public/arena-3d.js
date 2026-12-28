import * as THREE from 'three';
import { skeletonFor, worldPoint, fighterScale } from './skeleton.js';

// The simulation remains in arena coordinates. This renderer maps those
// coordinates into a lit 3D scene, retaining the same joint and hitbox poses.
const UNIT = 60;
const Y = new THREE.Vector3(0, 1, 0);
const sphere = new THREE.SphereGeometry(1, 18, 14);
const taper = new THREE.CylinderGeometry(.78, 1, 1, 12);
const cylinder = new THREE.CylinderGeometry(1, 1, 1, 16);
const cone = new THREE.ConeGeometry(1, 1, 12);
const cube = new THREE.BoxGeometry(1, 1, 1);

function mesh(parent, geometry, material, scale = [1, 1, 1]) {
  const object = new THREE.Mesh(geometry, material);
  object.scale.set(...scale);
  object.castShadow = true;
  parent.add(object);
  return object;
}
const material = (color, metalness = .12, roughness = .65, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
const vec = (x, y, z) => new THREE.Vector3(x, y, z);
function point(p, fighter, role, depth = 0) {
  const [x, y] = worldPoint(p, fighter, role);
  return vec((x - 400) / UNIT, y / UNIT, depth);
}
function align(object, a, b, width, depth = width) {
  const direction = b.clone().sub(a);
  const length = direction.length();
  object.position.copy(a).addScaledVector(direction, .5);
  object.quaternion.setFromUnitVectors(Y, direction.normalize());
  object.scale.set(width, Math.max(.001, length), depth);
}
function placeCone(object, base, tip, radius) {
  align(object, base, tip, radius);
}

function skyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 512;
  const c = canvas.getContext('2d');
  const sky = c.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#211d39'); sky.addColorStop(.48, '#81424c'); sky.addColorStop(1, '#e89b65');
  c.fillStyle = sky; c.fillRect(0, 0, 1024, 512);
  const glow = c.createRadialGradient(520, 200, 12, 520, 200, 230);
  glow.addColorStop(0, '#ffbb78bb'); glow.addColorStop(1, '#f5805000');
  c.fillStyle = glow; c.fillRect(0, 0, 1024, 512);
  c.fillStyle = '#ffc18a'; c.beginPath(); c.arc(520, 180, 65, 0, Math.PI * 2); c.fill();
  for (let layer = 0; layer < 3; layer++) {
    c.fillStyle = ['#704052', '#4d3045', '#30283c'][layer];
    c.beginPath(); c.moveTo(0, 512);
    for (let x = 0; x <= 1050; x += 35) {
      const y = 253 + layer * 31 + Math.sin(x * .018 + layer * 3) * (32 - layer * 5)
        + Math.cos(x * .047 + layer) * 13;
      c.lineTo(x, y);
    }
    c.lineTo(1024, 512); c.closePath(); c.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildStage(scene) {
  scene.background = skyTexture();
  scene.fog = new THREE.FogExp2(0x58384b, .025);
  const stone = material(0x49303b, .15, .85);
  const trim = material(0x95604e, .32, .65);
  const floor = mesh(scene, new THREE.PlaneGeometry(30, 19), stone);
  floor.rotation.x = -Math.PI / 2; floor.position.z = 3; floor.receiveShadow = true; floor.castShadow = false;
  const grid = new THREE.GridHelper(28, 28, 0x805449, 0x684451);
  grid.position.set(0, .006, 3); grid.material.transparent = true; grid.material.opacity = .48;
  scene.add(grid);
  // Distant columns and lintels give the stage parallax and depth.
  for (const x of [-10, -7.5, 7.5, 10]) {
    const column = mesh(scene, new THREE.CylinderGeometry(.32, .45, 4.6, 8), stone);
    column.position.set(x, 2.25, -6);
    for (const y of [.14, 4.45]) {
      const cap = mesh(scene, cube, trim, [1.15, .25, 1.15]); cap.position.set(x, y, -6);
    }
  }
  for (const x of [-8.75, 8.75]) {
    const beam = mesh(scene, cube, stone, [3.6, .45, 1.1]); beam.position.set(x, 4.7, -6);
  }
  for (const [color, intensity, pos, shadow] of [
    [0xffbd85, 2.4, [1, 7, 5], true], [0x5dbdff, 2.1, [-5, 4, -4], false],
    [0xff5264, 1.4, [5, 3, -3], false]
  ]) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(...pos); light.castShadow = shadow;
    if (shadow) {
      light.shadow.mapSize.set(1024, 1024);
      Object.assign(light.shadow.camera, { left: -10, right: 10, top: 8, bottom: -8, near: .5, far: 30 });
      light.shadow.camera.updateProjectionMatrix(); light.shadow.bias = -.0005;
    }
    scene.add(light);
  }
  scene.add(new THREE.HemisphereLight(0xffd5ba, 0x8278ae, 1.25));
}

function cloth(parent, mat, columns = 5, rows = 12) {
  const geo = new THREE.PlaneGeometry(1, 1, columns, rows);
  const object = mesh(parent, geo, mat);
  object.frustumCulled = false; object.castShadow = false;
  return { object, columns, rows };
}
function updateCloth(sheet, shoulder, hip, facing, time, length, depth) {
  const { object, columns, rows } = sheet, positions = object.geometry.attributes.position;
  for (let row = 0; row <= rows; row++) for (let col = 0; col <= columns; col++) {
    const t = row / rows, u = col / columns, i = row * (columns + 1) + col;
    const anchor = shoulder.clone().lerp(hip, t);
    positions.setXYZ(i, anchor.x - facing * (.18 + t * length * .65) +
      Math.sin(time * 2.4 - t * 3 + u * 2) * t * .09,
      anchor.y - t * length * .45 + Math.cos(u * Math.PI * 2) * t * .04,
      (u - .5) * (.55 + t * .33) + depth - t * .08);
  }
  positions.needsUpdate = true; object.geometry.computeVertexNormals();
}

function makeFighter(role) {
  const boss = role === 'boss', root = new THREE.Group();
  const mats = {
    body: material(boss ? 0x39212d : 0x202b42),
    armor: material(boss ? 0x582534 : 0x28566a, .55, .38),
    trim: material(boss ? 0xa13d4a : 0xb4794b, .45, .42),
    dark: material(boss ? 0x251722 : 0x182236),
    glow: material(boss ? 0xff384e : 0x46dfff, .2, .28,
      { emissive: boss ? 0xff183a : 0x16bfff, emissiveIntensity: 1.8 }),
    cloth: material(boss ? 0x40202b : 0x243d5c, .05, .85, { side: THREE.DoubleSide })
  };
  const cloak = cloth(root, mats.cloth);
  const torso = new THREE.Group(); root.add(torso);
  mesh(torso, sphere, mats.body, [.30, .50, .23]);
  mesh(torso, sphere, mats.armor, [.34, .29, .25]).position.y = .18;
  mesh(torso, cylinder, mats.trim, [.27, .10, .23]).position.y = -.28;
  if (boss) for (let i = 0; i < 3; i++) {
    const spike = mesh(torso, cone, mats.trim, [.09, .31, .09]);
    spike.position.set(-.29, -.12 + i * .19, -.10); spike.rotation.z = 1.1;
  }
  const head = new THREE.Group(); root.add(head);
  mesh(head, sphere, mats.body, boss ? [.24, .28, .23] : [.20, .24, .19]);
  mesh(head, sphere, mats.armor, [.12, .17, .18]).position.set(.13, -.04, 0);
  mesh(head, sphere, mats.glow, [.035, .045, .14]).position.set(.23, .035, 0);
  if (boss) {
    for (const z of [-.14, .14]) {
      const horn = mesh(head, cone, mats.trim, [.08, .34, .08]);
      horn.position.set(-.12, .23, z); horn.rotation.z = .5;
    }
  } else {
    const brim = mesh(head, cylinder, mats.dark, [.49, .035, .49]); brim.position.y = .16;
    const hat = mesh(head, cone, mats.dark, [.34, .31, .34]); hat.position.y = .32;
    const band = mesh(head, cylinder, mats.trim, [.32, .045, .32]); band.position.y = .19;
  }
  const limbs = {};
  for (const side of ['front', 'back']) {
    for (const [part, radius, mat] of [
      ['UpperArm', boss ? .16 : .115, mats.body], ['Forearm', boss ? .13 : .095, mats.armor],
      ['Hand', .085, mats.body], ['Thigh', boss ? .19 : .145, mats.body],
      ['Shin', boss ? .15 : .11, boss ? mats.body : mats.armor], ['Foot', .10, boss ? mats.body : mats.dark]
    ]) {
      const bone = mesh(root, part === 'Foot' ? sphere : taper, mat);
      const joint = mesh(root, sphere, mat);
      limbs[side + part] = { bone, joint, radius };
    }
    const shoulder = mesh(root, sphere, mats.armor, boss ? [.22, .20, .22] : [.16, .13, .18]);
    limbs[side + 'UpperArm'].cap = shoulder;
    if (boss) {
      const claw = mesh(root, cone, mats.trim, [.055, .20, .055]);
      limbs[side + 'Foot'].claw = claw;
    } else {
      const guard = mesh(root, taper, mats.armor);
      limbs[side + 'Shin'].guard = guard;
    }
  }
  const aura = new THREE.PointLight(boss ? 0xff2747 : 0x32cfff, 0, 3);
  root.add(aura);
  const particles = Array.from({ length: 12 }, () => {
    const p = mesh(root, sphere, mats.glow, [.025, .025, .025]);
    p.castShadow = false; return p;
  });
  const baseColors = Object.values(mats).map(m => ({ m, color: m.color.clone(),
    opacity: m.opacity, transparent: m.transparent, emissive: m.emissive.clone(), intensity: m.emissiveIntensity }));
  return { root, torso, head, limbs, cloak, aura, particles, baseColors, shadow: 0 };
}

export function createArena3D(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene(); buildStage(scene);
  const camera = new THREE.OrthographicCamera(-7, 7, 3.2, -3.2, .1, 60);
  camera.position.set(0, 4.4, 18); camera.lookAt(0, 1.65, 0);
  const fighters = { hero: makeFighter('hero'), boss: makeFighter('boss') };
  for (const fighter of Object.values(fighters)) scene.add(fighter.root);
  const trails = Object.fromEntries(['hero', 'boss'].map(role => [role, Array.from({ length: 6 }, () => {
    const p = mesh(scene, sphere, material(role === 'hero' ? 0x40cfff : 0xff4156, 0, .35,
      { emissive: role === 'hero' ? 0x159fff : 0xff1638, emissiveIntensity: 2, transparent: true }));
    p.castShadow = false; return p;
  })]));
  const shadowTint = new THREE.Color(0x19132c);
  const shadowLight = { hero: new THREE.Color(0x342bff), boss: new THREE.Color(0xa21742) };
  const waves = [0, 1, 2, 3].map(() => {
    const ring = mesh(scene, new THREE.TorusGeometry(1, .035, 8, 64),
      material(0x45caff, .1, .3, { emissive: 0x258cff, emissiveIntensity: 2, transparent: true }));
    ring.rotation.x = Math.PI / 2; ring.castShadow = false; return ring;
  });
  const sparks = Array.from({ length: 24 }, () => {
    const p = mesh(scene, sphere, material(0xffc178, 0, .4, { emissive: 0xff8b32, emissiveIntensity: 2,
      transparent: true }));
    p.castShadow = false; return p;
  });
  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    const aspect = width / height, half = Math.max(3.2, 6.7 / aspect);
    camera.left = -half * aspect; camera.right = half * aspect;
    camera.top = half; camera.bottom = -half; camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize); observer.observe(canvas); resize();
  return {
    render(frames, state, now, dt) {
      for (const role of ['hero', 'boss']) {
        const frame = frames[role]; if (!frame) continue;
        const { fighter: f, motion } = frame, rig = fighters[role];
        const bones = skeletonFor(f, { ...motion, role });
        const scale = fighterScale(role);
        const at = (p, z = 0) => point(p, f, role, z * scale);
        const hip = at(bones.torso.a), neck = at(bones.torso.b), head = at(bones.head.b);
        rig.torso.position.copy(hip).lerp(neck, .5);
        rig.torso.quaternion.setFromUnitVectors(Y, neck.clone().sub(hip).normalize());
        rig.torso.scale.setScalar(scale);
        rig.head.position.copy(head); rig.head.scale.setScalar(scale);
        rig.head.rotation.z = -(motion.reaction?.zone === 'face' ? .12 : 0) * (f.facing || 1);
        rig.head.rotation.y = f.facing < 0 ? Math.PI : 0;
        for (const [name, limb] of Object.entries(rig.limbs)) {
          const bone = bones[name], front = name.startsWith('front'), z = front ? .13 : -.13;
          const a = at(bone.a, z), b = at(bone.b, z);
          if (name.endsWith('Foot')) {
            const direction = b.clone().sub(a);
            limb.bone.position.copy(a).lerp(b, .5);
            limb.bone.quaternion.setFromUnitVectors(Y, direction.clone().normalize());
            limb.bone.scale.set(limb.radius * scale, direction.length() * .7, limb.radius * scale * .8);
          } else align(limb.bone, a, b, limb.radius * scale, limb.radius * scale);
          limb.joint.position.copy(a); limb.joint.scale.setScalar(limb.radius * scale * .88);
          if (limb.cap) limb.cap.position.copy(a);
          if (limb.guard) align(limb.guard, a.clone().lerp(b, .20), a.clone().lerp(b, .82),
            limb.radius * scale * 1.08, limb.radius * scale * 1.08);
          if (limb.claw) {
            const tip = b.clone().add(vec((f.facing || 1) * .12, -.01, 0));
            placeCone(limb.claw, b, tip, .055 * scale);
          }
        }
        updateCloth(rig.cloak, neck, hip, f.facing || 1, motion.reduced ? 0 : now / 1000,
          role === 'hero' ? 1.1 : .5, -.21 * (f.facing || 1));
        rig.cloak.object.visible = role === 'hero';
        const target = f.shadow ? 1 : 0;
        rig.shadow += (target - rig.shadow) * (1 - Math.exp(-Math.max(0, dt) / 130));
        for (const entry of rig.baseColors) {
          entry.m.color.copy(entry.color).lerp(shadowTint, rig.shadow * .85);
          entry.m.transparent = entry.transparent || rig.shadow > .01;
          entry.m.opacity = entry.opacity * (1 - rig.shadow * .23);
          entry.m.emissive.copy(entry.emissive).lerp(shadowLight[role], rig.shadow * .8);
          entry.m.emissiveIntensity = entry.intensity + rig.shadow * .75;
        }
        rig.aura.position.copy(neck); rig.aura.intensity = rig.shadow * 3;
        rig.particles.forEach((p, i) => {
          p.visible = rig.shadow > .02 && !motion.reduced;
          const phase = now / 1000 * 2 + i * 2.399;
          p.position.copy(hip).add(vec(Math.cos(phase) * .42,
            ((i / 12 + now / 1800) % 1) * 1.3, Math.sin(phase) * .35));
          p.scale.setScalar(.025 * rig.shadow);
        });
        const trail = trails[role], active = ['punch', 'kick'].includes(f.action) &&
          motion.progress > .15 && motion.progress < .92 && !motion.reduced;
        trail.forEach((p, i) => {
          p.visible = active;
          if (!active) return;
          const progress = Math.max(0, motion.progress - .20 + i * .04);
          const pose = skeletonFor(f, { ...motion, role, progress, reaction: null });
          const tip = pose[f.action === 'kick' ? 'frontFoot' : 'frontHand'].b;
          p.position.copy(at(tip, .13));
          p.scale.setScalar(.018 + i * .009); p.material.opacity = .12 + i * .12;
        });
      }
      const activeWaves = state?.waves || [];
      waves.forEach((ring, i) => {
        const w = activeWaves[i], age = w ? now - w.at : -1;
        ring.visible = age >= 0 && age < 700;
        if (!ring.visible) return;
        ring.position.set((w.x - 400) / UNIT, .06, 0);
        const radius = Math.max(.04, age * 1.2 / UNIT);
        ring.scale.set(radius, radius, radius * .65);
        ring.material.color.set(w.owner === 'hero' ? 0x36bfff : 0xff344d);
        ring.material.emissive.copy(ring.material.color); ring.material.opacity = 1 - age / 700;
      });
      const hits = (state?.hits || []).filter(h => now >= h.at && now - h.at < 300).slice(-3);
      sparks.forEach((p, i) => {
        const hit = hits[Math.floor(i / 8)];
        p.visible = Boolean(hit);
        if (!hit) return;
        const t = (now - hit.at) / 300, angle = i * 2.399;
        p.position.set((hit.x - 400) / UNIT + Math.cos(angle) * t * .32,
          (309 - hit.y) / UNIT + Math.sin(angle) * t * .32, .15 + t * .08);
        p.scale.setScalar(Math.max(.001, .035 * (1 - t))); p.material.opacity = 1 - t;
      });
      renderer.render(scene, camera);
    },
    dispose() { observer.disconnect(); renderer.dispose(); }
  };
}
