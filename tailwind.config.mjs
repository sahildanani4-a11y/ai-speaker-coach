/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      colors: {
        obsidian: '#0B0B0D',
        surface: {
          1: '#121215',
          2: '#18181C',
          3: '#1F1F24',
        },
        alabaster: '#F4F1EA',
        stone: {
          muted: '#A3A09A',
          dim: '#6E6C67',
        },
        copper: {
          DEFAULT: '#E59A4B',
          soft: '#F0A854',
        },
        tally: '#E5484D',
      },
    },
  },
  plugins: [],
};
