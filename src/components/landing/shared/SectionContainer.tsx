import React from "react";

interface SectionContainerProps {
  id?: string;
  labelledBy?: string;
  className?: string;
  innerClassName?: string;
  children: React.ReactNode;
}

export function SectionContainer({
  id,
  labelledBy,
  className = "",
  innerClassName = "",
  children,
}: SectionContainerProps) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={`landing-section py-16 sm:py-24 lg:py-28 ${className}`}
    >
      <div
        className={`mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8 ${innerClassName}`}
      >
        {children}
      </div>
    </section>
  );
}
