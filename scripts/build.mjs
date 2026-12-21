import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as bundle } from 'esbuild';
import sharp from 'sharp';
import { renderStaticContent } from './render-static-content.mjs';
import {
  contentFiles,
  readAndValidateContent,
  readAndValidateSchedule,
  scheduleFiles,
  validateReferencedImages
} from './validate-content.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(rootDir, 'dist');
const uploadDir = path.join(rootDir, 'images', 'activity-uploads');
const optimizedPublicDir = '/images/activity-optimized';
const optimizedOutputDir = path.join(outputDir, optimizedPublicDir.slice(1));
const thumbPublicDir = '/images/activity-thumbs';
const thumbWidth = 800;
const maxUploadBytes = 15 * 1024 * 1024;
const maxInputPixels = 40_000_000;
const allowedUploadFormats = new Set(['jpeg', 'png', 'webp']);

const staticEntries = [
  'index.html',
  'latest_version.json',
  'robots.txt',
  'sitemap.xml',
  'css',
  'js',
  'images/optimized',
  'stayup',
  'firehawks',
  'activities',
  'dashboard',
  'admin'
];

function safeBaseName(filename) {
  return path.basename(filename, path.extname(filename))
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'activity';
}

async function copyStaticFiles() {
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  for (const entry of staticEntries) {
    const source = path.join(rootDir, entry);
    const destination = path.join(outputDir, entry);
    await cp(source, destination, {
      recursive: true,
      filter: (sourcePath) => !sourcePath.startsWith(uploadDir)
    });
  }
}

// 3D 장면을 three.js와 함께 묶습니다. 공통 코드는 네 페이지가 나눠 씁니다.
async function bundleScenes() {
  await bundle({
    entryPoints: ['home', 'stayup', 'firehawks', 'activities'].map((name) => path.join(rootDir, 'scenes', `${name}.js`)),
    outdir: path.join(outputDir, 'js', 'scenes'),
    bundle: true,
    splitting: true,
    minify: true,
    format: 'esm',
    target: ['es2022'],
    legalComments: 'inline'
  });
}

async function optimizeUploadedImage(publicPath) {
  const relativePath = publicPath.replace(/^\//, '');
  const sourcePath = path.join(rootDir, relativePath);
  const [resolvedUploadDir, resolvedSourcePath, sourceStats] = await Promise.all([
    realpath(uploadDir),
    realpath(sourcePath),
    stat(sourcePath)
  ]);
  if (!resolvedSourcePath.startsWith(`${resolvedUploadDir}${path.sep}`)) {
    throw new Error(`Activity image is outside the upload directory: ${publicPath}`);
  }
  if (!sourceStats.isFile() || sourceStats.size < 1 || sourceStats.size > maxUploadBytes) {
    throw new Error(`Activity image must be a regular file up to 15MB: ${publicPath}`);
  }

  const sourceBuffer = await readFile(sourcePath);
  const sharpOptions = {
    failOn: 'error',
    limitInputPixels: maxInputPixels
  };
  const metadata = await sharp(sourceBuffer, sharpOptions).metadata();
  if (!allowedUploadFormats.has(metadata.format)) {
    throw new Error(`Activity image format must be JPEG, PNG, or WebP: ${publicPath}`);
  }
  const digest = createHash('sha256').update(sourceBuffer).digest('hex').slice(0, 10);
  const outputName = `${safeBaseName(sourcePath)}-${digest}.webp`;
  const outputPath = path.join(optimizedOutputDir, outputName);

  await mkdir(optimizedOutputDir, { recursive: true });
  const result = await sharp(sourceBuffer, sharpOptions)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 })
    .toFile(outputPath);

  return {
    image: `${optimizedPublicDir}/${outputName}`,
    imageWidth: result.width,
    imageHeight: result.height
  };
}

// 목록과 3D 화면에 쓰는 작은 사진. 원래 크기는 크게 볼 때만 불러옵니다.
async function createThumbnail(publicPath) {
  const uploaded = publicPath.startsWith(`${optimizedPublicDir}/`);
  const source = await readFile(path.join(uploaded ? outputDir : rootDir, publicPath.slice(1)));
  const digest = createHash('sha256').update(source).digest('hex').slice(0, 10);
  const name = `${safeBaseName(publicPath)}-${digest}.webp`;
  const thumbnail = await sharp(source, { failOn: 'error', limitInputPixels: maxInputPixels })
    .rotate()
    .resize({ width: thumbWidth, withoutEnlargement: true })
    .webp({ quality: 74, effort: 5 })
    .toBuffer();
  if (thumbnail.length >= source.length) return publicPath;
  const thumbDir = path.join(outputDir, thumbPublicDir.slice(1));
  await mkdir(thumbDir, { recursive: true });
  await writeFile(path.join(thumbDir, name), thumbnail);
  return `${thumbPublicDir}/${name}`;
}

async function optimizeActivityImage(item) {
  if (!item.image.startsWith('/images/activity-uploads/')) return { ...item };
  return { ...item, ...await optimizeUploadedImage(item.image) };
}

async function buildContent() {
  await mkdir(path.join(outputDir, 'data'), { recursive: true });

  for (const fileConfig of contentFiles) {
    const { content } = await readAndValidateContent(fileConfig);
    await validateReferencedImages(content);

    const builtActivities = [];
    for (const activity of content.activities.filter(item => item.published === true)) {
      const built = await optimizeActivityImage(activity);
      built.thumb = await createThumbnail(built.image);
      if (activity.photos) {
        built.photos = [];
        for (const photo of activity.photos) built.photos.push(await optimizeActivityImage(photo));
      }
      builtActivities.push(built);
    }

    const outputContent = { ...content, activities: builtActivities };
    const outputPath = path.join(outputDir, fileConfig.path);
    await writeFile(outputPath, `${JSON.stringify(outputContent, null, 2)}\n`);
  }

  for (const fileConfig of scheduleFiles) {
    const { content } = await readAndValidateSchedule(fileConfig);
    const outputContent = {
      ...content,
      schedules: content.schedules.filter(item => item.published === true)
    };
    const outputPath = path.join(outputDir, fileConfig.path);
    await writeFile(outputPath, `${JSON.stringify(outputContent, null, 2)}\n`);
  }
}

async function main() {
  await copyStaticFiles();
  await bundleScenes();
  await buildContent();
  await renderStaticContent(outputDir);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
