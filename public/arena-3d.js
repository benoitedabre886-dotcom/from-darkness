import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { skeletonFor, worldPoint, fighterScale } from './skeleton.js';

// The simulation remains in arena coordinates. This renderer maps those
// coordinates into a lit 3D scene, retaining the same joint and hitbox poses.
const UNIT = 60;
const Y = new THREE.Vector3(0, 1, 0);
const sphere = new THREE.SphereGeometry(1, 18, 14);
const taper = new THREE.CylinderGeometry(.78, 1, 1, 12);
const cylinder = new THREE.CylinderGeometry(1, 1, 1, 16);
const cone = new THREE.ConeGeometry(1, 1, 12);
const angular = new THREE.IcosahedronGeometry(1, 1);
const faceted = new THREE.DodecahedronGeometry(1, 0);
// Rounded cross-sections give each limb a muscle contour along its bone.
function limbVolume(profile) {
  const geometry = new THREE.LatheGeometry(profile.map(([y, radius]) => new THREE.Vector2(radius, y)), 20);
  geometry.computeVertexNormals();
  return geometry;
}
const upperArmVolume = limbVolume([[-.5,.84],[-.43,.96],[-.30,1.08],[-.12,1.10],[.10,1.03],[.30,.91],[.43,.86],[.5,.84]]);
const forearmVolume = limbVolume([[-.5,.84],[-.40,.98],[-.24,1.08],[-.05,1.06],[.16,.94],[.36,.83],[.5,.82]]);
const thighVolume = limbVolume([[-.5,.91],[-.40,1.02],[-.24,1.12],[-.05,1.15],[.16,1.08],[.34,.96],[.5,.88]]);
const shinVolume = limbVolume([[-.5,.84],[-.38,.98],[-.20,1.08],[.02,1.04],[.22,.91],[.40,.82],[.5,.80]]);
const torsoVolume = limbVolume([[-.5,.78],[-.40,.87],[-.22,.91],[.02,1.02],[.23,1.08],[.39,1.04],[.5,.72]]);
const hatCone = new THREE.ConeGeometry(1, 1, 8);
const hatBrim = new THREE.CylinderGeometry(1, 1, 1, 8);
const talonGeometry = new THREE.CylinderGeometry(.012, 1, 1, 10, 8);
{
  const positions = talonGeometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const t = positions.getY(i) + .5;
    positions.setX(i, positions.getX(i) + 1.8 * t * t);
  }
  talonGeometry.computeVertexNormals();
}
function placeTalon(object, base, direction, length, radius) {
  const axis = direction.clone().normalize();
  const bend = vec(0, -1, 0).addScaledVector(axis, axis.y).normalize();
  if (bend.lengthSq() < .01) bend.set(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
  const side = bend.clone().cross(axis).normalize();
  object.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(bend, axis, side));
  object.position.copy(base).addScaledVector(axis, length / 2);
  object.scale.set(radius, length, radius);
}

// A small repeating weave adds close-up texture without external image assets.
function wovenTexture() {
  const size = 128, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const weave = ((x >> 2) + (y >> 2)) % 2 ? Math.cos(x * Math.PI / 2) : Math.cos(y * Math.PI / 2);
    const value = Math.round(239 + weave * 10 + Math.sin(x * 13 + y * 7) * 4);
    pixels.set([value, value, value, 255], i);
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}
const weave = wovenTexture();
function plateGeometry(points) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const p of points.slice(1)) shape.lineTo(...p);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: .035, bevelEnabled: true, bevelThickness: .012, bevelSize: .012, bevelSegments: 1
  });
  geometry.translate(0, 0, -.0175);
  return geometry;
}
const chestPlate = plateGeometry([[-.27,.28],[-.12,.39],[.22,.31],[.29,.12],[.15,-.09],[-.17,-.12],[-.30,.04]]);
const insetPlate = plateGeometry([[-.16,.22],[-.07,.30],[.17,.24],[.20,.12],[.07,.01],[-.13,.01]]);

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

