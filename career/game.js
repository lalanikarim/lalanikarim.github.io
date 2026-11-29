/* Resume Platformer — a playable 2D platformer built from data/resume.json */
"use strict";

// ---------- Constants ----------
const T = 32;                 // tile size (px)
const W = 248;                // level width in tiles
const H = 15;                 // level height in tiles
const VW = 960, VH = 540;     // canvas viewport
const CAMY = (VH - H * T) / 2; // vertical centering offset (level fits view height)

const GRAVITY = 0.55, MAX_FALL = 14, MOVE_ACC = 0.55, MAX_VX = 4.2, FRICTION = 0.8;
const JUMP_V = -11.6, COYOTE = 7, JBUF = 7;

// ---------- Canvas ----------
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

// ---------- State ----------
let state = "start"; // start | playing | panel | won
let data = null;
let camX = 0;
let playTime = 0;    // seconds, only advances while playing
let lastHudSecond = -1;

const player = { x: 2 * T, y: 13 * T - 26, w: 20, h: 26, vx: 0, vy: 0, onGround: false, face: 1, coyote: 0, jbuf: 0 };
let spawn = { x: 2 * T, y: 13 * T - 26 };

const keys = { left: false, right: false };
let jumpHeld = false;

// Entities (built from resume.json)
let signs = [];      // {x, baseY, title, sub, body, read}
let chips = [];      // {x, y, label, taken}
let checkpoints = []; // {x, active}
let portal = null;   // {x, yTop}

// FX
let particles = [];
let popups = [];     // {x, y, text, life}
const ambientDots = Array.from({ length: 42 }, () => ({
  x: Math.random() * VW, y: Math.random() * VH,
  s: 0.15 + Math.random() * 0.35, r: Math.random() < 0.3 ? 2 : 1,
}));

// ---------- Audio (tiny WebAudio blips) ----------
let actx = null, muted = false;
function initAudio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) actx = new AC();
  }
  if (actx && actx.state === "suspended") actx.resume();
}
function beep(f0, f1, dur, type = "square", vol = 0.05) {
  if (!actx || muted) return;
  const t = actx.currentTime;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(actx.destination);
  o.start(t); o.stop(t + dur);
}
const sfx = {
  jump: () => beep(170, 330, 0.12, "square", 0.04),
  land: () => beep(95, 60, 0.06, "triangle", 0.03),
  collect: () => { beep(660, 990, 0.09, "sine", 0.06); },
  checkpoint: () => beep(440, 660, 0.18, "triangle", 0.05),
  sign: () => beep(520, 780, 0.08, "sine", 0.04),
  win: () => { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, f, 0.16, "triangle", 0.06), i * 130)); },
};

// ---------- Level construction ----------
const terrain = Array.from({ length: H }, () => new Array(W).fill(false));
function addRect(x, y, w, h) {
  for (let r = y; r < y + h; r++)
    for (let c = x; c < x + w; c++)
      if (r >= 0 && r < H && c >= 0 && c < W) terrain[r][c] = true;
}
function solid(c, r) { return r >= 0 && r < H && c >= 0 && c < W && terrain[r][c]; }

const GROUND_SEGMENTS = [
  [0, 18], [19, 38],
  // experience: 11 job segments with 2-tile gaps
  [39, 46], [49, 56], [59, 66], [69, 76], [79, 86], [89, 96],
  [99, 106], [109, 116], [119, 126], [129, 136], [139, 145],
  // projects
  [146, 170],
  // skills field islands (pits between)
  [171, 183], [187, 199], [203, 215],
  // education hill + finale
  [216, 247],
];

const JOB_SEGS = [[39,46],[49,56],[59,66],[69,76],[79,86],[89,96],[99,106],[109,116],[119,126],[129,136],[139,145]];

