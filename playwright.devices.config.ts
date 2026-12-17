import { defineConfig, devices } from "@playwright/test";

/**
 * Cross-device audit: every page on iPhone, Android, iPad and desktop
 * browsers, against a running stack with seeded data (see e2e/devices).
 * CI runs it in the "devices" job; locally start the stack, then:
 *   E2E_BASE_URL=http://localhost:3000 npx playwright test -c playwright.devices.config.ts
 */
const phone = { testIgnore: /\.setup\.ts$/, dependencies: ["setup"] };

export default defineConfig({
  testDir: "./e2e/devices",
  fullyParallel: false,
  workers: process.env.CI ? 4 : 2,
  retries: 0,
  timeout: 90_000,
  reporter: [["list"], ["json", { outputFile: "device-results/report.json" }]],
  outputDir: "device-results/test-output",
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    screenshot: "off",
    trace: "off",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    { name: "setup", testMatch: /seed\.setup\.ts$/, use: { ...devices["Desktop Chrome"] } },
    // Phones first: most visitors are on phones
    { name: "iphone-15-safari", use: { ...devices["iPhone 15"] }, ...phone },
    { name: "iphone-se-safari", use: { ...devices["iPhone SE (3rd gen)"] }, ...phone },
    {
      // TikTok and Instagram open links in their own iPhone browser (WebKit)
      name: "iphone-tiktok-inapp",
      use: {
        ...devices["iPhone 13"],
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_39.5.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US",
      },
      ...phone,
    },
    { name: "android-pixel-chrome", use: { ...devices["Pixel 7"] }, ...phone },
    {
      name: "android-samsung-internet",
      use: {
        ...devices["Galaxy S9+"],
        userAgent:
          "Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
      },
      ...phone,
    },
    { name: "ipad-safari", use: { ...devices["iPad Mini"] }, ...phone },
    { name: "windows-edge", use: { ...devices["Desktop Edge"], channel: "msedge" }, ...phone },
    { name: "windows-chrome", use: { ...devices["Desktop Chrome"] }, ...phone },
    { name: "mac-safari", use: { ...devices["Desktop Safari"] }, ...phone },
  ],
});
