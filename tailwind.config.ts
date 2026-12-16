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
        line: "var(--card-border)",
        muted: "var(--muted)",
        mutedForeground: "var(--muted-foreground)",
        secondary: "var(--muted-foreground)",
        primary: "var(--primary)",
        primaryHover: "var(--primary-hover)",
        primaryForeground: "var(--primary-foreground)",
        onprimary: "var(--primary-foreground)",
        active: "var(--active)",
        income: "var(--income-text)",
        expense: "var(--expense-text)",
        highlight: "var(--highlight)",
      },
      borderRadius: {
        card: "24px",
        badge: "18px",
      },
      fontSize: {
        balance: ["32px", "1.25"],
      },
    },
  },
  plugins: [],
};

export default config;
