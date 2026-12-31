(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlaySubtitle = document.getElementById("overlay-subtitle");
  const overlayInstructions = document.getElementById("overlay-instructions");
  const finalStats = document.getElementById("final-stats");
  const startBtn = document.getElementById("startBtn");
  const retryBtn = document.getElementById("retryBtn");

  const W = canvas.width;
  const H = canvas.height;

  // Game state
  let state = "menu"; // "menu" | "playing" | "gameover"
  let phase = "tutorial"; // "tutorial" | "active"
  let phaseBannerTimer = 0;
  let lastTime = 0;
  let score = 0;
  let captures = 0;
  let missed = 0;
  let maxMissed = 5;

  // Wind & Gust Lull state
  let windSpeed = 0.7; // 0..1
  let windPhase = 0;
  let isLull = false;

  // Water level state: rises every 10 seconds
  const TIDE_INTERVAL = 10;
  let tideTimer = TIDE_INTERVAL;
  let waterLevel = 36; // pixels from bottom
  const WATER_STEP = 52;
  const MAX_WATER = H - 120;

  // Input state
  const keysDown = new Set();
  const activeCranks = new Set();
  let pointerDownIndex = -1;

  // Kinetic Sculptures (3 towers at different lever heights)
  const sculptures = [];

  function createSculpture(index, x, leverY, apertureY) {
    const resetValue = {
      irisRadius: 52,
      targetRadius: 24 + index * 8,
      irisDir: -1,
      momentum: 0.5,
      light: 1.0,
      lightDrainRate: 0.085,
      silhouetteType: index % 3,
      state: "idle",
    };

    return {
      index,
      x,
      leverY,
      apertureY,
      position: { x, y: leverY },
      shape: { type: "circle", radius: 26 },
      state: resetValue.state, // "idle" | "selected" | "completed" | "stalled" | "submerged"
      resetValue,
      irisRadius: resetValue.irisRadius,
      targetRadius: resetValue.targetRadius,
      irisDir: resetValue.irisDir,
      momentum: resetValue.momentum,
      stallTimer: 0,
      light: resetValue.light,
      lightDrainRate: resetValue.lightDrainRate,
      turbineAngle: 0,
      cranking: false,
      submerged: false,
      completedTimer: 0,
      flashTimer: 0,
      flashColor: "#f0c975",
      silhouetteType: resetValue.silhouetteType,
    };
  }

  function resetSculpture(s) {
    const rv = s.resetValue;
    s.state = rv.state;
    s.irisRadius = rv.irisRadius;
    s.targetRadius = rv.targetRadius;
    s.irisDir = rv.irisDir;
    s.momentum = rv.momentum;
    s.light = rv.light;
    s.lightDrainRate = rv.lightDrainRate;
    s.silhouetteType = rv.silhouetteType;
    s.stallTimer = 0;
    s.turbineAngle = 0;
    s.cranking = false;
    s.submerged = false;
    s.completedTimer = 0;
    s.flashTimer = 0;
    s.flashColor = "#f0c975";
  }

  function resetGame() {
    phase = "tutorial";
    phaseBannerTimer = 0;
    score = 0;
    captures = 0;
    missed = 0;
    windPhase = 0;
    windSpeed = 0.75;
    isLull = false;
    tideTimer = TIDE_INTERVAL;
    waterLevel = 42;
    pointerDownIndex = -1;
    keysDown.clear();

    if (sculptures.length === 0) {
      // Lower, mid, and upper lever positions so rising water submerges them progressively
      sculptures.push(createSculpture(0, 200, H - 75, 175));
      sculptures.push(createSculpture(1, 480, H - 135, 160));
      sculptures.push(createSculpture(2, 760, H - 205, 175));
    } else {
      sculptures.forEach(resetSculpture);
    }
  }

  function spawnNewSilhouette(s) {
    s.targetRadius = 16 + Math.random() * 38;
    s.irisRadius = Math.random() > 0.5 ? 58 : 14;
    s.irisDir = s.irisRadius > s.targetRadius ? -1 : 1;
    s.light = 1.0;
    s.lightDrainRate = 0.075 + Math.min(0.06, captures * 0.003);
    s.silhouetteType = Math.floor(Math.random() * 3);
  }

  function attemptCapture(s) {
    if (s.submerged || s.stallTimer > 0) return;
    const diff = Math.abs(s.irisRadius - s.targetRadius);
    if (diff <= 5.5) {
      const bonus = Math.round(50 + s.light * 100);
      score += bonus;
      captures += 1;
      s.completedTimer = 0.55;
      s.state = "completed";
      s.flashTimer = 0.35;
      s.flashColor = "#6ee7b7";
      if (phase === "tutorial" && captures >= 2) {
        phase = "active";
        phaseBannerTimer = 2.8;
      }
      spawnNewSilhouette(s);
    }
  }

  function startGame() {
    resetGame();
    state = "playing";
    overlay.classList.add("hidden");
  }

  function endGame(reason) {
    state = "gameover";
    overlayTitle.textContent = "TIDE OVERWHELMED";
    overlaySubtitle.textContent = reason;
    overlayInstructions.classList.add("hidden");
    finalStats.classList.remove("hidden");
    finalStats.innerHTML = `
      <div>Silhouettes Captured: <strong>${captures}</strong></div>
      <div>Final Score: <strong>${score}</strong></div>
    `;
    startBtn.textContent = "Play Again";
    overlay.classList.remove("hidden");
  }

  // Unified input actions (keyboard & pointer map to the exact same functions)
  function beginCrank(index) {
    if (state !== "playing") return;
    if (index < 0 || index >= sculptures.length) return;
    activeCranks.add(index);
  }

  function endCrank(index) {
    if (!activeCranks.has(index)) return;
    activeCranks.delete(index);
    if (state === "playing" && sculptures[index]) {
      attemptCapture(sculptures[index]);
    }
  }

  function clearAllInputs() {
    activeCranks.clear();
    keysDown.clear();
    pointerDownIndex = -1;
  }

  // Input listeners
  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);

  window.addEventListener("keydown", (e) => {
    if (state !== "playing" || e.repeat) return;
    if (["1", "2", "3"].includes(e.key)) {
      const idx = Number(e.key) - 1;
      keysDown.add(e.key);
      beginCrank(idx);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (["1", "2", "3"].includes(e.key)) {
      const idx = Number(e.key) - 1;
      keysDown.delete(e.key);
      endCrank(idx);
    }
  });

  function getCanvasPos(evt) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((evt.clientX - rect.left) / rect.width) * W,
      y: ((evt.clientY - rect.top) / rect.height) * H,
    };
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (state !== "playing") return;
    const pos = getCanvasPos(e);
    for (let i = 0; i < sculptures.length; i++) {
      const s = sculptures[i];
      const dx = pos.x - s.position.x;
      const dy = pos.y - s.position.y;
      if (Math.hypot(dx, dy) <= s.shape.radius + 18) {
        pointerDownIndex = i;
        beginCrank(i);
        break;
      }
    }
  });

  window.addEventListener("pointerup", () => {
    if (pointerDownIndex !== -1) {
      const idx = pointerDownIndex;
      pointerDownIndex = -1;
      endCrank(idx);
    }
  });

  window.addEventListener("pointercancel", clearAllInputs);
  window.addEventListener("blur", clearAllInputs);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearAllInputs();
  });

  // Update simulation
  function update(dt) {
    if (state !== "playing") return;

    if (phaseBannerTimer > 0) {
      phaseBannerTimer = Math.max(0, phaseBannerTimer - dt);
    }

    if (phase === "tutorial") {
      // Keep later hazards inactive during tutorial room
      windSpeed = 0.75;
      isLull = false;
    } else {
      // Wind oscillation with periodic gust lulls
      windPhase += dt * 0.85;
      windSpeed = 0.52 + 0.42 * Math.sin(windPhase) + 0.12 * Math.cos(windPhase * 2.3);
      windSpeed = Math.max(0.05, Math.min(1.0, windSpeed));
      isLull = windSpeed < 0.28;

      // Water level rises every 10 seconds
      tideTimer -= dt;
      if (tideTimer <= 0) {
        tideTimer += TIDE_INTERVAL;
        waterLevel = Math.min(MAX_WATER, waterLevel + WATER_STEP);
      }
    }

    const waterSurfaceY = H - waterLevel;
    let activeLevers = 0;

    for (let i = 0; i < sculptures.length; i++) {
      const s = sculptures[i];
      s.submerged = s.leverY >= waterSurfaceY - 8;
      if (!s.submerged) activeLevers++;

      if (s.flashTimer > 0) {
        s.flashTimer = Math.max(0, s.flashTimer - dt);
      }
      if (s.completedTimer > 0) {
        s.completedTimer = Math.max(0, s.completedTimer - dt);
      }
      if (s.stallTimer > 0) {
        s.stallTimer = Math.max(0, s.stallTimer - dt);
      }

      // Spin wind turbine
      s.turbineAngle += dt * (1.2 + windSpeed * 6.5);

      // Check if player is cranking this lever (unified keyboard/pointer state)
      s.cranking = activeCranks.has(i) && !s.submerged;

      // Update interactive part state
      if (s.submerged) {
        s.state = "submerged";
      } else if (s.stallTimer > 0) {
        s.state = "stalled";
      } else if (s.completedTimer > 0) {
        s.state = "completed";
      } else if (s.cranking) {
        s.state = "selected";
      } else {
        s.state = "idle";
      }

      if (s.cranking) {
        if (isLull && s.stallTimer <= 0) {
          // Cranking during a gust lull stalls the mechanism!
          s.stallTimer = 1.4;
          s.momentum = Math.max(0, s.momentum - 0.35);
          s.flashTimer = 0.3;
          s.flashColor = "#f87171";
        } else if (s.stallTimer <= 0) {
          s.momentum = Math.min(1, s.momentum + dt * (0.4 + windSpeed * 0.7));
          const speed = 34 * (0.45 + s.momentum * 0.9);
          s.irisRadius += s.irisDir * speed * dt;
          if (s.irisRadius <= 12) {
            s.irisRadius = 12;
            s.irisDir = 1;
          } else if (s.irisRadius >= 62) {
            s.irisRadius = 62;
            s.irisDir = -1;
          }
        }
      } else {
        s.momentum = Math.max(0.15, s.momentum - dt * 0.25);
      }

      // Light fades on active sculptures (narrower iris trades exposure for edge clarity)
      if (!s.submerged) {
        const exposureFactor = 0.75 + 0.5 * ((62 - s.irisRadius) / 50);
        s.light -= s.lightDrainRate * exposureFactor * dt;
        if (s.light <= 0) {
          missed += 1;
          s.flashTimer = 0.35;
          s.flashColor = "#f87171";
          spawnNewSilhouette(s);
          if (missed >= maxMissed) {
            endGame("Too many silhouettes faded in the dark.");
            return;
          }
        }
      }
    }

    if (activeLevers === 0) {
      endGame("All control levers were submerged by the rising tide.");
    }
  }

  // Drawing helpers
  function drawSilhouette(x, y, type, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = `rgba(12, 18, 24, ${alpha})`;
    if (type === 0) {
      // Heron / bird silhouette
      ctx.beginPath();
      ctx.arc(0, -6, 7, 0, Math.PI * 2);
      ctx.moveTo(-4, -2);
      ctx.lineTo(10, 12);
      ctx.lineTo(-10, 12);
      ctx.closePath();
      ctx.fill();
    } else if (type === 1) {
      // Spire / lighthouse
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(9, 14);
      ctx.lineTo(-9, 14);
      ctx.closePath();
      ctx.fill();
    } else {
      // Vessel / boat
      ctx.beginPath();
      ctx.moveTo(-14, 4);
      ctx.lineTo(14, 4);
      ctx.lineTo(9, 14);
      ctx.lineTo(-9, 14);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-2, -12, 4, 16);
    }
    ctx.restore();
  }

  function drawSculpture(s) {
    // Vertical brass/iron mast
    ctx.strokeStyle = "#4b5b6b";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(s.x, H);
    ctx.lineTo(s.x, s.apertureY - 90);
    ctx.stroke();

    // Wind turbine at top
    ctx.save();
    ctx.translate(s.x, s.apertureY - 95);
    ctx.rotate(s.turbineAngle);
    ctx.strokeStyle = isLull ? "#64748b" : "#d4a44a";
    ctx.lineWidth = 3;
    for (let b = 0; b < 4; b++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -26);
      ctx.stroke();
    }
    ctx.restore();

    // Aperture housing
    ctx.beginPath();
    ctx.arc(s.x, s.apertureY, 68, 0, Math.PI * 2);
    ctx.fillStyle = "#18222d";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = s.flashTimer > 0 ? s.flashColor : "#6e7f91";
    ctx.stroke();

    // Fading light backdrop inside aperture
    const lightAlpha = Math.max(0.08, s.light);
    ctx.beginPath();
    ctx.arc(s.x, s.apertureY, 62, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(240, 201, 117, ${lightAlpha * 0.85})`;
    ctx.fill();

    // Silhouette inside lens
    drawSilhouette(s.x, s.apertureY, s.silhouetteType, 0.9);

    // Target focus ring (dashed)
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(s.x, s.apertureY, s.targetRadius, 0, Math.PI * 2);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();

    // Iris shutter blades (annulus from irisRadius to 62)
    ctx.beginPath();
    ctx.arc(s.x, s.apertureY, 62, 0, Math.PI * 2);
    ctx.arc(s.x, s.apertureY, s.irisRadius, 0, Math.PI * 2, true);
    ctx.fillStyle = "rgba(18, 25, 34, 0.92)";
    ctx.fill();

    // Sharpness indicator ring
    const isSharp = Math.abs(s.irisRadius - s.targetRadius) <= 5.5;
    ctx.beginPath();
    ctx.arc(s.x, s.apertureY, s.irisRadius, 0, Math.PI * 2);
    ctx.strokeStyle = isSharp ? "#34d399" : "#d4a44a";
    ctx.lineWidth = isSharp ? 3 : 1.5;
    ctx.stroke();

    // Light meter bar & edge clarity readout under aperture
    const barW = 96;
    const barH = 7;
    const barX = s.x - barW / 2;
    const barY = s.apertureY + 78;
    ctx.fillStyle = "#111820";
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = s.light > 0.35 ? "#f0c975" : "#f87171";
    ctx.fillRect(barX, barY, barW * Math.max(0, s.light), barH);

    const clarity = Math.max(0, Math.round((1 - Math.abs(s.irisRadius - s.targetRadius) / 50) * 100));
    ctx.fillStyle = isSharp ? "#34d399" : "#9cb0c2";
    ctx.font = "11px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`Clarity ${clarity}%  |  [${s.index + 1}] / Click`, s.x, barY + 18);

    // Control lever (distinct idle, selected, completed, stalled, submerged states)
    ctx.save();
    ctx.translate(s.position.x, s.position.y);

    if (s.state === "selected") {
      ctx.beginPath();
      ctx.arc(0, 0, s.shape.radius + 7, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(240, 201, 117, 0.55)";
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (s.state === "completed") {
      ctx.beginPath();
      ctx.arc(0, 0, s.shape.radius + 7, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(52, 211, 153, 0.65)";
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(0, 0, s.shape.radius, 0, Math.PI * 2);
    if (s.state === "submerged") {
      ctx.fillStyle = "#1e3a4c";
      ctx.strokeStyle = "#38bdf8";
    } else if (s.state === "stalled") {
      ctx.fillStyle = "#451a1a";
      ctx.strokeStyle = "#f87171";
    } else if (s.state === "completed") {
      ctx.fillStyle = "#163b2d";
      ctx.strokeStyle = "#34d399";
    } else if (s.state === "selected") {
      ctx.fillStyle = "#3b2f16";
      ctx.strokeStyle = "#f0c975";
    } else {
      ctx.fillStyle = "#222e3a";
      ctx.strokeStyle = "#8ca0b3";
    }
    ctx.lineWidth = 3;
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#e6dfd3";
    ctx.font = "bold 13px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const label =
      s.state === "submerged"
        ? "FLOODED"
        : s.state === "stalled"
        ? "STALLED"
        : s.state === "completed"
        ? "CAPTURED"
        : `[${s.index + 1}]`;
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  function drawWater() {
    const surfaceY = H - waterLevel;
    const grad = ctx.createLinearGradient(0, surfaceY, 0, H);
    grad.addColorStop(0, "rgba(28, 92, 128, 0.72)");
    grad.addColorStop(1, "rgba(10, 32, 48, 0.92)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, surfaceY, W, waterLevel);

    ctx.strokeStyle = "#67e8f9";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, surfaceY);
    ctx.lineTo(W, surfaceY);
    ctx.stroke();
  }

  function drawHUD() {
    ctx.fillStyle = "rgba(13, 19, 26, 0.78)";
    ctx.fillRect(0, 0, W, 46);

    ctx.font = "bold 15px Segoe UI, sans-serif";
    ctx.textBaseline = "middle";

    // Score & Captures
    ctx.fillStyle = "#f0c975";
    ctx.textAlign = "left";
    ctx.fillText(`SCORE: ${score}`, 20, 23);

    ctx.fillStyle = "#cbd6e0";
    ctx.fillText(`CAPTURES: ${captures}`, 160, 23);

    ctx.fillStyle = missed > 0 ? "#fca5a5" : "#cbd6e0";
    ctx.fillText(`FADED: ${missed}/${maxMissed}`, 310, 23);

    // Wind / Gust Lull indicator
    ctx.textAlign = "center";
    ctx.fillStyle = isLull ? "#f87171" : "#6ee7b7";
    const windText = isLull
      ? "WIND: GUST LULL (DO NOT CRANK!)"
      : `WIND: ${Math.round(windSpeed * 100)}%`;
    ctx.fillText(windText, W / 2 + 70, 23);

    // Tide countdown
    ctx.textAlign = "right";
    if (phase === "tutorial") {
      ctx.fillStyle = "#9cb0c2";
      ctx.fillText(`TUTORIAL (${captures}/2)`, W - 20, 23);
    } else {
      ctx.fillStyle = tideTimer <= 3 ? "#38bdf8" : "#9cb0c2";
      ctx.fillText(`TIDE RISES IN: ${tideTimer.toFixed(1)}s`, W - 20, 23);
    }
  }

  function drawBackground() {
    // Low-contrast slate observatory backdrop so bright brass/amber objects stand out
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#0b1118");
    sky.addColorStop(1, "#141e28");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Subtle distant skylight beams
    ctx.fillStyle = "rgba(148, 175, 200, 0.035)";
    for (const bx of [200, 480, 760]) {
      ctx.beginPath();
      ctx.moveTo(bx - 55, 0);
      ctx.lineTo(bx + 55, 0);
      ctx.lineTo(bx + 125, H);
      ctx.lineTo(bx - 125, H);
      ctx.closePath();
      ctx.fill();
    }

    // Muted architectural arches & horizontal trusses
    ctx.strokeStyle = "rgba(78, 97, 115, 0.22)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 95);
    ctx.lineTo(W, 95);
    ctx.moveTo(0, 285);
    ctx.lineTo(W, 285);
    ctx.stroke();

    for (const ax of [340, 620]) {
      ctx.beginPath();
      ctx.arc(ax, 285, 110, Math.PI, 0);
      ctx.stroke();
    }
  }

  function drawFirstHint() {
    if (state !== "playing" || captures > 0 || sculptures.length === 0) return;
    const s = sculptures[0];
    const boxW = 240;
    const boxH = 38;
    const bx = s.x - boxW / 2;
    const by = s.leverY - 68;

    ctx.save();
    ctx.fillStyle = "rgba(17, 25, 34, 0.94)";
    ctx.strokeStyle = "#f0c975";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f0c975";
    ctx.font = "bold 12px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("HOLD [1] OR CLICK LEVER", s.x, by + 13);
    ctx.fillStyle = "#cbd6e0";
    ctx.font = "11px Segoe UI, sans-serif";
    ctx.fillText("Release when ring turns green", s.x, by + 27);
    ctx.restore();
  }

  function drawPhaseBanner() {
    if (phaseBannerTimer <= 0) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, phaseBannerTimer);
    ctx.fillStyle = "rgba(15, 23, 32, 0.9)";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 220, 64, 440, 36, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#38bdf8";
    ctx.font = "bold 14px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TUTORIAL COMPLETE — TIDE & GUST LULLS ACTIVE", W / 2, 82);
    ctx.restore();
  }

  function render() {
    drawBackground();
    sculptures.forEach(drawSculpture);
    drawWater();
    drawFirstHint();
    drawPhaseBanner();
    drawHUD();
  }

  // Single requestAnimationFrame loop
  function loop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
    lastTime = timestamp;

    update(dt);
    render();

    requestAnimationFrame(loop);
  }

  resetGame();
  requestAnimationFrame(loop);
})();
