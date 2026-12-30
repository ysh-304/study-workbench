import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.studyworkbench.app',
  appName: '学习工作台',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#f7f8fa',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#0284c7',
    },
  },
};

export default config;
