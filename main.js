/**
 * ============================================================================
 * QUANTUM CANVAS - UNIFIED PHYSICS LABORATORY ENGINE
 * ============================================================================
 * High-performance vanilla JavaScript physics simulation engine featuring:
 * - O(N) Spatial Hash Grid Broadphase Collision Detection
 * - 2D Elastic Momentum Conservation
 * - Newtonian Gravity Field & Resting Floor Dynamics
 * - Cursor Vector Fields (Repulsion, Gravitational Vortex, Slingshot, Growth)
 * - HiDPI Retina Resolution Support & Configurable Visual Shaders
 */

// --- Canvas & Context Setup ---
const canvas = document.getElementById('simulation-canvas');
const ctx = canvas.getContext('2d');

let dpr = window.devicePixelRatio || 1;
let width = window.innerWidth;
let height = window.innerHeight;

// --- Color Palettes ---
const THEMES = {
  neon: {
    bg: '#090b10',
    colors: ['#00f0ff', '#ff007f', '#7928ca', '#00ff88', '#ffe600', '#ffffff']
  },
  solar: {
    bg: '#140c0b',
    colors: ['#F2AC57', '#F2785C', '#D90D0D', '#D93636', '#FFD166', '#FFFFFF']
  },
  mint: {
    bg: '#081414',
    colors: ['#048C7F', '#4ECDC4', '#2E86AB', '#A5ECD7', '#F2E2C4']
  },
  cosmic: {
    bg: '#0a0817',
    colors: ['#8a2be2', '#4169e1', '#00ffff', '#da70d6', '#e0b0ff', '#ffffff']
  },
  minimal: {
    bg: '#12151c',
    colors: ['#f8fafc', '#cbd5e1', '#94a3b8', '#64748b', '#475569']
  },
  daylight: {
    bg: '#f1f5f9',
    colors: ['#2563eb', '#f59e0b', '#dc2626', '#059669', '#7c3aed', '#0284c7']
  }
};

// --- Simulation State ---
const state = {
  mode: 'collisions',         // 'collisions', 'gravity', 'bubbles', 'chaos'
  mouseTool: 'repel',         // 'repel', 'attract', 'grow', 'slingshot'
  particleCount: 1000,
  collisionsEnabled: true,
  gravityEnabled: false,
  gravityStrength: 0.35,
  restitution: 0.85,
  friction: 0.99,
  trails: 0,
  theme: 'neon',
  isPaused: false,
  stepRequested: false
};

// --- Mouse / Cursor State ---
const mouse = {
  x: null,
  y: null,
  isDown: false,
  radius: 180
};

// Drag & Slingshot State
const slingshot = {
  isDragging: false,
  startX: 0,
  startY: 0,
  currentX: 0,
  currentY: 0
};

// Shockwave Impulses
const shockwaves = [];

function triggerShockwave(x, y) {
  shockwaves.push({
    x,
    y,
    radius: 5,
    maxRadius: 260,
    force: 18,
    life: 1.0
  });
}

// --- Vector & Collision Mathematics ---
function rotateVector(v, angle) {
  return {
    x: v.x * Math.cos(angle) - v.y * Math.sin(angle),
    y: v.x * Math.sin(angle) + v.y * Math.cos(angle)
  };
}

function resolveElasticCollision(p1, p2, restitution = 1.0) {
  const xDist = p2.x - p1.x;
  const yDist = p2.y - p1.y;
  const xVelocityDiff = p1.vx - p2.vx;
  const yVelocityDiff = p1.vy - p2.vy;

  // Prevent sticky overlapping: only resolve when heading towards each other
  if (xVelocityDiff * xDist + yVelocityDiff * yDist >= 0) {
    const angle = -Math.atan2(yDist, xDist);

    const m1 = p1.mass;
    const m2 = p2.mass;

    // Rotate velocities into collision coordinates
    const u1 = rotateVector({ x: p1.vx, y: p1.vy }, angle);
    const u2 = rotateVector({ x: p2.vx, y: p2.vy }, angle);

    // 1D elastic collision with coefficient of restitution
    const v1 = {
      x: ((m1 - m2 * restitution) * u1.x + (1 + restitution) * m2 * u2.x) / (m1 + m2),
      y: u1.y
    };
    const v2 = {
      x: ((m2 - m1 * restitution) * u2.x + (1 + restitution) * m1 * u1.x) / (m1 + m2),
      y: u2.y
    };

    // Rotate velocities back to world space
    const vFinal1 = rotateVector(v1, -angle);
    const vFinal2 = rotateVector(v2, -angle);

    p1.vx = vFinal1.x;
    p1.vy = vFinal1.y;
    p2.vx = vFinal2.x;
    p2.vy = vFinal2.y;

    // Position separation to prevent interpenetration
    const dist = Math.hypot(xDist, yDist);
    const overlap = (p1.radius + p2.radius) - dist;
    if (overlap > 0 && dist > 0) {
      const nx = xDist / dist;
      const ny = yDist / dist;
      const totalMass = m1 + m2;
      p1.x -= nx * overlap * (m2 / totalMass);
      p1.y -= ny * overlap * (m2 / totalMass);
      p2.x += nx * overlap * (m1 / totalMass);
      p2.y += ny * overlap * (m1 / totalMass);
    }
  }
}

