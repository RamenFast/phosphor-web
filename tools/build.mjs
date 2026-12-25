#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// src/ -> dist/. One file, no network: fonts and code inside.
//   node tools/build.mjs
//   dist/index.html            the page, for a web address (the swallow's song sits beside it in songs/)
//   dist/phosphor-web.html     the same page with the song inside, to send and open anywhere
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const here = path.resolve(import.meta.dirname, '..'), at = (...p) => path.join(here, ...p), read = p => readFile(at(p), 'utf8');
const { faceCss, FULL_CHARS } = await import(path.join(os.homedir(), 'Dev/nexus/ink-text/scripts/fonts.mjs'));

const faces = await faceCss(FULL_CHARS, { want: f => (f.family === 'Instrument Serif' && f.style === 'normal') || f.family === 'Ink Mono' });
const bird = (await read('src/bird.b64')).trim();
const code = [`const BIRD = '${bird}';`, await read('src/beam.js'), await read('src/sound.js'), await read('src/page.js')].join('\n');
if (/<\/script/i.test(code)) throw new Error('a closing script tag inside the code');
const page = (await read('src/page.html'))
  .replace('<!--FONTS-->', () => `<style>/* Instrument Serif, JetBrains Mono: SIL Open Font License */\n${faces.css}</style>`)
  .replace('/*CODE*/', () => code);
const song = (await readFile(at('songs/shchedryk.flac'))).toString('base64');
await mkdir(at('dist/songs'), { recursive: true });
await writeFile(at('dist/index.html'), page.replace('<!--SONG-->\n', () => ''));
await writeFile(at('dist/phosphor-web.html'), page.replace('<!--SONG-->', () => `<script type="text/plain" id="song">${song}</script>`));
await copyFile(at('songs/shchedryk.flac'), at('dist/songs/shchedryk.flac'));
const kb = n => (n / 1024).toFixed(0) + ' KB';
console.log('index.html', kb(page.length), '· phosphor-web.html', kb(page.length + song.length), '· fonts', faces.sizes.map(s => `${s.face} ${kb(s.bytes)}`).join(', '));
