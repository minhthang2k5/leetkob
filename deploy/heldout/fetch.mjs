import http from "node:http";
import https from "node:https";
import tls from "node:tls";

export const MODEL_HOST = "generativelanguage.googleapis.com";
const failure = () => new Error("MODEL_TRANSPORT_FAILED");

/** HTTPS only to Gemini, optionally over HTTP(S) CONNECT; no external dependency. */
export function createModelFetch({
  proxyUrl,
  ca,
  maxBytes = 8 * 1024 * 1024,
} = {}) {
  let proxy;
  if (proxyUrl) {
    try {
      proxy = new URL(proxyUrl);
    } catch {
      throw failure();
    }
    if (
      !["http:", "https:"].includes(proxy.protocol) ||
      proxy.pathname !== "/" ||
      proxy.search ||
      proxy.hash
    )
      throw failure();
  }
  return async (input, init = {}) => {
    const target = new URL(input);
    if (
      target.protocol !== "https:" ||
      target.hostname !== MODEL_HOST ||
      (target.port && target.port !== "443") ||
      target.username ||
      target.password ||
      target.search ||
      target.hash ||
      init.method !== "POST"
    )
      throw failure();
    const agent = new https.Agent({
      keepAlive: false,
      rejectUnauthorized: true,
      ...(ca ? { ca } : {}),
    });
    if (proxy) {
      agent.createConnection = (_options, callback) => {
        let finished = false;
        const done = (error, socket) => {
          if (finished) return;
          finished = true;
          callback(error ? failure() : null, socket);
        };
        const authorization =
          proxy.username || proxy.password
            ? "Basic " +
              Buffer.from(
                `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`,
              ).toString("base64")
            : undefined;
        const connect = (proxy.protocol === "https:" ? https : http).request({
          hostname: proxy.hostname,
          port: proxy.port || (proxy.protocol === "https:" ? 443 : 80),
          method: "CONNECT",
          path: `${MODEL_HOST}:443`,
          signal: init.signal,
          headers: {
            Host: `${MODEL_HOST}:443`,
            ...(authorization ? { "Proxy-Authorization": authorization } : {}),
          },
          rejectUnauthorized: true,
          ...(ca ? { ca } : {}),
        });
        connect.on("error", () => done(failure()));
        connect.on("connect", (response, socket, head) => {
          if (response.statusCode !== 200 || head.length) {
            socket.destroy();
            done(failure());
            return;
          }
          const secure = tls.connect({
            socket,
            servername: MODEL_HOST,
            rejectUnauthorized: true,
            ...(ca ? { ca } : {}),
          });
          const abort = () => secure.destroy(failure());
          init.signal?.addEventListener("abort", abort, { once: true });
          secure.once("close", () =>
            init.signal?.removeEventListener("abort", abort),
          );
          secure.once("secureConnect", () => done(null, secure));
          secure.once("error", () => done(failure()));
          if (init.signal?.aborted) abort();
        });
        connect.end();
      };
    }
    try {
      return await new Promise((resolve, reject) => {
        const request = https.request(
          target,
          {
            method: "POST",
            agent,
            signal: init.signal,
            headers: Object.fromEntries(new Headers(init.headers).entries()),
            rejectUnauthorized: true,
          },
          (response) => {
            const chunks = [];
            let size = 0;
            response.on("data", (chunk) => {
              size += chunk.length;
              if (size > maxBytes) response.destroy(failure());
              else chunks.push(chunk);
            });
            response.on("error", () => reject(failure()));
            response.on("aborted", () => reject(failure()));
            response.on("end", () => {
              try {
                const status = response.statusCode ?? 502;
                const headers = new Headers();
                for (const [name, value] of Object.entries(response.headers))
                  if (value !== undefined)
                    headers.set(
                      name,
                      Array.isArray(value) ? value.join(", ") : value,
                    );
                resolve(
                  new Response(
                    [204, 205, 304].includes(status)
                      ? null
                      : Buffer.concat(chunks),
                    { status, headers },
                  ),
                );
              } catch {
                reject(failure());
              }
            });
          },
        );
        request.on("error", () =>
          reject(
            init.signal?.aborted
              ? Object.assign(failure(), { name: "AbortError" })
              : failure(),
          ),
        );
        request.end(init.body);
      });
    } finally {
      agent.destroy();
    }
  };
}
