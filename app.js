'use strict';

// ── Colour palette (16 distinct colours) ────────────────────────────────
const COLORS = [
  '#e53935', '#e67e22', '#f1c40f', '#27ae60',
  '#1abc9c', '#2980b9', '#8e44ad', '#e91e63',
  '#ff7043', '#43a047', '#039be5', '#fb8c00',
  '#00897b', '#5e35b1', '#6d4c41', '#546e7a',
];

const TWO_PI = Math.PI * 2;

// ── DOM references ───────────────────────────────────────────────────────
const canvas       = document.getElementById('wheelCanvas');
const ctx          = canvas.getContext('2d');
const nameInput    = document.getElementById('nameInput');
const updateBtn    = document.getElementById('updateBtn');
const spinBtn      = document.getElementById('spinBtn');
const nameList     = document.getElementById('nameList');
const entryCount   = document.getElementById('entryCount');
const winnerModal  = document.getElementById('winnerModal');
const winnerText   = document.getElementById('winnerText');
const closeModal   = document.getElementById('closeModal');
const rigHint      = document.getElementById('rigHint');

// ── Application state ────────────────────────────────────────────────────
let entries     = [];   // array of name strings
let wheelAngle  = 0;    // current rotation of the wheel (radians, cumulative)
let spinning    = false;
let rafId       = null;

// Animation parameters (mutated by applyRig to redirect mid-spin)
const anim = { startAngle: 0, startTime: 0, totalRotation: 0, duration: 0 };

// Rigging: digit buffer so users can type multi-digit numbers (e.g. "12")
let rigBuffer  = '';
let rigTimer   = null;

// ── Easing: quartic ease-out  (f(0)=0, f(1)=1, f'(0)=4, f'(1)=0) ────────
function easeOut(t)      { const u = 1 - t; return 1 - u * u * u * u; }
function easeOutDeriv(t) { const u = 1 - t; return 4 * u * u * u; }

// ── Canvas sizing ────────────────────────────────────────────────────────
function resizeCanvas() {
  const section = document.querySelector('.wheel-section');
  if (!section) return;
  const size = Math.min(
    section.clientWidth  - 80,
    section.clientHeight - 130,
    520
  );
  canvas.width  = Math.max(size, 200);
  canvas.height = Math.max(size, 200);
  drawWheel();
}

function geom() {
  const cx = canvas.width  / 2;
  const cy = canvas.height / 2;
  const r  = canvas.width  * 0.45;
  return { cx, cy, r };
}

// ── Draw ─────────────────────────────────────────────────────────────────
function drawWheel() {
  const { cx, cy, r } = geom();
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const n = entries.length;

  if (n === 0) {
    // Empty placeholder
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TWO_PI);
    ctx.fillStyle   = '#eeeeee';
    ctx.fill();
    ctx.strokeStyle = '#cccccc';
    ctx.lineWidth   = 3;
    ctx.stroke();
    ctx.fillStyle    = '#aaaaaa';
    ctx.font         = `${Math.max(14, r * 0.12)}px sans-serif`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Add names to start', cx, cy);
    return;
  }

  const segAngle = TWO_PI / n;

  ctx.save();
  ctx.translate(cx, cy);

  for (let i = 0; i < n; i++) {
    const startA = wheelAngle + i * segAngle;
    const endA   = startA + segAngle;
    const midA   = startA + segAngle / 2;

    // Segment fill
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, startA, endA);
    ctx.closePath();
    ctx.fillStyle   = COLORS[i % COLORS.length];
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth   = 2;
    ctx.stroke();

    // Label (number + name)
    const arcLen   = r * segAngle;
    const fontSize = Math.max(9, Math.min(16, arcLen * 0.32));
    ctx.save();
    ctx.rotate(midA);
    ctx.textAlign    = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle    = '#ffffff';
    ctx.font         = `bold ${fontSize}px sans-serif`;
    ctx.shadowColor  = 'rgba(0,0,0,.4)';
    ctx.shadowBlur   = 2;
    ctx.fillText(`${i + 1}. ${entries[i]}`, r * 0.9, 0, r * 0.75);
    ctx.restore();
  }

  // Outer ring
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TWO_PI);
  ctx.strokeStyle = '#333333';
  ctx.lineWidth   = 3;
  ctx.stroke();

  // Centre pin
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.065, 0, TWO_PI);
  ctx.fillStyle   = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#333333';
  ctx.lineWidth   = 2;
  ctx.stroke();

  ctx.restore();
}

