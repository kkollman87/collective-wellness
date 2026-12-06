import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const webDir = process.cwd();
const apiDir = path.join(webDir, 'src', 'app', 'api');
const tempApiDir = path.resolve(webDir, '..', 'api_temp_backup');
const nextConfigPath = path.join(webDir, 'next.config.ts');
const nextConfigBackup = path.join(webDir, 'next.config.bak');
const androidTsConfigPath = path.join(webDir, 'tsconfig.android.json');
const outDir = path.join(webDir, 'out');
const androidAssetsDir = path.resolve(
  webDir,
  '..',
  'android',
  'Collective_Wellness_Android_Project',
  'app',
  'src',
  'main',
  'assets'
);

const originalNextConfig = fs.readFileSync(nextConfigPath, 'utf8');
fs.writeFileSync(nextConfigBackup, originalNextConfig, 'utf8');

try {
  console.log('1. Parking src/app/api outside web/ for static export...');
  if (fs.existsSync(tempApiDir)) fs.rmSync(tempApiDir, { recursive: true, force: true });
  if (fs.existsSync(apiDir)) fs.renameSync(apiDir, tempApiDir);

  console.log('2. Writing temporary static export next.config.ts and tsconfig.android.json...');
  fs.writeFileSync(
    androidTsConfigPath,
    JSON.stringify({ extends: './tsconfig.json', exclude: ['node_modules', 'tests'] }, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    nextConfigPath,
    'import type { NextConfig } from "next";\n\nconst nextConfig: NextConfig = {\n  output: "export",\n  images: { unoptimized: true },\n  typescript: { tsconfigPath: "tsconfig.android.json" },\n};\n\nexport default nextConfig;\n',
    'utf8'
  );

  console.log('3. Building static Next.js bundle...');
  fs.rmSync(path.join(webDir, '.next'), { recursive: true, force: true });
  fs.rmSync(outDir, { recursive: true, force: true });
  execSync('npx next build', { stdio: 'inherit' });

  console.log('4. Copying static build into Android Studio assets...');
  fs.mkdirSync(androidAssetsDir, { recursive: true });
  fs.cpSync(outDir, androidAssetsDir, { recursive: true, force: true });

  console.log('5. Cleaning up temporary out/ folder...');
  fs.rmSync(outDir, { recursive: true, force: true });
  console.log('SUCCESS: Android offline assets synced cleanly!');
} finally {
  console.log('Restoring server next.config.ts and src/app/api...');
  if (fs.existsSync(tempApiDir) && !fs.existsSync(apiDir)) {
    fs.renameSync(tempApiDir, apiDir);
  }
  if (fs.existsSync(nextConfigBackup)) {
    fs.copyFileSync(nextConfigBackup, nextConfigPath);
    fs.rmSync(nextConfigBackup, { force: true });
  }
  if (fs.existsSync(androidTsConfigPath)) {
    fs.rmSync(androidTsConfigPath, { force: true });
  }
}
