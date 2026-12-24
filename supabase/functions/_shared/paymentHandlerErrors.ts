import { MissingConfigError } from './envConfig.ts';
import { TelegramAuthError } from './telegramAuth.ts';
import { errorResponse } from './cors.ts';

export function paymentHandlerKnownErrorResponse(
  err: unknown,
  cors: Record<string, string>
): Response | null {
  if (err instanceof MissingConfigError) {
    return errorResponse(err.code, err.publicMessage, err.status, cors);
  }
  if (err instanceof TelegramAuthError) {
    return errorResponse(err.code, err.message, err.status, cors);
  }
  return null;
}
