import { BaseTool } from './BaseTool.js';

const notesStore = new Map();

export class NotesTool extends BaseTool {
  constructor() {
    super({
      name: 'manage_notes',
      displayName: 'Shared Notes',
      description: 'Save, read, list, or delete shared workspace notes across agent turns.',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['save', 'read', 'list', 'delete'],
            description: 'Action to perform on the shared notes store.',
          },
          title: {
            type: 'string',
            description: 'Note identifier/title (required for save, read, delete).',
          },
          content: {
            type: 'string',
            description: 'Note body (required when action is save).',
          },
        },
        required: ['action'],
      },
    });
  }

  /**
   * @param {{ action: string; title?: string; content?: string }} args
   */
  async execute({ action, title = '', content = '' }) {
    if (action === 'list') {
      if (notesStore.size === 0) return 'No saved notes yet.';
      return Array.from(notesStore.entries())
        .map(([k, v]) => `- ${k}: ${v}`)
        .join('\n');
    }

    if (!title || !String(title).trim()) {
      throw new Error(`Parameter "title" is required for action "${action}".`);
    }
    const cleanTitle = String(title).trim();

    if (action === 'save') {
      if (content === undefined || content === null || String(content).trim() === '') {
        throw new Error('Parameter "content" is required when saving a note.');
      }
      notesStore.set(cleanTitle, String(content));
      return `Saved note "${cleanTitle}".`;
    }

    if (action === 'read') {
      if (!notesStore.has(cleanTitle)) {
        return `Note "${cleanTitle}" not found.`;
      }
      return `${cleanTitle}: ${notesStore.get(cleanTitle)}`;
    }

    if (action === 'delete') {
      const existed = notesStore.delete(cleanTitle);
      return existed ? `Deleted note "${cleanTitle}".` : `Note "${cleanTitle}" did not exist.`;
    }

    throw new Error(`Unsupported notes action: ${action}`);
  }
}

export default NotesTool;
