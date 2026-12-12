import test from "node:test";
import assert from "node:assert/strict";
import { edgeFunctionErrorMessage } from "../scripts/core/edge-function-error.js";

const functionName = "jlsc-cabinet-elections";

test("missing Edge Function response explains that the function must be deployed", async () => {
  const error = {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: new Response(JSON.stringify({ code: "NOT_FOUND", message: "Requested function was not found" }), { status: 404 }),
  };
  assert.equal(
    await edgeFunctionErrorMessage(error, functionName, "fallback"),
    "The jlsc-cabinet-elections Edge Function is not deployed to the Supabase project configured for this website.",
  );
});

test("browser fetch errors point to deployment, Supabase URL, and origin checks", async () => {
  const error = { name: "FunctionsFetchError", message: "Failed to send a request to the Edge Function" };
  assert.match(await edgeFunctionErrorMessage(error, functionName, "fallback"), /deployment.*Supabase project URL.*allowed website origin/);
});

test("application errors from the Edge Function remain visible", async () => {
  const error = {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: new Response(JSON.stringify({ error: "Complete every required field." }), { status: 400 }),
  };
  assert.equal(await edgeFunctionErrorMessage(error, functionName, "fallback"), "Complete every required field.");
});
