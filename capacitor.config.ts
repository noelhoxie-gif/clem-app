import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.clem.closet",
  appName: "Clem",
  webDir: "dist/client",
  // Matches --background in src/styles.css so the WebView never flashes black/white before the page paints.
  backgroundColor: "#F2EDE6",
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    // __root.tsx keeps the status bar outside the WebView with dark text (Style.Light);
    // the plugin's default black background would hide that text.
    StatusBar: {
      overlaysWebView: false,
      style: "LIGHT",
      backgroundColor: "#F2EDE6",
    },
  },
};

export default config;
