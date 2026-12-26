import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The app holds the finished pages itself (`npx vite build --mode ios` writes them to dist-ios/); nothing here points to a remote
 * page. The bundle id in the Xcode project is a stand-in for the simulator until luis has chosen the lasting one.
 */
const config: CapacitorConfig = {
  appId: 'app.pokerclub.test',
  appName: 'Poker Club',
  webDir: 'dist-ios',
  backgroundColor: '#0B0D11',
  ios: { contentInset: 'never', scrollEnabled: false, preferredContentMode: 'mobile' },
  plugins: {
    PushNotifications: { presentationOptions: [] },
    // Light text on the dark room; without it the status bar would follow the phone.
    SystemBars: { style: 'DARK' },
  },
};

export default config;
