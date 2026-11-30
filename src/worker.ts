const routes = new Map([
  ["/stats/script.js", { path: "/script.js", methods: ["GET", "HEAD"] }],
  ["/stats/api/send", { path: "/api/send", methods: ["POST", "OPTIONS"] }],
]);

// Forward tracker and cache headers without sending portfolio cookies or credentials.
const trackerHeaders = [
  "accept", "accept-language", "content-type", "origin", "user-agent",
  "access-control-request-headers", "access-control-request-method",
  "if-modified-since", "if-none-match",
  "x-umami-cache", "x-umami-hostname", "x-umami-website-id",
];

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const route = routes.get(url.pathname);
    if (!route) return env.ASSETS.fetch(request);
    if (!route.methods.includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: route.methods.join(", ") } });
    }
    // Local and preview Workers share this code with the production collector proxy.
    if (route.path === "/api/send" && url.origin !== "https://edouardchasse.com") {
      return new Response(null, { status: 204 });
    }

    const headers = new Headers();
    for (const name of trackerHeaders) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    const clientIp = request.headers.get("cf-connecting-ip");
    if (clientIp) headers.set("x-real-ip", clientIp);

    const upstream = new URL(route.path, "https://stats.edouardchasse.com");
    upstream.search = url.search;
    const result = await fetch(upstream, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
    });
    const response = new Response(result.body, result);
    response.headers.delete("set-cookie");
    return response;
  },
};
