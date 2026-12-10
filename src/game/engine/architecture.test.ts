import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ENGINE_DIR = __dirname;

function getEngineSourceFiles(): string[] {
  return fs
    .readdirSync(ENGINE_DIR)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'));
}

test('engine modules have no React, React Native, Expo, gesture, animation, timer, random, or any usage', () => {
  const forbiddenImportPatterns = [
    /from\s+['"]react['"]/,
    /from\s+['"]react-native['"]/,
    /from\s+['"]expo/,
    /from\s+['"]react-native-gesture-handler['"]/,
    /from\s+['"]react-native-reanimated['"]/,
  ];
  const forbiddenRuntimePatterns = [
    /\bMath\.random\s*\(/,
    /\bsetInterval\s*\(/,
    /\bsetTimeout\s*\(/,
    /:\s*any\b/,
    /\bas\s+any\b/,
  ];

  for (const file of getEngineSourceFiles()) {
    const content = fs.readFileSync(path.join(ENGINE_DIR, file), 'utf8');
    for (const pattern of forbiddenImportPatterns) {
      assert.equal(pattern.test(content), false, `${file} matched forbidden import ${pattern}`);
    }
    for (const pattern of forbiddenRuntimePatterns) {
      assert.equal(pattern.test(content), false, `${file} matched forbidden pattern ${pattern}`);
    }
  }
});

test('engine modules have no circular imports', () => {
  const files = getEngineSourceFiles();
  const graph = new Map<string, string[]>();
  const importRegex = /from\s+['"](\.\/[^'"]+)['"]/g;

  for (const file of files) {
    const content = fs.readFileSync(path.join(ENGINE_DIR, file), 'utf8');
    const deps: string[] = [];
    for (const match of content.matchAll(importRegex)) {
      const target = `${match[1].replace('./', '')}.ts`;
      if (files.includes(target)) {
        deps.push(target);
      }
    }
    graph.set(file, deps);
  }

  const state = new Map<string, 'visiting' | 'visited'>();
  function dfs(node: string, stack: string[]) {
    state.set(node, 'visiting');
    for (const dep of graph.get(node) ?? []) {
      const depState = state.get(dep);
      assert.notEqual(
        depState,
        'visiting',
        `circular import detected: ${[...stack, dep].join(' -> ')}`
      );
      if (!depState) {
        dfs(dep, [...stack, dep]);
      }
    }
    state.set(node, 'visited');
  }

  for (const file of files) {
    if (!state.has(file)) {
      dfs(file, [file]);
    }
  }
});
