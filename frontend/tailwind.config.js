/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#070D1A",
          900: "#0B1324",
          800: "#111B30",
          700: "#1A2742",
        },
      },
    },
  },
  plugins: [],
};
