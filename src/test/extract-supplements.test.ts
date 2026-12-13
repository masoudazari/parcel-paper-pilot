import { beforeEach, describe, expect, it, vi } from 'vitest';

const { stream } = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({
    inputValidator: (validate: (input: unknown) => unknown) => ({
      handler: (handler: (input: { data: unknown }) => Promise<unknown>) => (input: { data: unknown }) => handler({ data: validate(input.data) }),
    }),
  }),
}));
vi.mock('@lovable.dev/ai-gateway', () => ({ streamChatCompletion: stream, GatewayError: class extends Error {} }));
import { extractSupplements } from '../lib/extract.functions';
import { extractionInputSchema } from '../lib/input-contract';

const rows = [{ index: 1, recipient_name: 'علی', destination_city: 'تهران', weight_grams: '500', size: '5' }];
function response(text: string, reason = 'stop') {
  return (async function* () { yield { choices: [{ delta: { content: text }, finish_reason: reason }] }; })();
}
beforeEach(() => vi.resetAllMocks());
describe('Supplementary server call contract', () => {
  it('sends one text-only compact payload and returns only numbered patches', async () => {
    stream.mockResolvedValue(response('[{"index":1,"weight_grams":"1300","size":"40"},{"index":9}]'));
    const result = await extractSupplements({ data: { rows, notes: '1 1300 40\n9 unclear' } });
    expect(result).toEqual({ patches: [{ index: 1, weight_grams: '1300', size: '40' }, { index: 9 }], error: null });
    expect(stream).toHaveBeenCalledTimes(1);
    const payload = stream.mock.calls[0]?.[0];
    expect(payload.messages[1].role).toBe('user');
    expect(JSON.parse(payload.messages[1].content)).toEqual({ rows, notes: '1 1300 40\n9 unclear' });
  });
  it('rejects an incomplete stream without returning patches or retrying', async () => {
    stream.mockResolvedValue(response('[{"index":1,"size":"40"}]', 'length'));
    const result = await extractSupplements({ data: { rows, notes: '1 1300 40' } });
    expect(result.patches).toEqual([]);
    expect(result.error).not.toBeNull();
    expect(stream).toHaveBeenCalledTimes(1);
  });
  it('rejects additional output fields instead of allowing recipient changes', async () => {
    stream.mockResolvedValue(response('[{"index":1,"recipient_name":"someone else"}]'));
    expect((await extractSupplements({ data: { rows, notes: '1 1300' } })).error).not.toBeNull();
  });
  it('prevents notes from entering each PDF extraction request', async () => {
    expect(() => extractionInputSchema.parse({ name: 'x.pdf', pdf: 'data:application/pdf;base64,JVBERi0=', notes: '1 1300' })).toThrow();
    expect(stream).not.toHaveBeenCalled();
  });
});