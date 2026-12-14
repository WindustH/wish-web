import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skillReference, expandSkillPaths } from '@wish-web/src/core/skillMentions.ts';
import { editorParts } from '@wish-web/src/domain/chat/editorTokens.ts';

test('skill chips send only the resolved paths, not names, instructions or uploads', () => {
  const first = skillReference({ name: 'custom "title"', dir: '/my skills/例子' });
  const next = skillReference({ name: 'second', dir: 'C:\\work\\skills\\a\\' });
  assert.equal(expandSkillPaths(first), '/my skills/例子/SKILL.md');
  assert.equal(expandSkillPaths('用'+first+next+'\n继续'), '用 /my skills/例子/SKILL.md C:\\work\\skills\\a\\SKILL.md\n继续');
  assert.deepEqual(editorParts('a'+first+'b'+first, []).map(p=>p.type), ['text','skill','text','skill']);
  assert.equal(expandSkillPaths('text @skill("name")'), 'text @skill("name")');
});
