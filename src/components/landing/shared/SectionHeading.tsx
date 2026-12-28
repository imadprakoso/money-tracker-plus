import React from "react";

interface SectionHeadingProps {
  id?: string;
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "left" | "center";
  className?: string;
}

export function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  align = "center",
  className = "",
}: SectionHeadingProps) {
  const alignClasses =
    align === "center"
      ? "mx-auto text-center items-center"
      : "text-left items-start";

  return (
    <div className={`flex max-w-3xl flex-col gap-3 ${alignClasses} ${className}`}>
      {eyebrow && (
        <span className="inline-flex items-center rounded-full border landing-border-hairline landing-surface-soft px-3 py-1 text-[11px] font-medium tracking-[0.03em] text-secondary">
          {eyebrow}
        </span>
      )}
      <h2
        id={id}
        className="text-balance text-[28px] font-semibold leading-[1.1] tracking-[-0.035em] text-foreground sm:text-[38px] lg:text-[46px]"
      >
        {title}
      </h2>
      {description && (
        <p className="max-w-2xl text-pretty text-[15px] leading-relaxed text-secondary sm:text-lg">
          {description}
        </p>
      )}
    </div>
  );
}