// --- Particle Entity Class ---
class Particle {
  constructor(id, x, y, radius, color) {
    this.id = id;
    this.x = x;
    this.y = y;
    this.baseRadius = radius;
    this.radius = radius;
    this.color = color;
    this.mass = Math.max(0.5, (radius * radius) / 25);
    this.opacity = 0.85;

    const speed = 1.0 + Math.random() * 2.0;
    const angle = Math.random() * Math.PI * 2;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.isSettled = false;
  }

  draw() {
    ctx.beginPath();
    ctx.arc(this.x, this.y, Math.max(0.5, this.radius), 0, Math.PI * 2, false);

    ctx.fillStyle = this.color;
    ctx.fill();

    // Subtle edge highlight for clean rendering
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.stroke();
    ctx.closePath();
  }

  update() {
    // 1. Apply Gravity
    if (state.gravityEnabled) {
      this.vy += state.gravityStrength;
      this.isSettled = false;
    }

    // 2. Air Friction / Drag
    this.vx *= state.friction;
    this.vy *= state.friction;

    // 3. Mouse Field Interactions
    if (mouse.x !== null && mouse.y !== null) {
      const dx = this.x - mouse.x;
      const dy = this.y - mouse.y;
      const dist = Math.hypot(dx, dy);

      if (dist < mouse.radius && dist > 1) {
        const factor = (1 - dist / mouse.radius);

        if (state.mouseTool === 'repel') {
          const force = factor * 4.5;
          this.vx += (dx / dist) * force;
          this.vy += (dy / dist) * force;
        } else if (state.mouseTool === 'attract') {
          const force = factor * 3.5;
          // Inward gravity + tangential swirl
          this.vx -= (dx / dist) * force - (dy / dist) * (force * 0.4);
          this.vy -= (dy / dist) * force + (dx / dist) * (force * 0.4);
        } else if (state.mouseTool === 'grow') {
          const maxGrowth = this.baseRadius * 5.5;
          if (this.radius < maxGrowth) {
            this.radius += (maxGrowth - this.radius) * 0.12 + 0.5;
          }
        }
      }
    }

    // Decay radius back to base if not growing
    if (state.mouseTool !== 'grow' || mouse.x === null) {
      if (this.radius > this.baseRadius) {
        this.radius -= (this.radius - this.baseRadius) * 0.08 + 0.1;
        if (this.radius < this.baseRadius) this.radius = this.baseRadius;
      }
    }

    // 4. Shockwave Interactions
    for (let i = 0; i < shockwaves.length; i++) {
      const sw = shockwaves[i];
      const sdx = this.x - sw.x;
      const sdy = this.y - sw.y;
      const sdist = Math.hypot(sdx, sdy);
      if (Math.abs(sdist - sw.radius) < 30 && sdist > 0) {
        const pForce = sw.force * sw.life;
        this.vx += (sdx / sdist) * pForce;
        this.vy += (sdy / sdist) * pForce;
      }
    }

    // 5. Boundary Collisions (Walls & Floor)
    // Horizontal walls
    if (this.x + this.radius >= width) {
      this.vx = -Math.abs(this.vx) * state.restitution;
      this.x = width - this.radius;
    } else if (this.x - this.radius <= 0) {
      this.vx = Math.abs(this.vx) * state.restitution;
      this.x = this.radius;
    }

    // Vertical boundaries (Floor & Ceiling)
    if (this.y + this.radius >= height) {
      if (state.gravityEnabled && Math.abs(this.vy) < state.gravityStrength * 1.5) {
        // Resting threshold: eliminate floor vibration
        this.vy = 0;
        this.y = height - this.radius;
        this.vx *= 0.95;
        if (Math.abs(this.vx) < 0.05) this.vx = 0;
        this.isSettled = (this.vx === 0);
      } else {
        this.vy = -Math.abs(this.vy) * state.restitution;
        this.y = height - this.radius;
      }
    } else if (this.y - this.radius <= 0) {
      this.vy = Math.abs(this.vy) * state.restitution;
      this.y = this.radius;
    }

    // Update position
    this.x += this.vx;
    this.y += this.vy;
  }
}

