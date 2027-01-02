import type { Config } from 'tailwindcss';

const opsVar = (name: string) => `rgb(var(--ops-${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: [
    './src/**/*.{js,ts,jsx,tsx,mdx}',
    '../../packages/ui/src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        ops: {
          bg: opsVar('bg'),
          surface: opsVar('surface'),
          'surface-muted': opsVar('surface-muted'),
          border: opsVar('border'),
          'border-strong': opsVar('border-strong'),
          'border-hover': opsVar('border-hover'),
          text: opsVar('text'),
          'text-strong': opsVar('text-strong'),
          'text-soft': opsVar('text-soft'),
          'text-secondary': opsVar('text-secondary'),
          muted: opsVar('muted'),
          subtle: opsVar('subtle'),
          faint: opsVar('faint'),
          accent: opsVar('accent'),
          'accent-soft': opsVar('accent-soft'),
          'accent-deep': opsVar('accent-deep'),
          'accent-bg': opsVar('accent-bg'),
          'accent-border': opsVar('accent-border'),
          success: opsVar('success'),
          'success-soft': opsVar('success-soft'),
          'success-text': opsVar('success-text'),
          'success-bg': opsVar('success-bg'),
          'success-border': opsVar('success-border'),
          danger: opsVar('danger'),
          'danger-soft': opsVar('danger-soft'),
          'danger-deep': opsVar('danger-deep'),
          'danger-bg': opsVar('danger-bg'),
          'danger-border': opsVar('danger-border'),
          rose: opsVar('rose'),
          info: opsVar('info'),
          'info-soft': opsVar('info-soft'),
          'info-bg': opsVar('info-bg'),
          'info-border': opsVar('info-border'),
        },
      },
    },
  },
  plugins: [],
};

export default config;
