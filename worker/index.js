// Freebuff Sites supplies the ASSETS binding for the built website.
// `/dev` is a page of its own, so a page-load request for it gets /dev/index.html;
// the client-side router only takes over inside a pinned app.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // The dev page is for the maker, not for visitors; keep it out of search results.
    if (url.pathname === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /dev\n', {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    if (url.pathname === '/dev' || url.pathname === '/dev/') {
      const page = new URL('/dev/index.html', url);
      const response = await env.ASSETS.fetch(new Request(page, request));
      return new Response(response.body, {
        status: response.status,
        headers: response.headers,
      });
    }
    return env.ASSETS.fetch(request);
  },
}
