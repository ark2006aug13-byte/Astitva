import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        heading: ["var(--font-space-grotesk)", "sans-serif"],
        sans: ["var(--font-inter)", "sans-serif"],
      },
      colors: {
        // Remap the existing brand utility classes from cool cyan/magenta to a soft, warm coral palette.
        cyan: {
          50: "#FFF8F6",
          100: "#FDEDE9",
          200: "#F8D8D1",
          300: "#F0B9AF",
          400: "#E18F82",
          500: "#D27466",
          600: "#BD5D52",
          700: "#9F4940",
          800: "#823C36",
          900: "#6D332F",
          950: "#431B19",
        },
        fuchsia: {
          50: "#FFF8F7",
          100: "#F9EDEF",
          200: "#F1D8DB",
          300: "#E3B8BE",
          400: "#CE8E98",
          500: "#B9707B",
          600: "#A75460",
          700: "#8F404D",
          800: "#733641",
          900: "#602D38",
          950: "#3A1922",
        },
        rose: {
          50: "#FFF8F7",
          100: "#FCEBED",
          200: "#F3D2D5",
          300: "#E5B2B8",
          400: "#D18B93",
          500: "#C16B74",
          600: "#B64E55",
          700: "#963B43",
          800: "#77343B",
          900: "#612B31",
          950: "#3A181D",
        },
        purple: {
          50: "#FBF6F7",
          100: "#F5E9EC",
          200: "#EBD4DA",
          300: "#DAB9C2",
          400: "#C197A4",
          500: "#A47482",
          600: "#8E5B69",
          700: "#754651",
          800: "#5F3943",
          900: "#4E3039",
          950: "#2F1A21",
        },
        sky: {
          50: "#FFF8F6",
          100: "#FDEDE9",
          200: "#F8D8D1",
          300: "#F0B9AF",
          400: "#E18F82",
          500: "#D27466",
          600: "#BD5D52",
          700: "#9F4940",
          800: "#823C36",
          900: "#6D332F",
          950: "#431B19",
        },
        slate: {
          50: "#FCF9F8",
          100: "#F5EFED",
          200: "#E9DEDB",
          300: "#D4C4C0",
          400: "#AA9691",
          500: "#83736F",
          600: "#6B5B57",
          700: "#514340",
          800: "#3B302E",
          900: "#2B2220",
          950: "#191211",
        },
        bg: "var(--bg)",
        surface: "var(--surface)",
        "surface-2": "var(--surface-2)",
        border: "var(--border)",
        "text-1": "var(--text-1)",
        "text-2": "var(--text-2)",
        "text-3": "var(--text-3)",
        primary: {
          DEFAULT: "var(--primary)",
          soft: "var(--primary-soft)",
        },
        secondary: {
          DEFAULT: "var(--secondary)",
          soft: "var(--secondary-soft)",
        },
        success: {
          DEFAULT: "var(--success)",
          soft: "var(--success-soft)",
        },
        warning: {
          DEFAULT: "var(--warning)",
          soft: "var(--warning-soft)",
        },
        danger: {
          DEFAULT: "var(--danger)",
          soft: "var(--danger-soft)",
        },
        brand: {
          cyan: "#BD5D52",
          fuchsia: "#A75460",
          coral: "#BD5D52",
          rose: "#A75460",
        },
        background: "var(--bg)",
        foreground: "var(--text-1)",
        skeleton: "var(--surface-2)",
        input: "var(--surface)",
      },
      borderRadius: {
        DEFAULT: "0.5rem",
        card: "1rem",
        "2xl": "1rem",
      },
      boxShadow: {
        sm: "0 2px 8px 0 rgba(75, 43, 39, 0.045)",
        card: "0 2px 8px 0 rgba(75, 43, 39, 0.045)",
        input: [
          "0px 1px 2px 0px rgba(75, 43, 39, 0.04)",
          "0px 0px 0px 1px rgba(239, 223, 219, 1)",
        ].join(", "),
      },
      animation: {
        ripple: "ripple 2s ease calc(var(--i, 0) * 0.2s) infinite",
        orbit: "orbit calc(var(--duration) * 1s) linear infinite",
      },
      keyframes: {
        ripple: {
          "0%, 100%": { transform: "translate(-50%, -50%) scale(1)" },
          "50%": { transform: "translate(-50%, -50%) scale(0.9)" },
        },
        orbit: {
          "0%": {
            transform:
              "rotate(0deg) translateY(calc(var(--radius) * 1px)) rotate(0deg)",
          },
          "100%": {
            transform:
              "rotate(360deg) translateY(calc(var(--radius) * 1px)) rotate(-360deg)",
          },
        },
      },
    },
  },
  plugins: [],
};

export default config;
