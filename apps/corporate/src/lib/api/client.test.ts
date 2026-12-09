import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequestWithProgress } from './client';

afterEach(() => {
  vi.unstubAllGlobals();
});

function eventStream(messages: unknown[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const message of messages) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(message)}\n\n`));
      }
      controller.close();
    },
  });
}

describe('apiRequestWithProgress', () => {
  it('delivers backend progress updates and returns the completed result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(eventStream([
      { type: 'progress', progress: { step: 'shift', status: 'completed' } },
      { type: 'progress', progress: { step: 'routes', status: 'in_progress' } },
      { type: 'result', result: { id: 'shift-1' } },
    ]))));
    const onProgress = vi.fn();

    const result = await apiRequestWithProgress<
      { id: string },
      { step: string; status: string }
    >('/corporate/scheduling/shift-templates/progress', { method: 'POST', body: {} }, onProgress);

    expect(onProgress).toHaveBeenNthCalledWith(1, { step: 'shift', status: 'completed' });
    expect(onProgress).toHaveBeenNthCalledWith(2, { step: 'routes', status: 'in_progress' });
    expect(result).toEqual({ id: 'shift-1' });
  });

  it('surfaces the backend error and failed step from the progress stream', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(eventStream([
      { type: 'progress', progress: { step: 'routes', status: 'failed', message: 'Route solver failed.' } },
      { type: 'error', step: 'routes', message: 'Route solver failed.' },
    ]))));
    const onProgress = vi.fn();

    await expect(
      apiRequestWithProgress('/corporate/scheduling/shift-templates/progress', { method: 'POST', body: {} }, onProgress),
    ).rejects.toMatchObject({
      message: 'Route solver failed.',
      body: { step: 'routes' },
    });
    expect(onProgress).toHaveBeenCalledWith({
      step: 'routes',
      status: 'failed',
      message: 'Route solver failed.',
    });
  });
});