// --- High-Performance Spatial Hash Grid ---
class SpatialHashGrid {
  constructor(w, h, cellSize) {
    this.cellSize = cellSize;
    this.cols = Math.ceil(w / cellSize) + 1;
    this.rows = Math.ceil(h / cellSize) + 1;
    this.totalCells = this.cols * this.rows;
    this.buckets = new Array(this.totalCells);

    for (let i = 0; i < this.totalCells; i++) {
      this.buckets[i] = [];
    }

    // Forward neighbor offsets: Right, Bottom-Left, Bottom, Bottom-Right
    this.forwardNeighbors = [
      [1, 0],
      [-1, 1],
      [0, 1],
      [1, 1]
    ];
  }

  clear() {
    for (let i = 0; i < this.totalCells; i++) {
      this.buckets[i].length = 0;
    }
  }

  insert(particle) {
    const cx = Math.floor(particle.x / this.cellSize);
    const cy = Math.floor(particle.y / this.cellSize);

    if (cx >= 0 && cx < this.cols && cy >= 0 && cy < this.rows) {
      const idx = cx + cy * this.cols;
      this.buckets[idx].push(particle);
    }
  }

  resolveCollisions(restitution) {
    let checkCount = 0;

    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const idx = cx + cy * this.cols;
        const bucket = this.buckets[idx];
        const len = bucket.length;

        if (len === 0) continue;

        // 1. Intra-cell pairs
        for (let i = 0; i < len; i++) {
          const p1 = bucket[i];
          for (let j = i + 1; j < len; j++) {
            const p2 = bucket[j];
            checkCount++;
            const minDist = p1.radius + p2.radius;
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            if (dx * dx + dy * dy < minDist * minDist) {
              resolveElasticCollision(p1, p2, restitution);
            }
          }
        }

        // 2. Inter-cell pairs with forward neighbors
        for (let k = 0; k < 4; k++) {
          const ncx = cx + this.forwardNeighbors[k][0];
          const ncy = cy + this.forwardNeighbors[k][1];

          if (ncx >= 0 && ncx < this.cols && ncy >= 0 && ncy < this.rows) {
            const nIdx = ncx + ncy * this.cols;
            const nBucket = this.buckets[nIdx];
            const nLen = nBucket.length;

            for (let i = 0; i < len; i++) {
              const p1 = bucket[i];
              for (let j = 0; j < nLen; j++) {
                const p2 = nBucket[j];
                checkCount++;
                const minDist = p1.radius + p2.radius;
                const dx = p2.x - p1.x;
                const dy = p2.y - p1.y;
                if (dx * dx + dy * dy < minDist * minDist) {
                  resolveElasticCollision(p1, p2, restitution);
                }
              }
            }
          }
        }
      }
    }

    return checkCount;
  }
}

// --- Engine Controller ---
let particles = [];
let spatialGrid = null;
let currentBaseRadius = 6;

function createParticles(count) {
  particles = [];
  const palette = THEMES[state.theme].colors;

  // Scale base radius inversely with density for balanced aesthetics
  if (count <= 250) {
    currentBaseRadius = 12;
  } else if (count <= 600) {
    currentBaseRadius = 8.5;
  } else if (count <= 1500) {
    currentBaseRadius = 6;
  } else {
    currentBaseRadius = 4.5;
  }

  // Initialize spatial grid
  const cellSize = Math.max(22, Math.ceil(currentBaseRadius * 3.5));
  spatialGrid = new SpatialHashGrid(width, height, cellSize);

  // Non-overlapping jittered grid distribution
  const margin = currentBaseRadius * 3;
  const usableWidth = width - margin * 2;
  const usableHeight = height - margin * 2;
  const area = usableWidth * usableHeight;
  const step = Math.sqrt(area / count);

  let spawned = 0;
  for (let y = margin + step / 2; y < height - margin && spawned < count; y += step) {
    for (let x = margin + step / 2; x < width - margin && spawned < count; x += step) {
      const jx = (Math.random() - 0.5) * (step - currentBaseRadius * 2);
      const jy = (Math.random() - 0.5) * (step - currentBaseRadius * 2);
      const px = Math.max(margin, Math.min(width - margin, x + jx));
      const py = Math.max(margin, Math.min(height - margin, y + jy));
      const color = palette[Math.floor(Math.random() * palette.length)];

      particles.push(new Particle(spawned, px, py, currentBaseRadius, color));
      spawned++;
    }
  }

  // Update telemetry badge
  const countEl = document.getElementById('stat-count');
  if (countEl) countEl.textContent = particles.length.toLocaleString();
}