// The original Temple of Dusk artwork stays on the arena element behind
// the transparent 3D canvas, so both renderers share exactly the same scenery.
function buildStage(scene) {
  for (const [color, intensity, pos, shadow] of [
    [0xffe8d7, 2.0, [1, 7, 5], true], [0xc6eaff, 3.0, [-5, 4, -4], false],
    [0x42dfff, 1.1, [5, 3, -3], false]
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
  scene.add(new THREE.HemisphereLight(0xdde9f1, 0x17191f, .62));
}

function cloth(parent, mat, columns = 5, rows = 12) {
  const geo = new THREE.PlaneGeometry(1, 1, columns, rows);
  const object = mesh(parent, geo, mat);
  object.frustumCulled = false; object.castShadow = false;
  return { object, columns, rows };
}
function updateCloth(sheet, shoulder, hip, facing, time, length, depth, lag, reduced) {
  const { object, columns, rows } = sheet, positions = object.geometry.attributes.position;
  for (let row = 0; row <= rows; row++) for (let col = 0; col <= columns; col++) {
    const t = row / rows, u = col / columns, i = row * (columns + 1) + col;
    const anchor = shoulder.clone().lerp(hip, t);
    positions.setXYZ(i, anchor.x - facing * (.18 + t * length * .65) +
      (reduced ? 0 : Math.sin(time * 2.4 - t * 3 + u * 2) * t * .06) + lag * t * t,
      anchor.y - t * length * .45 + Math.cos(u * Math.PI * 2) * t * .04,
      (u - .5) * (.55 + t * .33) + depth - t * .08);
  }
  positions.needsUpdate = true; object.geometry.computeVertexNormals();
}

function makeFighter(role) {
  const boss = role === 'boss', root = new THREE.Group();
  const mats = {
    body: material(boss ? 0x493039 : 0x22272b, boss ? .02 : .18, boss ? .88 : .64, { map: weave, bumpMap: boss ? weave : null, bumpScale: boss ? .035 : 0 }),
    skin: material(boss ? 0x76505a : 0x986c53, .02, .82, { flatShading: boss }),
    armor: material(0x28535a, .48, .40, { flatShading: true }),
    trim: material(0xb3623d, .40, .45, { flatShading: true }),
    dark: material(0x16191d, .22, .52, { flatShading: true }),
    glow: material(boss ? 0xff384e : 0x46dfff, .2, .28,
      { emissive: boss ? 0xff183a : 0x16bfff, emissiveIntensity: 1.8 }),
    etch: material(0x36e5ed, .25, .32, { emissive: 0x0ab7c8, emissiveIntensity: boss ? .55 : 1.15 }),
    horn: material(0x806e64, .30, .38, { flatShading: true }),
    cloth: material(boss ? 0x38292e : 0x263b40, .06, .78,
      { side: THREE.DoubleSide, map: weave, bumpMap: weave, bumpScale: .006 })
  };
  const cloak = cloth(root, mats.cloth);
  const torso = new THREE.Group(); root.add(torso);
  let torsoBody = null;
  const anatomy = new MarchingCubes(36, mats.body, false, false);
  anatomy.isolation = 80;
  anatomy.scale.set(4.8, 5.2, 3.2);
  anatomy.position.z = 0;
  anatomy.frustumCulled = false;
  root.add(anatomy);
  // Keep the experimental implicit surface disabled: it merges the entire
  // fighter into a featureless blob. The authored muscle meshes below are the
  // production character surfaces.
  anatomy.visible = false;
  const shoulderGuards = [];
  const abdomen = [];
  let collar = null, buckle = null;
  if (boss) {
    // A raw, creature-like torso: broad rib cage, heavy belly and organic muscle
    // masses. No plates, straps, collar, waist pieces or manufactured armour.
    torsoBody = mesh(torso, torsoVolume, mats.body, [.49, .78, .39]);
    mesh(torso, sphere, mats.skin, [.39, .43, .34]).position.set(0, -.18, .025);
    for (const side of [-1, 1]) {
      const pectoral = mesh(torso, sphere, mats.skin, [.27, .25, .18]);
      pectoral.position.set(side * .22, .23, .25);
      const shoulderMass = mesh(torso, sphere, mats.body, [.27, .30, .29]);
      shoulderMass.position.set(side * .39, .31, 0);
    }
    // Irregular bony ridges grow from the creature's back, not from armour.
    for (let i = 0; i < 5; i++) {
      const ridge = mesh(torso, cone, mats.horn, [.075 + (i % 2) * .025, .24 + (i % 2) * .07, .075]);
      ridge.position.set(-.20 + i * .10, .48 - i * .12, -.29);
      ridge.rotation.z = -.28;
    }
    for (const side of [-1, 1]) {
      const rib = mesh(torso, sphere, mats.body, [.065, .24, .09]);
      rib.position.set(side * .32, -.06, .20);
      rib.rotation.z = side * -.28;
    }
  } else {
    torsoBody = mesh(torso, torsoVolume, mats.body, [.35, 1.04, .27]);
    mesh(torso, faceted, mats.armor, [.34, .31, .25]).position.y = .18;
    collar = mesh(torso, new THREE.TorusGeometry(.19, .045, 8, 24), mats.trim);
    collar.rotation.x = Math.PI / 2; collar.position.set(0, .43, 0);
    for (const side of [-1, 1]) {
      const guard = mesh(torso, sphere, mats.armor, [.19, .14, .22]);
      guard.position.set(side * .30, .22, .015);
      const rim = mesh(torso, sphere, mats.trim, [.16, .035, .18]);
      rim.position.set(side * .30, .12, .035);
      shoulderGuards.push({ guard, rim, side });
    }
    for (let i = 0; i < 3; i++) {
      const plate = mesh(torso, faceted, i === 1 ? mats.armor : mats.dark, [.19, .075, .205]);
      plate.position.set(0, -.10 - i * .105, .015); abdomen.push(plate);
    }
    const waist = mesh(torso, cylinder, mats.dark, [.31, .085, .245]);
    waist.position.y = -.34;
    buckle = mesh(torso, faceted, mats.glow, [.075, .075, .035]);
    buckle.position.set(0, -.34, .255);
    for (const z of [-1, 1]) {
      const plate = mesh(torso, chestPlate, mats.armor); plate.position.z = z * .20;
      const inset = mesh(torso, insetPlate, mats.armor); inset.position.z = z * .235;
      const line = [vec(-.13, .19, z * .262), vec(-.04, .08, z * .262), vec(.13, .18, z * .262)];
      for (let i = 0; i < line.length - 1; i++) {
        const engraving = mesh(torso, cylinder, mats.etch);
        align(engraving, line[i], line[i + 1], .009);
      }
    }
    mesh(torso, cylinder, mats.trim, [.27, .10, .23]).position.y = -.28;
  }
  const head = new THREE.Group(); root.add(head);
  if (!boss) {
    const neck = mesh(head, cylinder, mats.skin, [.105, .26, .105]);
    neck.position.y = -.20;
    mesh(head, sphere, mats.skin, [.21, .25, .20]);
    mesh(head, faceted, mats.armor, [.13, .18, .19]).position.set(.13, -.04, 0);
    mesh(head, sphere, mats.glow, [.035, .045, .14]).position.set(.23, .035, 0);
  } else {
    // Long, predatory skull with a projecting muzzle, heavy jaw and swept horns.
    mesh(head, sphere, mats.body, [.30, .31, .25]).position.set(-.035, .035, 0);
    mesh(head, sphere, mats.skin, [.28, .17, .22]).position.set(.18, -.105, .015);
    mesh(head, sphere, mats.body, [.23, .13, .21]).position.set(.13, -.22, .015);
    mesh(head, sphere, mats.dark, [.16, .075, .16]).position.set(.31, -.16, .02);
    for (const z of [-.17, .17]) {
      const eye = mesh(head, sphere, mats.glow, [.045, .055, .045]);
      eye.position.set(.13, .10, z);
      const brow = mesh(head, sphere, mats.body, [.15, .075, .09]);
      brow.position.set(.12, .17, z);
      const horn = mesh(head, cone, mats.horn, [.095, .40, .09]);
      horn.position.set(-.12, .27, z); horn.rotation.z = .48;
      const fang = mesh(head, cone, mats.horn, [.035, .12, .035]);
      fang.position.set(.27, -.19, z * .72); fang.rotation.z = Math.PI;
    }
  }
  if (!boss) {
    const brim = mesh(head, hatBrim, mats.dark, [.49, .035, .49]); brim.position.y = .16;
    const hat = mesh(head, hatCone, mats.dark, [.34, .31, .34]); hat.position.y = .32;
    const band = mesh(head, hatBrim, mats.trim, [.32, .045, .32]); band.position.y = .19;
  }
  const limbs = {};
  for (const side of ['front', 'back']) {
    for (const [part, radius, mat] of [
      ['UpperArm', boss ? .255 : .155, boss ? mats.body : mats.skin], ['Forearm', boss ? .205 : .125, boss ? mats.body : mats.skin],
      ['Hand', boss ? .13 : .09, boss ? mats.skin : mats.body], ['Thigh', boss ? .255 : .185, mats.body],
      ['Shin', boss ? .195 : .135, boss ? mats.body : mats.armor], ['Foot', boss ? .13 : .105, boss ? mats.body : mats.dark]
    ]) {
      const volumes = { UpperArm: upperArmVolume, Forearm: forearmVolume, Thigh: thighVolume, Shin: shinVolume };
      const geometry = volumes[part] || (part === 'Foot' || part === 'Hand' ?
        (boss ? faceted : sphere) : taper);
      const bone = mesh(root, geometry, mat);
      bone.visible = false;
      // Articulation remains in the skeleton, but pivot balls are hidden.
      // Soft overlapping muscle volumes form a continuous outer silhouette.
      limbs[side + part] = { bone, radius };
    }
    const shoulder = mesh(root, sphere, boss ? mats.body : mats.armor,
      boss ? [.27, .25, .26] : [.16, .13, .18]);
    shoulder.visible = false;
    limbs[side + 'UpperArm'].cap = shoulder;
    if (boss) {
      for (const part of ['Foot', 'Hand']) {
        limbs[side + part].claws = [-1, 0, 1].map(() => mesh(root, talonGeometry, mats.horn));
      }
    } else {
      const guard = mesh(root, taper, mats.armor);
      limbs[side + 'Shin'].guard = guard;
      limbs[side + 'Hand'].knuckles = Array.from({ length: 4 }, () => mesh(root, faceted, mats.body));
    }
  }
  if (torsoBody) torsoBody.visible = true;
  const aura = new THREE.PointLight(boss ? 0xff2747 : 0x32cfff, 0, 3);
  root.add(aura);
  const particles = Array.from({ length: 12 }, () => {
    const p = mesh(root, sphere, mats.glow, [.025, .025, .025]);
    p.castShadow = false; return p;
  });
  const baseColors = Object.values(mats).map(m => ({ m, color: m.color.clone(),
    opacity: m.opacity, transparent: m.transparent, emissive: m.emissive.clone(), intensity: m.emissiveIntensity }));
  return { root, torso, torsoBody, anatomy, head, limbs, cloak, aura, particles, baseColors, shadow: 0,
    shoulderGuards, collar, abdomen, buckle,
    clothX: null, clothLag: 0, clothVelocity: 0 };
}

export function createArena3D(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene(); buildStage(scene);
  const camera = new THREE.OrthographicCamera(-7, 7, 3.2, -3.2, .1, 60);
  const centerY = (309 - 190) / UNIT;
  camera.position.set(0, centerY, 18); camera.lookAt(0, centerY, 0);
  const fighters = { hero: makeFighter('hero'), boss: makeFighter('boss') };
  for (const fighter of Object.values(fighters)) scene.add(fighter.root);
  const groundShadows = Object.fromEntries(['hero', 'boss'].map(role => {
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 32),
      new THREE.MeshBasicMaterial({ color: 0x15131d, transparent: true, opacity: .7, depthWrite: false }));
    shadow.scale.set(role === 'hero' ? 65 / UNIT : 76 / UNIT, 10 / UNIT, 1);
    shadow.position.z = -.4; scene.add(shadow); return [role, shadow];
  }));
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
    // Match the CSS background-size: cover crop of the 800 × 380 artwork.
    const aspect = width / height, half = Math.min(380 / (2 * UNIT), 800 / (2 * UNIT * aspect));
    camera.left = -half * aspect; camera.right = half * aspect;
    camera.top = half; camera.bottom = -half; camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize); observer.observe(canvas); resize();
  return {
    render(frames, state, now, dt) {
      for (const role of ['hero', 'boss']) {
        const frame = frames[role]; if (!frame) continue;
        const { fighter: f, motion } = frame, rig = fighters[role];
        groundShadows[role].position.x = (f.x - 400) / UNIT;
        const bones = skeletonFor(f, { ...motion, role });
        const scale = fighterScale(role) * (role === 'boss' ? 1.20 : 1);
        const at = (p, z = 0) => point(p, f, role, z * scale);
        const hip = at(bones.torso.a), neck = at(bones.torso.b), head = at(bones.head.b);
        // Build a genuinely connected skin surface from dense samples along
        // every animated bone. The skeleton remains authoritative for movement,
        // hitboxes and timing; this mesh is presentation only.
        const anatomyCenter = hip.clone().lerp(neck, .48);
        rig.anatomy.position.copy(anatomyCenter);
        rig.anatomy.reset();
        const addVolume = (p, strength = 1.2) => {
          const x = (p.x - anatomyCenter.x) / 4.8 + .5;
          const y = (p.y - anatomyCenter.y) / 5.2 + .5;
          const z = (p.z - anatomyCenter.z) / 3.2 + .5;
          if (x > .025 && x < .975 && y > .025 && y < .975 && z > .025 && z < .975)
            rig.anatomy.addBall(x, y, z, strength, 12);
        };
        const addCapsule = (a, b, strength) => {
          const steps = Math.max(3, Math.ceil(a.distanceTo(b) / .20));
          for (let i = 0; i <= steps; i++) addVolume(a.clone().lerp(b, i / steps), strength);
        };
        // Keep the torso substantial, but use smaller limb fields. The former
        // high-strength, densely sampled balls overlapped far beyond each bone
        // and inflated the whole fighter into a featureless mass.
        addCapsule(hip, neck, role === 'boss' ? 1.02 : .82);
        addVolume(hip, role === 'boss' ? 1.10 : .88);
        addVolume(neck, .72);
        addCapsule(neck, at(bones.head.a), .62);
        for (const name of Object.keys(rig.limbs)) {
          const bone = bones[name], front = name.startsWith('front');
          const a = at(bone.a, front ? .13 : -.13), b = at(bone.b, front ? .13 : -.13);
          const isArm = name.includes('Arm') || name.includes('Forearm') || name.includes('Hand');
          const isFoot = name.endsWith('Foot');
          const strength = role === 'boss' ? (isArm ? .54 : .48) : (isArm ? .38 : .42);
          addCapsule(a, b, isFoot ? strength * .88 : strength);
          addVolume(a, strength * 1.12);
          addVolume(b, strength * 1.12);
        }
        // Slightly fuller shoulder and hip roots create smooth transitions,
        // without swelling the chest into the limbs.
        for (const side of ['front', 'back']) {
          addVolume(at(bones[side + 'UpperArm'].a, side === 'front' ? .13 : -.13),
            role === 'boss' ? .82 : .58);
          addVolume(at(bones[side + 'Thigh'].a, side === 'front' ? .13 : -.13),
            role === 'boss' ? .78 : .56);
        }
        // The implicit metaball surface remains disabled in the production rig.

        rig.torso.position.copy(hip).lerp(neck, .5);
        rig.torso.quaternion.setFromUnitVectors(Y, neck.clone().sub(hip).normalize());
        const twist = (f.facing || 1) * ((motion.strike || 0) * .20 +
          Math.sin((motion.gait || 0) * 2) * (motion.walkWeight || 0) * .09);
        rig.torso.rotateY(twist);
        // Small inertial body motion follows the authored pose without changing
        // the simulation skeleton or any collision/hitbox coordinates.
        const breath = motion.reduced ? 0 : (motion.breath || 0);
        const impact = motion.reaction ? Math.max(0, 1 - motion.reaction.age / 420) : 0;
        const moving = motion.walkWeight || 0;
        const phase = now / 1000;
        // Personality is expressed as secondary render-only motion: the Hero
        // stays light and alert; the Boss carries slower, heavier momentum.
        const pulse = motion.reduced ? 0 : Math.sin(phase * (role === 'hero' ? 2.8 : 1.45));
        rig.torso.scale.set(scale * (1 + breath * (role === 'hero' ? .010 : .006)),
          scale * (1 - breath * (role === 'hero' ? .008 : .004)),
          scale * (1 + (role === 'boss' ? .012 : .004) * pulse));
        rig.torso.position.x += motion.reduced ? 0 :
          Math.sin(phase * (role === 'hero' ? 2.6 : 1.3)) * (role === 'hero' ? .010 : .006) * scale;
        rig.torso.rotation.z += motion.reduced ? 0 :
          pulse * (role === 'hero' ? .012 : .006) + moving * Math.sin(motion.gait || 0) * (role === 'hero' ? .035 : .018);
        rig.head.rotation.z += motion.reduced ? 0 :
          Math.sin(phase * (role === 'hero' ? 2.8 : 1.45) + .7) * (role === 'hero' ? .012 : .006);
        rig.shoulderGuards.forEach(({ guard, rim, side }) => {
          const lift = (motion.strike || 0) * .055 + impact * .025 +
            (motion.reduced ? 0 : pulse * (role === 'hero' ? .008 : .014));
          guard.position.y = .22 + lift;
          rim.position.y = .12 + lift;
          guard.rotation.z = side * (motion.strike || 0) * -.12;
        });
        if (rig.collar) rig.collar.rotation.z = (motion.strike || 0) * .08;
        if (rig.buckle) rig.buckle.rotation.y = Math.sin(now / 1000 * 1.8) * .08;
        rig.head.position.copy(head); rig.head.scale.setScalar(scale);
        if (role === 'boss') {
          rig.head.position.x += (f.facing || 1) * .07 * scale;
          rig.head.position.y -= .07 * scale;
        }
        const faceHit = motion.reaction?.zone === 'face' ? motion.reaction : null;
        const recoil = faceHit ? Math.sin(Math.PI * Math.pow(Math.min(1, faceHit.age / 380), .48)) *
          (1 - faceHit.age / 380) : 0;
        rig.head.rotation.z = recoil * .20 * (faceHit?.direction || 0);
        rig.head.rotation.y = role === 'boss' ? (f.facing < 0 ? Math.PI + .45 : -.45) :
          (f.facing < 0 ? Math.PI : 0);
        for (const [name, limb] of Object.entries(rig.limbs)) {
          const bone = bones[name], front = name.startsWith('front'), z = front ? .13 : -.13;
          // These tapered meshes were already posed every frame but hidden.
          // Show them instead of the old merged implicit surface.
          limb.bone.visible = true;
          if (limb.cap) limb.cap.visible = true;
          const a = at(bone.a, z), b = at(bone.b, z);
          if (name.endsWith('Foot')) {
            const direction = b.clone().sub(a);
            limb.bone.position.copy(a).lerp(b, .5);
            limb.bone.quaternion.setFromUnitVectors(Y, direction.clone().normalize());
            limb.bone.scale.set(limb.radius * scale, direction.length() * .7, limb.radius * scale * .8);
          } else {
            const direction = b.clone().sub(a);
            const length = direction.length();
            const axis = direction.normalize();
            const overlap = Math.min(.11 * scale, length * .14);
            align(limb.bone, a.clone().addScaledVector(axis, -overlap),
              b.clone().addScaledVector(axis, overlap), limb.radius * scale * 1.04,
              limb.radius * scale * 1.04);
          }
          if (limb.cap) limb.cap.position.copy(a);
          if (limb.guard) align(limb.guard, a.clone().lerp(b, .20), a.clone().lerp(b, .82),
            limb.radius * scale * 1.08, limb.radius * scale * 1.08);
          if (limb.claws) {
            limb.claws.forEach((claw, i) => {
              const hand = name.endsWith('Hand');
              const base = b.clone().add(vec(-(f.facing || 1) * Math.abs(i - 1) * .035,
                0, (i - 1) * .075 * scale));
              const direction = hand ? b.clone().sub(a).normalize() : vec(f.facing || 1, -.12, 0);
              placeTalon(claw, base, direction, (hand ? .16 : .24) * scale, (hand ? .034 : .05) * scale);
            });
          }
          if (limb.knuckles) limb.knuckles.forEach((knuckle, i) => {
            knuckle.position.copy(b).add(vec(0, 0, (i - 1.5) * .037 * scale));
            knuckle.scale.set(.042 * scale, .047 * scale, .028 * scale);
          });
        }
        const seconds = Math.min(.05, Math.max(0, dt / 1000));
        if (rig.clothX !== null && seconds > 0 && !motion.reduced) {
          const velocity = Math.max(-8, Math.min(8, (neck.x - rig.clothX) / seconds));
          rig.clothVelocity += (-55 * rig.clothLag - 13 * rig.clothVelocity - velocity * 9) * seconds;
          rig.clothLag = Math.max(-.24, Math.min(.24, rig.clothLag + rig.clothVelocity * seconds));
        } else if (motion.reduced) rig.clothLag = rig.clothVelocity = 0;
        rig.clothX = neck.x;
        updateCloth(rig.cloak, neck, hip, f.facing || 1, now / 1000,
          1.1, -.21 * (f.facing || 1),
          rig.clothLag + (motion.reduced ? 0 : pulse * .018), motion.reduced);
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
