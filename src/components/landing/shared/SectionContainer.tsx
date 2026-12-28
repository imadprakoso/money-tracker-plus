import React from "react";

interface SectionContainerProps {
  id?: string;
  labelledBy?: string;
  surface?: "default" | "tinted";
  density?: "default" | "compact";
  className?: string;
  innerClassName?: string;
  children: React.ReactNode;
}

export function SectionContainer({
  id,
  labelledBy,
  surface = "default",
  density = "default",
  className = "",
  innerClassName = "",
  children,
}: SectionContainerProps) {
  const paddingClass =
    density === "compact"
      ? "py-10 sm:py-14 lg:py-[68px]"
      : "py-12 sm:py-16 lg:py-[84px]";
  const surfaceClass = surface === "tinted" ? "landing-section-tinted" : "";

  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={`landing-section ${paddingClass} ${surfaceClass} ${className}`}
    >
      <div
        className={`mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8 ${innerClassName}`}
      >
        {children}
      </div>
    </section>
  );
}
