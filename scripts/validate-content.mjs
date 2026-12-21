import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const contentFiles = [
  { path: 'data/stayup-activities.json', team: 'stayup' },
  { path: 'data/firehawks-activities.json', team: 'firehawks' }
];

export const scheduleFiles = [
  { path: 'data/firehawks-schedules.json', team: 'firehawks' }
];

const datePattern = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validateDate(value, label, required = true) {
  if (!value && !required) return;
  assert(typeof value === 'string' && datePattern.test(value), `${label} must use YYYY, YYYY-MM, or YYYY-MM-DD.`);
  const [year, month = 1, day = 1] = value.split('-').map(Number);
  assert(year >= 1900 && year <= 2100, `${label} year is out of range.`);
  assert(month >= 1 && month <= 12, `${label} month is out of range.`);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  assert(
    day >= 1
      && parsed.getUTCFullYear() === year
      && parsed.getUTCMonth() === month - 1
      && parsed.getUTCDate() === day,
    `${label} is not a valid date.`
  );
}

function dateBoundary(value, usePeriodEnd) {
  const [year, rawMonth, rawDay] = value.split('-').map(Number);
  const month = rawMonth || (usePeriodEnd ? 12 : 1);
  const day = rawDay || (usePeriodEnd ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 1);
  return Date.UTC(year, month - 1, day);
}

function validateImagePath(value, label) {
  assert(typeof value === 'string' && value.startsWith('/images/'), `${label} must start with /images/.`);
  const decoded = decodeURIComponent(value);
  assert(!decoded.includes('..') && !decoded.includes('\\'), `${label} contains an unsafe path.`);
  assert(/\.(?:avif|gif|jpe?g|png|webp)$/i.test(value), `${label} must reference an image file.`);
  assert(value.length <= 300, `${label} is too long.`);
}

export async function readAndValidateContent(fileConfig) {
  const absolutePath = path.join(rootDir, fileConfig.path);
  const raw = await readFile(absolutePath, 'utf8');
  const content = JSON.parse(raw);

  assert(content && typeof content === 'object', `${fileConfig.path} must contain an object.`);
  assert(content.team === fileConfig.team, `${fileConfig.path} team must be ${fileConfig.team}.`);
  assert(Array.isArray(content.activities), `${fileConfig.path} activities must be an array.`);

  const ids = new Set();
  content.activities.forEach((activity, index) => {
    const label = `${fileConfig.path} activities[${index}]`;
    assert(activity && typeof activity === 'object', `${label} must be an object.`);

    assert(
      typeof activity.id === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(activity.id),
      `${label}.id must use lowercase letters, numbers, and hyphens.`
    );
    assert(!ids.has(activity.id), `${label}.id must be unique.`);
    ids.add(activity.id);

    validateDate(activity.date, `${label}.date`);
    validateDate(activity.endDate, `${label}.endDate`, false);
    if (activity.endDate) {
      assert(
        dateBoundary(activity.endDate, true) >= dateBoundary(activity.date, false),
        `${label}.endDate cannot be before date.`
      );
    }

    ['category', 'title', 'description', 'image', 'imageAlt'].forEach((field) => {
      assert(typeof activity[field] === 'string' && activity[field].trim(), `${label}.${field} is required.`);
    });
    assert(activity.category.length <= 60, `${label}.category is too long.`);
    assert(activity.title.length <= 140, `${label}.title is too long.`);
    assert(activity.description.length <= 600, `${label}.description is too long.`);
    assert(activity.imageAlt.length <= 180, `${label}.imageAlt is too long.`);

    validateImagePath(activity.image, `${label}.image`);
    assert(typeof activity.published === 'boolean', `${label}.published must be true or false.`);

    const hasImageWidth = activity.imageWidth !== undefined && activity.imageWidth !== null && activity.imageWidth !== '';
    const hasImageHeight = activity.imageHeight !== undefined && activity.imageHeight !== null && activity.imageHeight !== '';
    if (hasImageWidth) {
      assert(Number.isInteger(activity.imageWidth) && activity.imageWidth > 0, `${label}.imageWidth must be a positive integer.`);
    }
    if (hasImageHeight) {
      assert(Number.isInteger(activity.imageHeight) && activity.imageHeight > 0, `${label}.imageHeight must be a positive integer.`);
    }
    assert(hasImageWidth === hasImageHeight, `${label}.imageWidth and imageHeight must be provided together.`);
    if (!activity.image.startsWith('/images/activity-uploads/')) {
      assert(hasImageWidth && hasImageHeight, `${label} must include imageWidth and imageHeight for an existing image.`);
    }
    if (activity.photos !== undefined) {
      assert(Array.isArray(activity.photos) && activity.photos.length <= 9, `${label}.photos must be a list of up to 9 extra photos.`);
      activity.photos.forEach((photo, position) => {
        const photoLabel = `${label}.photos[${position}]`;
        assert(photo && typeof photo === 'object', `${photoLabel} must be an object.`);
        validateImagePath(photo.image, `${photoLabel}.image`);
        assert(photo.imageAlt === undefined || (typeof photo.imageAlt === 'string' && photo.imageAlt.length <= 180), `${photoLabel}.imageAlt must be a string up to 180 characters.`);
        for (const side of ['imageWidth', 'imageHeight']) {
          assert(Number.isInteger(photo[side]) && photo[side] > 0, `${photoLabel}.${side} must be a positive integer.`);
        }
      });
    }
    if (activity.order !== undefined) {
      assert(Number.isInteger(activity.order) && activity.order >= 0, `${label}.order must be a non-negative integer.`);
    }
    if (activity.displayDate !== undefined) {
      assert(typeof activity.displayDate === 'string' && activity.displayDate.trim() && activity.displayDate.length <= 40, `${label}.displayDate must be a non-empty string up to 40 characters.`);
    }
    if (activity.badge !== undefined) {
      assert(typeof activity.badge === 'string' && activity.badge.trim() && activity.badge.length <= 50, `${label}.badge must be a non-empty string up to 50 characters.`);
    }
    if (activity.badgeTone !== undefined) {
      assert(['default', 'muted'].includes(activity.badgeTone), `${label}.badgeTone must be default or muted.`);
    }
  });

  return { absolutePath, content };
}

