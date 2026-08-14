// Subtle three.js background — warm dust drifting in projector light.
// Photos are the priority: dark, low-contrast, cheap on GPU, pauses when the
// lightbox is open or tab hidden, and silently degrades to the CSS gradient
// if WebGL / the CDN is unavailable or the user prefers reduced motion.

const canvas = document.getElementById("bg");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

if (canvas && !reduced) init().catch(() => canvas.remove());

async function init() {
  const THREE = await import("three");

  const renderer = new THREE.WebGLRenderer({
    canvas, alpha: true, antialias: false, powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0d0b08, 0.06);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 60);
  camera.position.z = 9;

  // soft round sprite texture
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d").createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,235,200,1)");
  g.addColorStop(0.35, "rgba(255,220,170,0.45)");
  g.addColorStop(1, "rgba(255,220,170,0)");
  const ctx = c.getContext("2d");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const sprite = new THREE.CanvasTexture(c);

  const COUNT = 550;
  const pos = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 26;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 16;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 18;
    sizes[i] = 0.4 + Math.random() * 1.4;
    phase[i] = Math.random() * Math.PI * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));

  const makeCloud = (color, size, opacity) => {
    const m = new THREE.PointsMaterial({
      map: sprite, color, size, transparent: true, opacity,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    return new THREE.Points(geo, m);
  };
  const group = new THREE.Group();
  group.add(makeCloud(0xd4a24e, 0.22, 0.55));   // warm amber dust
  const cool = makeCloud(0x6a7f9e, 0.16, 0.25); // faint cool depth layer
  cool.rotation.y = 1.7;
  group.add(cool);
  scene.add(group);

  let mx = 0, my = 0;
  addEventListener("pointermove", (e) => {
    mx = (e.clientX / innerWidth - 0.5);
    my = (e.clientY / innerHeight - 0.5);
  }, { passive: true });

  let paused = false;
  addEventListener("bg:pause", () => { paused = true; });
  addEventListener("bg:resume", () => { paused = false; });
  document.addEventListener("visibilitychange", () => {
    paused = document.hidden || !document.getElementById("lightbox").hidden;
  });

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    if (paused) return;
    const t = clock.getElapsedTime();
    group.rotation.y = t * 0.012;
    group.rotation.x = Math.sin(t * 0.05) * 0.03;
    group.position.y = Math.sin(t * 0.08) * 0.25;
    camera.position.x += (mx * 1.2 - camera.position.x) * 0.02;
    camera.position.y += (-my * 0.8 - camera.position.y) * 0.02;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  });
}
