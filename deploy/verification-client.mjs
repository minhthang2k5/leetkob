// Verification tools send account passwords. Keep destinations explicit and never follow redirects.
export function verificationOrigin(input) {
  switch (input?.replace(/\/$/, "")) {
    case "https://ctt5.japaneast.cloudapp.azure.com":
      return "https://ctt5.japaneast.cloudapp.azure.com";
    case "https://ctt5ttq.eastasia.cloudapp.azure.com":
      return "https://ctt5ttq.eastasia.cloudapp.azure.com";
    case "http://localhost":
      return "http://localhost";
    case "http://localhost:8080":
      return "http://localhost:8080";
    case "http://web":
      return "http://web";
    default:
      throw new Error(
        "Verification target is not an approved deployment origin.",
      );
  }
}

const uuid =
  "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const route = new RegExp(
  `^/v1/(?:auth/login|me|classes/${uuid}/labs|labs/${uuid}(?:/(?:submissions|review-queue|publish))?|submissions/${uuid}|verdicts/${uuid}/review)$`,
);

export function createVerificationClient(input) {
  const origin = verificationOrigin(input);
  return async function request(method, path, token, body) {
    if (!["GET", "POST"].includes(method) || !route.test(path)) {
      throw new Error("Invalid verification API route or method.");
    }
    const response = await fetch(`${origin}${path}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      headers: response.headers,
      body: await response.json(),
    };
  };
}
