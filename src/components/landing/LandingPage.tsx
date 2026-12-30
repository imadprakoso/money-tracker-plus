import React from "react";
import { LandingMotionRoot } from "@/components/landing/shared/LandingMotionRoot";
import { LandingNavbar } from "@/components/landing/LandingNavbar";
import { HeroSection } from "@/components/landing/HeroSection";
import { InteractiveTransactionDemo } from "@/components/landing/InteractiveTransactionDemo";
import { FeatureBentoGrid } from "@/components/landing/FeatureBentoGrid";
import { AppleShortcutsExperience } from "@/components/landing/AppleShortcutsExperience";
import { ReceiptScanExperience } from "@/components/landing/ReceiptScanExperience";
import { FinancialInsightsSection } from "@/components/landing/FinancialInsightsSection";
import { MultiDeviceSection } from "@/components/landing/MultiDeviceSection";
import { MobilePlatformsSection } from "@/components/landing/MobilePlatformsSection";
import { PrivacyControlSection } from "@/components/landing/PrivacyControlSection";
import { FAQSection } from "@/components/landing/FAQSection";
import { FinalCTASection } from "@/components/landing/FinalCTASection";
import { LandingFooter } from "@/components/landing/LandingFooter";

export function LandingPage() {
  return (
    <LandingMotionRoot>
      <div className="min-h-dvh bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-onprimary"
        >
          Lewati ke konten utama
        </a>
        <LandingNavbar />
        <main id="main-content" tabIndex={-1}>
          <HeroSection />
          <InteractiveTransactionDemo />
          <FeatureBentoGrid />
          <AppleShortcutsExperience />
          <ReceiptScanExperience />
          <FinancialInsightsSection />
          <MultiDeviceSection />
          <MobilePlatformsSection />
          <PrivacyControlSection />
          <FAQSection />
          <FinalCTASection />
        </main>
        <LandingFooter />
      </div>
    </LandingMotionRoot>
  );
}
