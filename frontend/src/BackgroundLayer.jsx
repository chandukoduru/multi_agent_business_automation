import React, { useEffect, useRef, useState } from "react";
import "./BackgroundLayer.css";

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function prefersStaticMotion() {
  const staticMedia = window.matchMedia(
    "(prefers-reduced-motion: reduce), (max-width: 640px), (pointer: coarse), (hover: none)"
  ).matches;
  const lowCoreCount = navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4;
  const lowMemory = typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 4;
  return staticMedia || lowCoreCount || lowMemory;
}

function PageArtwork({ page }) {
  if (page === "home") {
    return (
      <>
        <span className="background-home-glow background-home-glow--one background-animated" />
        <span className="background-home-glow background-home-glow--two background-animated" />
        <div className="background-home-mesh background-animated" />
        <svg className="background-home-pipeline" viewBox="0 0 1000 240" preserveAspectRatio="none">
          <path d="M20 120 C190 120 205 45 365 45 S530 195 650 120 S805 45 980 120" />
          {[20, 212, 400, 600, 790, 980].map((x, index) => (
            <circle className={`pipeline-step pipeline-step--${index}`} key={x} cx={x} cy={index % 2 === 0 ? 120 : 45} r="4" />
          ))}
        </svg>
      </>
    );
  }

  if (page === "workflow") {
    return (
      <svg className="background-workflow-map" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path className="workflow-link" d="M5 50 C20 20 35 20 50 50 C65 80 80 80 95 50" />
        <circle className="workflow-node" cx="16" cy="35" r="1.4" />
        <circle className="workflow-node" cx="35" cy="33" r="1.4" />
        <circle className="workflow-node" cx="65" cy="67" r="1.4" />
        <circle className="workflow-node" cx="84" cy="65" r="1.4" />
        <text className="workflow-label" x="16" y="31">Research</text>
        <text className="workflow-label" x="35" y="29">Planning</text>
        <text className="workflow-label" x="65" y="73">Communication</text>
        <text className="workflow-label" x="84" y="71">Reporting</text>
        <circle className="workflow-traveller background-animated" cx="0" cy="0" r=".7" />
      </svg>
    );
  }

  if (page === "about") {
    return (
      <>
        <span className="background-ribbon background-ribbon--one background-animated" />
        <span className="background-ribbon background-ribbon--two background-animated" />
        <span className="background-ribbon background-ribbon--three background-animated" />
      </>
    );
  }

  if (page === "history") {
    return <div className="background-history-grid" />;
  }

  return null;
}

export default function BackgroundLayer({
  page,
  videoSrc = "/bizagent-background.mp4",
  videoVariant = "original",
}) {
  const historyGridRef = useRef(null);
  const videoRef = useRef(null);
  const [staticMotion, setStaticMotion] = useState(prefersStaticMotion);
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    const motionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce), (max-width: 640px), (pointer: coarse), (hover: none)"
    );
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotionMode = () => {
      setStaticMotion(prefersStaticMotion());
      setReducedMotion(reducedMotionQuery.matches);
    };
    motionQuery.addEventListener("change", updateMotionMode);
    reducedMotionQuery.addEventListener("change", updateMotionMode);
    return () => {
      motionQuery.removeEventListener("change", updateMotionMode);
      reducedMotionQuery.removeEventListener("change", updateMotionMode);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;

    const syncPlayback = () => {
      const layer = video.closest(".background-layer");
      if (layer) layer.dataset.hidden = String(document.hidden);
      if (reducedMotion || document.hidden) {
        video.pause();
        return;
      }
      video.play().catch((error) => {
        if (error.name === "AbortError") return;
        console.warn("Background video playback could not start.", error);
      });
    };

    syncPlayback();
    document.addEventListener("visibilitychange", syncPlayback);
    return () => {
      document.removeEventListener("visibilitychange", syncPlayback);
      video.pause();
    };
  }, [reducedMotion, videoSrc]);

  useEffect(() => {
    if (page !== "history" || prefersStaticMotion()) return undefined;

    let frameId = 0;
    const updateParallax = () => {
      if (document.hidden || frameId) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = 0;
        if (!document.hidden && historyGridRef.current) {
          historyGridRef.current.style.transform = `translate3d(0, ${window.scrollY * -0.2}px, 0)`;
        }
      });
    };
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (frameId) window.cancelAnimationFrame(frameId);
        frameId = 0;
      } else {
        updateParallax();
      }
    };

    updateParallax();
    window.addEventListener("scroll", updateParallax, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("scroll", updateParallax);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [page]);

  return (
    <div
      className={`background-layer background-layer--${page}`}
      data-static={staticMotion ? "true" : undefined}
      data-video-variant={videoVariant}
      aria-hidden="true"
    >
      <video
        className="background-video"
        ref={videoRef}
        src={videoSrc}
        autoPlay={!reducedMotion}
        muted
        loop
        playsInline
        preload={reducedMotion ? "none" : "metadata"}
      />
      <div className="background-video-tint cinematic-video-tint" />
      <div className="cinematic-depth-grid" />
      <PageArtwork page={page} />
      {page === "history" && <div className="background-history-grid" ref={historyGridRef} />}
    </div>
  );
}
