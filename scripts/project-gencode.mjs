#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const sourcePath = path.join(repoRoot, 'src/data/gencode.json');
const outputPath = path.join(repoRoot, 'src/data/gencode.protein_coding.json');

const checkOnly = process.argv.includes('--check');

const rawSource = fs.readFileSync(sourcePath, 'utf8');
const fullRecords = JSON.parse(rawSource);
const expectedCoding = fullRecords.filter((g) => g.type === 'protein_coding');
const expectedJson = JSON.stringify(expectedCoding);
const expectedSha = createHash('sha256').update(expectedJson).digest('hex');

if (!checkOnly) {
  fs.writeFileSync(outputPath, expectedJson, 'utf8');
}

if (!fs.existsSync(outputPath)) {
  console.error(
    `Missing ${path.relative(repoRoot, outputPath)}. Run "npm run project:gencode" to generate it.`
  );
  process.exit(1);
}

const actualRaw = fs.readFileSync(outputPath, 'utf8');
const actualCoding = JSON.parse(actualRaw);

assert.equal(
  actualCoding.length,
  expectedCoding.length,
  `Expected ${expectedCoding.length} protein_coding records, found ${actualCoding.length}`
);
assert.deepEqual(
  actualCoding,
  expectedCoding,
  'Projected gencode.protein_coding.json does not match ordered protein_coding records from gencode.json'
);

const actualSha = createHash('sha256').update(JSON.stringify(actualCoding)).digest('hex');
assert.equal(actualSha, expectedSha, 'SHA-256 parity mismatch for projected gencode records');

console.log(
  `gencode projection ${checkOnly ? 'verified' : 'generated'}: ${actualCoding.length}/${fullRecords.length} protein_coding records (sha256=${actualSha})`
);
