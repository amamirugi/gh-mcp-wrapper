export const config = { runtime: 'edge' };
import { verify } from '../lib/token.js';
import { getBaseUrl, cors } from '../lib/base.js';
import { tokenVersion } from '../lib/oauth.js';
import { editToolsList, isToolsList } from '../lib/tools-list.js';

const GITHUB_MCP = 'https://api.githubcopilot.com/mcp/';

export default async function handler(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });

  const secret = process.env.SIGNING_SECRET;
  const pat = process.env.GITHUB_PAT;
  const toolsets = process.env.GITHUB_TOOLSETS;
  const base = getBaseUrl(request);

  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const claims = token ? await verify(token, secret) : null;

  if (!claims || claims.typ !== 'access' || claims.kv !== tokenVersion()) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: {
        'content-type': 'application/json',
        'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`,
        ...cors()
      }
    });
  }

  // Forward the request to the official GitHub MCP server, swapping our
  // bearer for the GitHub PAT.
  const fwdHeaders = new Headers();
  fwdHeaders.set('authorization', `Bearer ${pat}`);
  // Optional toolset selection. When unset, GitHub applies its default
  // toolsets (repos, issues, pull_requests). Set GITHUB_TOOLSETS to "all"
  // or a comma-separated list (e.g. "default,actions") to widen the surface.
  if (toolsets) fwdHeaders.set('x-mcp-toolsets', toolsets);
  // claude.ai collapses MCP App forms when the tool result is marked isError,
  // and GitHub's "awaiting form submission" stub is always isError=true. Make
  // write tools (create_pull_request, update_pull_request, issue_write) run
  // directly instead of deferring to a form that never shows.
  fwdHeaders.set('x-mcp-features', 'mcp_apps_disable_form_deferral');
  for (const h of ['accept', 'content-type', 'mcp-protocol-version', 'mcp-session-id']) {
    const v = request.headers.get(h);
    if (v) fwdHeaders.set(h, v);
  }

  const init = { method: request.method, headers: fwdHeaders };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }

  let upstream;
  let body;
  try {
    upstream = await fetch(GITHUB_MCP, init);
    // Only tools/list is buffered and edited; everything else streams through.
    body =
      upstream.ok && init.body && isToolsList(init.body)
        ? editToolsList(await upstream.text(), upstream.headers.get('content-type'))
        : upstream.body;
  } catch (e) {
    return new Response(JSON.stringify({ error: 'upstream_unreachable', detail: String(e) }), {
      status: 502,
      headers: { 'content-type': 'application/json', ...cors() }
    });
  }

  const respHeaders = new Headers(cors());
  for (const h of ['content-type', 'mcp-session-id']) {
    const v = upstream.headers.get(h);
    if (v) respHeaders.set(h, v);
  }
  respHeaders.set('cache-control', 'no-store');

  return new Response(body, { status: upstream.status, headers: respHeaders });
}
