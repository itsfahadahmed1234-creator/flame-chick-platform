Deno.test("Delivery API preserves Auth and Rider checks while overlapping presence reads", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_SECRET_KEYS", "SUPABASE_PUBLISHABLE_KEYS", "FLAME_CHICK_PUSH_VAPID_PRIVATE_KEY", "FLAME_CHICK_PUSH_ENCRYPTION_KEY", "FLAME_CHICK_PUSH_VAPID_SUBJECT"];
  const previous = new Map(envNames.map(name => [name, Deno.env.get(name)]));
  const originalFetch = globalThis.fetch;
  const baseUrl = "https://flame-chick-disposable.supabase.co";
  const publishableKey = "sb_publishable_test_key";
  const serviceKey = "server-only-test-service-key";
  const userId = "aa000000-0000-4000-8000-000000000001";
  const branchId = "bb000000-0000-4000-8000-000000000001";
  const restaurantId = "cc000000-0000-4000-8000-000000000001";
  const validToken = "synthetic-valid-user-token";
  const authTokens: string[] = [];
  const independentReads: string[] = [];
  let independentInFlight = 0;
  let maxIndependentInFlight = 0;
  let patchCount = 0;
  let activeAuthUserId = userId;
  let assignmentStaffMode = false;
  let assignmentRpcResult: Record<string, unknown> = {
    ok:false,
    error:{code:"RIDER_NOT_AVAILABLE",message:"The selected Rider is not online and available for a new delivery."},
  };
  const staffUserId = "aa000000-0000-4000-8000-000000000099";

  try {
    Deno.env.set("SUPABASE_URL", baseUrl);
    Deno.env.set("SUPABASE_PUBLISHABLE_KEYS", JSON.stringify({ default: publishableKey }));
    Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: serviceKey }));
    for (const name of ["FLAME_CHICK_PUSH_VAPID_PRIVATE_KEY", "FLAME_CHICK_PUSH_ENCRYPTION_KEY", "FLAME_CHICK_PUSH_VAPID_SUBJECT"]) Deno.env.delete(name);
    const { handleDeliveryApiRequest } = await import("./index.ts");

    const options = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method: "OPTIONS",
      headers: {
        origin: "https://flamechickrider.pages.dev",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,apikey,content-type",
      },
    }));
    if (options.status !== 200) throw new Error("Browser OPTIONS preflight must remain available without Auth.");

    const unauthenticatedPushHook = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method: "POST",
      headers: { "x-flame-chick-push-hook": "untrusted-hook-value", "content-type": "application/json" },
      body: JSON.stringify({ offer_id: "00000000-0000-4000-8000-000000000001" }),
    }));
    const unauthenticatedPushHookBody = await unauthenticatedPushHook.json();
    if (unauthenticatedPushHook.status !== 401 || unauthenticatedPushHookBody?.error?.code !== "API_KEY_INVALID") {
      throw new Error("A custom header must not bypass publishable-key authentication for Rider push requests.");
    }

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const rawUrl = input instanceof Request ? input.url : String(input);
      const url = new URL(rawUrl);
      const method = String(init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();

      if (url.pathname.endsWith("/auth/v1/user")) {
        const headers = new Headers(init?.headers);
        const token = (headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
        authTokens.push(token);
        if (token !== validToken) return new Response(JSON.stringify({ message: "Invalid user token" }), { status: 401 });
        return new Response(JSON.stringify({ id: activeAuthUserId }), { status: 200 });
      }

      if (url.pathname.endsWith("/rpc/flame_chick_manage_delivery")) {
        const headers = new Headers(init?.headers);
        if (headers.get("apikey") !== serviceKey) throw new Error("Delivery RPC must use the server-only service key.");
        return new Response(JSON.stringify(assignmentRpcResult), { status: 200 });
      }

      if (url.pathname.endsWith("/rpc/flame_chick_get_staff_context")) {
        return new Response(JSON.stringify({
          restaurant_id: restaurantId,
          role_rows: assignmentStaffMode
            ? [{ restaurant_id: restaurantId, role_key: "admin", branch_id: null, is_active: true }]
            : [{ restaurant_id: restaurantId, role_key: "rider", branch_id: branchId, is_active: true }],
          branches: [{ id: branchId, branch_code: "main", is_active: true }],
        }), { status: 200 });
      }

      if (url.pathname.endsWith("/rider_profiles") && method === "PATCH") {
        patchCount++;
        return new Response(JSON.stringify([{
          user_id: userId, branch_id: branchId, is_active: true,
          accepting_jobs: true, availability_status: "available",
        }]), { status: 200 });
      }

      if (url.pathname.endsWith("/delivery_tasks") ||
          (url.pathname.endsWith("/rider_profiles") && url.searchParams.get("select") === "accepting_jobs")) {
        independentReads.push(url.pathname + "?" + url.searchParams.toString());
        independentInFlight++;
        maxIndependentInFlight = Math.max(maxIndependentInFlight, independentInFlight);
        try {
          await new Promise(resolve => setTimeout(resolve, 8));
          if (url.pathname.endsWith("/delivery_tasks")) return new Response("[]", { status: 200 });
          return new Response(JSON.stringify([{ accepting_jobs: true }]), { status: 200 });
        } finally {
          independentInFlight--;
        }
      }

      if (url.pathname.endsWith("/delivery_task_offers")) {
        return new Response("[]", { status: 200 });
      }

      if (url.pathname.endsWith("/rider_profiles")) {
        const detailed = url.searchParams.get("select")?.includes("display_name");
        return new Response(JSON.stringify([detailed ? {
          user_id:userId, branch_id:branchId, is_active:true, rider_code:"R-01",
          display_name:"Test Rider", availability_status:"available",
          accepting_jobs:true, last_seen_at:new Date().toISOString(),
        } : { user_id: userId, branch_id: branchId, is_active: true }]), { status: 200 });
      }

      return new Response(JSON.stringify({ message: "Unexpected mocked request: " + method + " " + url.pathname }), { status: 500 });
    }) as typeof fetch;

    const pushConfig = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api?view=push-config", {
      method:"GET",
      headers:{ apikey:publishableKey, authorization:"Bearer "+validToken },
    }));
    const pushConfigBody = await pushConfig.json();
    if (pushConfig.status !== 503 || pushConfigBody?.error?.code !== "PUSH_NOT_CONFIGURED") {
      throw new Error("Rider push config must fail closed when its server-only VAPID/encryption secrets are absent.");
    }
    const pushSubscribe = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method:"POST",
      headers:{ apikey:publishableKey, authorization:"Bearer "+validToken, "content-type":"application/json" },
      body:JSON.stringify({ action:"push_subscribe", subscription:{ endpoint:"https://push.example.invalid", keys:{p256dh:"test",auth:"test"} } }),
    }));
    const pushSubscribeBody = await pushSubscribe.json();
    if (pushSubscribe.status !== 503 || pushSubscribeBody?.error?.code !== "PUSH_NOT_CONFIGURED") {
      throw new Error("Rider subscription setup must fail closed when push server secrets are absent.");
    }

    const invalid = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method: "POST",
      headers: { apikey: publishableKey, authorization: "Bearer invalid-token", "content-type": "application/json" },
      body: JSON.stringify({ action: "presence", online: true }),
    }));
    if (invalid.status !== 401) throw new Error("An invalid Auth bearer token was accepted.");

    const presence = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method: "POST",
      headers: { apikey: publishableKey, authorization: "Bearer " + validToken, "content-type": "application/json" },
      body: JSON.stringify({ action: "presence", online: true }),
    }));
    const body = await presence.json();
    if (presence.status !== 200 || body?.ok !== true || body?.availability_status !== "available") {
      throw new Error("Authorized Rider presence update changed behavior: " + JSON.stringify(body));
    }
    if (authTokens.length !== 4 ||
        authTokens[0] !== validToken || authTokens[1] !== validToken ||
        authTokens[2] !== "invalid-token" || authTokens[3] !== validToken) {
      throw new Error("Delivery API must validate each protected request through Auth /user.");
    }
    if (independentReads.length !== 2 || maxIndependentInFlight < 2) {
      throw new Error("Active-task and accepting-jobs reads did not overlap.");
    }
    if (patchCount !== 1) throw new Error("Rider presence should perform exactly one profile update.");

    const sync = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method:"POST",
      headers:{ apikey:publishableKey, authorization:"Bearer "+validToken, "content-type":"application/json" },
      body:JSON.stringify({ action:"sync", online:true }),
    }));
    const syncBody = await sync.json();
    if (sync.status !== 200 || syncBody?.ok !== true || syncBody?.view !== "rider" ||
        !Array.isArray(syncBody?.data) || !Array.isArray(syncBody?.offers) ||
        syncBody?.profile?.user_id !== userId || syncBody?.availability_status !== "available") {
      throw new Error("Authenticated Rider sync must return presence, profile, jobs and offers together: " + JSON.stringify(syncBody));
    }
    if (Number(patchCount) !== 2) throw new Error("Combined Rider sync must update server-timestamped presence exactly once.");

    // Exercise staff dispatch with the global Admin role on the single Main branch.
    // Use a distinct synthetic user so the request-local staff projection cache
    // from the Rider assertions above cannot influence this authorization check.
    assignmentStaffMode = true;
    activeAuthUserId = staffUserId;
    const sendAssignment = () => handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method:"POST",
      headers:{ apikey:publishableKey, authorization:"Bearer "+validToken, "content-type":"application/json" },
      body:JSON.stringify({
        action:"assign",
        delivery_task_id:"dd000000-0000-4000-8000-000000000099",
        rider_user_id:"ee000000-0000-4000-8000-000000000099",
      }),
    }));

    const unavailable = await sendAssignment();
    const unavailableBody = await unavailable.json();
    if (unavailable.status !== 409 ||
        unavailableBody?.error?.code !== "RIDER_NOT_AVAILABLE" ||
        unavailableBody?.error?.message !== "The selected Rider is not online and available for a new delivery.") {
      throw new Error("The safe Rider availability error must reach the POS intact: " + JSON.stringify(unavailableBody));
    }

    assignmentRpcResult = {
      ok:false,
      error:{code:"23505",message:"duplicate key value reveals internal database details"},
    };
    const unexpected = await sendAssignment();
    const unexpectedBody = await unexpected.json();
    if (unexpected.status !== 409 ||
        unexpectedBody?.error?.code !== "DELIVERY_API_ERROR" ||
        unexpectedBody?.error?.message !== "The delivery action could not be completed." ||
        JSON.stringify(unexpectedBody).includes("internal database details")) {
      throw new Error("Unknown database errors must remain sanitized: " + JSON.stringify(unexpectedBody));
    }

    // Staff-managed delivery actions pass through the same authenticated
    // delivery API and server-only row-locked RPC as Rider lifecycle actions.
    assignmentRpcResult = {
      ok:true, task_status:"out_for_delivery", order_status:"out_for_delivery",
      delivery_mode:"staff_manual", assignment_ended:true, offer_withdrawn:false,
    };
    const manualStart = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method:"POST",
      headers:{ apikey:publishableKey, authorization:"Bearer "+validToken, "content-type":"application/json" },
      body:JSON.stringify({
        action:"manual_start",
        delivery_task_id:"dd000000-0000-4000-8000-000000000099",
        reason:"Staff took over from POS.",
      }),
    }));
    const manualStartBody = await manualStart.json();
    if (manualStart.status !== 200 || manualStartBody?.delivery_mode !== "staff_manual" ||
        manualStartBody?.task_status !== "out_for_delivery") {
      throw new Error("Authorized branch staff must be able to start manual delivery: " + JSON.stringify(manualStartBody));
    }

    assignmentRpcResult = {
      ok:true, task_status:"delivered", order_status:"delivered", delivery_mode:"staff_manual",
    };
    const manualDelivered = await handleDeliveryApiRequest(new Request(baseUrl + "/functions/v1/flame-chick-delivery-api", {
      method:"POST",
      headers:{ apikey:publishableKey, authorization:"Bearer "+validToken, "content-type":"application/json" },
      body:JSON.stringify({
        action:"manual_delivered",
        delivery_task_id:"dd000000-0000-4000-8000-000000000099",
        reason:"Staff confirmed customer handover.",
      }),
    }));
    const manualDeliveredBody = await manualDelivered.json();
    if (manualDelivered.status !== 200 || manualDeliveredBody?.delivery_mode !== "staff_manual" ||
        manualDeliveredBody?.order_status !== "delivered") {
      throw new Error("Authorized branch staff must be able to confirm manual delivery: " + JSON.stringify(manualDeliveredBody));
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const name of envNames) {
      const value = previous.get(name);
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});
