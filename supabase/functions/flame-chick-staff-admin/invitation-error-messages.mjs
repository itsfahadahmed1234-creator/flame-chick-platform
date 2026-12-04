const STAFF_RPC_ERROR_MESSAGES = Object.freeze({
  STAFF_INVITATION_ALREADY_OPEN:
    "An invitation for this email is already open. Refresh the staff list and use or cancel the existing invitation before creating another.",
  STAFF_INVITATION_FINALIZE_NOT_AVAILABLE:
    "This invitation has no linked Auth account, so it cannot be finalized. Cancel the failed record and create a new invitation only after verifying the email address."
});

/** @param {unknown} details */
export function staffRpcErrorMessage(code, details = null) {
  if (typeof code !== "string" || !/^[A-Z0-9_]{3,80}$/.test(code)) {
    return "Your staff action was not accepted.";
  }
  if (code === "CATALOG_PUBLISH_VALIDATION_FAILED") {
    let value = details;
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch { value = null; }
    }
    const errors = value && typeof value === "object" && Array.isArray(value.errors) ? value.errors : [];
    const messages = errors.slice(0, 3).map((item) =>
      item && typeof item.message === "string" ? item.message.trim().slice(0, 180) : ""
    ).filter(Boolean);
    const issues = messages.length ? messages.join(" ") : "The saved catalog did not pass its publication checks.";
    return "Your changes were saved, but were not published to the customer Website. Fix these catalog issues, then save again: " + issues;
  }
  if (code === "CATALOG_REVISION_CONFLICT") {
    return "Your changes were saved, but another Admin changed the catalog before publication. The customer Website remains on its previous version. Refresh the Menu and save again to publish the latest revision.";
  }
  return STAFF_RPC_ERROR_MESSAGES[code] ??
    (code === "STAFF_COMMAND_FAILED"
      ? "Your staff action was not accepted."
      : `Your staff action was not accepted (${code}).`);
}
