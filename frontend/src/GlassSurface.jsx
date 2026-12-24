import React, { useEffect, useRef } from "react";

const POINTER_MOTION_QUERY = "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

export function useGlassMotion(maxTilt = 2.5) {
  const surfaceRef = useRef(null);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return undefined;

    const motionQuery = window.matchMedia(POINTER_MOTION_QUERY);
    const current = { rx: 0, ry: 0, mx: 0, my: 0 };
    const target = { ...current };
    let frameId = 0;

    const writeCurrent = () => {
      surface.style.setProperty("--rx", `${current.rx.toFixed(3)}deg`);
      surface.style.setProperty("--ry", `${current.ry.toFixed(3)}deg`);
      surface.style.setProperty("--mx", `${current.mx.toFixed(1)}px`);
      surface.style.setProperty("--my", `${current.my.toFixed(1)}px`);
    };

    const animate = () => {
      frameId = 0;
      if (document.hidden) return;

      const damping = 0.18;
      current.rx += (target.rx - current.rx) * damping;
      current.ry += (target.ry - current.ry) * damping;
      current.mx += (target.mx - current.mx) * damping;
      current.my += (target.my - current.my) * damping;
      writeCurrent();

      const unsettled = Math.abs(target.rx - current.rx) > 0.01
        || Math.abs(target.ry - current.ry) > 0.01
        || Math.abs(target.mx - current.mx) > 0.1
        || Math.abs(target.my - current.my) > 0.1;

      if (unsettled) {
        frameId = window.requestAnimationFrame(animate);
      } else if (target.rx === 0 && target.ry === 0 && target.mx === 0 && target.my === 0) {
        surface.removeAttribute("data-glass-active");
      }
    };

    const requestFrame = () => {
      if (!document.hidden && !frameId) frameId = window.requestAnimationFrame(animate);
    };

    const resetTarget = () => {
      target.rx = 0;
      target.ry = 0;
      target.mx = 0;
      target.my = 0;
      requestFrame();
    };

    const handlePointerMove = (event) => {
      if (!motionQuery.matches || event.pointerType !== "mouse") return;
      const bounds = surface.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;

      const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
      const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
      target.rx = (0.5 - y) * 2 * maxTilt;
      target.ry = (x - 0.5) * 2 * maxTilt;
      target.mx = (x - 0.5) * bounds.width;
      target.my = (y - 0.5) * bounds.height;
      surface.setAttribute("data-glass-active", "true");
      requestFrame();
    };

    const handlePointerLeave = () => resetTarget();
    const handleMotionChange = () => {
      if (motionQuery.matches) return;
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
      current.rx = 0;
      current.ry = 0;
      current.mx = 0;
      current.my = 0;
      target.rx = 0;
      target.ry = 0;
      target.mx = 0;
      target.my = 0;
      writeCurrent();
      surface.removeAttribute("data-glass-active");
    };
    const handleVisibilityChange = () => {
      if (document.hidden) surface.setAttribute("data-glass-paused", "true");
      else surface.removeAttribute("data-glass-paused");
      if (!document.hidden) return;
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
      current.rx = 0;
      current.ry = 0;
      current.mx = 0;
      current.my = 0;
      resetTarget();
      writeCurrent();
      surface.removeAttribute("data-glass-active");
    };

    surface.addEventListener("pointermove", handlePointerMove, { passive: true });
    surface.addEventListener("pointerleave", handlePointerLeave);
    motionQuery.addEventListener("change", handleMotionChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      surface.removeEventListener("pointermove", handlePointerMove);
      surface.removeEventListener("pointerleave", handlePointerLeave);
      motionQuery.removeEventListener("change", handleMotionChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [maxTilt]);

  return surfaceRef;
}

export function LiquidGlassSvgDefs() {
  return (
    <svg className="glass-filter-defs" aria-hidden="true" focusable="false">
      <defs>
        <filter id="liquid-glass-filter" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.012"
            numOctaves="1"
            seed="7"
            result="glassNoise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="glassNoise"
            scale="6"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}

export const GlassRefractionDefinitions = LiquidGlassSvgDefs;

export default function GlassSurface({
  as: Element = "div",
  className = "",
  variant = "large",
  maxTilt = variant === "compact" ? 4 : 2.5,
  children,
  ...props
}) {
  const surfaceRef = useGlassMotion(maxTilt);

  return (
    <Element
      {...props}
      ref={surfaceRef}
      className={`glass-surface liquid-glass glass-surface--${variant} ${className}`.trim()}
    >
      <span className="glass-surface__sheen" aria-hidden="true" />
      {children}
    </Element>
  );
}
