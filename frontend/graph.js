"use strict";

class OrbitGraph {
  constructor(stage, onActivate) {
    this.stage = stage;
    this.canvas = stage.querySelector("canvas");
    this.surface = this.canvas.getContext("2d");
    this.layer = stage.querySelector(".node-layer");
    this.tooltip = document.getElementById("node-tooltip");
    this.zoomValue = document.getElementById("zoom-value");
    this.onActivate = onActivate;
    this.camera = { x: 0, y: 0, scale: 1, fit: 1 };
    this.size = { width: 0, height: 0, dpr: 1 };
    this.scene = null;
    this.nodes = new Map();
    this.edges = new Map();
    this.motion = null;
    this.bottomInset = 0;
    this.insetMotion = null;
    this.rings = [];
    this.reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.buttons = new Map();
    this.neighbors = new Map();
    this.selected = "";
    this.hovered = "";
    this.hoverLocked = false;
    this.showLinks = true;
    this.drag = null;
    this.blockClickUntil = 0;
    this.frame = 0;
    this.adjusted = false;
    new ResizeObserver(() => this.resize()).observe(stage);
    stage.addEventListener("pointerdown", event => this.startDrag(event));
    stage.addEventListener("pointermove", event => {
      if (this.hoverLocked && !this.motion && !this.drag && event.pointerType !== "touch" &&
          (event.movementX || event.movementY)) {
        this.hoverLocked = false;
        this.setHover(this.targetKey(event.target));
      }
      this.moveDrag(event);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      stage.addEventListener(type, event => this.endDrag(event));
    }
    stage.addEventListener("click", event => {
      const key = this.targetKey(event.target);
      if (!this.neighbors.has(key) || (event.detail && performance.now() < this.blockClickUntil)) return;
      this.setHover("");
      this.onActivate(key);
    });
    stage.addEventListener("pointerover", event => {
      const key = this.targetKey(event.target);
      if (key && event.pointerType !== "touch" && !this.drag && !this.hoverLocked) this.setHover(key);
    });
    stage.addEventListener("pointerout", event => {
      if (this.targetKey(event.target) !== this.targetKey(event.relatedTarget)) this.setHover("");
    });
    stage.addEventListener("focusin", event => {
      if (event.target.matches(":focus-visible")) this.setHover(this.targetKey(event.target));
    });
    stage.addEventListener("focusout", () => this.setHover(""));
    stage.addEventListener("wheel", event => {
      if (!this.scene) return;
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      this.setHover("");
      this.zoom(Math.exp(-Math.max(-260, Math.min(260, delta)) * 0.0021), event.clientX - rect.left, event.clientY - rect.top);
    }, { passive: false });
    stage.addEventListener("keydown", event => this.keyboard(event));

    document.getElementById("zoom-in").addEventListener("click", () => this.zoom(1.22));
    document.getElementById("zoom-out").addEventListener("click", () => this.zoom(1 / 1.22));
    document.getElementById("reset-view").addEventListener("click", () => this.reset());
    document.getElementById("link-toggle").addEventListener("click", event => {
      this.showLinks = !this.showLinks;
      event.currentTarget.setAttribute("aria-pressed", this.showLinks);
      this.refreshEmphasis();
    });
  }

  targetKey(target) {
    return target instanceof Element ? target.closest("[data-node]")?.dataset.node ?? "" : "";
  }

  setScene(scene) {
    if (this.scene?.key === scene.key) return;
    const from = this.scene;
    const oldNodes = new Map([...this.nodes].map(([key, node]) => [key, { ...node }]));
    const oldCore = oldNodes.get(from?.core) ?? { x: 0, y: 0 };
    const targets = new Map(scene.nodes.map(node => [node.key, node]));
    const geometry = (node, alpha = 1) => ({ x: node.x, y: node.y, diameter: this.nodeDiameter(node), alpha });
    const moves = [];
    this.releaseDrag();
    this.scene = scene;
    this.selected = scene.core;
    this.hovered = "";
    this.hoverLocked = !!from;
    this.tooltip.hidden = true;
    this.stage.dataset.mode = scene.mode;
    this.neighbors = new Map(scene.nodes.map(node => [node.key, []]));

    for (const node of scene.nodes) {
      const old = oldNodes.get(node.key);
      const parent = oldNodes.get(node.parent) ?? oldCore;
      const start = old ? { x: old.x, y: old.y, diameter: old.diameter, alpha: old.alpha } :
        { x: parent.x, y: parent.y, diameter: 10, alpha: 0 };
      const rendered = { ...node, ...start };
      this.nodes.set(node.key, rendered);
      moves.push({ rendered, start, target: geometry(node) });
      this.renderButton(node);
    }
    for (const [key, old] of oldNodes) {
      if (targets.has(key)) continue;
      const rendered = this.nodes.get(key);
      const parent = targets.get(old.parent) ?? targets.get(scene.core);
      moves.push({ rendered, start: old, target: { x: parent.x, y: parent.y, diameter: 7, alpha: 0 }, leave: true });
      this.buttons.get(key).inert = true;
    }
    const desired = new Map(scene.edges.map(edge => [this.edgeKey(edge), edge]));
    const edges = new Map(scene.edges.map(edge => {
      const key = this.edgeKey(edge);
      const matching = this.edges.get(key);
      return [key, { ...edge, alpha: matching?.alpha ?? 0, start: matching?.alpha ?? 0, target: 1 }];
    }));
    for (const [key, edge] of this.edges) {
      if (!desired.has(key)) edges.set(key, { ...edge, start: edge.alpha, target: 0 });
    }
    this.edges = edges;
    for (const edge of scene.edges) {
      this.neighbors.get(edge.from).push({ key: edge.to, kind: edge.kind, label: edge.label });
      this.neighbors.get(edge.to).push({ key: edge.from, kind: edge.kind, label: edge.label });
    }

    const cameraTarget = this.fitCamera();
    this.motion = {
      start: performance.now(), moves, cameraStart: { ...this.camera }, cameraTarget,
      ringsStart: this.rings.length ? this.rings : scene.orbits, ringsTarget: scene.orbits
    };
    this.adjusted = false;
    const immediate = !from || this.reduceMotion.matches || !this.size.width;
    if (immediate) this.advanceMotion(1);
    else this.camera.fit = cameraTarget.fit;
    this.refreshEmphasis();
    if (this.size.width) this.draw();
  }

  edgeKey(edge) {
    return edge.kind + "|" + [edge.from, edge.to].sort().join("|");
  }

  nodeDiameter(node) {
    if (node.marker) return 13;
    if (node.edge) return node.key === "root" ? 34 : node.kind === "domain" ? 30 : 20;
    return { core: 119, domain: 79, branch: 43, section: 38, course: 31, topic: 25 }[node.kind];
  }

  renderButton(node) {
    let button = this.buttons.get(node.key);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "orbit-node";
      button.dataset.node = node.key;
      this.buttons.set(node.key, button);
      this.layer.append(button);
    }
    button.inert = false;
    button.dataset.kind = node.edge && node.key === "root" ? "return" : node.kind;
    button.dataset.align = node.align ?? "below";
    if (node.edge) button.dataset.edge = node.marker ? "marker" : "branch";
    else delete button.dataset.edge;
    button.style.setProperty("--node-color", node.color);
    button.setAttribute("aria-label", node.edge ? node.label + " · 点击返回总图" : node.label);
    button.setAttribute("aria-pressed", node.key === this.selected);
    if (node.edge) button.title = "点击返回总图";
    else button.removeAttribute("title");

    const span = (className, value) => {
      const element = document.createElement("span");
      element.className = className;
      element.textContent = value;
      return element;
    };
    const body = span("node-body", "");
    body.setAttribute("aria-hidden", "true");
    button.replaceChildren(body);
    const isHub = node.kind === "core" && !node.edge;
    const isDomain = node.kind === "domain" && !node.edge;
    if (isHub || isDomain) {
      body.append(span("core-title", isHub ? node.coreTitle ?? node.label : node.label));
      const subtitle = isHub ? node.coreSub : node.term;
      if (subtitle) body.append(span("core-sub", subtitle));
    } else {
      body.append(span("node-glyph", node.key === "root" ? "总" : node.glyph ?? ""));
      if (node.kind !== "course") {
        const label = span("node-label", node.key === "root" ? "总图" : node.short ?? node.label);
        label.setAttribute("aria-hidden", "true");
        button.append(label);
      }
    }
  }

