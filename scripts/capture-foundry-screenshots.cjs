const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "..");
const types = {
  html: "text/html",
  js: "application/javascript",
  css: "text/css",
  json: "application/json",
  png: "image/png"
};

const server = http.createServer((req, res) => {
  try {
    const rawUrl = req.url.split("?")[0];
    const filePath = path.join(root, rawUrl.replace(/^\//, ""));
    if (!filePath.startsWith(root) || !fs.existsSync(filePath)) {
      res.writeHead(404);
      return res.end();
    }
    const ext = filePath.split(".").pop();
    res.writeHead(200, { "Content-Type": types[ext] || "text/plain" });
    res.end(fs.readFileSync(filePath));
  } catch {
    res.writeHead(500);
    res.end();
  }
});

(async () => {
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined),
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"]
    });

    const resolutions = [
      { width: 1440, height: 900, name: "foundry-1440x900.png" },
      { width: 1280, height: 720, name: "foundry-1280x720.png" }
    ];

    for (const res of resolutions) {
      const page = await browser.newPage({ viewport: { width: res.width, height: res.height } });
      await page.goto(base + "/foundry/index.html");
      await page.waitForSelector("#assembly-view[data-ready=true]");

      // Enable led1 inside enclosure and auto-pack
      await page.locator("#inside-led1").check();
      await page.locator("#fit-led1-w").fill("4");
      await page.locator("#fit-led1-w").press("Tab");
      await page.locator("#pack").click();
      await page.waitForTimeout(300);

      const targetPath = path.join(root, "screenshots", res.name);
      await page.screenshot({ path: targetPath, fullPage: false });
      console.log(`Saved screenshot: ${res.name} (${res.width}x${res.height})`);
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
