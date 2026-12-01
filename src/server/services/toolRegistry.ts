import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SQLiteDatabase } from '../db/database.ts';
import type { ToolInstance } from '../types.ts';

export async function syncToolsWithDatabase(
  db: SQLiteDatabase,
  toolsDir: string,
): Promise<Map<string, ToolInstance>> {
  const activeToolInstances = new Map<string, ToolInstance>();
  if (!fs.existsSync(toolsDir)) {
    return activeToolInstances;
  }

  const files = fs
    .readdirSync(toolsDir)
    .filter((f) => f.endsWith('.js') && f !== 'BaseTool.js')
    .sort();

  db.prepare('UPDATE tools SET is_active = 0').run();

  const upsert = db.prepare(`
    INSERT INTO tools (id, name, display_name, description, file_path, parameters_schema, requires_approval, is_active, updated_at)
    VALUES (@id, @name, @displayName, @description, @filePath, @parametersSchema, @requiresApproval, 1, CURRENT_TIMESTAMP)
    ON CONFLICT(name) DO UPDATE SET
      display_name = excluded.display_name,
      description = excluded.description,
      file_path = excluded.file_path,
      parameters_schema = excluded.parameters_schema,
      requires_approval = excluded.requires_approval,
      is_active = 1,
      updated_at = CURRENT_TIMESTAMP
  `);

  for (const file of files) {
    const fullPath = path.join(toolsDir, file);
    const mod = await import(pathToFileURL(fullPath).href);
    const ToolClass =
      mod.default ||
      Object.values(mod).find(
        (exp) => typeof exp === 'function' && exp.prototype && 'execute' in exp.prototype,
      );

    if (!ToolClass || typeof ToolClass !== 'function') {
      continue;
    }

    const instance = new (ToolClass as new () => ToolInstance)();
    const toolId = `tool_${instance.name}`;

    upsert.run({
      id: toolId,
      name: instance.name,
      displayName: instance.displayName || instance.name,
      description: instance.description,
      filePath: file,
      parametersSchema: JSON.stringify(instance.parameters),
      requiresApproval: instance.requiresApproval ? 1 : 0,
    });

    activeToolInstances.set(toolId, instance);
  }

  return activeToolInstances;
}