  fitCamera() {
    const { width, height } = this.size;
    if (!width || !height) return this.camera;
    const compact = width < 640;
    const gapX = compact ? 100 : width < 520 ? 67 : 116;
    const gapY = compact ? 86 : height < 520 ? 72 : 112;
    const fixed = this.scene.grammar && !compact;
    const visible = compact ? this.scene.nodes.filter(node => !node.edge) : this.scene.nodes;
    const xs = visible.map(node => node.x), ys = visible.map(node => node.y);
    const minX = fixed ? -365 : Math.min(...xs), maxX = fixed ? 365 : Math.max(...xs);
    const minY = fixed ? -256 : Math.min(...ys), maxY = fixed ? 262 : Math.max(...ys);
    const fit = Math.min(width > 900 ? 1.2 : 1.07,
      Math.max(.14, (width - gapX) / Math.max(240, maxX - minX)),
      Math.max(.21, (height - gapY) / Math.max(235, maxY - minY)));
    return { fit, scale: fit, x: width / 2 - (minX + maxX) * fit / 2, y: height / 2 - (minY + maxY) * fit / 2 - 12 };
  }

  advanceMotion(progress) {
    const motion = this.motion;
    if (!motion) return;
    const t = progress * progress * (3 - 2 * progress);
    const mix = (a, b) => a + (b - a) * t;
    for (const { rendered, start, target } of motion.moves) {
      for (const key of ["x", "y", "diameter", "alpha"]) rendered[key] = mix(start[key], target[key]);
    }
    for (const key of ["x", "y", "scale"]) this.camera[key] = mix(motion.cameraStart[key], motion.cameraTarget[key]);
    this.camera.fit = motion.cameraTarget.fit;
    this.rings = motion.ringsTarget.map((target, index) => {
      const start = motion.ringsStart[index] ?? target;
      return target.map((value, i) => mix(start[i], value));
    });
    for (const edge of this.edges.values()) edge.alpha = mix(edge.start, edge.target);
    if (progress < 1) return;
    for (const { rendered, leave } of motion.moves) {
      if (!leave) continue;
      this.buttons.get(rendered.key).remove();
      this.buttons.delete(rendered.key);
      this.nodes.delete(rendered.key);
    }
    for (const [key, edge] of this.edges) if (!edge.target) this.edges.delete(key);
    this.motion = null;
  }

