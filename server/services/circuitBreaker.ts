import { GeminiServiceError } from './geminiErrors.js';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerConfig {
  failureThreshold: number;
  recoveryTimeoutMs: number;
  now?: () => number;
  onStateChange?: (transition: {
    from: CircuitState;
    to: CircuitState;
    consecutiveFailures: number;
  }) => void;
}

export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private probeInFlight = false;
  private readonly failureThreshold: number;
  private readonly recoveryTimeoutMs: number;
  private readonly now: () => number;
  private readonly onStateChange?: CircuitBreakerConfig['onStateChange'];

  constructor(config?: Partial<CircuitBreakerConfig>) {
    this.failureThreshold = config?.failureThreshold ?? 5;
    this.recoveryTimeoutMs = config?.recoveryTimeoutMs ?? 30000;
    this.now = config?.now ?? Date.now;
    this.onStateChange = config?.onStateChange;
  }

  getState(): CircuitState {
    if (this.state === 'OPEN' && this.now() - this.openedAt >= this.recoveryTimeoutMs) {
      return 'HALF_OPEN';
    }
    return this.state;
  }

  assertCanExecute(): void {
    const current = this.state;
    if (current === 'CLOSED') {
      return;
    }

    if (current === 'OPEN') {
      if (this.now() - this.openedAt >= this.recoveryTimeoutMs) {
        this.transitionTo('HALF_OPEN');
        this.probeInFlight = true;
        return;
      }
      throw new GeminiServiceError({
        code: 'GEMINI_PROVIDER_UNAVAILABLE',
        statusCode: 503,
        userMessage:
          'Gemini AI is temporarily paused after repeated provider failures. Please try again shortly or continue manually.',
        retryable: true,
        attempts: 0,
        internalCause: 'Circuit breaker is OPEN',
      });
    }

    if (this.probeInFlight) {
      throw new GeminiServiceError({
        code: 'GEMINI_PROVIDER_UNAVAILABLE',
        statusCode: 503,
        userMessage:
          'Gemini AI recovery check is in progress. Please try again shortly or continue manually.',
        retryable: true,
        attempts: 0,
        internalCause: 'Circuit breaker HALF_OPEN probe already in flight',
      });
    }
    this.probeInFlight = true;
  }

  recordSuccess(): void {
    this.probeInFlight = false;
    this.consecutiveFailures = 0;
    if (this.state !== 'CLOSED') {
      this.transitionTo('CLOSED');
    }
  }

  recordFailure(err: GeminiServiceError): void {
    this.probeInFlight = false;

    if (!err.isTransientProviderFailure()) {
      return;
    }

    if (this.state === 'HALF_OPEN') {
      this.openedAt = this.now();
      this.transitionTo('OPEN');
      return;
    }

    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold && this.state === 'CLOSED') {
      this.openedAt = this.now();
      this.transitionTo('OPEN');
    }
  }

  private transitionTo(next: CircuitState): void {
    const prev = this.state;
    if (prev === next) return;
    this.state = next;
    this.onStateChange?.({
      from: prev,
      to: next,
      consecutiveFailures: this.consecutiveFailures,
    });
  }
}
