import crypto from 'node:crypto';
import { BaseTool } from '../../tools/BaseTool.js';
import type { SQLiteDatabase } from '../db/database.ts';
import type { SkillRecord, ToolInstance } from '../types.ts';

function safeParseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function slugifySkillName(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || `skill_${crypto.randomBytes(2).toString('hex')}`;
}

export function hydrateSkillRow(row: Record<string, any>): SkillRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    display_name: String(row.display_name),
    description: String(row.description),
    instructions: String(row.instructions),
    recommended_tools: safeParseStringArray(row.recommended_tools),
    trigger_keywords: safeParseStringArray(row.trigger_keywords),
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function listSkills(db: SQLiteDatabase, activeOnly = false): SkillRecord[] {
  const rows = (
    activeOnly
      ? db.prepare('SELECT * FROM skills WHERE is_active = 1 ORDER BY display_name ASC').all()
      : db.prepare('SELECT * FROM skills ORDER BY display_name ASC').all()
  ) as Array<Record<string, any>>;
  return rows.map(hydrateSkillRow);
}

export function getSkillById(db: SQLiteDatabase, skillId: string): SkillRecord | null {
  const row = db.prepare('SELECT * FROM skills WHERE id = ?').get(skillId) as
    | Record<string, any>
    | undefined;
  return row ? hydrateSkillRow(row) : null;
}

export function createSkill(
  db: SQLiteDatabase,
  input: {
    name?: string;
    display_name: string;
    description: string;
    instructions: string;
    recommended_tools?: string[];
    trigger_keywords?: string[];
    is_active?: boolean;
  },
): SkillRecord {
  const name = slugifySkillName(input.name || input.display_name);
  const existingName = db.prepare('SELECT id FROM skills WHERE name = ?').get(name);
  if (existingName) {
    throw new Error(`Skill with identifier "${name}" already exists.`);
  }

  const id = `skill_${name}_${crypto.randomBytes(2).toString('hex')}`;
  db.prepare(
    `INSERT INTO skills (id, name, display_name, description, instructions, recommended_tools, trigger_keywords, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    name,
    input.display_name.trim(),
    input.description.trim(),
    input.instructions.trim(),
    JSON.stringify(input.recommended_tools ?? []),
    JSON.stringify(input.trigger_keywords ?? []),
    input.is_active === false ? 0 : 1,
  );

  return getSkillById(db, id)!;
}

export function updateSkill(
  db: SQLiteDatabase,
  skillId: string,
  patch: {
    name?: string;
    display_name?: string;
    description?: string;
    instructions?: string;
    recommended_tools?: string[];
    trigger_keywords?: string[];
    is_active?: boolean;
  },
): SkillRecord | null {
  const existing = db.prepare('SELECT * FROM skills WHERE id = ?').get(skillId) as
    | Record<string, any>
    | undefined;
  if (!existing) return null;

  const nextName = patch.name ? slugifySkillName(patch.name) : String(existing.name);
  if (nextName !== existing.name) {
    const clash = db.prepare('SELECT id FROM skills WHERE name = ? AND id != ?').get(nextName, skillId);
    if (clash) {
      throw new Error(`Skill identifier "${nextName}" is already in use.`);
    }
  }

  db.prepare(
    `UPDATE skills
     SET name = ?, display_name = ?, description = ?, instructions = ?, recommended_tools = ?, trigger_keywords = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(
    nextName,
    patch.display_name !== undefined ? patch.display_name.trim() : existing.display_name,
    patch.description !== undefined ? patch.description.trim() : existing.description,
    patch.instructions !== undefined ? patch.instructions.trim() : existing.instructions,
    patch.recommended_tools !== undefined
      ? JSON.stringify(patch.recommended_tools)
      : existing.recommended_tools,
    patch.trigger_keywords !== undefined
      ? JSON.stringify(patch.trigger_keywords)
      : existing.trigger_keywords,
    patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : existing.is_active,
    skillId,
  );

  return getSkillById(db, skillId);
}

export function deleteSkill(db: SQLiteDatabase, skillId: string): boolean {
  const info = db.prepare('DELETE FROM skills WHERE id = ?').run(skillId);
  return info.changes > 0;
}

export function listSkillsForAgent(db: SQLiteDatabase, agentId: string): SkillRecord[] {
  const rows = db
    .prepare(
      `SELECT s.*
       FROM agent_skills ags
       JOIN skills s ON s.id = ags.skill_id
       WHERE ags.agent_id = ? AND ags.is_enabled = 1 AND s.is_active = 1
       ORDER BY s.display_name ASC`,
    )
    .all(agentId) as Array<Record<string, any>>;
  return rows.map(hydrateSkillRow);
}

export function setSkillsForAgent(db: SQLiteDatabase, agentId: string, skillIds: string[]): void {
  const uniqueIds = Array.from(new Set(skillIds));
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM agent_skills WHERE agent_id = ?').run(agentId);
    const stmt = db.prepare(
      'INSERT INTO agent_skills (agent_id, skill_id, is_enabled) VALUES (?, ?, 1)',
    );
    for (const sid of uniqueIds) {
      stmt.run(agentId, sid);
    }
  });
  tx();
}

export function matchTriggeredSkills(
  skills: SkillRecord[],
  promptText: string,
): Array<SkillRecord & { autoActivated: boolean }> {
  const lower = promptText.toLowerCase();
  return skills.map((skill) => {
    const keywordMatch = skill.trigger_keywords.some(
      (kw) => kw.trim().length > 0 && lower.includes(kw.trim().toLowerCase()),
    );
    const nameMatch =
      lower.includes(skill.name.toLowerCase()) ||
      lower.includes(skill.display_name.toLowerCase());
    return {
      ...skill,
      autoActivated: keywordMatch || nameMatch,
    };
  });
}

export function createLoadSkillTool(skills: SkillRecord[]): ToolInstance {
  const skillNames = skills.map((s) => s.name);
  const tool = new BaseTool({
    name: 'load_skill',
    displayName: 'Load Agent Skill',
    description:
      'Load full domain instructions, checklists, and examples for one of your assigned custom skills.',
    parameters: {
      type: 'object',
      properties: {
        skill_name: {
          type: 'string',
          enum: skillNames,
          description: 'Exact identifier of the assigned skill to inspect.',
        },
      },
      required: ['skill_name'],
    },
  }) as unknown as ToolInstance;

  tool.execute = async (args) => {
    const requested = String(args.skill_name || '').trim();
    const matched = skills.find(
      (s) => s.name === requested || s.id === requested,
    );
    if (!matched) {
      return `Skill "${requested}" is not assigned to this agent. Available skills: ${skillNames.join(', ')}`;
    }

    const toolsNote =
      matched.recommended_tools.length > 0
        ? `\nRecommended Tools: ${matched.recommended_tools.join(', ')}`
        : '';

    return `# Skill Loaded: ${matched.display_name} (${matched.name})${toolsNote}\n\n${matched.instructions}`;
  };

  return tool;
}
