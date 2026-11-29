import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import {
  createVerificationClient,
  verificationOrigin,
} from "./verification-client.mjs";

afterEach(() => mock.restoreAll());

test("only explicitly approved deployment origins can receive account credentials", () => {
  assert.equal(
    verificationOrigin("https://ctt5.japaneast.cloudapp.azure.com/"),
    "https://ctt5.japaneast.cloudapp.azure.com",
  );
  for (const value of [
    undefined,
    "https://example.org",
    "http://169.254.169.254",
    "http://web",
    "https://ctt5.japaneast.cloudapp.azure.com.example.org",
    "https://ctt5.japaneast.cloudapp.azure.com@evil.example",
    "https://ctt5.japaneast.cloudapp.azure.com/private",
    "https://ctt5.japaneast.cloudapp.azure.com?redirect=evil",
    "http://ctt5.japaneast.cloudapp.azure.com",
  ]) {
    assert.throws(
      () => createVerificationClient(value),
      /approved deployment origin/,
    );
  }
});

test("rejects API traversal, injected IDs, absolute URLs and unsupported methods before fetch", async () => {
  const fetch = mock.method(globalThis, "fetch", () => {
    throw new Error("Unexpected network request");
  });
  const request = createVerificationClient("http://localhost:8080");
  for (const path of [
    "https://evil.example/v1/me",
    "//evil.example/v1/me",
    "/v1/../admin",
    "/v1/labs/%2e%2e/publish",
    "/v1/labs/../../auth/login",
    "/v1/me?redirect=evil",
    "/v1/labs/not-a-uuid/submissions",
    "/v1/me\nInjected: value",
  ]) {
    await assert.rejects(
      request("GET", path, "test-token"),
      /Invalid verification/,
    );
  }
  await assert.rejects(request("DELETE", "/v1/me"), /Invalid verification/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("sends a valid login only to the fixed origin and refuses redirects", async () => {
  const fetch = mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(
      url,
      "https://ctt5.japaneast.cloudapp.azure.com/v1/auth/login",
    );
    assert.equal(options.redirect, "error");
    assert.deepEqual(JSON.parse(options.body), {
      username: "ta.a",
      password: "test-only",
    });
    return new Response('{"token":"test-token"}', { status: 200 });
  });
  const request = createVerificationClient(
    "https://ctt5.japaneast.cloudapp.azure.com",
  );
  const result = await request("POST", "/v1/auth/login", null, {
    username: "ta.a",
    password: "test-only",
  });
  assert.equal(result.status, 200);
  assert.equal(fetch.mock.callCount(), 1);
});

test("preserves bearer authentication and canonical UUID API routes", async () => {
  const id = "550e8400-e29b-41d4-a716-446655440000";
  const fetch = mock.method(globalThis, "fetch", async (_url, options) => {
    assert.equal(options.headers.Authorization, "Bearer test-token");
    return new Response("{}", { status: 200 });
  });
  const request = createVerificationClient("http://localhost");
  for (const path of [
    "/v1/me",
    `/v1/classes/${id}/labs`,
    `/v1/labs/${id}`,
    `/v1/labs/${id}/submissions`,
    `/v1/labs/${id}/review-queue`,
    `/v1/labs/${id}/publish`,
    `/v1/submissions/${id}`,
    `/v1/verdicts/${id}/review`,
  ]) {
    await request("GET", path, "test-token");
  }
  assert.equal(fetch.mock.callCount(), 8);
});
