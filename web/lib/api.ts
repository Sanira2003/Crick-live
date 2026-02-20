import { NextRequest, NextResponse } from "next/server";
import { ZodSchema } from "zod";

export async function parseJson<T>(
  request: NextRequest,
  schema: ZodSchema<T>,
): Promise<{ success: true; data: T } | { success: false; response: NextResponse }> {
  try {
    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return {
        success: false,
        response: NextResponse.json(
          {
            success: false,
            error: "Validation failed",
            details: parsed.error.flatten(),
          },
          { status: 400 },
        ),
      };
    }

    return { success: true, data: parsed.data };
  } catch {
    return {
      success: false,
      response: NextResponse.json(
        {
          success: false,
          error: "Invalid JSON payload",
        },
        { status: 400 },
      ),
    };
  }
}

export function success<T>(data: T, status = 200) {
  return NextResponse.json({ success: true, data }, { status });
}

export function failure(error: string, status = 400, details?: unknown) {
  return NextResponse.json(
    {
      success: false,
      error,
      details,
    },
    { status },
  );
}

export function serverError(error: unknown) {
  const message = error instanceof Error ? error.message : "Internal server error";
  return failure(message, 500);
}
