import {
  ACESFilmicToneMapping,
  AmbientLight,
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
const STEPS = 24;
const frames = new Map<string, string>();

type Paint = "on" | "delay" | "lost";

const paints: Record<Paint, { body: number; deep: number; roof: number }> = {
  on: { body: 0x1b9a52, deep: 0x0d6b39, roof: 0xf4fff8 },
  delay: { body: 0xe8a61a, deep: 0xb67a08, roof: 0xfff6df },
  lost: { body: 0xd94b55, deep: 0xa3323b, roof: 0xffeef0 },
};

function rounded(
  parent: Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
  radius = 0.08,
) {
  const item = new Mesh(
    new RoundedBoxGeometry(w, h, d, 3, radius),
    new MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.12 }),
  );
  item.position.set(x, y, z);
  parent.add(item);
  return item;
}

function box(
  parent: Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
  extra?: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number },
) {
  const item = new Mesh(
    new BoxGeometry(w, h, d),
    new MeshStandardMaterial({
      color,
      roughness: extra?.roughness ?? 0.4,
      metalness: extra?.metalness ?? 0.08,
      emissive: new Color(extra?.emissive ?? 0x000000),
      emissiveIntensity: extra?.emissiveIntensity ?? 1,
    }),
  );
  item.position.set(x, y, z);
  parent.add(item);
  return item;
}

function buildTruck(phase: Paint) {
  const tone = paints[phase];
  const truck = new Group();

  const shadow = new Mesh(
    new CircleGeometry(1.7, 40),
    new MeshBasicMaterial({ color: 0x142018, transparent: true, opacity: 0.28 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  truck.add(shadow);

  const wheelGeo = new CylinderGeometry(0.36, 0.36, 0.28, 28);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new CylinderGeometry(0.15, 0.15, 0.28, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const rubber = new MeshStandardMaterial({ color: 0x171c24, roughness: 0.72 });
  const alloy = new MeshStandardMaterial({ color: 0xd7e1ec, roughness: 0.28, metalness: 0.55 });
  for (const [x, z] of [[-0.86, -1.22], [0.86, -1.22], [-0.9, 0.92], [0.9, 0.92]] as const) {
    const wheel = new Mesh(wheelGeo, rubber);
    wheel.position.set(x, 0.34, z);
    truck.add(wheel);
    const hub = new Mesh(hubGeo, alloy);
    hub.position.set(x, 0.34, z);
    truck.add(hub);
  }

  box(truck, 1.28, 0.2, 3.45, 0, 0.46, -0.08, 0x2c333c, { roughness: 0.55, metalness: 0.25 });
  rounded(truck, 1.68, 1.28, 2.12, 0, 1.16, 0.52, tone.body, 0.1);
  box(truck, 1.4, 0.06, 1.82, 0, 1.78, 0.5, tone.roof, { roughness: 0.5 });
  box(truck, 1.36, 0.92, 0.05, 0, 1.12, 1.56, tone.deep);
  box(truck, 1.2, 0.04, 0.06, 0, 1.55, 1.66, tone.roof);
  box(truck, 0.22, 0.14, 0.06, -0.58, 0.7, 1.66, 0xff5a52, { emissive: 0xff2d2d, emissiveIntensity: 0.85, roughness: 0.25 });
  box(truck, 0.22, 0.14, 0.06, 0.58, 0.7, 1.66, 0xff5a52, { emissive: 0xff2d2d, emissiveIntensity: 0.85, roughness: 0.25 });

  rounded(truck, 1.5, 1.02, 1.02, 0, 1.0, -0.98, tone.body, 0.1);
  rounded(truck, 1.4, 0.34, 0.68, 0, 0.62, -1.62, tone.deep, 0.06);
  box(truck, 1.58, 0.16, 0.14, 0, 0.4, -2.02, 0x232a33, { metalness: 0.35, roughness: 0.4 });
  box(truck, 0.24, 0.12, 0.06, -0.46, 0.58, -2.08, 0xfff4c2, { emissive: 0xffe28a, emissiveIntensity: 1, roughness: 0.2 });
  box(truck, 0.24, 0.12, 0.06, 0.46, 0.58, -2.08, 0xfff4c2, { emissive: 0xffe28a, emissiveIntensity: 1, roughness: 0.2 });

  const glass = new MeshStandardMaterial({ color: 0xc9eeff, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.9 });
  const windshield = new Mesh(new BoxGeometry(1.22, 0.55, 0.05), glass);
  windshield.position.set(0, 1.28, -1.42);
  windshield.rotation.x = 0.48;
  truck.add(windshield);
  box(truck, 0.05, 0.4, 0.62, 0.78, 1.22, -0.98, 0xb7e6fa, { roughness: 0.08, metalness: 0.15 });
  box(truck, 0.05, 0.4, 0.62, -0.78, 1.22, -0.98, 0xb7e6fa, { roughness: 0.08, metalness: 0.15 });
  box(truck, 0.18, 0.08, 0.24, 0.92, 1.18, -1.2, tone.deep);
  box(truck, 0.18, 0.08, 0.24, -0.92, 1.18, -1.2, tone.deep);
  box(truck, 0.03, 0.1, 1.7, 0.86, 1.2, 0.5, 0xffffff, { roughness: 0.35 });
  box(truck, 0.03, 0.1, 1.7, -0.86, 1.2, 0.5, 0xffffff, { roughness: 0.35 });
  return truck;
}

function bake() {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(2);
  renderer.setSize(128, 160);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 128 / 160, 0.1, 40);
  camera.position.set(0, 2.9, 7.2);
  camera.lookAt(0, 0.9, -0.15);

  scene.add(new AmbientLight(0xffffff, 0.7));
  const sun = new DirectionalLight(0xfff8ee, 1.7);
  sun.position.set(5, 9, 3);
  scene.add(sun);
  const fill = new DirectionalLight(0xd5e7ff, 0.55);
  fill.position.set(-5, 4, -3);
  scene.add(fill);

  (["on", "delay", "lost"] as const).forEach((phase) => {
    const truck = buildTruck(phase);
    scene.add(truck);
    for (let step = 0; step < STEPS; step += 1) {
      truck.rotation.y = -MathUtils.degToRad(step * (360 / STEPS));
      renderer.render(scene, camera);
      frames.set(`${phase}:${step}`, renderer.domElement.toDataURL("image/png"));
    }
    scene.remove(truck);
  });
  renderer.dispose();
}

export function truckSprite(phase: Paint | "load", heading: number) {
  if (!frames.size) bake();
  const paint = phase === "load" ? "on" : phase;
  const step = Math.round((((heading % 360) + 360) % 360) / (360 / STEPS)) % STEPS;
  return frames.get(`${paint}:${step}`) ?? "";
}
