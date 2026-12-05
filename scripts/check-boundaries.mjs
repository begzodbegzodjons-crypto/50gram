/**
 * Feature izolyatsiyasi qo'riqchisi.
 * Har bir feature faqat o'z ichki fayllariga va ochiq core/shared kontraktlarga murojaat qilishi mumkin.
 * Bu skript yangi funksiya qo'shilganda boshqa modul buzilishining oldini oladi.
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const root = resolve(process.cwd());
const featuresDir = join(root, 'apps', 'web', 'src', 'features');
const violations = [];

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

if (!existsSync(featuresDir)) {
  console.error('features papkasi topilmadi');
  process.exit(1);
}

const featureNames = readdirSync(featuresDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

for (const name of featureNames) {
  if (!existsSync(join(featuresDir, name, 'index.ts'))) {
    violations.push(`feature/${name}: ochiq index.ts topilmadi`);
  }
}

const importRegex = /(?:from\s+|import\s*\()['"]([^'"]+)['"]/g;

for (const file of walk(featuresDir)) {
  if (!/\.tsx?$/.test(file)) continue;
  const source = readFileSync(file, 'utf8');
  const relToFeatures = relative(featuresDir, file).split(sep);
  const owner = relToFeatures[0];
  const isPublicEntry = relToFeatures.length === 2 && relToFeatures[1] === 'index.ts';
  const content = source;
  for (const match of content.matchAll(importRegex)) {
    const specifier = match[1];
    if (!specifier.startsWith('.')) continue;
    const target = resolve(file, '..', specifier);
    const targetRel = relative(featuresDir, target).split(sep);
    const targetOwner = targetRel[0];
    if (targetOwner !== owner) {
      violations.push(`${relative(root, file)}: boshqa feature ga import — ${specifier}`);
      continue;
    }
    const crossesIntoInternal = !isPublicEntry && targetRel.includes('internal') && !relToFeatures.includes('internal');
    if (crossesIntoInternal) {
      violations.push(`${relative(root, file)}: internal papkaga import — ${specifier}`);
    }
  }
}

// Modullar o'zlarining ichki fayllarini to'g'ridan-to'g'ri '@/features/...' orqali import qilmasligi kerak.
for (const file of walk(featuresDir)) {
  if (!/\.tsx?$/.test(file)) continue;
  const source = readFileSync(file, 'utf8');
  const rel = relative(featuresDir, file).split(sep);
  const owner = rel[0];
  for (const match of source.matchAll(/from\s+['"]@\/features\/([^'"]+)['"]/g)) {
    const targetOwner = match[1].split('/')[0];
    if (targetOwner !== owner) {
      violations.push(`${relative(root, file)}: boshqa feature ga mutlaq import — ${match[1]}`);
    }
  }
}

if (violations.length > 0) {
  console.error('Feature izolyatsiyasi buzildi:');
  for (const item of violations) console.error(` - ${item}`);
  process.exit(1);
}

console.log(`Feature izolyatsiyasi OK (${featureNames.length} ta modul)`);