// ── Winner detection ─────────────────────────────────────────────────────
// Pointer sits at canvas angle 0 (3 o'clock / right side).
// In the wheel's local frame that maps to angle = -wheelAngle (mod 2π).
// Segment i occupies local angles [i·segAngle, (i+1)·segAngle).
function getWinnerIndex() {
  const n = entries.length;
  if (n === 0) return -1;
  const segAngle   = TWO_PI / n;
  const localAngle = ((-wheelAngle % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.floor(localAngle / segAngle) % n;
}

// ── Spin ─────────────────────────────────────────────────────────────────
function spin() {
  if (spinning || entries.length < 2) return;
  spinning = true;
  spinBtn.disabled = true;
  spinBtn.textContent = 'SPINNING…';
  rigHint.hidden = false;
  rigHint.textContent =
    `Press 1–${entries.length} while spinning to secretly pick the winner…`;

  anim.startAngle    = wheelAngle;
  anim.totalRotation = (5 + Math.random() * 4) * TWO_PI + Math.random() * TWO_PI;
  anim.duration      = 4500 + Math.random() * 2000; // 4.5 – 6.5 s
  anim.startTime     = performance.now();

  function tick(now) {
    const elapsed = now - anim.startTime;
    const t       = Math.min(elapsed / anim.duration, 1);
    wheelAngle    = anim.startAngle + anim.totalRotation * easeOut(t);
    drawWheel();
    if (t < 1) {
      rafId = requestAnimationFrame(tick);
    } else {
      wheelAngle = anim.startAngle + anim.totalRotation; // snap to exact end
      drawWheel();
      onSpinEnd();
    }
  }

  rafId = requestAnimationFrame(tick);
}

function onSpinEnd() {
  spinning = false;
  spinBtn.disabled    = false;
  spinBtn.textContent = 'SPIN';
  rigHint.hidden      = true;
  clearRigBuffer();
  showWinner();
}

// ── Rigging ──────────────────────────────────────────────────────────────
// Compute the nearest target angle (ahead of currentAngle by ≥ 1.5 full
// rotations) that places segment desiredIdx under the pointer.
function computeRiggedTarget(desiredIdx, currentAngle) {
  const n        = entries.length;
  const segAngle = TWO_PI / n;
  // The centre of segment desiredIdx sits at pointer when:
  //   -targetAngle ≡ (desiredIdx + 0.5) · segAngle  (mod 2π)
  //   ⟹ targetAngle ≡ -(desiredIdx + 0.5) · segAngle (mod 2π)
  const base = -(desiredIdx + 0.5) * segAngle;
  const k    = Math.ceil((currentAngle + 1.5 * TWO_PI - base) / TWO_PI);
  return base + k * TWO_PI;
}

// Redirect the in-flight animation to land on desiredIdx naturally.
// We keep the angular velocity continuous at the moment of rigging by
// deriving the new duration from the initial-velocity property of easeOut:
//   v_initial_new = newTotalRotation · 4 / newDuration  (easeOut deriv at t=0 is 4)
// Setting v_initial_new = v_current gives:
//   newDuration = 4 · remainingDistance / v_current
function applyRig(desiredIdx) {
  if (!spinning) return;
  if (desiredIdx < 0 || desiredIdx >= entries.length) return;

  const now     = performance.now();
  const elapsed = now - anim.startTime;
  const t       = Math.min(elapsed / anim.duration, 1);
  if (t >= 0.92) return; // wheel nearly stopped – too late to rig naturally

  const currentAngle = anim.startAngle + anim.totalRotation * easeOut(t);
  // Current angular velocity (rad/ms)
  const velocity = anim.totalRotation * easeOutDeriv(t) / anim.duration;
  if (velocity < 1e-4) return;

  const target    = computeRiggedTarget(desiredIdx, currentAngle);
  const remaining = target - currentAngle;
  if (remaining <= 0) return;

  // New duration ensures the velocity at t=0 of the NEW easeOut matches
  // the current velocity, giving a perfectly smooth visual transition.
  const newDuration = Math.max(4 * remaining / velocity, 900);

  anim.startAngle    = currentAngle;
  anim.startTime     = now;
  anim.totalRotation = remaining;
  anim.duration      = newDuration;
}

function handleNumberKey(digit) {
  if (!spinning) return;
  clearTimeout(rigTimer);
  rigBuffer += digit;
  // Commit after 500 ms of no further digits (supports two-digit entries)
  rigTimer = setTimeout(() => {
    const num = parseInt(rigBuffer, 10);
    rigBuffer = '';
    if (num >= 1 && num <= entries.length) {
      applyRig(num - 1);
    }
  }, 500);
}

function clearRigBuffer() {
  clearTimeout(rigTimer);
  rigBuffer = '';
}

document.addEventListener('keydown', (e) => {
  if (!spinning) return;
  if (e.key >= '0' && e.key <= '9') {
    e.preventDefault();
    handleNumberKey(e.key);
  }
});

// ── Winner announcement ──────────────────────────────────────────────────
function showWinner() {
  const idx = getWinnerIndex();
  if (idx < 0 || idx >= entries.length) return;
  winnerText.textContent = `${idx + 1}. ${entries[idx]}`;
  winnerModal.classList.remove('hidden');
  spawnConfetti();
}

closeModal.addEventListener('click', () => {
  winnerModal.classList.add('hidden');
  document.querySelectorAll('.confetti-piece').forEach((el) => el.remove());
});

// ── Confetti ─────────────────────────────────────────────────────────────
function spawnConfetti() {
  const palette = [
    '#ff4081', '#ffd740', '#40c4ff', '#69f0ae',
    '#ff6e40', '#ea80fc', '#ff5252', '#ffeb3b',
  ];
  for (let i = 0; i < 110; i++) {
    const piece        = document.createElement('div');
    piece.className    = 'confetti-piece';
    const size         = 6 + Math.random() * 8;
    piece.style.cssText = `
      left:               ${Math.random() * 100}vw;
      background:         ${palette[i % palette.length]};
      width:              ${size}px;
      height:             ${size}px;
      border-radius:      ${Math.random() > 0.45 ? '50%' : '3px'};
      animation-name:     fall;
      animation-duration: ${1.4 + Math.random() * 2.2}s;
      animation-delay:    ${i * 22}ms;
      animation-fill-mode: forwards;
      animation-timing-function: linear;
    `;
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 5000);
  }
}

// ── Name-list management ─────────────────────────────────────────────────
function updateEntries() {
  entries = nameInput.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  // Rebuild numbered list in sidebar
  nameList.innerHTML = '';
  entries.forEach((name, i) => {
    const li    = document.createElement('li');
    const badge = document.createElement('span');
    badge.className   = 'num-badge';
    badge.textContent = i + 1;
    badge.style.background = COLORS[i % COLORS.length];
    li.appendChild(badge);
    li.appendChild(document.createTextNode(name));
    nameList.appendChild(li);
  });

  entryCount.textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
  spinBtn.disabled = entries.length < 2;
  drawWheel();
}

updateBtn.addEventListener('click', updateEntries);
spinBtn.addEventListener('click', spin);

// Ctrl+Enter in the textarea also updates the wheel
nameInput.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'Enter') updateEntries();
});

// ── Init ─────────────────────────────────────────────────────────────────
window.addEventListener('resize', resizeCanvas);

window.addEventListener('load', () => {
  nameInput.value =
    'Alice\nBob\nCharlie\nDiana\nEdward\nFiona\nGeorge\nHannah';
  resizeCanvas();   // also calls drawWheel
  updateEntries();
});
