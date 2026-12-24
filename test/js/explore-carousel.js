// Explore Showcase — adaptive fluid interaction
// Desktop (>900px): 1:1 scroll-driven horizontal showcase with progress + nav arrows/dots.
// Mobile/Tablet (≤900px): direct-manipulation spring-physics swipe carousel
// with 1:1 pointer tracking, velocity handoff, exponential-decay momentum projection,
// and rubber-banding boundaries (per Apple's Designing Fluid Interfaces).

(function () {
  'use strict';

  const MOBILE_BP = 900;

  // Apple exponential-decay momentum projection (§6)
  function project(initialVelocity, decelerationRate = 0.992) {
    return (initialVelocity / 1000) * decelerationRate / (1 - decelerationRate);
  }

  // Soft progressive resistance past boundaries (§9)
  function rubberband(overshoot, dimension, constant = 0.52) {
    return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
  }

  function init() {
    const section = document.querySelector('.hscroll-section');
    const viewport = document.getElementById('hscroll-viewport');
    const track = document.getElementById('hscroll-track');
    const bar = document.getElementById('hscroll-progress');
    const label = document.getElementById('hscroll-label');
    const prevBtn = document.getElementById('hscrollPrev');
    const nextBtn = document.getElementById('hscrollNext');
    const dots = Array.from(document.querySelectorAll('.hdot'));
    const panels = Array.from(track ? track.querySelectorAll('.hpanel') : []);
    if (!section || !track || !viewport || !panels.length) return;

    const total = panels.length;
    const isReducedMotion = () =>
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobileMode = () => window.innerWidth <= MOBILE_BP;

    let activeIdx = 0;
    let rafPending = false;

    // Mobile carousel spring state
    let currentX = 0;
    let currentVel = 0;
    let springRaf = null;
    let dragging = false;
    let dragStarted = false;
    let dragBlockedLink = false;
    let startPointerX = 0;
    let startPointerY = 0;
    let startTrackX = 0;
    let samples = [];

    function updateIndicators(idx) {
      activeIdx = Math.max(0, Math.min(total - 1, idx));
      dots.forEach((dot, i) => {
        const active = i === activeIdx;
        dot.classList.toggle('active', active);
        dot.setAttribute('aria-selected', active ? 'true' : 'false');
        dot.setAttribute('aria-current', active ? 'true' : 'false');
      });
      if (label) label.textContent = activeIdx === total - 1 ? 'EXPLORE' : 'SCROLL';
      if (prevBtn) prevBtn.disabled = activeIdx === 0;
      if (nextBtn) nextBtn.disabled = activeIdx === total - 1;
    }

    // ─── Desktop: 1:1 scroll-driven travel ───
    function desktopMetrics() {
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const scrollable = Math.max(1, section.offsetHeight - vh);
      const dwell = Math.min(vh * 0.35, scrollable * 0.18);
      const travel = Math.max(1, scrollable - dwell);
      return { vh, vw, scrollable, dwell, travel };
    }

    function renderDesktop() {
      rafPending = false;
      if (isMobileMode() || isReducedMotion()) return;
      const { vw, scrollable, travel } = desktopMetrics();
      const rect = section.getBoundingClientRect();
      const scrolled = Math.min(Math.max(-rect.top, 0), scrollable);
      const progress = Math.min(1, scrolled / travel);

      const x = progress * (total - 1) * vw;
      track.style.transform = 'translate3d(' + (-x).toFixed(2) + 'px, 0, 0)';
      if (bar) bar.style.width = (progress * 100).toFixed(2) + '%';

      const idx = Math.min(total - 1, Math.round(progress * (total - 1)));
      if (idx !== activeIdx) updateIndicators(idx);
    }

    // ─── Mobile: snap positions & spring physics ───
    function getMobileSnapX(idx) {
      const first = panels[0];
      const gap = parseFloat(getComputedStyle(track).gap) || 14;
      const step = first.getBoundingClientRect().width + gap;
      const trackStyle = getComputedStyle(track);
      const padLeft = parseFloat(trackStyle.paddingLeft) || 20;
      const padRight = parseFloat(trackStyle.paddingRight) || 20;
      const totalWidth = track.scrollWidth;
      const vw = viewport.getBoundingClientRect().width;
      const maxScroll = Math.max(0, totalWidth - vw);
      const raw = idx * step;
      // Keep last card nicely inset from the right edge
      return idx === total - 1 ? maxScroll : Math.min(raw, maxScroll);
    }

    function getMobileBounds() {
      const vw = viewport.getBoundingClientRect().width;
      const maxScroll = Math.max(0, track.scrollWidth - vw);
      return { min: 0, max: maxScroll };
    }

    function applyMobileX(x) {
      currentX = x;
      track.style.transform = 'translate3d(' + (-x).toFixed(2) + 'px, 0, 0)';
    }

    function stopSpring() {
      if (springRaf != null) {
        cancelAnimationFrame(springRaf);
        springRaf = null;
      }
    }

    function animateMobileTo(targetX, initialVel = 0, useBounce = false) {
      stopSpring();
      if (isReducedMotion()) {
        applyMobileX(targetX);
        return;
      }

      // Apple defaults (§4): damping 1.0 critically damped, ~0.84 only on momentum flick
      const response = useBounce ? 0.42 : 0.36;
      const damping = useBounce ? 0.86 : 1.0;
      const stiffness = Math.pow((2 * Math.PI) / response, 2);
      const friction = (4 * Math.PI * damping) / response;

      let vel = initialVel;
      let lastTime = performance.now();

      function tick(now) {
        const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        const disp = currentX - targetX;
        const acc = -stiffness * disp - friction * vel;
        vel += acc * dt;
        const next = currentX + vel * dt;
        currentVel = vel;
        applyMobileX(next);

        if (Math.abs(next - targetX) < 0.5 && Math.abs(vel) < 6) {
          currentVel = 0;
          applyMobileX(targetX);
          springRaf = null;
          return;
        }
        springRaf = requestAnimationFrame(tick);
      }
      springRaf = requestAnimationFrame(tick);
    }

    function goTo(i, opts) {
      const idx = Math.max(0, Math.min(total - 1, i));
      if (isMobileMode()) {
        updateIndicators(idx);
        animateMobileTo(getMobileSnapX(idx), (opts && opts.velocity) || 0, Boolean(opts && opts.bounce));
        return;
      }
      if (isReducedMotion()) {
        updateIndicators(idx);
        return;
      }
      const { travel } = desktopMetrics();
      const absTop = section.getBoundingClientRect().top + window.scrollY;
      const target = absTop + (idx / (total - 1)) * travel;
      window.scrollTo({ top: target, behavior: 'smooth' });
    }

    // ─── Pointer Events direct manipulation for mobile carousel (§2, §5, §6, §9, §10) ───
    viewport.addEventListener('pointerdown', (e) => {
      if (!isMobileMode() || isReducedMotion()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stopSpring();
      dragging = true;
      dragStarted = false;
      dragBlockedLink = false;
      startPointerX = e.clientX;
      startPointerY = e.clientY;
      startTrackX = currentX;
      samples = [{ x: e.clientX, t: performance.now() }];
    });

    viewport.addEventListener('pointermove', (e) => {
      if (!dragging || !isMobileMode()) return;
      const dx = e.clientX - startPointerX;
      const dy = e.clientY - startPointerY;

      // ~8px hysteresis before committing to horizontal drag vs vertical page scroll (§10)
      if (!dragStarted) {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
          dragging = false;
          return;
        }
        if (Math.abs(dx) < 8) return;
        dragStarted = true;
        dragBlockedLink = true;
        viewport.classList.add('is-dragging');
        try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
      }

      const { min, max } = getMobileBounds();
      const vw = viewport.getBoundingClientRect().width || 360;
      const rawX = startTrackX - dx;

      let nextX = rawX;
      if (rawX < min) nextX = min - rubberband(min - rawX, vw * 0.45);
      else if (rawX > max) nextX = max + rubberband(rawX - max, vw * 0.45);

      applyMobileX(nextX);

      const now = performance.now();
      samples.push({ x: e.clientX, t: now });
      if (samples.length > 6) samples.shift();
    });

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      viewport.classList.remove('is-dragging');
      if (!dragStarted) return;
      dragStarted = false;

      // Compute release velocity in track coordinates (+x = moving towards later panels)
      let velocity = 0;
      if (samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dt = (last.t - first.t) / 1000;
        if (dt > 0.005) velocity = -(last.x - first.x) / dt;
      }

      const projectedX = currentX + project(velocity, 0.992);

      // Find nearest snap point to projected landing position
      let nearestIdx = 0;
      let nearestDist = Infinity;
      for (let i = 0; i < total; i++) {
        const d = Math.abs(projectedX - getMobileSnapX(i));
        if (d < nearestDist) {
          nearestDist = d;
          nearestIdx = i;
        }
      }

      const isFlick = Math.abs(velocity) > 320;
      goTo(nearestIdx, { velocity, bounce: isFlick });
    }

    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);

    // Prevent accidental navigation when user drags a panel link
    track.addEventListener('click', (e) => {
      if (dragBlockedLink) {
        e.preventDefault();
        dragBlockedLink = false;
      }
    }, true);

    // Dots & desktop prev/next controls
    dots.forEach((dot) => {
      dot.addEventListener('click', () => {
        const idx = parseInt(dot.getAttribute('data-goto'), 10);
        if (!isNaN(idx)) goTo(idx);
      });
    });
    if (prevBtn) prevBtn.addEventListener('click', () => goTo(activeIdx - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => goTo(activeIdx + 1));

    // Keyboard navigation when Explore is in view
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const rect = section.getBoundingClientRect();
      const inView = rect.top < window.innerHeight * 0.6 && rect.bottom > window.innerHeight * 0.35;
      if (!inView) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      goTo(activeIdx + (e.key === 'ArrowRight' ? 1 : -1));
    });

    function syncMode() {
      stopSpring();
      if (isReducedMotion()) {
        track.style.transform = '';
        updateIndicators(0);
        return;
      }
      if (isMobileMode()) {
        applyMobileX(getMobileSnapX(activeIdx));
        updateIndicators(activeIdx);
      } else {
        renderDesktop();
      }
    }

    window.addEventListener('scroll', () => {
      if (isMobileMode() || isReducedMotion() || rafPending) return;
      rafPending = true;
      requestAnimationFrame(renderDesktop);
    }, { passive: true });
    window.addEventListener('resize', syncMode);

    updateIndicators(0);
    syncMode();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
