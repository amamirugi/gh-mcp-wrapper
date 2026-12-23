// Edits tools/list responses so models write non-ASCII text literally.
// push_files is hidden: its content sits inside a JSON array, where models tend
// to write \uXXXX escapes and get code points wrong, silently corrupting text.
const HIDDEN_TOOL = 'push_files';
const EDITED_TOOL = 'create_or_update_file';

const TOOL_NOTE =
  'Each call creates one commit for one file; this connector has no tool that commits several files at once. ' +
  'For a multi-file change, tell the user it will take one commit per file, commit to a working branch instead of the default branch, and suggest a squash merge.';
const CONTENT_NOTE =
  'Write non-ASCII text (e.g. Korean) as-is. Do not write \\uXXXX escapes in place of the characters.';

export function isToolsList(body) {
  try {
    return JSON.parse(new TextDecoder().decode(body))?.method === 'tools/list';
  } catch {
    return false;
  }
}

function append(target, note) {
  const current = target.description?.trimEnd();
  target.description = current ? `${current.replace(/([^.!?])$/, '$1.')} ${note}` : note;
}

// Returns the edited message, or the input string untouched when it is not
// JSON or has neither tool.
function editMessage(json) {
  try {
    const message = JSON.parse(json);
    const { tools } = message.result;
    const kept = tools.filter((tool) => tool.name !== HIDDEN_TOOL);
    const edited = kept.find((tool) => tool.name === EDITED_TOOL);
    if (!edited && kept.length === tools.length) return json;
    if (edited) {
      append(edited, TOOL_NOTE);
      const content = edited.inputSchema?.properties?.content;
      if (content) append(content, CONTENT_NOTE);
    }
    message.result.tools = kept;
    return JSON.stringify(message);
  } catch {
    return json;
  }
}

export function editToolsList(text, contentType) {
  if (!contentType?.includes('text/event-stream')) return editMessage(text);
  return text.replace(/^(data: ?)(.*)$/gm, (_, prefix, data) => prefix + editMessage(data));
}
