#!/usr/bin/env node
/**
 * Deterministic Claude Code PostToolUse hook: catches what DESIGN.md rules out
 * Exit 0 = clean | Exit 2 = BLOCKS Claude and forces immediate fix with stderr diagnostics.
 */
import fs from 'node:fs';

let rawInput = '';
try {
  rawInput = fs.readFileSync(0, 'utf8');
} catch {
  process.exit(0);
}

let targetFile = '';
if (rawInput.trim()) {
  try {
    const payload = JSON.parse(rawInput);
    targetFile = payload?.tool_input?.file_path || payload?.tool_input?.path || '';
  } catch {
    process.exit(0);
  }
} else if (process.argv[2]) {
  targetFile = process.argv[2];
}

if (!targetFile) process.exit(0);
const norm = targetFile.replace(/\\/g, '/');

// Only audit frontend UI/style files (never block backend/engine/scripts/docs)
const isFrontendCode =
  /(^|\/)(src\/(components|styles|App\.tsx)|index\.html)/.test(norm) &&
  /\.(tsx|ts|css|html)$/.test(norm);

if (!isFrontendCode || !fs.existsSync(targetFile)) process.exit(0);

const content = fs.readFileSync(targetFile, 'utf8');
const lines = content.split(/\r?\n/);
const violations = [];

const RULES = [
  {
    name: 'No Glassmorphism Blur',
    regex: /backdrop-filter|backdrop-blur/i,
    hint: 'No glass (DESIGN.md, 1). A dialog darkens the floor with --scrim.',
  },
  {
    name: 'No Casino Gold Or Felt Green',
    regex: /#(C9A65E|F0D693|E8C36A|C8A96A|1F5B3F|24573D|7D5234|483226|5B3822)\b/i,
    hint: 'Use the tokens from design-tokens.css (DESIGN.md, 3).',
  },
  {
    name: 'No Native OS Unicode Emojis in UI',
    regex: /[😀😁😂🤣😅😎🤔🔥👏💀🧂❤♠♣♦]/u,
    hint: 'Use Icon from src/components/ui or the sticker pictures (/assets/emojis/*.webp), never native emojis.',
  },
  {
    name: 'No Full-Width "Nicht am Zug" Footer Bar',
    regex: /Nicht am Zug/i,
    hint: 'When Hero is idle, remove the bottom status bar completely; show only compact pre-action toggles.',
  },
  {
    name: 'No Dashed Turn-Ring Regression',
    regex: /turn-ring\.svg/i,
    hint: 'The clock is one arc around the rim (TurnTimerRing).',
  },
  {
    name: 'No Google Fonts CDN',
    files: /\.(css|html)$/,
    regex: /@import\s+url\(\s*['"]?https?:\/\/fonts\.(googleapis|gstatic)\.com|<link[^>]+fonts\.(googleapis|gstatic)\.com/i,
    hint: 'Fonts are bundled via @fontsource (imported at the top of src/main.tsx). Never load fonts from fonts.googleapis.com.',
  },
  {
    name: 'No CLI Bracket Labels',
    files: /\.(tsx|jsx)$/,
    regex: /\[\s*(CASUAL|COMPETITIVE)\b|\[\s+[A-ZÄÖÜ]{3,}[A-ZÄÖÜ0-9 ·.-]*\s+\]/,
    hint: 'No terminal-style "[ CASUAL ]" labels. Write plain sentence-case German.',
  },
  {
    name: 'No Teaser For Things That Do Not Exist',
    files: /(^|\/)src\/(components\/lobby\/|App\.tsx)/,
    regex: /phase\s*[-·]?\s*2/i,
    hint: 'No greyed-out teaser buttons in the lobby. Plans live in docs/ECONOMY_ROADMAP.md.',
  },
  {
    name: 'No Internal Theme Name In Visible UI',
    files: /(^|\/)(src\/(components\/|App\.tsx)|index\.html)/,
    regex: /KYOTO\s*[·•\-–—]|Kyoto\s*[·•–—]/,
    hint: 'The theme name "Kyoto" is internal. Never render "KYOTO ·" / "KYOTO -" in the game; show only blinds and room code.',
  },
];

lines.forEach((line, idx) => {
  if (/^\s*(\/\/|\*|\/\*|<!--)/.test(line)) return;
  for (const rule of RULES) {
    if (rule.files && !rule.files.test(norm)) continue;
    if (rule.regex.test(line)) {
      violations.push(`${norm}:${idx + 1} [${rule.name}] -> ${rule.hint}`);
    }
  }
});

if (violations.length > 0) {
  console.error('DESIGN GUARD BLOCKED THIS EDIT:\n' + violations.join('\n'));
  process.exit(2); // Official Claude Code blocking exit code
}

process.exit(0);
