/* 3D 特刊：主星 + 环绕金句（three.js 本地 vendored；中文断行用 pretext） */
import * as THREE from "../vendor/three/three.module.min.js";
import { prepareWithSegments, layoutWithLines } from "../vendor/pretext/layout.js";

window.ND.mountNav();
const INFO = window.ND.issue();
document.getElementById("no").textContent = INFO.no;
document.getElementById("date").textContent = INFO.iso + " · 星期" + INFO.wd;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobile = matchMedia("(max-width: 600px)").matches || navigator.hardwareConcurrency <= 4;

const canvas = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: false, powerPreference: "high-performance" });
renderer.setClearColor(0x050810, 1);
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.25 : 1.5)); // 透明大面片很吃填充率，像素比压一档
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
camera.position.set(0, 1.2, 9);

/* 主星：贴一张程序化渐变的球体，外加一层薄薄的大气 */
function starTexture() {
  const c = document.createElement("canvas"); c.width = 512; c.height = 256;
  const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, "#9fd0ff"); grd.addColorStop(.45, "#4da3ff"); grd.addColorStop(1, "#1c3f8f");
  g.fillStyle = grd; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * .25})`; g.beginPath(); g.arc(Math.random() * 512, Math.random() * 256, Math.random() * 1.6, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const star = new THREE.Mesh(new THREE.SphereGeometry(1.6, 64, 48), new THREE.MeshStandardMaterial({ map: starTexture(), roughness: .9, metalness: 0 }));
scene.add(star);
const glow = new THREE.Mesh(new THREE.SphereGeometry(1.9, 32, 24), new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: .12, side: THREE.BackSide }));
scene.add(glow);
scene.add(new THREE.AmbientLight(0x9fb8e0, .9));
const sun = new THREE.PointLight(0xffffff, 2.2, 60); sun.position.set(5, 4, 6); scene.add(sun);

/* 星尘：按性能分档 */
const N = mobile ? 900 : 2400;
const pos = new Float32Array(N * 3);
for (let i = 0; i < N; i++) { const r = 14 + Math.random() * 40, th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1); pos[i * 3] = r * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = r * Math.cos(ph) * .5; pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th); }
const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xbfd6ff, size: .06, transparent: true, opacity: .8, sizeAttenuation: true }));
scene.add(dust);

/* 文字面片：整句金句用 pretext 断行后画在一张画布上，贴成一块面板悬在主星前方 */
const ring = new THREE.Group(); scene.add(ring);
let panel = null;
const FONT = '500 96px "Noto Serif SC", serif';
function layout(text) {
  const p = prepareWithSegments(text, FONT);
  const { lines } = layoutWithLines(p, 1300, 150);
  return lines.map((l) => l.text).slice(0, 5);
}
function buildPanel(text) {
  if (mobile) return; // 窄屏：金句由页面文字呈现，3D 面板放不下
  if (panel) { ring.remove(panel); panel.material.map.dispose(); panel.material.dispose(); panel.geometry.dispose(); }
  const arr = layout(text);
  const W = 1536, H = arr.length * 150 + 80;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.clearRect(0, 0, W, H);
  g.font = FONT; g.fillStyle = "#eef3fa"; g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = "rgba(77,163,255,.55)"; g.shadowBlur = 18;
  arr.forEach((t, i) => g.fillText(t, W / 2, 40 + i * 150 + 75));
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const PW = 4.4; // 面板宽 4.4 个单位（约占画面右半），高度按行数等比
  panel = new THREE.Mesh(new THREE.PlaneGeometry(PW, PW * H / W), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  ring.add(panel); // 位置每帧按相机算（始终正对读者，悬在主星前），见 loop
}

window.ND.get("/api/quote/today").then((r) => {
  const q = r.data || r;
  document.getElementById("quote").textContent = "「" + q.text + "」";
  document.getElementById("src").textContent = (q.author || "") + (q.source ? " · " + q.source : "");
  document.title = "「" + q.text.slice(0, 18) + "」— 3D 特刊 · 星日报";
  buildPanel(q.text + (q.author ? "　—— " + q.author : ""));
}).catch(() => { document.getElementById("quote").textContent = "金句暂时没取到。"; buildPanel("星日报 · 读完即可，越读越懂。"); });

/* 交互：拖动旋转、滚轮缩放、鼠标微引力 */
let drag = null, rotY = 0, rotX = 0, dist = 9, targetDist = 9, mouseX = 0, mouseY = 0, hover = false;
canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener("pointermove", (e) => {
  mouseX = (e.clientX / innerWidth - .5) * 2; mouseY = (e.clientY / innerHeight - .5) * 2;
  if (!drag) return;
  rotY += (e.clientX - drag.x) * .005; rotX = Math.max(-.9, Math.min(.9, rotX + (e.clientY - drag.y) * .004));
  drag = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener("pointerup", () => { drag = null; });
canvas.addEventListener("pointerleave", () => { drag = null; });
canvas.addEventListener("wheel", (e) => { e.preventDefault(); targetDist = Math.max(5, Math.min(16, targetDist + e.deltaY * .01)); }, { passive: false });
document.querySelector(".special-hud").addEventListener("pointerenter", () => { hover = true; });
document.querySelector(".special-hud").addEventListener("pointerleave", () => { hover = false; });

function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();

const clock = new THREE.Clock();
let frames = 0, tFps = performance.now();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), .05);
  const speed = reduce ? 0 : (hover ? .06 : .28);
  star.rotation.y += dt * .08; glow.rotation.y -= dt * .03;
  if (panel) {
    // 面板始终面向读者、悬在主星前方；速度只影响轻微的呼吸浮动
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const sway = reduce ? 0 : Math.sin(clock.elapsedTime * speed * 6) * 0.25;
    panel.position.copy(camera.position).addScaledVector(fwd, 7.4).addScaledVector(up, 0.5 + sway).addScaledVector(right, 1.9);
    panel.quaternion.copy(camera.quaternion);
  }
  dust.rotation.y += dt * .005;
  // 弹簧回中 + 鼠标微引力
  const k = 1 - Math.pow(.02, dt);
  if (!drag) { rotY += (0 - rotY) * k * .3; rotX += (0 - rotX) * k * .3; }
  dist += (targetDist - dist) * k;
  camera.position.x += ((mouseX * .6 + Math.sin(rotY) * dist) - camera.position.x) * k;
  camera.position.y += ((1.2 + mouseY * -.4 + Math.sin(rotX) * dist * .6) - camera.position.y) * k;
  camera.position.z += ((Math.cos(rotY) * dist) - camera.position.z) * k;
  camera.lookAt(0.9, 0.1, 0); // 主星略偏左，右半边留给金句面板
  renderer.render(scene, camera);
  frames++;
  if (performance.now() - tFps > 1000) { window.__fps = frames; frames = 0; tFps = performance.now(); }
}
loop();
document.documentElement.classList.add("nd-ready");
