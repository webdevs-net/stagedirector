import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { githubIdentity, parseInstallations, requestOwner, resetGithubClient, selfLogin } from "./client";

const KEYS = ["GITHUB_APP_ID", "GITHUB_APP_PRIVATE_KEY", "GITHUB_APP_INSTALLATION_ID", "GITHUB_APP_INSTALLATIONS", "GITHUB_TOKEN", "STAGEDIRECTOR_GITHUB_TOKEN"];
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
  resetGithubClient();
});

describe("GitHub App installations per account", () => {
  it("reads owner=id pairs", () => {
    const m = parseInstallations("example-org=111, Webdevs-Net=222 junk");
    expect([...m]).toEqual([["example-org", 111], ["webdevs-net", 222]]);
  });

  it("finds the account a request is about", () => {
    expect(requestOwner({ url: "/repos/{owner}/{repo}/actions/runners", owner: "WebDevs-Net" })).toBe("webdevs-net");
    expect(requestOwner({ url: "/orgs/{org}/members", org: "example-org" })).toBe("example-org");
    expect(requestOwner({ url: "https://api.github.com/repos/example-org/site/actions/runs?page=2" })).toBe("example-org");
    expect(requestOwner({ url: "/user" })).toBeNull();
  });

  it("is an App with a map of installations and no single id", () => {
    Object.assign(process.env, { GITHUB_APP_ID: "1", GITHUB_APP_PRIVATE_KEY: "k", GITHUB_APP_INSTALLATIONS: "a=1" });
    expect(githubIdentity()).toBe("app");
  });
});

describe("selfLogin", () => {
  it("uses the token's user when GITHUB_APP_ID is set without a key", async () => {
    Object.assign(process.env, { GITHUB_APP_ID: "1", GITHUB_TOKEN: "t" });
    expect(githubIdentity()).toBe("shared-token");
    const getAuthenticatedApp = vi.fn();
    const gh = { rest: { apps: { getAuthenticated: getAuthenticatedApp }, users: { getAuthenticated: async () => ({ data: { login: "alex" } }) } } };
    expect(await selfLogin(gh as never)).toBe("alex");
    expect(getAuthenticatedApp).not.toHaveBeenCalled();
  });
});

describe("App client picks the installation of each repo's account", () => {
  it("uses the map, then asks GitHub, per owner", async () => {
    const { createServer } = await import("node:http");
    const { generateKeyPairSync } = await import("node:crypto");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const seen: string[] = [];
    const server = createServer((req, res) => {
      const url = req.url ?? "";
      const send = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
      let m = /^\/app\/installations\/(\d+)\/access_tokens$/.exec(url);
      if (m) return send(201, { token: `tok-${m[1]}`, expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions: {}, repository_selection: "all" });
      m = /^\/users\/([^/]+)\/installation$/.exec(url);
      if (m) return m[1] === "webdevs-net" ? send(200, { id: 222 }) : send(404, { message: "Not Found" });
      m = /^\/repos\/([^/]+)\/([^/]+)$/.exec(url);
      if (m) { seen.push(`${m[1]}:${req.headers.authorization}`); return send(200, { full_name: `${m[1]}/${m[2]}` }); }
      send(404, { message: "Not Found" });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;
    Object.assign(process.env, {
      GITHUB_API_URL: `http://127.0.0.1:${port}`,
      GITHUB_APP_ID: "1",
      GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs1", format: "pem" }).toString(),
      GITHUB_APP_INSTALLATIONS: "example-org=111",
    });
    try {
      const { getOctokit } = await import("./client");
      const gh = getOctokit()!;
      await gh.rest.repos.get({ owner: "example-org", repo: "example-site" });
      await gh.rest.repos.get({ owner: "webdevs-net", repo: "example-app" });
      expect(seen).toEqual(["example-org:token tok-111", "webdevs-net:token tok-222"]);
    } finally {
      delete process.env.GITHUB_API_URL;
      server.close();
    }
  });
});
