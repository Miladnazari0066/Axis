import type { SubscriptionContextResponse, VerifyAccessResponse } from '../types/subscription';
import { isTelegramServerlessAvailable } from './telegram';

export class ServerlessClientError extends Error {
  readonly code: string;
  readonly type: string;
  readonly parameters?: Record<string, unknown>;

  constructor(
    message: string,
    code = 'SERVERLESS_ERROR',
    type = 'CLIENT_ERROR',
    parameters?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ServerlessClientError';
    this.code = code;
    this.type = type;
    this.parameters = parameters;
  }
}

export async function callServerlessEndpoint<
  TInput extends Record<string, unknown> = Record<string, unknown>,
  TResult = unknown,
>(endpoint: string, input: TInput = {} as TInput): Promise<TResult> {
  if (!isTelegramServerlessAvailable()) {
    throw new ServerlessClientError(
      'سرویس ابری تلگرام در این محیط در دسترس نیست.',
      'SERVERLESS_UNAVAILABLE',
      'UNAVAILABLE'
    );
  }

  const tgWebApp = (
    window as unknown as {
      Telegram: {
        WebApp: {
          Serverless: {
            call: (
              ep: string,
              payload: Record<string, unknown>,
              cb: (
                err: {
                  message?: string;
                  type?: string;
                  parameters?: Record<string, unknown>;
                } | null,
                res?: TResult
              ) => void
            ) => void;
          };
        };
      };
    }
  ).Telegram.WebApp;

  return new Promise<TResult>((resolve, reject) => {
    tgWebApp.Serverless.call(endpoint, input, (err, result) => {
      if (err) {
        const paramCode =
          err.parameters && typeof err.parameters.code === 'string'
            ? err.parameters.code
            : err.type || 'ENDPOINT_ERROR';
        reject(
          new ServerlessClientError(
            err.message || 'خطا در ارتباط با سرور تلگرام',
            paramCode,
            err.type || 'ENDPOINT_ERROR',
            err.parameters
          )
        );
        return;
      }
      resolve(result as TResult);
    });
  });
}

export function fetchSubscriptionContext(): Promise<SubscriptionContextResponse> {
  return callServerlessEndpoint<Record<string, unknown>, SubscriptionContextResponse>(
    'getSubscriptionStatus',
    {}
  );
}

export function activateTrialSubscription(): Promise<SubscriptionContextResponse> {
  return callServerlessEndpoint<Record<string, unknown>, SubscriptionContextResponse>(
    'activateTrial',
    {}
  );
}

export function verifyServerAccess(action: string): Promise<VerifyAccessResponse> {
  return callServerlessEndpoint<{ action: string }, VerifyAccessResponse>('verifyAccess', {
    action,
  });
}
