import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeFontFamilies } from '../server/fonts.ts';

test('system font families preserve localized aliases, deduplicate names and sort numerically', () => {
  assert.deepEqual(mergeFontFamilies([
    { name: 'Microsoft YaHei', aliases: ['微软雅黑'] },
    { name: '@微软雅黑', aliases: ['MICROSOFT YAHEI'] },
    { name: 'Example 10', aliases: [] },
    { name: 'Example 2', aliases: [' 示例 '] },
    { name: 'example 2', aliases: ['示例'] },
    { name: 'Heiti SC', aliases: ['萝莉体 第二版'] },
    { name: 'Heiti TC', aliases: ['萝莉体 第二版'] },
    { name: '   ', aliases: [] },
  ]), [
    { name: 'Example 2', aliases: ['示例'] },
    { name: 'Example 10', aliases: [] },
    { name: 'Heiti SC', aliases: ['萝莉体 第二版'] },
    { name: 'Heiti TC', aliases: ['萝莉体 第二版'] },
    { name: 'Microsoft YaHei', aliases: ['微软雅黑'] },
  ]);
});