function buildLevel(d) {
  // Ground
  for (const [a, b] of GROUND_SEGMENTS) addRect(a, 13, b - a + 1, 2);

  // Competencies platforms
  addRect(22, 10, 4, 1);
  addRect(28, 8, 4, 1);
  addRect(33, 10, 4, 1);

  // Experience: every job gets a side platform to grab its XP chip from
  JOB_SEGS.forEach(([a], i) => {
    if (i % 2 === 1) addRect(a + 2, 11, 4, 1);
    else addRect(a + 5, 11, 3, 1);
  });

  // Projects platforms
  addRect(152, 11, 4, 1);
  addRect(158, 9, 4, 1);
  addRect(164, 11, 4, 1);

  // Skills field floating platforms
  for (const base of [173, 189, 205]) {
    addRect(base, 10, 3, 1);
    addRect(base + 5, 10, 3, 1);
    addRect(base + 2, 7, 3, 1);
  }

  // Education staircase
  addRect(222, 11, 3, 1);
  addRect(227, 9, 3, 1);
  addRect(232, 7, 3, 1);

  // --- Signs (terminals) ---
  signs = [];
  const sign = (col, row, title, sub, body) =>
    signs.push({ x: (col + 0.5) * T, baseY: row * T, title, sub, body, read: false });

  sign(10, 13, "SUMMARY", null, d.summary);

  sign(20, 13, "CORE COMPETENCIES", null,
    d.competencies.map((c) => `• ${c.label}\n  ${c.detail}`).join("\n"));

  JOB_SEGS.forEach(([a], i) => {
    const j = d.experience[i];
    if (!j) return;
    const raised = i % 2 === 1;
    sign(a + 3, raised ? 11 : 13, `${j.role} @ ${j.company}`, `${j.period} · ${j.location}`,
      j.highlights.map((h) => `• ${h}`).join("\n"));
  });

  const P = [
    [149, 13], [153, 11], [159, 9], [165, 11],
  ];
  P.forEach(([col, row], i) => {
    const p = d.projects[i];
    if (!p) return;
    sign(col, row, p.name.toUpperCase(), null, p.detail);
  });

  sign(172, 13, "SKILLS FIELD", "collect every chip",
    Object.entries(d.skills).map(([cat, list]) => `${cat.toUpperCase()}: ${list.join(", ")}`).join("\n"));

  const E = [[223, 11], [233, 7]];
  E.forEach(([col, row], i) => {
    const e = d.education[i];
    if (!e) return;
    sign(col, row, "EDUCATION", `${e.period}`, `${e.degree}\n${e.school}`);
  });

  // --- Skill chips (green): all skills from the data, in category order ---
  const skillSpots = [];
  // start area
  skillSpots.push([5, 9], [8, 8], [12, 9]);
  // competencies zone
  skillSpots.push([24, 8], [30, 6], [35, 8], [21, 9], [27, 7], [32, 9]);
  // skills field islands (ground row 12 + platform chips + top reward)
  for (const base of [171, 187, 203]) {
    for (const c of [base + 1, base + 3, base + 5, base + 9, base + 11]) skillSpots.push([c, 12]);
    skillSpots.push([base + 2, 8], [base + 7, 8], [base + 3, 5]);
  }

  const allSkills = Object.values(d.skills).flat();
  chips = skillSpots.slice(0, allSkills.length).map(([c, r], i) => ({
    x: (c + 0.5) * T, y: (r + 0.5) * T, label: allSkills[i], taken: false, kind: "skill",
  }));

  // --- XP chips (cyan): one per job, project, and education entry ---
  const xpSpots = [];
  JOB_SEGS.forEach(([a], i) => {
    const j = d.experience[i];
    if (!j) return;
    xpSpots.push(i % 2 === 0 ? [a + 6, 9, j.company] : [a + 4, 9, j.company]);
  });
  const projectLabels = ["LangChain OSS", "NVidia Top 100", "Local AI Research", "AIMUG Co-host"];
  [[147, 9], [154, 9], [160, 7], [166, 9]].forEach(([c, r], i) => {
    if (d.projects[i]) xpSpots.push([c, r, projectLabels[i]]);
  });
  [[223, 9], [228, 7]].forEach(([c, r], i) => {
    const e = d.education[i];
    if (e) xpSpots.push([c, r, e.degree.split("—").pop().trim()]);
  });
  for (const [c, r, label] of xpSpots) {
    chips.push({ x: (c + 0.5) * T, y: (r + 0.5) * T, label, taken: false, kind: "xp" });
  }

  // --- Checkpoints ---
  checkpoints = [2, 39, 89, 146, 171, 216].map((c) => ({ x: (c + 0.5) * T, active: false }));
  spawn = { x: 2 * T, y: 13 * T - 26 };

  // --- Portal ---
  portal = { x: (244 + 0.5) * T, yTop: 10 * T };
}

