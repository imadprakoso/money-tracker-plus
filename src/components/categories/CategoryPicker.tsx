"use client";

import React from "react";
import { IconColorPicker } from "@/components/ui/IconColorPicker";
import {
  resolveCategoryVisual,
  type PaletteColor,
} from "./category-icons";

export function CategoryPicker({
  name,
  onNameChange,
  icon,
  onIconChange,
  color,
  onColorChange,
  namePlaceholder = "Contoh: Kesehatan",
  readOnlyName = false,
}: {
  name: string;
  onNameChange: (next: string) => void;
  icon: string;
  onIconChange: (nextIcon: string) => void;
  color: string;
  onColorChange: (nextColor: PaletteColor) => void;
  namePlaceholder?: string;
  readOnlyName?: boolean;
}) {
  return (
    <IconColorPicker
      name={name}
      onNameChange={onNameChange}
      icon={icon}
      onIconChange={onIconChange}
      color={color}
      onColorChange={onColorChange}
      resolveVisual={(i, c, n) => resolveCategoryVisual(i, c, n)}
      nameLabel="Nama kategori"
      nameInputName="category_name"
      namePlaceholder={namePlaceholder}
      emptyPreviewName="Kategori baru"
      previewTestId="category-preview-tile"
      readOnlyName={readOnlyName}
    />
  );
}