export async function readAndValidateSchedule(fileConfig) {
  const absolutePath = path.join(rootDir, fileConfig.path);
  const raw = await readFile(absolutePath, 'utf8');
  const content = JSON.parse(raw);

  assert(content && typeof content === 'object', `${fileConfig.path} must contain an object.`);
  assert(content.team === fileConfig.team, `${fileConfig.path} team must be ${fileConfig.team}.`);
  assert(Array.isArray(content.schedules), `${fileConfig.path} schedules must be an array.`);

  const ids = new Set();
  content.schedules.forEach((schedule, index) => {
    const label = `${fileConfig.path} schedules[${index}]`;
    assert(schedule && typeof schedule === 'object', `${label} must be an object.`);
    assert(
      typeof schedule.id === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(schedule.id),
      `${label}.id must use lowercase letters, numbers, and hyphens.`
    );
    assert(!ids.has(schedule.id), `${label}.id must be unique.`);
    ids.add(schedule.id);

    validateDate(schedule.date, `${label}.date`);
    validateDate(schedule.endDate, `${label}.endDate`, false);
    if (schedule.endDate) {
      assert(
        dateBoundary(schedule.endDate, true) >= dateBoundary(schedule.date, false),
        `${label}.endDate cannot be before date.`
      );
    }

    assert(typeof schedule.title === 'string' && schedule.title.trim(), `${label}.title is required.`);
    assert(schedule.title.length <= 140, `${label}.title is too long.`);
    assert(typeof schedule.location === 'string' && schedule.location.trim(), `${label}.location is required.`);
    assert(schedule.location.length <= 120, `${label}.location is too long.`);
    assert(typeof schedule.published === 'boolean', `${label}.published must be true or false.`);

    const optionalStringFields = [
      ['displayDate', 40],
      ['division', 80],
      ['description', 600]
    ];
    optionalStringFields.forEach(([field, maxLength]) => {
      if (schedule[field] === undefined) return;
      assert(
        typeof schedule[field] === 'string'
          && schedule[field].trim()
          && schedule[field].length <= maxLength,
        `${label}.${field} must be a non-empty string up to ${maxLength} characters.`
      );
    });

    if (schedule.order !== undefined) {
      assert(
        Number.isInteger(schedule.order) && schedule.order >= 0 && schedule.order <= 9999,
        `${label}.order must be an integer from 0 to 9999.`
      );
    }
  });

  return { absolutePath, content };
}

async function validateReferencedImage(item, label, imagesRoot) {
  const relativePath = item.image.replace(/^\//, '');
  try {
    const resolvedPath = await realpath(path.join(rootDir, relativePath));
    const details = await stat(resolvedPath);
    assert(resolvedPath.startsWith(`${imagesRoot}${path.sep}`), `Image path escapes images directory: ${item.image}`);
    assert(details.isFile(), `Image is not a regular file: ${item.image}`);
    assert(details.size > 0 && details.size <= 15 * 1024 * 1024, `Image must be between 1 byte and 15MB: ${item.image}`);
    const metadata = await sharp(resolvedPath, { failOn: 'error', limitInputPixels: 40_000_000 }).metadata();
    assert(['jpeg', 'png', 'webp'].includes(metadata.format), `Unsupported image format: ${item.image}`);
    assert(metadata.width && metadata.height, `Image dimensions are unavailable: ${item.image}`);
    if (item.imageWidth && item.imageHeight) {
      assert(
        metadata.width === item.imageWidth && metadata.height === item.imageHeight,
        `Declared image dimensions do not match ${item.image}`
      );
    }
  } catch (error) {
    throw new Error(`Invalid image for ${label} (${item.image}): ${error.message}`);
  }
}

export async function validateReferencedImages(content) {
  const imagesRoot = await realpath(path.join(rootDir, 'images'));
  await Promise.all(content.activities.flatMap((activity, index) => [
    validateReferencedImage(activity, `activities[${index}]`, imagesRoot),
    ...(activity.photos || []).map((photo, position) => (
      validateReferencedImage(photo, `activities[${index}].photos[${position}]`, imagesRoot)
    ))
  ]));
}

async function main() {
  for (const fileConfig of contentFiles) {
    const { content } = await readAndValidateContent(fileConfig);
    await validateReferencedImages(content);
  }
  for (const fileConfig of scheduleFiles) {
    await readAndValidateSchedule(fileConfig);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
