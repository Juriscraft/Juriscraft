export async function edgeFunctionErrorMessage(error, functionName, fallback) {
  const context = error?.context;
  let responseBody = null;
  if (context && typeof context.json === "function") {
    try {
      const readableResponse = typeof context.clone === "function" ? context.clone() : context;
      responseBody = await readableResponse.json();
    } catch {
      // Keep the SDK message when the response has no readable JSON body.
    }
  }

  const status = Number(context?.status || error?.status);
  const serverMessage = typeof responseBody?.error === "string"
    ? responseBody.error
    : typeof responseBody?.message === "string" ? responseBody.message : "";

  if (status === 404 || responseBody?.code === "NOT_FOUND") {
    return `The ${functionName} Edge Function is not deployed to the Supabase project configured for this website.`;
  }

  const sdkMessage = String(error?.message || "");
  if (error?.name === "FunctionsFetchError" || /^Failed to send a request to the Edge Function/i.test(sdkMessage)) {
    return `The ${functionName} Edge Function could not be reached. Check its deployment, the Supabase project URL, and the allowed website origin.`;
  }

  return serverMessage || sdkMessage || fallback;
}
