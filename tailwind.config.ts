import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        card: "var(--card)",
        cardBorder: "var(--card-border)",
        muted: "var(--muted)",
        mutedForeground: "var(--muted-foreground)",
        primary: "var(--primary)",
        primaryForeground: "var(--primary-foreground)",
      },
    },
  },
  plugins: [],
};

export default config;
