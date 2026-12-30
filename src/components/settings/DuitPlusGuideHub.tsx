"use client";

import React from "react";
import {
  ChevronRight,
  CloudOff,
  Download,
  Share2,
  Smartphone,
  Zap,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import {
  getVisibleGuideEntries,
  type GuideTopicId,
} from "@/lib/onboarding/guide-config";
import { GuideModal } from "@/components/settings/GuideModal";

const ENTRY_ICONS: Record<
  GuideTopicId,
  React.ComponentType<{
    size?: number;
    className?: string;
    "aria-hidden"?: boolean;
  }>
> = {
  install: Download,
  "quick-capture": Zap,
  "share-target": Share2,
  offline: CloudOff,
  "apple-shortcuts": Smartphone,
};

interface DuitPlusGuideHubProps {
  activeTopic: GuideTopicId | null;
  onSelectTopic: (topic: GuideTopicId | null) => void;
  onOpenTokenManagerFromGuide: () => void;
}

export function DuitPlusGuideHub({
  activeTopic,
  onSelectTopic,
  onOpenTokenManagerFromGuide,
}: DuitPlusGuideHubProps) {
  const { t } = useApp();
  const { platform, isStandalone, isInstalled } = usePwaInstall();

  const entries = getVisibleGuideEntries({
    platform,
    isStandalone,
    isInstalled,
  });

  return (
    <section
      aria-labelledby="guide-hub-heading"
      data-testid="settings-guide-hub"
      className="space-y-3"
    >
      <h2 id="guide-hub-heading" className="px-1 text-lg font-medium">
        {t("Panduan DuitPlus")}
      </h2>

      <div className="panel divide-y px-5 sm:px-6">
        {entries.map((entry) => {
          const Icon = ENTRY_ICONS[entry.id];
          return (
            <button
              key={entry.id}
              type="button"
              data-testid={`guide-entry-${entry.id}`}
              onClick={() => onSelectTopic(entry.id)}
              className="flex min-h-14 w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-primary focus-visible:outline-offset-2"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                  <Icon size={17} aria-hidden={true} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {t(entry.title)}
                  </p>
                  <p className="truncate text-xs text-secondary">
                    {t(entry.subtitle)}
                  </p>
                </div>
              </div>
              <ChevronRight
                size={18}
                className="shrink-0 text-secondary"
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>

      {activeTopic && (
        <GuideModal
          topic={activeTopic}
          onClose={() => onSelectTopic(null)}
          onOpenTokenManager={onOpenTokenManagerFromGuide}
        />
      )}
    </section>
  );
}