// ---------- Input ----------
function setJump(v) {
  if (v && !jumpHeld) player.jbuf = JBUF;
  jumpHeld = v;
}

window.addEventListener("keydown", (e) => {
  const k = e.key;
  if (["ArrowLeft", "ArrowRight", "ArrowUp", " ", "w", "a", "d"].includes(k)) e.preventDefault();
  if (state === "start" && (k === "Enter" || k === " ")) { startGame(); return; }
  if (state === "won" && k === "Enter") { location.reload(); return; }

  switch (k) {
    case "ArrowLeft": case "a": case "A": keys.left = true; break;
    case "ArrowRight": case "d": case "D": keys.right = true; break;
    case " ": case "w": case "W": case "ArrowUp": setJump(true); break;
    case "e": case "E": interact(); break;
    case "r": case "R": if (state === "playing") respawn(); break;
    case "m": case "M": toggleMute(); break;
    case "Escape": closePanel(); break;
  }
});
window.addEventListener("keyup", (e) => {
  const k = e.key;
  switch (k) {
    case "ArrowLeft": case "a": case "A": keys.left = false; break;
    case "ArrowRight": case "d": case "D": keys.right = false; break;
    case " ": case "w": case "W": case "ArrowUp": setJump(false); break;
  }
});

// Touch controls
document.querySelectorAll("#touch-controls button").forEach((btn) => {
  const k = btn.dataset.k;
  const down = (e) => { e.preventDefault(); if (k === "jump") setJump(true); else keys[k] = true; };
  const up = (e) => { e.preventDefault(); if (k === "jump") setJump(false); else keys[k] = false; };
  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
});

// ---------- Game flow ----------
function startGame() {
  initAudio();
  state = "playing";
  document.getElementById("overlay-start").hidden = true;
}

function respawn() {
  player.x = spawn.x; player.y = spawn.y;
  player.vx = 0; player.vy = 0;
  burst(player.x + player.w / 2, player.y + player.h / 2, "#4cc9f0", 10);
}

function toggleMute() {
  muted = !muted;
  document.getElementById("mute-btn").textContent = muted ? "[M] SOUND OFF" : "[M] SOUND ON";
}
document.getElementById("mute-btn").addEventListener("click", toggleMute);
document.getElementById("replay-btn").addEventListener("click", () => location.reload());

function nearestSign() {
  if (state !== "playing") return null;
  const px = player.x + player.w / 2;
  const py = player.y + player.h;
  let best = null, bestD = Infinity;
  for (const s of signs) {
    const dx = Math.abs(px - s.x);
    const dy = Math.abs(py - s.baseY);
    if (dx < 42 && dy < 56 && dx < bestD) { best = s; bestD = dx; }
  }
  return best;
}

function interact() {
  if (state === "panel") { closePanel(); return; }
  const s = nearestSign();
  if (!s) return;
  openPanel(s);
}

function openPanel(s) {
  s.read = true;
  state = "panel";
  document.getElementById("panel-title").textContent = s.title;
  const subEl = document.getElementById("panel-sub");
  subEl.hidden = !s.sub;
  subEl.textContent = s.sub || "";
  document.getElementById("panel-body").textContent = s.body;
  document.getElementById("panel").hidden = false;
  sfx.sign();
}

function closePanel() {
  if (state !== "panel") return;
  state = "playing";
  document.getElementById("panel").hidden = true;
}
document.getElementById("panel-close").addEventListener("click", closePanel);

function winGame() {
  state = "won";
  sfx.win();
  const readSigns = signs.filter((s) => s.read).length;
  document.getElementById("win-time").textContent = fmtTime(playTime);
  document.getElementById("win-skills").textContent = `${countBy("skill", true)}/${countBy("skill")}`;
  document.getElementById("win-xp").textContent = `${countBy("xp", true)}/${countBy("xp")}`;
  document.getElementById("win-signs").textContent = `${readSigns}/${signs.length}`;
  const c = data.contact;
  document.getElementById("c-email").href = "mailto:" + c.email;
  document.getElementById("c-linkedin").href = c.linkedin;
  document.getElementById("c-github").href = c.github;
  document.getElementById("overlay-win").hidden = false;
}

// ---------- FX helpers ----------
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2.5;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 30 + Math.random() * 20, color });
  }
}

