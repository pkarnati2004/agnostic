import type { ApiErrorBody, SecretResponse, SecretsResponse } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";

let daemon: TestDaemon;

beforeEach(async () => {
  daemon = await createTestDaemon({ env: { PATH: "/usr/bin", OPENROUTER_API_KEY: "env-val" } });
});

afterEach(() => daemon.close());

function putSecret(name: string, value: string): Promise<Response> {
  return daemon.request(`/secrets/${encodeURIComponent(name)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ value }),
  });
}

describe("/secrets", () => {
  it("stores, lists presence without values, overrides env, and removes", async () => {
    const SECRET = "sk-never-echo-this-secret-value";
    const put = await putSecret("OPENROUTER_API_KEY", SECRET);
    expect(put.status).toBe(200);
    const putBody = (await put.json()) as SecretResponse;
    expect(putBody).toEqual({ name: "OPENROUTER_API_KEY", store: "file" });

    const listRes = await daemon.request("/secrets");
    const listText = await listRes.text();
    expect(listText).not.toContain(SECRET);
    const list = JSON.parse(listText) as SecretsResponse;
    expect(list.store).toBe("file");
    const row = list.secrets.find((s) => s.name === "OPENROUTER_API_KEY");
    expect(row).toMatchObject({ set: true, source: "secret" });

    const del = await daemon.request("/secrets/OPENROUTER_API_KEY", { method: "DELETE" });
    expect(del.status).toBe(200);
    const afterList = (await (await daemon.request("/secrets")).json()) as SecretsResponse;
    expect(afterList.secrets.find((s) => s.name === "OPENROUTER_API_KEY")).toMatchObject({
      set: true,
      source: "environment",
    });

    expect(await daemon.readLog()).not.toContain(SECRET);
  });

  it("refuses reserved names, invalid values without echoing them, and unknown removes", async () => {
    const reserved = await putSecret("PATH", "nope");
    expect(reserved.status).toBe(400);
    expect(((await reserved.json()) as ApiErrorBody).error.code).toBe("secret-name-reserved");

    const badVal = "secret-with\nnewline-never-echo";
    const multiline = await putSecret("MY_KEY", badVal);
    expect(multiline.status).toBe(400);
    const text = await multiline.text();
    expect(text).toContain("secret-value-invalid");
    expect(text).not.toContain("newline-never-echo");

    const missing = await daemon.request("/secrets/NO_SUCH_KEY", { method: "DELETE" });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as ApiErrorBody).error.code).toBe("secret-not-found");
  });
});
