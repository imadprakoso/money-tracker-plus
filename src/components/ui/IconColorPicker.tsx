"use client";

import React, { useState } from "react";
import { Check, type LucideIcon } from "lucide-react";
import { useApp } from "@/components/Providers";
import { Tile } from "@/components/ui/Tile";
import {
  CATEGORY_ICON_IDS,
  CATEGORY_ICON_MAP,
  CATEGORY_PALETTE,
  type CanonicalIconId,
  type PaletteColor,
} from "@/components/categories/category-icons";

export function IconColorPicker({
  name,
  onNameChange,
  icon,
  onIconChange,
  color,
  onColorChange,
  resolveVisual,
  nameLabel,
  nameInputName,
  namePlaceholder,
  emptyPreviewName,
  previewTestId,
  readOnlyName = false,
}: {
  name: string;
  onNameChange: (next: string) => void;
  icon: string;
  onIconChange: (nextIcon: CanonicalIconId) => void;
  color: string;
  onColorChange: (nextColor: PaletteColor) => void;
  resolveVisual: (
    iconName: string,
    colorName: string,
    itemName: string
  ) => { iconKey: CanonicalIconId; icon: LucideIcon; color: PaletteColor };
  nameLabel: string;
  nameInputName: string;
  namePlaceholder: string;
  emptyPreviewName: string;
  previewTestId: string;
  readOnlyName?: boolean;
}) {
  const { t } = useApp();
  const [query, setQuery] = useState("");
  const resolved = resolveVisual(icon, color, name);

  const choices = CATEGORY_ICON_IDS.filter((id) =>
    `${id} ${t(id)}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3" aria-live="polite">
        <Tile
          circle
          icon={resolved.icon}
          color={resolved.color}
          testId={previewTestId}
        />
        <div className="min-w-0">
          <p className="text-xs text-secondary">{t("Pratinjau")}</p>
          <p className="break-words font-medium">
            {name.trim() || t(emptyPreviewName)}
          </p>
        </div>
      </div>

      <label className="field">
        <span>{t(nameLabel)}</span>
        <input
          name={nameInputName}
          className="control"
          required
          maxLength={100}
          readOnly={readOnlyName}
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={t(namePlaceholder)}
        />
      </label>

      <fieldset>
        <legend className="mb-2 text-sm text-secondary">{t("Warna ikon")}</legend>
        <div className="flex flex-wrap gap-1">
          {CATEGORY_PALETTE.map((entry) => {
            const active = entry.id === resolved.color;
            return (
              <button
                key={entry.id}
                type="button"
                data-color-swatch={entry.id}
                className="grid size-11 place-items-center rounded-full"
                aria-pressed={active}
                aria-label={t(entry.labelId)}
                onClick={() => onColorChange(entry.id)}
              >
                <span
                  style={{ backgroundColor: `var(--${entry.id})` }}
                  className={`grid size-8 place-items-center rounded-full text-card ${
                    active ? "ring-2 ring-foreground ring-offset-2 ring-offset-card" : ""
                  }`}
                >
                  {active && <Check size={17} aria-hidden="true" />}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="field">
        <span>{t("Cari ikon")}</span>
        <input
          className="control"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("Kopi, buku, pesawat…")}
        />
      </label>

      <div
        className="grid max-h-44 grid-cols-[repeat(auto-fit,minmax(44px,1fr))] gap-1 overflow-y-auto rounded-2xl border p-1.5"
        style={{ borderColor: "color-mix(in srgb, var(--card-border) 50%, transparent)" }}
      >
        {choices.map((id) => {
          const IconComp = CATEGORY_ICON_MAP[id].icon;
          const active = resolved.iconKey === id;
          return (
            <button
              key={id}
              type="button"
              className={`grid h-11 place-items-center rounded-2xl ${
                active ? "border bg-muted text-foreground" : "text-secondary hover:bg-muted"
              }`}
              style={active ? { color: `var(--${resolved.color})` } : undefined}
              aria-pressed={active}
              title={t(id)}
              aria-label={t(id)}
              onClick={() => onIconChange(id)}
            >
              <IconComp size={20} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      {!choices.length && (
        <p role="status" className="text-sm text-secondary">
          {t("Ikon tidak ditemukan.")}
        </p>
      )}
    </div>
  );
}
