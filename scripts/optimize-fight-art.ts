import { copyFile, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { plantFightRoster } from '../src/lib/plantFightData';

const publicArtDirectory = join(process.cwd(), 'public', 'fight-art');
const archiveDirectory = join(process.cwd(), 'artifacts', 'plant-fight', 'originals', 'fight-art');
const archiveOriginals = process.argv.includes('--archive-originals');
const quality = 95;
const alphaQuality = 100;
const effort = 3;

await mkdir(publicArtDirectory, { recursive: true });
await mkdir(archiveDirectory, { recursive: true });

const webpFiles = [
  ...plantFightRoster.map(({ spriteSheet }) => spriteSheet.file),
  'arena-pixel.webp',
];
const uniqueWebpFiles = [...new Set(webpFiles)];
if (uniqueWebpFiles.length !== 16 || uniqueWebpFiles.some((file) => !file.endsWith('.webp'))) {
  throw new Error('格鬥素材清單必須包含 15 張角色圖集和 1 張舞台 WebP。');
}

async function preserveOriginal(file: string) {
  const sourceName = file.replace(/\.webp$/i, '.png');
  const publicSource = join(publicArtDirectory, sourceName);
  const archivedSource = join(archiveDirectory, sourceName);
  const sourcePath = existsSync(publicSource) ? publicSource : archivedSource;
  if (!existsSync(sourcePath)) throw new Error(`找不到原始 PNG：${sourceName}`);

  if (!existsSync(archivedSource)) await copyFile(sourcePath, archivedSource);
  const sourceManifest = `${sourcePath}.json`;
  const archivedManifest = `${archivedSource}.json`;
  if (!existsSync(archivedManifest) && existsSync(sourceManifest)) await copyFile(sourceManifest, archivedManifest);
  if (!existsSync(archivedManifest)) throw new Error(`找不到原始素材來源紀錄：${sourceName}.json`);

  return { sourceName, sourcePath: archivedSource, manifestPath: archivedManifest };
}

let sourceBytes = 0;
let outputBytes = 0;
for (const file of uniqueWebpFiles) {
  const { sourceName, sourcePath, manifestPath } = await preserveOriginal(file);
  const sourceManifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
  const outputPath = join(publicArtDirectory, file);
  const output = await sharp(sourcePath)
    .webp({ quality, alphaQuality, effort })
    .toBuffer();
  const metadata = await sharp(output).metadata();
  if (metadata.format !== 'webp' || !metadata.width || !metadata.height) {
    throw new Error(`${file} 轉檔後無法解碼。`);
  }

  await writeFile(outputPath, output);
  const manifest = {
    ...sourceManifest,
    sourceFile: `artifacts/plant-fight/originals/fight-art/${sourceName}`,
    outputFile: file,
    conversion: {
      format: 'WebP',
      encoder: `Sharp ${sharp.versions.sharp} / libwebp ${sharp.versions.webp}`,
      quality,
      alphaQuality,
      effort,
      purpose: '保留像素角色與透明邊緣的發布用圖集；原始 PNG 與生成 prompt 保存在 artifacts。',
    },
  };
  await writeFile(`${outputPath}.json`, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const originalSize = (await stat(sourcePath)).size;
  sourceBytes += originalSize;
  outputBytes += output.length;
  console.log(`${sourceName}: ${originalSize.toLocaleString()} → ${output.length.toLocaleString()} bytes`);
}

if (archiveOriginals) {
  const pngFiles = (await readdir(publicArtDirectory)).filter((file) => file.toLowerCase().endsWith('.png'));
  for (const file of pngFiles) {
    const source = join(publicArtDirectory, file);
    const archived = join(archiveDirectory, file);
    if (!existsSync(archived)) await copyFile(source, archived);
    const sourceManifest = `${source}.json`;
    const archivedManifest = `${archived}.json`;
    if (existsSync(sourceManifest) && !existsSync(archivedManifest)) await copyFile(sourceManifest, archivedManifest);
  }

  for (const file of pngFiles) {
    const source = join(publicArtDirectory, file);
    await unlink(source);
    const manifest = `${source}.json`;
    if (existsSync(manifest)) await unlink(manifest);
  }
}

const reduction = sourceBytes ? Math.round((1 - outputBytes / sourceBytes) * 100) : 0;
console.log(`格鬥素材最佳化完成：16 個 WebP，${sourceBytes.toLocaleString()} → ${outputBytes.toLocaleString()} bytes（減少 ${reduction}%）。`);
if (archiveOriginals) console.log(`原始 PNG 和來源紀錄已保存在 ${archiveDirectory}。`);
