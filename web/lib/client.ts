export function getAdminToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  return localStorage.getItem("cricket_admin_token");
}

export function setAdminToken(token: string): void {
  if (typeof window === "undefined") {
    return;
  }
  localStorage.setItem("cricket_admin_token", token);
}

export function clearAdminToken(): void {
  if (typeof window === "undefined") {
    return;
  }
  localStorage.removeItem("cricket_admin_token");
}

function formatValidationMessage(details: unknown): string | null {
  if (!details || typeof details !== "object") {
    return null;
  }

  const maybeDetails = details as {
    fieldErrors?: Record<string, string[] | undefined>;
    formErrors?: string[];
  };

  const firstFieldError = maybeDetails.fieldErrors
    ? Object.values(maybeDetails.fieldErrors).find(
        (messages): messages is string[] => Array.isArray(messages) && messages.length > 0,
      )
    : null;

  if (firstFieldError?.[0]) {
    return firstFieldError[0];
  }

  if (Array.isArray(maybeDetails.formErrors) && maybeDetails.formErrors[0]) {
    return maybeDetails.formErrors[0];
  }

  return null;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) ?? {}),
  };

  if (options.auth) {
    const token = getAdminToken();
    if (!token) {
      throw new Error("Please login as scorer/admin");
    }

    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(path, {
    ...options,
    headers,
    cache: "no-store",
  });

  const payload = await response.json();

  if (!response.ok || !payload.success) {
    const validationMessage = formatValidationMessage(payload.details);
    throw new Error(validationMessage || payload.error || "Request failed");
  }

  return payload.data as T;
}