  resize() {
    const { width, height } = this.size;
    const nextWidth = this.stage.clientWidth, nextHeight = this.stage.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (!(nextWidth && nextHeight) || (width === nextWidth && height === nextHeight && dpr === this.size.dpr)) return;
    this.size = { width: nextWidth, height: nextHeight, dpr };
    this.canvas.width = Math.round(nextWidth * dpr);
    this.canvas.height = Math.round(nextHeight * dpr);
    if (!this.scene) return;
    if (this.adjusted) {
      this.camera.x += (nextWidth - width) / 2;
      this.camera.y += (nextHeight - height) / 2;
      this.redraw();
    } else this.reset();
  }

  reset() {
    if (!this.scene || !this.size.width) return;
    this.advanceMotion(1);
    for (const item of this.scene.nodes) {
      const node = this.nodes.get(item.key);
      node.x = item.x;
      node.y = item.y;
    }
    this.camera = this.fitCamera();
    this.adjusted = false;
    this.setHover("");
    this.redraw();
  }

  setBottomInset(inset) {
    if (inset === (this.insetMotion?.target ?? this.bottomInset)) return;
    if (this.reduceMotion.matches) {
      this.bottomInset = inset;
      this.insetMotion = null;
    } else {
      this.insetMotion = { start: performance.now(), from: this.bottomInset, target: inset };
    }
    this.redraw();
  }

  verticalRatio() {
    return Math.max(.34, 1 - this.bottomInset / Math.max(1, this.size.height));
  }

  project(node) {
    const { x, y, scale } = this.camera;
    return [x + node.x * scale, (y + node.y * scale) * this.verticalRatio()];
  }

  zoom(factor, atX = this.size.width / 2, atY = this.size.height * this.verticalRatio() / 2) {
    if (!this.scene) return;
    this.advanceMotion(1);
    const cam = this.camera;
    const newScale = Math.min(cam.fit * 3.4, Math.max(cam.fit * 0.65, cam.scale * factor));
    if (newScale === cam.scale) return;
    const ratio = newScale / cam.scale;
    const worldY = atY / this.verticalRatio();
    cam.x = atX + (cam.x - atX) * ratio;
    cam.y = worldY + (cam.y - worldY) * ratio;
    cam.scale = newScale;
    this.adjusted = true;
    this.redraw();
  }

