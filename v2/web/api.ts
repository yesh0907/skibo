import type { Reply, SeatConflict } from "../shared/room";

export class RequestProblem extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly code?: string,
    readonly details?: SeatConflict,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = (await response.json()) as Reply<T>;
  if (!result.ok)
    throw new RequestProblem(
      result.error.message,
      result.error.retryable,
      result.error.code,
      result.error.details,
    );
  return result.value;
}

// The closure must reuse the same action/attempt ID on every invocation.
export async function retryRequest<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= 2 || (error instanceof RequestProblem && !error.retryable))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * 2 ** attempt));
    }
  }
}