function fmtTime(s) {
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function countBy(kind, takenOnly) {
  return chips.filter((c) => c.kind === kind && (!takenOnly || c.taken)).length;
}

function refreshHud() {
  document.getElementById("hud-skills").textContent = `SKILLS ${countBy("skill", true)}/${countBy("skill")}`;
  document.getElementById("hud-xp").textContent = `XP ${countBy("xp", true)}/${countBy("xp")}`;
}

// ---------- Physics ----------
function collideX() {
  if (player.vx > 0) {
    const c = Math.floor((player.x + player.w) / T);
    for (let r = Math.floor(player.y / T); r <= Math.floor((player.y + player.h - 1) / T); r++)
      if (solid(c, r)) { player.x = c * T - player.w - 0.01; player.vx = 0; }
  } else if (player.vx < 0) {
    const c = Math.floor(player.x / T);
    for (let r = Math.floor(player.y / T); r <= Math.floor((player.y + player.h - 1) / T); r++)
      if (solid(c, r)) { player.x = (c + 1) * T + 0.01; player.vx = 0; }
  }
}

function collideY() {
  const wasFalling = player.vy > 0;
  if (player.vy > 0) {
    const r = Math.floor((player.y + player.h) / T);
    for (let c = Math.floor(player.x / T); c <= Math.floor((player.x + player.w - 1) / T); c++)
      if (solid(c, r)) {
        player.y = r * T - player.h - 0.01;
        player.vy = 0;
        if (!player.onGround && wasFalling) sfx.land();
        player.onGround = true;
        return;
      }
  } else if (player.vy < 0) {
    const r = Math.floor(player.y / T);
    for (let c = Math.floor(player.x / T); c <= Math.floor((player.x + player.w - 1) / T); c++)
      if (solid(c, r)) { player.y = (r + 1) * T + 0.01; player.vy = 0; }
  }
}

function step() {
  if (state !== "playing") return;
  playTime += 1 / 60;

  if (keys.left) { player.vx -= MOVE_ACC; player.face = -1; }
  if (keys.right) { player.vx += MOVE_ACC; player.face = 1; }
  if (!keys.left && !keys.right) player.vx *= FRICTION;
  player.vx = Math.max(-MAX_VX, Math.min(MAX_VX, player.vx));
  if (Math.abs(player.vx) < 0.05) player.vx = 0;

  if (player.onGround) player.coyote = COYOTE; else player.coyote--;
  if (!jumpHeld && player.jbuf > 0) player.jbuf--;
  if (player.jbuf > 0 && player.coyote > 0) {
    player.vy = JUMP_V;
    player.jbuf = 0; player.coyote = 0;
    sfx.jump();
  }
  player.vy = Math.min(player.vy + GRAVITY, MAX_FALL);

  const wasGround = player.onGround;
  player.onGround = false;

  player.x += player.vx;
  collideX();
  player.y += player.vy;
  collideY();
  if (player.onGround && !wasGround && player.vy === 0) { /* landed */ }

  // Fell off the world
  if (player.y > H * T + 80) respawn();

  // Checkpoints
  const px = player.x + player.w / 2;
  for (const cp of checkpoints) {
    if (!cp.active && Math.abs(px - cp.x) < 16 && player.y + player.h > 11 * T) {
      cp.active = true;
      spawn = { x: cp.x - player.w / 2, y: 13 * T - player.h };
      sfx.checkpoint();
      burst(cp.x, 12 * T, "#4cc9f0", 8);
    }
  }

  // Chips
  for (const chip of chips) {
    if (chip.taken) continue;
    const dx = px - chip.x, dy = (player.y + player.h / 2) - chip.y;
    if (Math.abs(dx) < 20 && Math.abs(dy) < 24) {
      chip.taken = true;
      sfx.collect();
      const col = chip.kind === "xp" ? cssVar("--accent-2") : cssVar("--accent");
      burst(chip.x, chip.y, col, 10);
      popups.push({ x: chip.x, y: chip.y - 8, text: chip.label, life: 60, color: col });
      refreshHud();
    }
  }

  // Portal
  if (portal && Math.abs(px - portal.x) < 20 && player.y + player.h > portal.yTop && player.y < portal.yTop + 3 * T) {
    winGame();
  }

  // Camera
  const target = px - VW / 2;
  camX += (target - camX) * 0.12;
  camX = Math.max(0, Math.min(W * T - VW, camX));

  // HUD
  const sec = Math.floor(playTime);
  if (sec !== lastHudSecond) {
    lastHudSecond = sec;
    document.getElementById("hud-time").textContent = fmtTime(playTime);
  }

  // Hint bar
  const hintEl = document.getElementById("hint");
  const s = nearestSign();
  hintEl.textContent = s ? "[E] READ TERMINAL" : "←→ MOVE · SPACE JUMP";
}

// ---------- Rendering ----------
function draw() {
  ctx.clearRect(0, 0, VW, VH);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#07090d";
  ctx.fillRect(0, 0, VW, VH);

  const accent = cssVar("--accent");
  const accent2 = cssVar("--accent-2");
  const gridCol = cssVar("--grid-line") || "rgba(61,220,151,0.05)";

  // Grid (parallax with camera)
  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -(camX % T); x < VW; x += T) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, VH); }
  for (let y = CAMY; y < VH; y += T) { ctx.moveTo(0, y + 0.5); ctx.lineTo(VW, y + 0.5); }
  ctx.stroke();

  // Ambient dots
  const tNow = performance.now() / 1000;
  ctx.fillStyle = cssVar("--fx-dot") || "rgba(61,220,151,0.18)";
  for (const d of ambientDots) {
    d.y -= d.s;
    if (d.y < -4) { d.y = VH + 4; d.x = Math.random() * VW; }
    const sx = ((d.x - camX * 0.35) % VW + VW) % VW;
    ctx.fillRect(sx, d.y, d.r, d.r);
  }

  // Tiles
  const c0 = Math.max(0, Math.floor(camX / T));
  const c1 = Math.min(W - 1, Math.ceil((camX + VW) / T) + 1);
  const tileCol = cssVar("--tile") || "#0d1319";
  for (let c = c0; c <= c1; c++) {
    for (let r = 0; r < H; r++) {
      if (!solid(c, r)) continue;
      const sx = Math.floor(c * T - camX), sy = r * T + CAMY;
      ctx.fillStyle = tileCol;
      ctx.fillRect(sx, sy, T, T);
      if (!solid(c, r - 1)) {
        // neon top edge
        const g = ctx.createLinearGradient(sx, 0, sx + T, 0);
        g.addColorStop(0, accent);
        g.addColorStop(1, accent2);
        ctx.fillStyle = g;
        ctx.fillRect(sx, sy, T, 2);
      }
    }
  }

  // Checkpoints
  for (const cp of checkpoints) {
    const sx = Math.floor(cp.x - camX), baseY = 13 * T + CAMY;
    ctx.strokeStyle = cp.active ? accent2 : "#3a4653";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx, baseY); ctx.lineTo(sx, baseY - 54); ctx.stroke();
    ctx.fillStyle = cp.active ? accent2 : "#3a4653";
    if (cp.active) { ctx.shadowColor = accent2; ctx.shadowBlur = 8; }
    ctx.beginPath();
    ctx.moveTo(sx, baseY - 54); ctx.lineTo(sx + 16, baseY - 47); ctx.lineTo(sx, baseY - 40); ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Signs (terminals)
  const near = nearestSign();
  for (const s of signs) {
    const sx = Math.floor(s.x - camX), baseY = s.baseY + CAMY;
    if (sx < -60 || sx > VW + 60) continue;
    // pole
    ctx.strokeStyle = "#3a4653";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx, baseY); ctx.lineTo(sx, baseY - 22); ctx.stroke();
    // screen
    const sw = 46, sh = 58, sy0 = baseY - 22 - sh;
    ctx.fillStyle = "#0a1014";
    ctx.strokeStyle = s === near ? accent : (s.read ? "rgba(76,201,240,0.55)" : "#2a3644");
    if (s === near) { ctx.shadowColor = accent; ctx.shadowBlur = 12; }
    ctx.lineWidth = 1.5;
    ctx.fillRect(sx - sw / 2, sy0, sw, sh);
    ctx.strokeRect(sx - sw / 2, sy0, sw, sh);
    ctx.shadowBlur = 0;
    // fake text lines
    ctx.fillStyle = s.read ? "rgba(76,201,240,0.5)" : "rgba(61,220,151,0.55)";
    for (let i = 0; i < 5; i++) {
      const lw = sw - 14 - ((s.x * 7 + i * 13) % 12);
      ctx.fillRect(sx - sw / 2 + 6, sy0 + 8 + i * 9, lw, 3);
    }
    // prompt bubble
    if (s === near && state === "playing") {
      const by = sy0 - 14 + Math.sin(tNow * 5) * 2;
      ctx.fillStyle = accent;
      ctx.font = '10px "Press Start 2P", monospace';
      ctx.textAlign = "center";
      ctx.fillText("E", sx, by);
    }
  }

  // Chips
  for (const chip of chips) {
    if (chip.taken) continue;
    const sx = Math.floor(chip.x - camX), sy = chip.y + CAMY;
    if (sx < -20 || sx > VW + 20) continue;
    const chipCol = chip.kind === "xp" ? accent2 : accent;
    const pulse = 4 + Math.sin(tNow * 4 + chip.x * 0.1) * 1.5;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = chipCol;
    ctx.shadowColor = chipCol;
    ctx.shadowBlur = 10;
    ctx.fillRect(-pulse, -pulse, pulse * 2, pulse * 2);
    ctx.restore();
  }

  // Portal
  if (portal) {
    const sx = Math.floor(portal.x - camX), sy = portal.yTop + CAMY;
    const glow = 10 + Math.sin(tNow * 3) * 5;
    ctx.strokeStyle = accent2;
    ctx.lineWidth = 3;
    ctx.shadowColor = accent2;
    ctx.shadowBlur = glow;
    ctx.strokeRect(sx - 16, sy, 32, 3 * T);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(76,201,240,0.12)";
    ctx.fillRect(sx - 16, sy, 32, 3 * T);
    ctx.fillStyle = accent2;
    ctx.font = '9px "Press Start 2P", monospace';
    ctx.textAlign = "center";
    ctx.fillText("EXIT", sx, sy - 8);
  }

  // Particles
  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life--;
    ctx.globalAlpha = Math.max(0, p.life / 50);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - camX, p.y + CAMY, 3, 3);
  }
  ctx.globalAlpha = 1;
  particles = particles.filter((p) => p.life > 0);

  // Popups (collected item labels)
  for (const p of popups) {
    p.y -= 0.5; p.life--;
    ctx.globalAlpha = Math.max(0, p.life / 60);
    ctx.fillStyle = p.color || accent;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.fillText(p.text, p.x - camX, p.y + CAMY);
  }
  ctx.globalAlpha = 1;
  popups = popups.filter((p) => p.life > 0);

  // Player
  if (state !== "won") {
    const px = Math.floor(player.x - camX), py = player.y + CAMY;
    ctx.fillStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 8;
    roundRect(px, py + 4, player.w, player.h - 4, 4);
    ctx.fill();
    ctx.shadowBlur = 0;
    // eyes (face direction)
    ctx.fillStyle = "#07120d";
    const ex = player.face === 1 ? px + 11 : px + 4;
    ctx.fillRect(ex, py + 9, 5, 6);
    // antenna
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px + player.w / 2, py + 4); ctx.lineTo(px + player.w / 2, py - 4); ctx.stroke();
    ctx.fillStyle = accent2;
    ctx.fillRect(px + player.w / 2 - 1.5, py - 7, 3, 3);
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Cache CSS vars (re-read on theme toggle)
let _vars = {};
function cssVar(name) {
  if (!_vars[name]) _vars[name] = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return _vars[name];
}
new MutationObserver(() => { _vars = {}; }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

// ---------- Main loop (fixed timestep) ----------
const STEP = 1000 / 60;
let acc = 0, lastT = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  acc += Math.min(now - lastT, 100);
  lastT = now;
  while (acc >= STEP) { step(); acc -= STEP; }
  draw();
}

// ---------- Boot ----------
document.addEventListener("DOMContentLoaded", async () => {
  try {
    const res = await fetch("data/resume.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    document.getElementById("overlay-start").innerHTML =
      `<h1>ERROR</h1><p class="tagline">// failed to load resume.json (${err.message})</p>`;
    return;
  }

  buildLevel(data);
  refreshHud();
  document.getElementById("goal-line").textContent =
    `Read ${signs.length} terminals · collect ${chips.length} chips · reach the EXIT portal`;
  document.fonts.ready.then(() => requestAnimationFrame(frame));

  // Debug/test hook (harmless in production)
  window.__game = { get state() { return state; }, player, chips, signs, respawn };
});