  keyboard(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      this.setHover("");
      return;
    }
    const deltas = { ArrowUp: [0, 38], ArrowDown: [0, -38], ArrowLeft: [38, 0], ArrowRight: [-38, 0] };
    if (event.target === this.stage && Object.hasOwn(deltas, event.key)) {
      event.preventDefault();
      this.advanceMotion(1);
      const [x, y] = deltas[event.key];
      this.camera.x += x;
      this.camera.y += y / this.verticalRatio();
      this.adjusted = true;
      this.redraw();
    } else if (event.key === "+" || event.key === "=" || event.key === "-") {
      event.preventDefault();
      this.zoom(event.key === "-" ? 1 / 1.22 : 1.22);
    } else if (event.key === "0") {
      event.preventDefault();
      this.reset();
    }
  }

  startDrag(event) {
    if (!event.isPrimary || event.button !== 0 || this.drag || !this.scene) return;
    const key = this.targetKey(event.target);
    this.blockClickUntil = 0;
    this.drag = { pointer: event.pointerId, key, x: event.clientX, y: event.clientY, active: false };
  }

  moveDrag(event) {
    const drag = this.drag;
    if (!drag || drag.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.active) {
      if (Math.hypot(dx, dy) < 5) return;
      this.advanceMotion(1);
      drag.active = true;
      this.stage.setPointerCapture(event.pointerId);
      this.stage.classList.add("is-dragging");
      this.setHover("");
    }
    const worldDy = dy / this.verticalRatio();
    if (drag.key && this.nodes.has(drag.key)) {
      const node = this.nodes.get(drag.key);
      node.x += dx / this.camera.scale;
      node.y += worldDy / this.camera.scale;
    } else {
      this.camera.x += dx;
      this.camera.y += worldDy;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    this.adjusted = true;
    this.redraw();
  }

  endDrag(event) {
    if (!this.drag || this.drag.pointer !== event.pointerId) return;
    const { key, active } = this.drag;
    const selected = event.type === "pointerup" && !active && this.neighbors.has(key);
    this.releaseDrag();
    if (active || selected) this.blockClickUntil = performance.now() + 200;
    if (selected) {
      this.setHover("");
      this.onActivate(key);
    }
  }

  releaseDrag() {
    if (!this.drag) return;
    const pointer = this.drag.pointer;
    this.drag = null;
    this.stage.classList.remove("is-dragging");
    if (this.stage.hasPointerCapture(pointer)) this.stage.releasePointerCapture(pointer);
  }

  setHover(key) {
    if (key && !this.neighbors.has(key)) return;
    if (key === this.hovered) return;
    this.hovered = key;
    this.tooltip.hidden = !key;
    if (key) {
      const node = this.nodes.get(key);
      const title = document.createElement("strong");
      title.textContent = node.label;
      const summary = document.createElement("span");
      const connection = this.neighbors.get(key).find(edge => edge.key === this.selected && edge.kind === "relation");
      summary.textContent = node.edge ? "点击恢复完整语法图谱。" : connection ? connection.label : node.preview;
      const term = document.createElement("small");
      term.textContent = node.term ?? "";
      this.tooltip.replaceChildren(title);
      if (term.textContent && term.textContent !== title.textContent) this.tooltip.append(term);
      if (summary.textContent) this.tooltip.append(summary);
    }
    this.refreshEmphasis();
  }

  refreshEmphasis() {
    const key = this.hovered || this.selected;
    const localLinks = this.neighbors.get(key) ?? [];
    const neighbors = new Set(localLinks.filter(edge => this.showLinks || edge.kind !== "relation").map(edge => edge.key));
    for (const [id, button] of this.buttons) {
      button.classList.toggle("is-hovered", id === this.hovered);
      button.classList.toggle("is-neighbor", neighbors.has(id));
      button.classList.toggle("is-soft", !!this.hovered && id !== this.hovered && id !== this.selected && !neighbors.has(id));
    }
    this.redraw();
  }

  redraw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(now => {
      this.frame = 0;
      if (this.motion) this.advanceMotion(Math.max(0, Math.min(1, (now - this.motion.start) / 490)));
      if (this.insetMotion) {
        const { start, from, target } = this.insetMotion;
        const time = Math.max(0, Math.min(1, (now - start) / 350));
        this.bottomInset = from + (target - from) * (1 - (1 - time) ** 3);
        if (time === 1) this.insetMotion = null;
      }
      this.draw();
      if (this.motion || this.insetMotion) this.redraw();
    });
  }

  draw() {
    if (!this.scene || !this.size.width) return;
    const { width, height, dpr } = this.size;
    const ctx = this.surface;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const positions = new Map();
    for (const [key, node] of this.nodes) {
      const point = this.project(node);
      positions.set(key, point);
      const button = this.buttons.get(key);
      button.style.left = point[0] + "px";
      button.style.top = point[1] + "px";
      button.style.setProperty("--diameter", node.diameter + "px");
      button.style.setProperty("--transparency", node.alpha.toFixed(3));
      button.style.setProperty("--core-opacity", String(Math.max(0, Math.min(1, (node.diameter - 32) / 42))));
    }
    const ratio = this.camera.scale / this.camera.fit;
    const dockScale = Math.pow(this.verticalRatio(), .24);
    const fitShrink = Math.min(1, Math.max(.56, this.camera.scale));
    this.layer.style.setProperty("--node-zoom", String(dockScale * fitShrink * Math.min(1.22, Math.max(.79, Math.pow(ratio, .28)))));
    this.zoomValue.value = Math.round(ratio * 100) + "%";
    this.stage.classList.toggle("is-zoomed", ratio > 1.3);

    this.drawOrbits(ctx, this.scene.grammar ? this.project({ x: 0, y: 0 }) : positions.get(this.scene.core));
    const active = this.hovered || this.selected;
    for (const edge of this.edges.values()) {
      if (edge.alpha > .005 && (edge.kind !== "relation" || this.showLinks)) this.drawEdge(ctx, edge, positions, active);
    }
    if (this.hovered && positions.has(this.hovered)) this.placeTooltip(positions.get(this.hovered));
  }

  drawOrbits(ctx, center) {
    const scale = this.camera.scale;
    ctx.save();
    ctx.translate(center[0], center[1]);
    ctx.scale(1, this.verticalRatio());
    for (const [index, orbit] of this.rings.entries()) {
      const [rx, ry, angle] = orbit;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * scale, ry * scale, angle, 0, Math.PI * 2);
      ctx.setLineDash(index === 0 ? [2, 5] : []);
      ctx.lineWidth = 1;
      const ring = ctx.createLinearGradient(-rx * scale, 0, rx * scale, 0);
      ring.addColorStop(0, "#9cdec94d");
      ring.addColorStop(.5, index === 0 ? "#e9cd925c" : "#b9bff53f");
      ring.addColorStop(1, "#cdb8fc64");
      ctx.strokeStyle = ring;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawEdge(ctx, edge, positions, active) {
    const from = positions.get(edge.from), to = positions.get(edge.to);
    if (!from || !to) return;
    const [x1, y1] = from, [x2, y2] = to;
    const color = this.nodes.get(edge.to).color;
    const semantic = edge.kind === "relation";
    const engaged = edge.from === active || edge.to === active;
    const selectedCore = active === this.scene.core;
    const emphasized = engaged && (!selectedCore || this.scene.mode === "focus" || this.hovered);
    const opacity = emphasized ? (semantic ? .76 : .64) : this.hovered ? .14 : semantic ? .40 : .47;
    ctx.globalAlpha = opacity * edge.alpha * (edge.peripheral && !emphasized ? .54 : 1);
    const dx = x2 - x1, dy = y2 - y1;
    const bend = semantic ? -0.16 : 0.12;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo((x1 + x2) / 2 - dy * bend, (y1 + y2) / 2 + dx * bend, x2, y2);
    const gradient = ctx.createLinearGradient(x1, y1, x2, y2);
    gradient.addColorStop(0, this.nodes.get(edge.from).color);
    gradient.addColorStop(1, color);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = emphasized ? 2 : 1.15;
    ctx.setLineDash(semantic ? [4, 5] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  placeTooltip([x, y]) {
    const { width, height } = this.size;
    const w = this.tooltip.offsetWidth, h = this.tooltip.offsetHeight;
    const offset = 25;
    const left = Math.max(8, Math.min(width - w - 8, x + (x + w + offset <= width ? offset : -w - offset)));
    const top = Math.max(8, Math.min(height * this.verticalRatio() - h - 10, y - h / 2));
    this.tooltip.style.left = left + "px";
    this.tooltip.style.top = top + "px";
  }
}