// --- Presets & Paradigm Switcher ---
function applyPreset(mode) {
  state.mode = mode;

  // Update mode buttons in UI
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  const toggleCollisions = document.getElementById('toggle-collisions');
  const toggleGravity = document.getElementById('toggle-gravity');
  const inputFriction = document.getElementById('input-friction');
  const inputRestitution = document.getElementById('input-restitution');
  const inputParticles = document.getElementById('input-particles');

  switch (mode) {
    case 'collisions':
      state.collisionsEnabled = true;
      state.gravityEnabled = false;
      state.mouseTool = 'repel';
      state.friction = 1.0;
      state.restitution = 1.0;
      state.particleCount = 1000;
      break;

    case 'gravity':
      state.collisionsEnabled = false;
      state.gravityEnabled = true;
      state.gravityStrength = 0.35;
      state.mouseTool = 'slingshot';
      state.friction = 0.995;
      state.restitution = 0.82;
      state.particleCount = 500;
      break;

    case 'bubbles':
      state.collisionsEnabled = false;
      state.gravityEnabled = false;
      state.mouseTool = 'grow';
      state.friction = 0.99;
      state.restitution = 0.9;
      state.particleCount = 400;
      break;

    case 'chaos':
      state.collisionsEnabled = true;
      state.gravityEnabled = true;
      state.gravityStrength = 0.25;
      state.mouseTool = 'attract';
      state.friction = 0.992;
      state.restitution = 0.88;
      state.particleCount = 800;
      break;
  }

  // Sync inputs
  if (toggleCollisions) toggleCollisions.checked = state.collisionsEnabled;
  if (toggleGravity) toggleGravity.checked = state.gravityEnabled;
  if (inputFriction) inputFriction.value = state.friction;
  if (inputRestitution) inputRestitution.value = state.restitution;
  if (inputParticles) inputParticles.value = state.particleCount;

  // Sync labels
  syncUIValues();

  // Sync tool buttons
  document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tool === state.mouseTool);
  });

  createParticles(state.particleCount);
}

function syncUIValues() {
  const lblParticles = document.getElementById('label-particles');
  const lblGravity = document.getElementById('label-gravity');
  const lblRestitution = document.getElementById('label-restitution');
  const lblFriction = document.getElementById('label-friction');
  const lblTrails = document.getElementById('label-trails');

  if (lblParticles) lblParticles.textContent = state.particleCount;
  if (lblGravity) lblGravity.textContent = `${state.gravityStrength.toFixed(2)}G`;
  if (lblRestitution) lblRestitution.textContent = state.restitution.toFixed(2);
  if (lblFriction) lblFriction.textContent = state.friction.toFixed(3);
  if (lblTrails) lblTrails.textContent = state.trails === 0 ? 'Off' : `${Math.round(state.trails * 100)}%`;
}

// --- Window & Display Resize ---
function resize() {
  dpr = window.devicePixelRatio || 1;
  width = window.innerWidth;
  height = window.innerHeight;

  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  createParticles(state.particleCount);
}

