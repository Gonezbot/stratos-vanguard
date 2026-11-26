// The aviation HUD: a 2D canvas laid over the 3D view. Heading compass tape
// across the top, altitude and speed tapes on the flanks, an artificial
// horizon with a pitch ladder in the middle, throttle, fuel, G, score and a
// mini-radar. Everything is drawn in high contrast so it reads when shrunk.
const CYAN = '#37f5ff';
const AMBER = '#ffd24a';
const WHITE = '#eef6ff';
const RED = '#ff5a4a';
const GREEN = '#7dffb0';
const DIM = 'rgba(180,220,235,0.55)';

function text(ctx, str, x, y, size, color, align = 'left', weight = '600') {
  ctx.font = `${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function outlinedText(ctx, str, x, y, size, color, align = 'left', weight = '700') {
  ctx.font = `${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(2,10,18,0.85)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function compassLabel(deg) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const d = ((Math.round(deg) % 360) + 360) % 360;
  if (d % 45 === 0) return names[Math.round(d / 45) % 8];
  return String(d).padStart(3, '0');
}

/** Create the HUD on `canvas`; call draw(view) every frame. */
export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let width = 1280;
  let height = 480;

  function resize(w, h) {
    width = w;
    height = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function headingTape(view) {
    const cx = width / 2;
    const y = 26;
    ctx.strokeStyle = 'rgba(55,245,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 170, y + 14);
    ctx.lineTo(cx + 170, y + 14);
    ctx.stroke();
    const span = 60;
    for (let d = -span; d <= span; d += 5) {
      const deg = view.heading + d;
      const x = cx + (d / span) * 170;
      const major = ((Math.round(deg) % 30) + 360) % 30 === 0;
      ctx.strokeStyle = major ? CYAN : DIM;
      ctx.beginPath();
      ctx.moveTo(x, y + 6);
      ctx.lineTo(x, y + (major ? -6 : 0));
      ctx.stroke();
      if (major) text(ctx, compassLabel(deg), x, y - 12, 11, WHITE, 'center');
    }
    ctx.fillStyle = CYAN;
    ctx.beginPath();
    ctx.moveTo(cx - 7, y + 16);
    ctx.lineTo(cx + 7, y + 16);
    ctx.lineTo(cx, y + 26);
    ctx.closePath();
    ctx.fill();
    outlinedText(ctx, `${String(Math.round(view.heading)).padStart(3, '0')}°`, cx, y + 42, 15, WHITE, 'center');
  }

  /**
   * A vertical tape (airspeed or altitude). `flip` puts the tick labels on the
   * right of the tape, for the left-hand tape, so they never run off the
   * screen edge; the right-hand tape keeps them on the left.
   */
  function verticalTape(x, value, unit, min, max, step, majorStep, format, flip = false) {
    const top = 78;
    const bottom = height - 108;
    const mid = (top + bottom) / 2;
    const range = max - min;
    const pxPerUnit = (bottom - top) / range;
    ctx.strokeStyle = 'rgba(55,245,255,0.3)';
    ctx.strokeRect(x - 34, top, 68, bottom - top);
    for (let v = Math.floor(min / step) * step; v <= max; v += step) {
      const y = mid - (v - value) * pxPerUnit;
      if (y < top - 4 || y > bottom + 4) continue;
      const major = Math.round(v) % majorStep === 0;
      ctx.strokeStyle = major ? CYAN : DIM;
      ctx.beginPath();
      if (flip) {
        ctx.moveTo(x + (major ? 30 : 18), y);
        ctx.lineTo(x + 10, y);
      } else {
        ctx.moveTo(x + (major ? -30 : -18), y);
        ctx.lineTo(x - 10, y);
      }
      ctx.stroke();
      if (major) {
        if (flip) text(ctx, format(v), x + 38, y, 11, WHITE, 'left');
        else text(ctx, format(v), x - 38, y, 11, WHITE, 'right');
      }
    }
    ctx.fillStyle = 'rgba(4,20,30,0.85)';
    ctx.fillRect(x - 40, mid - 13, 80, 26);
    ctx.strokeStyle = CYAN;
    ctx.strokeRect(x - 40, mid - 13, 80, 26);
    text(ctx, format(value), x, mid, 14, CYAN, 'center', '700');
    text(ctx, unit, x, mid + 26, 10, DIM, 'center');
  }

  function horizon(view) {
    const cx = width / 2;
    const cy = height / 2 + 6;
    const r = 72;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-view.roll);
    const pitchPx = view.pitch * 130;
    ctx.fillStyle = 'rgba(29,74,114,0.55)';
    ctx.fillRect(-r - 20, -r - 20 - pitchPx, (r + 20) * 2, r + 20 + pitchPx);
    ctx.fillStyle = 'rgba(107,74,34,0.55)';
    ctx.fillRect(-r - 20, -pitchPx, (r + 20) * 2, r + 20 + pitchPx);
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r - 20, -pitchPx);
    ctx.lineTo(r + 20, -pitchPx);
    ctx.stroke();
    ctx.lineWidth = 1.4;
    for (const deg of [-30, -20, -10, 10, 20, 30]) {
      const y = -pitchPx - (deg / 10) * 26;
      const w = deg % 20 === 0 ? 46 : 28;
      ctx.beginPath();
      ctx.moveTo(-w, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      text(ctx, `${Math.abs(deg)}`, -w - 6, y, 10, WHITE, 'right');
      text(ctx, `${Math.abs(deg)}`, w + 6, y, 10, WHITE, 'left');
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(55,245,255,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy);
    ctx.lineTo(cx - 12, cy);
    ctx.lineTo(cx, cy - 4);
    ctx.lineTo(cx + 12, cy);
    ctx.lineTo(cx + 34, cy);
    ctx.lineTo(cx + 12, cy + 3);
    ctx.lineTo(cx - 12, cy + 3);
    ctx.closePath();
    ctx.fill();
  }

  function radar(view) {
    const cx = width - 104;
    const cy = height - 100;
    const r = 56;
    ctx.fillStyle = 'rgba(3,18,12,0.72)';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125,255,176,0.5)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.stroke();
    const scale = r / 900;
    ctx.fillStyle = '#37f5ff';
    for (const ring of view.radarRings) {
      const dx = (ring.x - view.x) * scale;
      const dz = (ring.z - view.z) * scale;
      const h = (view.heading * Math.PI) / 180;
      const rx = cx + dx * Math.cos(h) - dz * Math.sin(h);
      const ry = cy - (dx * Math.sin(h) + dz * Math.cos(h));
      ctx.beginPath();
      ctx.arc(rx, ry, ring.active ? 5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = ring.active ? '#37f5ff' : ring.done ? AMBER : '#2a9e57';
      ctx.fill();
      ctx.fillStyle = '#37f5ff';
    }
    ctx.fillStyle = '#ffb02a';
    ctx.fillRect(cx - 8, cy - 1.5, 16, 3);
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9);
    ctx.lineTo(cx - 5, cy + 6);
    ctx.lineTo(cx + 5, cy + 6);
    ctx.closePath();
    ctx.fill();
    text(ctx, 'RDR', cx, cy + r + 16, 10, DIM, 'center');
  }

  function bars(view) {
    const x = 22;
    let y = height - 96;
    const labelW = 52;
    const barW = 150;
    function bar(label, frac, color, valueText) {
      text(ctx, label, x, y, 11, DIM);
      ctx.fillStyle = 'rgba(10,24,36,0.8)';
      ctx.fillRect(x + labelW, y - 7, barW, 12);
      ctx.fillStyle = color;
      ctx.fillRect(x + labelW, y - 7, barW * Math.max(0, Math.min(1, frac)), 12);
      ctx.strokeStyle = 'rgba(55,245,255,0.4)';
      ctx.strokeRect(x + labelW, y - 7, barW, 12);
      text(ctx, valueText, x + labelW + barW + 8, y, 12, WHITE);
      y += 24;
    }
    bar('THR', view.throttle, view.boost ? '#ff9a2a' : CYAN, `${Math.round(view.throttle * 100)}%${view.boost ? ' BST' : ''}`);
    bar('BOOST', view.boostEnergy / 100, '#ff9a2a', view.boostEnergy >= 99 ? 'FULL' : `${Math.round(view.boostEnergy)}`);
    bar('FUEL', view.fuel / 100, view.fuel < 20 ? RED : GREEN, `${Math.round(view.fuel)}`);
    text(ctx, `G ${view.g.toFixed(1)}`, x, y, 13, view.g > 3.5 ? AMBER : WHITE);
    text(ctx, view.gear ? 'GEAR DOWN' : 'GEAR UP', x + 74, y, 11, view.gear ? GREEN : DIM);
    text(ctx, view.flaps ? 'FLAPS ON' : 'FLAPS OFF', x + 158, y, 11, view.flaps ? GREEN : DIM);
  }

  /** Guide arrow at the screen edge toward the next ring or the runway. */
  function guideArrow(view) {
    if (view.targetX === undefined || view.screen !== 'play') return;
    const cx = width / 2;
    const cy = height / 2;
    const tx = view.targetX;
    const ty = view.targetY;
    const dist = view.targetDist;
    if (view.targetVisible) {
      // On screen: a small diamond on the target itself.
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, ty - 9);
      ctx.lineTo(tx + 9, ty);
      ctx.lineTo(tx, ty + 9);
      ctx.lineTo(tx - 9, ty);
      ctx.closePath();
      ctx.stroke();
      return;
    }
    const angle = Math.atan2(ty - cy, tx - cx);
    const edgeX = cx + Math.cos(angle) * (width / 2 - 90);
    // Keep the arrow clear of the HUD buttons along the bottom edge.
    const edgeY = Math.max(60, Math.min(height - 110, cy + Math.sin(angle) * (height / 2 - 60)));
    ctx.save();
    ctx.translate(edgeX, edgeY);
    ctx.rotate(angle);
    ctx.fillStyle = CYAN;
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-10, -11);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-10, 11);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    outlinedText(ctx, `${dist} m`, edgeX, edgeY + 24, 13, CYAN, 'center', '700');
  }

  function missionPanel(view) {
    text(ctx, view.missionName, 22, 30, 15, CYAN, 'left', '700');
    text(ctx, view.missionBrief, 22, 50, 11, DIM);
    text(ctx, `RINGS ${view.ringsDone}/${view.ringsTotal}${view.ringsMissed ? `  MISS ${view.ringsMissed}` : ''}`, 22, 70, 13, WHITE, 'left', '700');
    if (view.timeLeft > 0) {
      const t = Math.max(0, view.timeLeft);
      const mm = Math.floor(t / 60);
      const ss = Math.floor(t % 60).toString().padStart(2, '0');
      outlinedText(ctx, `${mm}:${ss}`, 22, 116, 18, t < 15 ? RED : AMBER, 'left', '700');
    }
  }

  function scorePanel(view) {
    text(ctx, `SCORE ${view.score}`, width - 22, 30, 15, WHITE, 'right', '700');
    if (view.combo > 1) text(ctx, `COMBO x${view.combo}`, width - 22, 50, 13, AMBER, 'right', '700');
    text(ctx, view.camera === 'cockpit' ? 'COCKPIT [C]' : 'CHASE [C]', width - 22, 70, 11, DIM, 'right');
  }

  function message(view) {
    if (!view.message || view.messageAge > 3.2) return;
    const alpha = view.messageAge < 2.4 ? 1 : 1 - (view.messageAge - 2.4) / 0.8;
    ctx.globalAlpha = alpha;
    outlinedText(ctx, view.message, width / 2, height - 158, 22, view.messageColor || WHITE, 'center', '800');
    ctx.globalAlpha = 1;
  }

  function titleScreen(view) {
    ctx.fillStyle = 'rgba(3,10,20,0.55)';
    ctx.fillRect(0, 0, width, height);
    outlinedText(ctx, 'STRATOS VANGUARD', width / 2, 92, 44, CYAN, 'center', '800');
    outlinedText(ctx, 'A R C H I P E L A G O   R U N', width / 2, 132, 17, AMBER, 'center', '700');
    text(ctx, 'Fly the rings. Mind the fuel. Land on the lit runway.', width / 2, 164, 14, WHITE, 'center');
    view.missions.forEach((mission, i) => {
      const y = 208 + i * 34;
      const selected = i === view.selectedMission;
      if (selected) {
        ctx.fillStyle = 'rgba(55,245,255,0.14)';
        ctx.fillRect(width / 2 - 320, y - 15, 640, 28);
        ctx.strokeStyle = CYAN;
        ctx.strokeRect(width / 2 - 320, y - 15, 640, 28);
      }
      text(ctx, `[${i + 1}] ${mission.name}`, width / 2 - 300, y, 14, selected ? CYAN : WHITE, 'left', '700');
      text(ctx, mission.brief, width / 2 + 60, y, 12, DIM, 'left');
    });
    outlinedText(ctx, 'ENTER / CLICK TO FLY', width / 2, 330, 20, WHITE, 'center', '800');
    text(ctx, 'W/S pitch (stick: W nose down) · A/D roll · Q/E yaw · Shift/Z throttle · Space boost', width / 2, 366, 12, DIM, 'center');
    text(ctx, 'C camera · F flaps · G gear · T time of day · I invert · R reset · P pause · H help · M mute', width / 2, 386, 12, DIM, 'center');
    text(ctx, 'Mouse steer: hold left button and drag (pull down to climb)', width / 2, 404, 12, DIM, 'center');
    if (view.best > 0) text(ctx, `BEST SCORE ${view.best}`, width / 2, 432, 13, AMBER, 'center', '700');
  }

  /** Results after a mission: a compact panel, at most a third of the frame. */
  function endScreen(view) {
    const crashed = view.screen === 'over';
    const panelW = Math.min(400, width / 3);
    const panelX = width - panelW - 24;
    const panelY = 96;
    const panelH = crashed ? 190 : 250;
    ctx.fillStyle = 'rgba(3,10,20,0.78)';
    ctx.fillRect(panelX, panelY, panelW, panelH);
    ctx.strokeStyle = crashed ? RED : CYAN;
    ctx.lineWidth = 2;
    ctx.strokeRect(panelX, panelY, panelW, panelH);
    outlinedText(ctx, crashed ? 'AIRCRAFT LOST' : 'MISSION COMPLETE', width / 2, 56, 30, crashed ? RED : GREEN, 'center', '800');
    if (view.crashReason) text(ctx, view.crashReason, width / 2, 88, 15, WHITE, 'center');
    let y = panelY + 34;
    function row(label, value, color = WHITE) {
      text(ctx, label, panelX + 18, y, 13, DIM, 'left', '700');
      text(ctx, value, panelX + panelW - 18, y, 13, color, 'right', '700');
      y += 28;
    }
    const mm = Math.floor(view.missionTime / 60);
    const ss = Math.floor(view.missionTime % 60).toString().padStart(2, '0');
    row('TIME', `${mm}:${ss}`);
    row('RINGS', `${view.ringsDone}/${view.ringsTotal}`);
    row('MAX COMBO', `x${view.maxCombo}`);
    if (!crashed && view.landingGrade) row('LANDING GRADE', view.landingGrade, view.landingGrade === 'S' ? AMBER : GREEN);
    row('SCORE', `${view.score}`, CYAN);
    row('BEST', `${view.best}`, AMBER);
    outlinedText(ctx, 'R — FLY AGAIN', width / 2, panelY + panelH + 34, 18, CYAN, 'center', '800');
  }

  function helpOverlay() {
    ctx.fillStyle = 'rgba(3,10,20,0.82)';
    ctx.fillRect(width / 2 - 260, 48, 520, 384);
    ctx.strokeStyle = CYAN;
    ctx.strokeRect(width / 2 - 260, 48, 520, 384);
    text(ctx, 'CONTROLS', width / 2, 72, 16, CYAN, 'center', '700');
    const lines = [
      ['W / S or Up / Down', 'pitch (stick: W nose down, S nose up)'],
      ['A / D or Left / Right', 'roll (bank to turn)'],
      ['Q / E', 'yaw trim'],
      ['Shift / Z', 'throttle up / down (or mouse wheel)'],
      ['Space', 'afterburner boost'],
      ['C', 'chase / cockpit camera'],
      ['F', 'flaps'],
      ['G', 'landing gear'],
      ['T', 'time of day'],
      ['I', 'invert pitch'],
      ['Mouse (hold left)', 'steer with the yoke'],
      ['R', 'reset mission'],
      ['P / Esc', 'pause'],
      ['M', 'mute'],
      ['H', 'hide this legend'],
    ];
    lines.forEach(([keys, what], i) => {
      const y = 100 + i * 22;
      text(ctx, keys, width / 2 - 240, y, 12, WHITE, 'left', '700');
      text(ctx, what, width / 2 - 40, y, 12, DIM, 'left');
    });
  }

  return {
    resize,
    /** Draw one frame. `view` carries every number the HUD shows. */
    draw(view) {
      ctx.clearRect(0, 0, width, height);
      if (view.screen === 'title') {
        titleScreen(view);
        return;
      }
      // The mission is over: only the results panel, not the flight HUD.
      if (view.screen === 'over' || view.screen === 'landed') {
        endScreen(view);
        message(view);
        if (view.showHelp) helpOverlay();
        return;
      }
      headingTape(view);
      // Airspeed in knots on the left (labels to the right), altitude in feet
      // on the right (labels to the left).
      verticalTape(48, view.knots, 'SPD kt', Math.max(0, view.knots - 130), view.knots + 130, 10, 50, (v) => String(Math.max(0, Math.round(v))), true);
      verticalTape(width - 48, view.altFt, 'ALT ft', Math.max(0, view.altFt - 850), view.altFt + 850, 100, 500, (v) => String(Math.max(0, Math.round(v))));
      const vs = Math.round(view.verticalSpeed * 196.85);
      text(ctx, `VS ${vs >= 0 ? '+' : ''}${vs} fpm`, width - 48, height - 118, 11, vs < -600 ? AMBER : DIM, 'center');
      text(ctx, `${Math.round(view.alt)} m`, 48, height - 118, 11, DIM, 'center');
      horizon(view);
      // Flight-path marker: a cyan circle where the velocity vector points.
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(width / 2, height / 2 + 6, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(width / 2 - 18, height / 2 + 6);
      ctx.lineTo(width / 2 - 11, height / 2 + 6);
      ctx.moveTo(width / 2 + 11, height / 2 + 6);
      ctx.lineTo(width / 2 + 18, height / 2 + 6);
      ctx.moveTo(width / 2, height / 2 - 5);
      ctx.lineTo(width / 2, height / 2 + 1);
      ctx.stroke();
      guideArrow(view);
      bars(view);
      missionPanel(view);
      scorePanel(view);
      radar(view);
      if (view.camera === 'cockpit') {
        ctx.strokeStyle = 'rgba(120,255,220,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(width / 2, height / 2 + 6, 16, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (view.lowFuel) outlinedText(ctx, 'LOW FUEL', width / 2, 96, 16, RED, 'center', '800');
      if (view.terrainWarn) outlinedText(ctx, 'TERRAIN — PULL UP', width / 2, 122, 16, RED, 'center', '800');
      if (view.crashFlash > 0) {
        ctx.fillStyle = `rgba(255,60,40,${(view.crashFlash * 0.45).toFixed(2)})`;
        ctx.fillRect(0, 0, width, height);
        outlinedText(ctx, 'CRASH', width / 2, height / 2 - 40, 44, RED, 'center', '800');
      }
      message(view);
      if (view.showHelp) helpOverlay();
      if (view.paused) outlinedText(ctx, 'PAUSED', width / 2, height / 2 - 130, 26, WHITE, 'center', '800');
    },
  };
}
