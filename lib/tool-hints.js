// Appends a hint to the file-content arguments in tools/list responses, so
// models write non-ASCII text literally instead of as \uXXXX escapes.
const HINT =
  'Write non-ASCII text (e.g. Korean) as-is. Do not write \\uXXXX escapes in place of the characters.';

const CONTENT_FIELDS = {
  push_files: (schema) => schema?.properties?.files?.items?.properties?.content,
  create_or_update_file: (schema) => schema?.properties?.content
};

export function isToolsList(body) {
  try {
    return JSON.parse(new TextDecoder().decode(body))?.method === 'tools/list';
  } catch {
    return false;
  }
}

// Returns the message with hints added, or the input string untouched when it
// is not JSON or has no target field.
function hintMessage(json) {
  try {
    const message = JSON.parse(json);
    let changed = false;
    for (const tool of message.result.tools) {
      if (!Object.hasOwn(CONTENT_FIELDS, tool.name)) continue;
      const field = CONTENT_FIELDS[tool.name](tool.inputSchema);
      if (!field || typeof field !== 'object') continue;
      field.description = field.description ? `${field.description.trimEnd().replace(/([^.!?])$/, '$1.')} ${HINT}` : HINT;
      changed = true;
    }
    return changed ? JSON.stringify(message) : json;
  } catch {
    return json;
  }
}

export function addToolHints(text, contentType) {
  if (!contentType?.includes('text/event-stream')) return hintMessage(text);
  return text.replace(/^(data: ?)(.*)$/gm, (_, prefix, data) => prefix + hintMessage(data));
}
