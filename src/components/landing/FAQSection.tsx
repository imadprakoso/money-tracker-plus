"use client";

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useApp } from "@/components/Providers";
import { FAQ_ITEMS, pickLang } from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";

export function FAQSection() {
  const { language } = useApp();
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  return (
    <SectionContainer id="faq" labelledBy="faq-heading" density="compact">
      <MotionReveal>
        <SectionHeading
          id="faq-heading"
          title={pickLang(language, {
            id: "Pertanyaan yang sering diajukan.",
            en: "Frequently asked questions.",
          })}
          description={pickLang(language, {
            id: "Jawaban singkat mengenai fitur dan cara mulai menggunakan DuitPlus.",
            en: "Quick answers about DuitPlus features and how to get started.",
          })}
        />
      </MotionReveal>

      <MotionReveal delay={0.06} className="mx-auto mt-8 max-w-3xl sm:mt-10">
        <div className="landing-card divide-y px-5 sm:px-7">
          {FAQ_ITEMS.map((item) => {
            const isOpen = openId === item.id;
            const buttonId = `faq-btn-${item.id}`;
            const panelId = `faq-panel-${item.id}`;
            return (
              <div key={item.id}>
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenId(isOpen ? null : item.id)}
                    className="flex min-h-14 w-full items-center justify-between gap-4 py-4 text-left text-[15px] font-semibold text-foreground transition-colors hover:text-primary sm:text-base"
                  >
                    <span>{pickLang(language, item.question)}</span>
                    <ChevronDown
                      size={18}
                      aria-hidden="true"
                      className={`shrink-0 text-secondary transition-transform duration-200 ${
                        isOpen ? "rotate-180 text-foreground" : ""
                      }`}
                    />
                  </button>
                </h3>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  hidden={!isOpen}
                  className="pb-5 pr-6 text-sm leading-relaxed text-secondary sm:text-[15px]"
                >
                  {pickLang(language, item.answer)}
                </div>
              </div>
            );
          })}
        </div>
      </MotionReveal>
    </SectionContainer>
  );
}
