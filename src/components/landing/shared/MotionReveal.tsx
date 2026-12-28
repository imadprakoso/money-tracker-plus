"use client";

import React from "react";
import { m, useReducedMotion } from "motion/react";

interface MotionRevealProps {
  children: React.ReactNode;
  delay?: number;
  className?: string;
  y?: number;
}

export function MotionReveal({
  children,
  delay = 0,
  className = "",
  y = 16,
}: MotionRevealProps) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <m.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={{
        duration: 0.56,
        delay,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={className}
    >
      {children}
    </m.div>
  );
}
