import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "var(--ink)",
        green: "var(--green)",
        mint: "var(--mint)",
        yes: "var(--yes)",
        "yes-bg": "var(--yes-bg)",
        no: "var(--no)",
        "no-bg": "var(--no-bg)",
        background: "var(--bg)",
        surface: "var(--surface)",
        foreground: "var(--text)",
        muted: "var(--muted)",
        line: "var(--line)",
        field: "var(--field)",
      },
      borderRadius: {
        card: "var(--radius-card)",
        control: "var(--radius-control)",
        sheet: "var(--radius-sheet)",
      },
      fontFamily: {
        sans: ["Schibsted Grotesk", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
} satisfies Config;
