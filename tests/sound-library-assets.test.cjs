/* 真实声音库的发布契约：素材不能退回为重复占位符或远程热链。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const base = path.resolve(__dirname, '../frontend/games/sound');

test('catalog contains at least 25 distinct, local, recorded assets', () => {
  const { sounds, categories } = require(path.join(base, 'sound-catalog.js'));
  assert.ok(sounds.length >= 25);
  assert.equal(new Set(sounds.map(s => s.id)).size, sounds.length);
  const groups = new Set(categories.map(c => c.id));
  const hashes = new Set();
  let bytes = 0;
  for (const sound of sounds) {
    assert.match(sound.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(sound.name && sound.description && groups.has(sound.category), sound.id);
    assert.match(sound.src, /^audio\/[a-z0-9-]+\.mp3$/);
    const file = path.resolve(base, sound.src);
    assert.ok(file.startsWith(base + path.sep));
    const data = fs.readFileSync(file);
    assert.ok(data.length > 4000, `${sound.id} must contain a real recording`);
    assert.ok(data.length < 2 * 1024 * 1024, `${sound.id} must remain a compact loop`);
    const digest = crypto.createHash('sha256').update(data).digest('hex');
    assert.ok(!hashes.has(digest), `${sound.id} must not duplicate another recording`);
    hashes.add(digest); bytes += data.length;
  }
  for (const legacy of ['rain', 'ocean', 'wind', 'fire']) assert.ok(sounds.some(s => s.id === legacy));
  assert.ok(bytes < 30 * 1024 * 1024, `library is ${(bytes / 1048576).toFixed(2)} MiB`);
});

test('public provenance and credits ship with every recording', () => {
  const { sounds } = require(path.join(base, 'sound-catalog.js'));
  const manifest = fs.readFileSync(path.join(base, 'audio-manifest.json'), 'utf8');
  assert.doesNotThrow(() => JSON.parse(manifest));
  const entries = JSON.parse(manifest).sounds;
  assert.equal(entries.length, sounds.length);
  assert.equal(new Set(entries.map(entry => entry.sourceUrl)).size, sounds.length);
  const credits = fs.readFileSync(path.join(base, 'CREDITS.md'), 'utf8');
  assert.match(credits, /creativecommons\.org/);
  for (const sound of sounds) {
    assert.ok(manifest.includes(`"${sound.id}"`), `${sound.id} has provenance`);
    assert.ok(credits.includes(sound.name), `${sound.id} has readable credits`);
    const entry = entries.find(item => item.id === sound.id);
    assert.equal(entry.license, 'CC0-1.0');
    assert.equal(entry.licenseUrl, 'https://creativecommons.org/publicdomain/zero/1.0/');
    assert.match(entry.sourceUrl, /^https:\/\/freesound\.org\/people\/[^/]+\/sounds\/\d+\//);
    assert.ok(entry.creator && entry.processing && entry.sourceTitle);
    const data = fs.readFileSync(path.join(base, entry.src));
    assert.equal(entry.bytes, data.length);
    assert.equal(entry.sha256, crypto.createHash('sha256').update(data).digest('hex'));
  }
});