// --- UI & Event Bindings ---
function bindUI() {
  // Mode selection
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.mode));
  });

  // Mouse tool selection
  document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.mouseTool = btn.dataset.tool;
    });
  });

  // Theme selection
  document.querySelectorAll('.theme-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.theme-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      state.theme = chip.dataset.theme;
      // Re-color particles
      const palette = THEMES[state.theme].colors;
      particles.forEach(p => {
        p.color = palette[Math.floor(Math.random() * palette.length)];
      });
    });
  });

  // Fluid Day/Night Mode Switch Listener
  const themeToggle = document.getElementById('theme-toggle');
  if (themeToggle) {
    themeToggle.addEventListener('change', (e) => {
      const isNight = e.detail.checked;
      document.documentElement.setAttribute('data-theme', isNight ? 'dark' : 'light');
      
      if (!isNight) {
        state.savedDarkTheme = state.theme !== 'daylight' ? state.theme : (state.savedDarkTheme || 'neon');
        state.theme = 'daylight';
      } else {
        state.theme = state.savedDarkTheme || 'neon';
      }

      // Re-color particles to match the new atmosphere
      const palette = THEMES[state.theme].colors;
      particles.forEach(p => {
        p.color = palette[Math.floor(Math.random() * palette.length)];
      });
    });
  }

  // Sliders
  const inputParticles = document.getElementById('input-particles');
  inputParticles.addEventListener('input', (e) => {
    state.particleCount = parseInt(e.target.value, 10);
    syncUIValues();
  });
  inputParticles.addEventListener('change', () => {
    createParticles(state.particleCount);
  });

  const toggleCollisions = document.getElementById('toggle-collisions');
  toggleCollisions.addEventListener('change', (e) => {
    state.collisionsEnabled = e.target.checked;
  });

  const toggleGravity = document.getElementById('toggle-gravity');
  toggleGravity.addEventListener('change', (e) => {
    state.gravityEnabled = e.target.checked;
  });

  const inputGravity = document.getElementById('input-gravity');
  inputGravity.addEventListener('input', (e) => {
    state.gravityStrength = parseFloat(e.target.value);
    syncUIValues();
  });

  const inputRestitution = document.getElementById('input-restitution');
  inputRestitution.addEventListener('input', (e) => {
    state.restitution = parseFloat(e.target.value);
    syncUIValues();
  });

  const inputFriction = document.getElementById('input-friction');
  inputFriction.addEventListener('input', (e) => {
    state.friction = parseFloat(e.target.value);
    syncUIValues();
  });

  const inputTrails = document.getElementById('input-trails');
  inputTrails.addEventListener('input', (e) => {
    state.trails = parseFloat(e.target.value);
    syncUIValues();
  });

  // Action Buttons
  const btnPause = document.getElementById('btn-pause');
  const iconPause = document.getElementById('icon-pause');
  const iconPlay = document.getElementById('icon-play');

  function togglePause() {
    state.isPaused = !state.isPaused;
    iconPause.style.display = state.isPaused ? 'none' : 'block';
    iconPlay.style.display = state.isPaused ? 'block' : 'none';
  }

  btnPause.addEventListener('click', togglePause);

  document.getElementById('btn-step').addEventListener('click', () => {
    state.stepRequested = true;
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    createParticles(state.particleCount);
  });

  // Toggle Control Panel
  const controlPanel = document.getElementById('control-panel');
  const btnTogglePanel = document.getElementById('btn-toggle-panel');

  function togglePanel() {
    controlPanel.classList.toggle('hidden');
  }

  btnTogglePanel.addEventListener('click', togglePanel);

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;

    if (e.code === 'Space') {
      e.preventDefault();
      togglePause();
    } else if (e.code === 'KeyR') {
      createParticles(state.particleCount);
    } else if (e.code === 'KeyH') {
      togglePanel();
    }
  });

  // Mouse & Canvas Events
  canvas.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;

    if (slingshot.isDragging) {
      slingshot.currentX = e.clientX;
      slingshot.currentY = e.clientY;
    }
  });

  canvas.addEventListener('mouseleave', () => {
    mouse.x = null;
    mouse.y = null;
    slingshot.isDragging = false;
  });

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return; // Left-click only

    if (state.mouseTool === 'slingshot') {
      slingshot.isDragging = true;
      slingshot.startX = e.clientX;
      slingshot.startY = e.clientY;
      slingshot.currentX = e.clientX;
      slingshot.currentY = e.clientY;
    } else {
      triggerShockwave(e.clientX, e.clientY);
    }
  });

  canvas.addEventListener('mouseup', (e) => {
    if (slingshot.isDragging) {
      slingshot.isDragging = false;
      const dx = slingshot.startX - e.clientX;
      const dy = slingshot.startY - e.clientY;
      const dist = Math.hypot(dx, dy);

      if (dist > 15) {
        // Launch dynamic mega-particle
        const palette = THEMES[state.theme].colors;
        const color = palette[Math.floor(Math.random() * palette.length)];
        const launchParticle = new Particle(
          particles.length,
          slingshot.startX,
          slingshot.startY,
          currentBaseRadius * 2.2,
          color
        );
        launchParticle.vx = dx * 0.18;
        launchParticle.vy = dy * 0.18;
        particles.push(launchParticle);

        const countEl = document.getElementById('stat-count');
        if (countEl) countEl.textContent = particles.length.toLocaleString();
      } else {
        triggerShockwave(e.clientX, e.clientY);
      }
    }
  });

  window.addEventListener('resize', resize);
}

