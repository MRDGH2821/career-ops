import { chromium } from "playwright-core";

/**
 * Launch headless Chrome for web form tests, honoring CAREER_OPS_TEST_CHROME_PATH
 * when running inside the Nix dev shell where Chrome is not at /opt/google/chrome/chrome.
 */
export function launchChrome() {
  return chromium.launch({
    channel: "chrome",
    executablePath: process.env.CAREER_OPS_TEST_CHROME_PATH,
    headless: true,
  });
}
