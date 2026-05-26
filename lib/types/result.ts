/**
 * Result<T, E> — discriminated union for error handling without throw.
 * All Server Actions and lib functions return this type.
 */

export type Result<T, E = Error> =
  | { success: true; data: T }
  | { success: false; error: E }

export function ok<T>(data: T): { success: true; data: T } {
  return { success: true, data }
}

export function err<E>(error: E): { success: false; error: E } {
  return { success: false, error }
}

/** Type guard — narrows to success branch */
export function isOk<T, E>(result: Result<T, E>): result is { success: true; data: T } {
  return result.success === true
}

/** Type guard — narrows to error branch */
export function isErr<T, E>(result: Result<T, E>): result is { success: false; error: E } {
  return result.success === false
}