// --- Render Visual Accessories (Shockwaves, Slingshot Guides, Cursor Halo) ---
function renderAccessories() {
  // 1. Slingshot trajectory line
  if (slingshot.isDragging) {
    ctx.save();
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 6]);

    ctx.beginPath();
    ctx.moveTo(slingshot.startX, slingshot.startY);
    ctx.lineTo(slingshot.currentX, slingshot.currentY);
    ctx.stroke();

    // Anchor launch preview circle
    ctx.beginPath();
    ctx.arc(slingshot.startX, slingshot.startY, currentBaseRadius * 2.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 240, 255, 0.4)';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.setLineDash([]);
    ctx.stroke();

    ctx.restore();
  }

  // 2. Shockwave expanding rings
  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const sw = shockwaves[i];
    sw.radius += 12;
    sw.life = 1 - (sw.radius / sw.maxRadius);

    if (sw.life <= 0) {
      shockwaves.splice(i, 1);
      continue;
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(0, 240, 255, ${sw.life * 0.6})`;
    ctx.lineWidth = 3 * sw.life;
    ctx.stroke();
    ctx.restore();
  }

  // 3. Mouse influence aura
  if (mouse.x !== null && mouse.y !== null) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(mouse.x, mouse.y, mouse.radius, 0, Math.PI * 2);

    if (state.mouseTool === 'repel') {
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.15)';
    } else if (state.mouseTool === 'attract') {
      ctx.strokeStyle = 'rgba(255, 0, 127, 0.15)';
    } else if (state.mouseTool === 'grow') {
      ctx.strokeStyle = 'rgba(78, 205, 196, 0.15)';
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    }

    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 8]);
    ctx.stroke();
    ctx.restore();
  }
}

// --- Telemetry & FPS Performance Loop ---
let lastTime = performance.now();
let frameCount = 0;
let lastChecks = 0;
let renderTime = 16.6;

const statFps = document.getElementById('stat-fps');
const statTime = document.getElementById('stat-time');
const statChecks = document.getElementById('stat-checks');

function updateTelemetry(checks, frameDuration) {
  frameCount++;
  lastChecks = checks;
  renderTime = frameDuration;

  const now = performance.now();
  if (now - lastTime >= 400) {
    const fps = Math.round((frameCount * 1000) / (now - lastTime));
    frameCount = 0;
    lastTime = now;

    if (statFps) {
      statFps.textContent = fps;
      statFps.style.color = fps >= 50 ? '#00f0ff' : (fps >= 30 ? '#f59e0b' : '#ff007f');
    }
    if (statTime) {
      statTime.textContent = `${renderTime.toFixed(1)}ms`;
    }
    if (statChecks) {
      statChecks.textContent = lastChecks.toLocaleString();
    }
  }
}

// --- Master Simulation Loop ---
function animate(currentTime) {
  requestAnimationFrame(animate);

  const frameStart = performance.now();
  const isExecuting = !state.isPaused || state.stepRequested;
  state.stepRequested = false;

  // Background clear with configurable motion trail persistence
  const themeBg = THEMES[state.theme].bg;
  if (state.trails > 0) {
    ctx.fillStyle = themeBg;
    ctx.save();
    ctx.globalAlpha = 1 - state.trails;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  } else {
    ctx.fillStyle = themeBg;
    ctx.fillRect(0, 0, width, height);
  }

  let collisionChecks = 0;

  if (isExecuting) {
    // 1. Clear spatial grid
    spatialGrid.clear();

    // 2. Update particle positions and re-insert into spatial hash buckets
    for (let i = 0; i < particles.length; i++) {
      particles[i].update();
      if (state.collisionsEnabled) {
        spatialGrid.insert(particles[i]);
      }
    }

    // 3. Resolve broadphase + narrowphase collisions in O(N)
    if (state.collisionsEnabled) {
      collisionChecks = spatialGrid.resolveCollisions(state.restitution);
    }
  }

  // 4. Render all particles
  for (let i = 0; i < particles.length; i++) {
    particles[i].draw();
  }

  // 5. Render accessories (auras, slingshot guides, shockwaves)
  renderAccessories();

  const frameDuration = performance.now() - frameStart;
  updateTelemetry(collisionChecks, frameDuration);
}

// --- Bootstrapping ---
bindUI();
resize();
applyPreset('collisions');
animate(performance.now());
