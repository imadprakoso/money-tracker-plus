"use client";

import React, { useEffect, useRef, useState } from "react";
import { formatDemoIdr } from "@/lib/landing/demo-data";

interface AnimatedNumberProps {
  value: number;
  signed?: boolean;
  durationMs?: number;
  className?: string;
}

export function AnimatedNumber({
  value,
  signed = false,
  durationMs = 650,
  className = "",
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    const startValue = currentRef.current;
    const endValue = value;
    if (startValue === endValue) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      currentRef.current = endValue;
      setDisplayValue(endValue);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(startValue + (endValue - startValue) * eased);
      currentRef.current = next;
      setDisplayValue(next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = endValue;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [durationMs, value]);

  return (
    <span className={`tabular-nums ${className}`}>
      {formatDemoIdr(displayValue, { signed })}
    </span>
  );
}
